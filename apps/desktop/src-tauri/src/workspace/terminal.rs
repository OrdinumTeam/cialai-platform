// SPDX-License-Identifier: Apache-2.0
//! Sessoes de terminal sobre PTY.
//!
//! Cada sessao abre o shell escolhido para o sistema num PTY do
//! `portable-pty` e transmite a saida ao webview por um `Channel` do Tauri em
//! bytes brutos. Tres threads
//! por sessao: a leitora do master, a que espera o processo terminar e a de
//! lote, que junta os chunks por ate 4 ms, respeita a marca d'agua de bytes
//! sem confirmacao e envia o fim da sessao pelo mesmo canal, depois do ultimo
//! lote. Uma quarta thread escreve no PTY para o comando `pty_write` nunca
//! bloquear a thread principal.
//!
//! Controle de fluxo: o webview confirma os bytes consumidos com `pty_ack`.
//! Acima de [`HIGH_WATER`] bytes sem confirmacao a thread de lote para, a fila
//! entre leitora e lote enche, a leitora para de ler e o processo filho
//! bloqueia ao escrever, como num terminal que ninguem le. Isso segura `yes`
//! ou `cat` de arquivo grande sem estourar memoria nem travar a interface.
//!
//! Historico em disco: com [`TerminalManager::with_journal`], a thread de
//! lote tambem acrescenta cada lote ao arquivo da sessao, e uma thread de
//! estado grava a cada 5 s a pasta, o tamanho e o agente em uso, para a
//! sessao voltar depois que o app fecha ou cai. Detalhes em
//! [`super::journal`] e [`super::resume`].

use std::collections::{HashMap, HashSet, VecDeque};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU8, AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, SyncSender};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use portable_pty::{ChildKiller, CommandBuilder, ExitStatus, MasterPty, PtySize};
use serde::{Deserialize, Serialize};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Emitter, Manager};

use crate::i18n::{t, tf};
use crate::platform::{self, ShellSpec};
use crate::prefs::{Preferences, PrefsState};

use super::EVENT_PTY_EXIT;
use super::agent_menu;
use super::agent_profiles;
use super::agent_state::{self, AgentTurn, CodexOsc};
use super::background;
use super::journal::{self, JournalStore, JournalWriter, SavedMeta, SavedTerminal};
use super::procs::{self, CommandCache, CommandLine, ProcSource, ProcState, SystemProcs};
use super::pty::{self, CursorPosition, ShellFlavor};
use super::resume::{self, AgentEvidence};

mod broto;

const READ_BUFFER: usize = 16 * 1024;
const COALESCE_WINDOW: Duration = Duration::from_millis(4);
const MAX_BATCH: usize = 64 * 1024;
const HIGH_WATER: usize = 512 * 1024;
const LOW_WATER: usize = 128 * 1024;
const QUEUE_DEPTH: usize = 32;
const SCROLLBACK_LIMIT: usize = 256 * 1024;
const REMOTE_LAG_GRACE: Duration = Duration::from_secs(3);
/// Consultas que um programa faz ao terminal e que o xterm responde sozinho:
/// posicao do cursor, atributos do dispositivo e cores de frente e fundo. Ao
/// vivo elas seguem intactas, porque o programa espera a resposta. No anel de
/// historico cada byte delas vira NUL, que o xterm ignora: o replay de um
/// attach nao gera resposta nenhuma e mantem o tamanho e os offsets da saida
/// ao vivo. A pergunta do arranque do ConPTY e tratada antes, em `pty::cursor`.
const TERMINAL_QUERIES: &[&[u8]] = &[
    b"\x1b[6n",
    b"\x1b[?6n",
    b"\x1b[c",
    b"\x1b[0c",
    b"\x1b[>c",
    b"\x1b[>0c",
    b"\x1b]10;?\x07",
    b"\x1b]10;?\x1b\\",
    b"\x1b]11;?\x07",
    b"\x1b]11;?\x1b\\",
];
/// Tempo entre o SIGHUP e o SIGKILL de um shell que nao encerrou sozinho.
const KILL_GRACE: Duration = Duration::from_millis(400);
/// Shell que sai antes disto provavelmente falhou no .zshrc.
pub const EARLY_EXIT_WINDOW: Duration = Duration::from_millis(1000);
/// Intervalo entre as amostras do estado das sessoes gravado em disco.
const SNAPSHOT_INTERVAL: Duration = Duration::from_secs(5);
/// Variaveis de configuracao do usuario que um agente tambem le, e que por
/// isso ficam mesmo quando o resto do ambiente do agente e descartado.
const AGENT_USER_CONFIG: &[&str] = &[
    "CLAUDE_HOME",
    "CLAUDE_CONFIG_DIR",
    "CLAUDE_PROFILE",
    "CODEX_HOME",
];

/// Um agente deixa marcadores de sessao no ambiente dos filhos: `CLAUDECODE`,
/// `CLAUDE_CODE_*`, `CLAUDE_PID`, `CODEX_SANDBOX*` e afins. Um Claude Code
/// aberto com eles se acha sessao filha e desliga o historico; um Codex se
/// acha dentro do sandbox. Nada disso deve chegar aos shells do estudio.
fn is_inherited_agent_marker(name: &str) -> bool {
    if AGENT_USER_CONFIG.contains(&name) {
        return false;
    }
    name == "CLAUDECODE"
        || name == "CLAUDE_PID"
        || name == "CLAUDE_EFFORT"
        || name.starts_with("CLAUDE_CODE_")
        || name.starts_with("CODEX_")
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalInfo {
    pub id: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub device_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub broto_name: Option<String>,
    /// Identificador estavel da sessao, dado pelo frontend, para religar a
    /// sessao certa depois de uma recarga do webview.
    pub tag: String,
    /// Sessao dona deste terminal, quando ela tem mais de uma aba. Nasce com
    /// o PTY, pelo argumento `session` do `pty_spawn`, para nenhum cliente
    /// ver um terminal sem dono antes da primeira apresentacao. Uma vez
    /// definida, nao muda. Ausente, o terminal e a propria sessao, como no
    /// Broto e nos clientes anteriores as abas.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session: Option<String>,
    pub cwd: String,
    pub shell: String,
    pub shell_flavor: ShellFlavor,
    pub pid: Option<u32>,
    pub alive: bool,
    pub exit_code: Option<i32>,
    pub cols: u16,
    pub rows: u16,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub view: Option<TerminalView>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub presentation: Option<TerminalPresentation>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalView {
    pub id: u32,
    pub cols: u16,
    pub rows: u16,
    pub owner: String,
    pub lease_id: u64,
    pub revision: u64,
}

/// Nome, subtitulo, cor, icone, fixacao e ordem de um card. O Rust e a fonte de
/// verdade: computador e celular publicam e leem daqui, e `revision` resolve a
/// disputa. Quem grava recebe a revisao nova; quem le adota a apresentacao
/// quando a revisao recebida e maior que a conhecida.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct TerminalPresentation {
    pub name: String,
    pub subtitle: String,
    pub color: Option<String>,
    /// Icone escolhido para o card, um id do registro da interface. Ausente
    /// nos clientes anteriores ao campo, e por isso opcional na entrada; na
    /// saida vai sempre, `null` quando o card usa o icone padrao, para quem
    /// le distinguir "sem icone" de "nao informado".
    #[serde(default)]
    pub icon: Option<String>,
    pub pinned: bool,
    /// Posicao do card na lista de sessoes.
    pub order: u32,
    /// Sessao dona do terminal, pela regra de [`journal::valid_tag`]. Os
    /// campos de aba sao opcionais na entrada, para clientes anteriores as
    /// abas; na saida `session` vai sempre, `null` quando o terminal e a
    /// propria sessao. Ausente na entrada, o Rust mantem a sessao que ja
    /// conhece. No Broto so vale a propria tag: terminal de outro aparelho
    /// nunca entra numa sessao local.
    #[serde(default)]
    pub session: Option<String>,
    /// Posicao da aba dentro da sessao, de 0 a [`TAB_ORDER_MAX`]. O nome nao
    /// e `order` porque `order` ja e a posicao do card.
    #[serde(default)]
    pub tab_order: u16,
    /// Titulo da aba, ate [`TITLE_MAX_CHARS`] caracteres, sem caractere de
    /// controle e sem marca de direcao de texto. Como o icone, aceita ausente
    /// ou `null` na entrada e sai sempre, `null` quando a aba nao tem titulo
    /// proprio. E texto e nunca decide estado, cor ou icone.
    #[serde(default)]
    pub title: Option<String>,
    /// Contador que so cresce, atribuido pelo Rust a cada gravacao. O cliente
    /// nunca o escolhe: um campo ausente na entrada vira zero e e substituido.
    #[serde(default)]
    pub revision: u64,
}

/// Maior posicao de aba aceita. Folga acima do limite de PTYs de qualquer
/// sistema suportado, e pequena o bastante para caber num `u16`.
pub const TAB_ORDER_MAX: u16 = 9_999;
/// Maior titulo de aba, em caracteres.
pub const TITLE_MAX_CHARS: usize = 80;

/// Marcas que mudam a direcao do texto: LRM, RLM, ALM, os embutidos e
/// sobreposicoes de U+202A a U+202E e os isolados de U+2066 a U+2069. Num
/// titulo, servem para disfarcar o que a aba mostra.
fn is_direction_mark(character: char) -> bool {
    matches!(
        character,
        '\u{200E}' | '\u{200F}' | '\u{061C}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}'
    )
}

/// Campos da apresentacao que valem igual para terminal local e do Broto. A
/// sessao dona depende do terminal e e conferida por quem grava.
fn presentation_fields_valid(presentation: &TerminalPresentation) -> bool {
    presentation.name.chars().count() <= 120
        && presentation.subtitle.chars().count() <= 240
        && presentation.order <= 100_000
        && presentation.tab_order <= TAB_ORDER_MAX
        && !presentation
            .name
            .chars()
            .chain(presentation.subtitle.chars())
            .any(char::is_control)
        && presentation.title.as_ref().is_none_or(|title| {
            title.chars().count() <= TITLE_MAX_CHARS
                && !title
                    .chars()
                    .any(|character| character.is_control() || is_direction_mark(character))
        })
        && presentation.color.as_ref().is_none_or(|color| {
            color.len() <= 32
                && color
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '#' || c == '-')
        })
        && presentation.icon.as_ref().is_none_or(|icon| {
            !icon.is_empty()
                && icon.len() <= 32
                && icon
                    .chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
        })
}

/// Sessao pedida para um terminal local: so o formato de tag, que exclui as
/// tags `broto:...` pelos dois-pontos.
fn valid_session(session: Option<&str>) -> bool {
    session.is_none_or(journal::valid_tag)
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalExit {
    pub id: u32,
    pub code: i32,
    pub signal: Option<String>,
    /// O shell durou menos que [`EARLY_EXIT_WINDOW`].
    pub early: bool,
    /// A morte foi pedida por `pty_kill`, de qualquer cliente: fechar a aba,
    /// reiniciar ou trocar de pasta. Quem nao pediu fica sabendo que nao foi
    /// falha. Processo que saiu sozinho, ou por sinal de fora do Cialai, nao
    /// leva a marca. No fio, so aparece quando verdadeiro.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub requested: bool,
}

/// Como um PTY local morreu. `kill` e a thread que espera o processo
/// disputam a troca a partir de [`EXIT_RUNNING`]: quem chega primeiro decide,
/// entao um `kill` que chega depois de o processo sair sozinho nao vira pedido.
const EXIT_RUNNING: u8 = 0;
const EXIT_REQUESTED: u8 = 1;
const EXIT_ON_ITS_OWN: u8 = 2;

/// Processo que esta com o terminal em primeiro plano: o lider do grupo de
/// processos que o tty aponta, quando nao e o proprio shell.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ForegroundProcess {
    pub pid: u32,
    /// Nome do executavel, como o Monitor de Atividade mostra.
    pub name: String,
    /// Primeiro argumento da linha de comando, sem o caminho.
    pub command: String,
    /// Agente de codigo reconhecido pela linha de comando, se for o caso.
    pub agent: Option<String>,
    /// Parado por sinal, como depois de Ctrl+Z.
    pub stopped: bool,
    /// Diretorio atual do processo, lido do kernel.
    pub cwd: Option<String>,
    /// Pasta de configuracao do agente, como `~/.claude-work`, lida do
    /// ambiente do processo; padrao do agente quando nao ha variavel.
    pub config_dir: Option<String>,
    /// Slug do perfil, o mesmo do arquivo de uso publicado pelo hook.
    pub profile: Option<String>,
    /// Nome do perfil dado pelo usuario, como .
    pub profile_name: Option<String>,
}

/// Medicoes reais de uma sessao: CPU e memoria somadas na arvore de
/// processos do shell, processo em primeiro plano e diretorio atual do shell.
/// `available` e falso quando o shell nao existe mais ou o kernel negou a
/// leitura; nesse caso os numeros vem como `None`.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionMetrics {
    pub id: u32,
    pub tag: String,
    pub pid: Option<u32>,
    pub available: bool,
    /// Soma do uso de CPU dos processos da arvore desde a amostra anterior.
    /// `None` na primeira amostra, que so fixa a referencia.
    pub cpu_percent: Option<f32>,
    pub memory_bytes: Option<u64>,
    pub processes: u32,
    pub foreground: Option<ForegroundProcess>,
    /// Agente encontrado em qualquer processo da arvore, mesmo fora do
    /// primeiro plano.
    pub agent: Option<String>,
    /// Perfil desse agente, pela mesma regra de [`ForegroundProcess`].
    pub agent_profile: Option<String>,
    pub agent_config_dir: Option<String>,
    pub agent_profile_name: Option<String>,
    pub shell_cwd: Option<String>,
    /// Turno do agente desta sessao, lido dos arquivos que ele mesmo grava.
    /// Quando existe, decide sozinho o estado do card.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub agent_turn: Option<AgentTurn>,
    /// Id da conversa do agente, o mesmo `sessionId` que o hook da linha de
    /// estado publica em `sessions[]`. E por ele que o card acha o modelo, o
    /// contexto e o custo desta sessao, e nao os de outra conversa na mesma
    /// pasta. So o id vai no fio, nunca o caminho do arquivo que o provou.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub agent_session_id: Option<String>,
    /// Milissegundos desde a ultima saida do PTY, pelo relogio do computador.
    /// `None` quando a sessao ainda nao produziu nada.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output_age_ms: Option<u64>,
    /// Nucleos logicos deste computador. A pagina divide o CPU por ele para
    /// mostrar o uso em relacao a maquina inteira, pela COR-5 da 0.8.1; o
    /// valor por nucleo continua o mesmo.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cpu_cores: Option<u16>,
}

/// Nucleos logicos do computador, lidos uma vez.
pub fn cpu_cores() -> Option<u16> {
    static CORES: std::sync::OnceLock<Option<u16>> = std::sync::OnceLock::new();
    *CORES.get_or_init(|| {
        std::thread::available_parallelism()
            .ok()
            .and_then(|count| u16::try_from(count.get()).ok())
    })
}

/// Algum terminal desta amostra tem agente com turno ocupado e saida recente.
/// Turno esperando aprovacao nao conta, e terminal sem saida ha mais de
/// [`crate::tunnel::AGENT_STALE_OUTPUT`] tambem nao: o agente que
/// travou nao segura o computador. Decisao 085.
///
/// Trabalho em segundo plano nao escreve no terminal, entao a regra da saida
/// soltaria a maquina no meio de uma transcricao longa. Para ele vale a prova
/// de CPU e de saida de [`background`], que ja descarta o que parou, com o teto
/// de [`crate::tunnel::BACKGROUND_AWAKE_LIMIT`]. Decisao 086.
pub fn any_agent_busy(metrics: &[SessionMetrics]) -> bool {
    any_agent_busy_at(metrics, super::ai::now_ms())
}

fn any_agent_busy_at(metrics: &[SessionMetrics], now_ms: u64) -> bool {
    let stale = crate::tunnel::AGENT_STALE_OUTPUT.as_millis();
    let limit = crate::tunnel::BACKGROUND_AWAKE_LIMIT.as_millis();
    metrics.iter().any(|sample| {
        let Some(turn) = sample
            .agent_turn
            .as_ref()
            .filter(|turn| turn.state == agent_state::TurnState::Busy)
        else {
            return false;
        };
        if turn.background {
            return u128::from(now_ms.saturating_sub(turn.since_ms)) < limit;
        }
        sample
            .output_age_ms
            .is_some_and(|age| u128::from(age) < stale)
    })
}

enum Message {
    Data(Vec<u8>),
    Exit(Option<ExitStatus>),
}

fn send_exit_after_drain(
    tx: mpsc::SyncSender<Message>,
    status: Option<ExitStatus>,
    drained: mpsc::Receiver<()>,
) {
    // wait() can finish before the reader publishes the final PTY bytes.
    // A descendant may keep the PTY open after its shell exits, so EOF has a
    // bounded wait rather than holding the session open indefinitely.
    let _ = drained.recv_timeout(Duration::from_millis(500));
    let _ = tx.send(Message::Exit(status));
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum SubscriberKey {
    Webview,
    Remote(u64),
}

struct Subscriber {
    channel: Channel,
    in_flight: usize,
    stalled_since: Option<Instant>,
}

#[derive(Default)]
struct OutputState {
    subscribers: HashMap<SubscriberKey, Subscriber>,
    history: VecDeque<u8>,
    sequence: u64,
    /// Instante do ultimo lote de saida, medido no relogio do computador,
    /// para todos os clientes concordarem sobre a idade dela.
    last_output: Option<Instant>,
    /// Ate onde o historico ja foi limpo de consultas; o resto pode terminar
    /// num comeco de consulta cortado entre dois trechos.
    clean: usize,
    /// Turno que o Codex anunciou na saida deste terminal. E o estado desta
    /// sessao e de nenhuma outra, mesmo com o daemon compartilhado.
    codex_osc: CodexOsc,
}

/// Troca por NUL as consultas do historico a partir de `from` e devolve ate
/// onde ele esta limpo. Um comeco de consulta no fim do trecho fica pendente
/// ate o proximo trecho dizer se ela se completa.
fn neutralize_queries(history: &mut VecDeque<u8>, from: usize) -> usize {
    let tail: Vec<u8> = history.range(from..).copied().collect();
    let mut index = 0;
    while index < tail.len() {
        if tail[index] != 0x1b {
            index += 1;
            continue;
        }
        let rest = &tail[index..];
        if let Some(query) = TERMINAL_QUERIES
            .iter()
            .find(|query| rest.starts_with(query))
        {
            for offset in 0..query.len() {
                history[from + index + offset] = 0;
            }
            index += query.len();
        } else if TERMINAL_QUERIES.iter().any(|query| query.starts_with(rest)) {
            return from + index;
        } else {
            index += 1;
        }
    }
    history.len()
}

/// Delivery serializes replay with live output, but callbacks run outside
/// the state mutex: a remote sink may acknowledge synchronously from send.
struct OutputLink {
    state: Mutex<OutputState>,
    delivery: Mutex<()>,
    room: Condvar,
    closed: AtomicBool,
}

impl OutputLink {
    fn new(channel: Channel) -> Self {
        Self::with_subscriber(SubscriberKey::Webview, channel)
    }

    fn with_subscriber(key: SubscriberKey, channel: Channel) -> Self {
        let mut state = OutputState::default();
        state.subscribers.insert(
            key,
            Subscriber {
                channel,
                in_flight: 0,
                stalled_since: None,
            },
        );
        Self {
            state: Mutex::new(state),
            delivery: Mutex::new(()),
            room: Condvar::new(),
            closed: AtomicBool::new(false),
        }
    }

    fn send(&self, body: InvokeResponseBody) {
        let _delivery = lock(&self.delivery);
        let targets = {
            let mut state = lock(&self.state);
            let bytes = if let InvokeResponseBody::Raw(data) = &body {
                state.sequence += data.len() as u64;
                state.last_output = Some(Instant::now());
                state.codex_osc.feed(data, super::ai::now_ms());
                state.history.extend(data);
                let overflow = state.history.len().saturating_sub(SCROLLBACK_LIMIT);
                state.history.drain(..overflow);
                let from = state.clean.saturating_sub(overflow);
                state.clean = neutralize_queries(&mut state.history, from);
                data.len()
            } else {
                0
            };
            state
                .subscribers
                .iter_mut()
                .map(|(&key, subscriber)| {
                    subscriber.in_flight = subscriber.in_flight.saturating_add(bytes);
                    (key, subscriber.channel.clone())
                })
                .collect::<Vec<_>>()
        };
        for (key, channel) in targets {
            if channel.send(body.clone()).is_err() {
                self.detach(key);
            }
        }
    }

    /// Instante do ultimo lote de saida desta sessao.
    fn last_output(&self) -> Option<Instant> {
        lock(&self.state).last_output
    }

    /// Deslocamento absoluto do fim da saida recebida ate agora.
    fn sequence(&self) -> u64 {
        lock(&self.state).sequence
    }

    /// Saida recebida depois de `offset`, dentro do que o historico guarda.
    fn output_since(&self, offset: u64) -> Vec<u8> {
        let state = lock(&self.state);
        let available = state.history.len() as u64;
        let fresh = state.sequence.saturating_sub(offset).min(available) as usize;
        state
            .history
            .iter()
            .skip(state.history.len() - fresh)
            .copied()
            .collect()
    }

    /// Turno que o Codex anunciou neste terminal.
    fn codex_turn(&self) -> Option<AgentTurn> {
        lock(&self.state).codex_osc.turn()
    }

    /// Comeco e fim do ultimo turno que o Codex anunciou fechado.
    fn codex_closed_turn(&self) -> Option<(u64, u64)> {
        lock(&self.state).codex_osc.closed_turn()
    }

    /// Esquece o turno anunciado, quando o Codex ja nao roda nesta sessao.
    fn clear_codex_turn(&self) {
        lock(&self.state).codex_osc.clear();
    }

    /// Espera haver espaco para mais `bytes`. Devolve false se o canal foi
    /// fechado enquanto esperava.
    fn wait_for_room(&self, _bytes: usize) -> bool {
        loop {
            let mut state = lock(&self.state);
            if self.closed.load(Ordering::SeqCst) {
                return false;
            }
            let mut blocked = false;
            let mut expired = Vec::new();
            let mut wait = REMOTE_LAG_GRACE;
            for (&key, subscriber) in &mut state.subscribers {
                if subscriber.in_flight <= HIGH_WATER {
                    subscriber.stalled_since = None;
                    continue;
                }
                match key {
                    SubscriberKey::Webview => blocked = true,
                    SubscriberKey::Remote(_) => {
                        let elapsed = subscriber
                            .stalled_since
                            .get_or_insert_with(Instant::now)
                            .elapsed();
                        if elapsed >= REMOTE_LAG_GRACE {
                            expired.push(key);
                        } else {
                            blocked = true;
                            wait = wait.min(REMOTE_LAG_GRACE - elapsed);
                        }
                    }
                }
            }
            if !expired.is_empty() {
                let channels: Vec<_> = expired
                    .into_iter()
                    .filter_map(|key| state.subscribers.remove(&key))
                    .collect();
                drop(state);
                for subscriber in channels {
                    let _ = subscriber.channel.send(InvokeResponseBody::Json(
                        r#"{"type":"detached","reason":"lagged"}"#.into(),
                    ));
                    eprintln!("Ponte iPhone: assinante remoto desligado por atraso.");
                }
                continue;
            }
            if !blocked {
                return true;
            }
            drop(
                self.room
                    .wait_timeout(state, wait)
                    .unwrap_or_else(|poisoned| poisoned.into_inner()),
            );
        }
    }

    fn ack(&self, bytes: usize) {
        self.ack_for(SubscriberKey::Webview, bytes);
    }

    fn ack_for(&self, key: SubscriberKey, bytes: usize) {
        if let Some(subscriber) = lock(&self.state).subscribers.get_mut(&key) {
            subscriber.in_flight = subscriber.in_flight.saturating_sub(bytes);
            if subscriber.in_flight <= LOW_WATER {
                subscriber.stalled_since = None;
                self.room.notify_all();
            }
        }
    }

    /// Troca o canal depois de uma recarga do webview e zera a contagem, ja
    /// que o consumidor antigo nunca mais vai confirmar nada.
    fn reset(&self, channel: Channel) -> bool {
        self.attach(SubscriberKey::Webview, channel)
    }

    fn attach(&self, key: SubscriberKey, channel: Channel) -> bool {
        self.attach_from(key, channel, None)
    }

    /// Assina a partir de `have`, o deslocamento absoluto ate onde o cliente
    /// ja recebeu a saida desta sessao. Quando ele cai dentro do historico, o
    /// replay leva so o que falta, em vez dos 256 KiB inteiros a cada
    /// religacao, o que pesa numa conexao lenta. Fora do historico, por ser
    /// antigo demais ou de outro processo, o replay volta a ser o historico
    /// inteiro.
    fn attach_from(&self, key: SubscriberKey, channel: Channel, have: Option<u64>) -> bool {
        let _delivery = lock(&self.delivery);
        if self.closed.load(Ordering::SeqCst) {
            return false;
        }
        let (offset, bytes) = {
            let mut state = lock(&self.state);
            let start = state.sequence - state.history.len() as u64;
            let skip = have
                .filter(|have| (start..=state.sequence).contains(have))
                .map_or(0, |have| (have - start) as usize);
            let bytes: Vec<u8> = state.history.iter().skip(skip).copied().collect();
            let offset = state.sequence - bytes.len() as u64;
            state.subscribers.insert(
                key,
                Subscriber {
                    channel: channel.clone(),
                    in_flight: bytes.len(),
                    stalled_since: None,
                },
            );
            (offset, bytes)
        };
        let marker = serde_json::json!({"type":"replay", "offset":offset, "length":bytes.len()});
        if channel
            .send(InvokeResponseBody::Json(marker.to_string()))
            .is_err()
            || (!bytes.is_empty() && channel.send(InvokeResponseBody::Raw(bytes)).is_err())
        {
            self.detach(key);
        }
        self.room.notify_all();
        true
    }

    fn detach(&self, key: SubscriberKey) {
        lock(&self.state).subscribers.remove(&key);
        self.room.notify_all();
    }

    /// Libera a thread de lote sem fechar o canal. Usado ao matar a sessao,
    /// para o fim chegar ao webview mesmo se ele parou de confirmar.
    fn drain(&self) {
        for subscriber in lock(&self.state).subscribers.values_mut() {
            subscriber.in_flight = 0;
            subscriber.stalled_since = None;
        }
        self.room.notify_all();
    }

    fn close(&self) {
        self.closed.store(true, Ordering::SeqCst);
        self.room.notify_all();
    }
}

struct Session {
    info: TerminalInfo,
    master: Box<dyn MasterPty + Send>,
    writer: SyncSender<Vec<u8>>,
    killer: Box<dyn ChildKiller + Send + Sync>,
    tree: Option<pty::ProcessTree>,
    link: Arc<OutputLink>,
    spawned_at: Instant,
    view_owner: SubscriberKey,
    view_deadline: Option<Instant>,
    local_size: Option<(u16, u16)>,
    /// Pedidos de tamanho que chegaram ao PTY, para os testes provarem que o
    /// mesmo tamanho nunca vira pedido.
    #[cfg(test)]
    pty_resizes: u32,
    // Saved conversation stays durable until its agent is observed again.
    resume_record: Option<resume::AgentSession>,
    // Proven association belongs to this CLI process generation, not its cwd.
    observed_agent: Option<ObservedAgent>,
    resume_attempts: u8,
    resume_output: String,
    resume_at: Option<Instant>,
    user_input: bool,
    /// [`EXIT_RUNNING`], [`EXIT_REQUESTED`] ou [`EXIT_ON_ITS_OWN`].
    exit_cause: Arc<AtomicU8>,
}

#[derive(Clone)]
struct ObservedAgent {
    pid: u32,
    start_sec: u64,
    record: resume::AgentSession,
}

type KillTarget = (
    u32,
    Box<dyn ChildKiller + Send + Sync>,
    Option<u32>,
    Option<pty::ProcessTree>,
);

/// Prazo da posse remota do terminal sem renovacao. O celular renova a cada
/// 5 s, mas pela reserva uma renovacao pode levar bem mais que isso; com 15 s
/// a posse caia e voltava a toda hora, e o terminal do celular piscava.
const VIEW_LEASE: Duration = Duration::from_secs(45);
type ViewNotifier = Arc<dyn Fn(TerminalView) + Send + Sync>;

impl Session {
    /// Marca a morte como pedida, se o processo ainda nao saiu sozinho.
    /// Roda com a trava do manager, a mesma que o `finish` usa para remover
    /// a sessao.
    fn request_exit(&self) {
        let _ = self.exit_cause.compare_exchange(
            EXIT_RUNNING,
            EXIT_REQUESTED,
            Ordering::SeqCst,
            Ordering::SeqCst,
        );
    }

    fn subscribed(&self, key: SubscriberKey) -> bool {
        key == SubscriberKey::Webview
            || (!self.link.closed.load(Ordering::SeqCst)
                && lock(&self.link.state).subscribers.contains_key(&key))
    }

    fn apply_view(
        &mut self,
        key: SubscriberKey,
        cols: u16,
        rows: u16,
        claim: bool,
    ) -> Result<TerminalView, String> {
        // Pedir ao PTY o tamanho que ele ja tem nao muda nada no Unix, onde o
        // kernel so avisa o processo quando o tamanho muda, mas o ConPTY do
        // Windows pode redesenhar a tela a cada pedido. A renovacao da posse
        // repete o tamanho a cada 5 s e trocar de sessao devolve o tamanho
        // local, entao esse redesenho caia no meio da saida de quem desenha a
        // tela, como o Claude Code. O PTY nasce com o tamanho de `info`, e
        // `info` so muda depois de um pedido aceito.
        if (self.info.cols, self.info.rows) != (cols, rows) {
            self.master
                .resize(PtySize {
                    cols,
                    rows,
                    pixel_width: 0,
                    pixel_height: 0,
                })
                .map_err(|_| t("native.error.terminalResize"))?;
            #[cfg(test)]
            {
                self.pty_resizes += 1;
            }
        }
        let previous = self.info.view.as_ref();
        let view = TerminalView {
            id: self.info.id,
            cols,
            rows,
            owner: if key == SubscriberKey::Webview {
                "local"
            } else {
                "remote"
            }
            .into(),
            lease_id: previous.map_or(1, |v| v.lease_id + u64::from(claim)),
            revision: previous.map_or(1, |v| v.revision + 1),
        };
        self.info.cols = cols;
        self.info.rows = rows;
        self.info.view = Some(view.clone());
        self.view_owner = key;
        self.view_deadline = (key != SubscriberKey::Webview).then(|| Instant::now() + VIEW_LEASE);
        Ok(view)
    }

    fn restore_local(&mut self) -> Result<TerminalView, String> {
        let (cols, rows) = self.local_size.unwrap_or((self.info.cols, self.info.rows));
        self.apply_view(SubscriberKey::Webview, cols, rows, true)
    }

    fn lease_matches(&self, key: SubscriberKey, lease: u64) -> bool {
        self.view_owner == key
            && self.info.view.as_ref().is_some_and(|v| v.lease_id == lease)
            && self
                .view_deadline
                .is_none_or(|deadline| deadline > Instant::now())
            && self.subscribed(key)
    }
}

struct Inner {
    next_id: u32,
    sessions: HashMap<u32, Session>,
}

/// Quem recebe o fim de cada sessao. No app e o `emit` do Tauri; nos testes,
/// um coletor, o que dispensa um runtime simulado.
type ExitNotifier = Arc<dyn Fn(TerminalExit) + Send + Sync>;

#[derive(Clone)]
pub struct TerminalManager {
    broto: Option<Arc<broto::BrotoTerminals>>,
    inner: Arc<Mutex<Inner>>,
    notify_exit: ExitNotifier,
    notify_view: ViewNotifier,
    /// Ultimo tempo de CPU por pid, para a proxima amostra virar percentual.
    samples: Arc<Mutex<HashMap<u32, (u64, Instant)>>>,
    metrics_cache: Arc<Mutex<Option<MetricsCache>>>,
    metrics_epoch: Arc<AtomicU64>,
    commands: Arc<Mutex<CommandCache>>,
    /// Trabalho que cada agente deixou rodando, por id de sessao, decisao 086.
    background: Arc<Mutex<HashMap<u32, background::Tracker>>>,
    /// Homes do Codex das sessoes na ultima amostra, para o uso do plano
    /// achar perfis fora de `~/.codex*`.
    codex_homes: Arc<Mutex<Vec<PathBuf>>>,
    procs: Arc<dyn ProcSource>,
    /// Historico e estado em disco. `None` nos testes que nao pedem.
    journal: Option<Arc<JournalStore>>,
    /// O app esta saindo: o fim dos shells nao apaga a conversa do agente
    /// guardada para a retomada.
    closing: Arc<AtomicBool>,
    prefs: PrefsState,
    home: PathBuf,
    broto_host_state_dir: Option<PathBuf>,
    /// Shells com o menu de contas do Codex e do Claude Code. So o app liga:
    /// os testes nascem sem tocar em `~/.cialai`.
    agent_menu: bool,
}

struct MetricsCache {
    at: Instant,
    epoch: u64,
    values: Vec<SessionMetrics>,
}
const METRICS_CACHE_TTL: Duration = Duration::from_millis(250);
/// Ctrl+C mandados a um Codex sem conversa provada na saida do app: o
/// primeiro interrompe um turno ou limpa o rascunho, o segundo arma a saida e
/// o terceiro sai.
const CODEX_EXIT_PRESSES: u32 = 3;
const CODEX_EXIT_STEP: Duration = Duration::from_millis(350);
/// Espera maxima pelo anuncio de todos os Codex, somada a saida do app.
const CODEX_EXIT_WAIT: Duration = Duration::from_secs(2);

impl TerminalManager {
    pub fn broto_event(&self, name: &str, data: &serde_json::Value) {
        if let Some(broto) = &self.broto {
            broto.event(name, data);
        }
    }
    pub fn new(app: AppHandle, prefs: PrefsState) -> Self {
        let broto_host_state_dir = app
            .path()
            .app_local_data_dir()
            .ok()
            .map(|dir| dir.join("tunnel"));
        let broto = broto::BrotoTerminals::new(app.clone());
        let view_app = app.clone();
        let home = app
            .path()
            .home_dir()
            .unwrap_or_else(|_| std::env::temp_dir());
        let journal_dir = app
            .path()
            .app_data_dir()
            .ok()
            .map(|dir| dir.join("terminals"));
        let mut manager = Self::with_environment(
            Arc::new(move |exit| {
                let _ = app.emit(EVENT_PTY_EXIT, exit);
            }),
            Arc::new(move |view| {
                let _ = view_app.emit("pty://view", view);
            }),
            prefs,
            home,
            Arc::new(SystemProcs::default()),
        );
        manager.broto = Some(broto);
        manager.broto_host_state_dir = broto_host_state_dir;
        manager.agent_menu = true;
        match journal_dir {
            Some(dir) => manager.with_journal(dir),
            None => manager,
        }
    }

    #[cfg(test)]
    pub(crate) fn with_notifier(notify_exit: ExitNotifier) -> Self {
        Self::with_notifiers(notify_exit, Arc::new(|_| {}))
    }

    /// Abre o shell isolado dos testes para outras camadas, como a ponte.
    #[cfg(test)]
    pub(crate) fn spawn_test_shell_for(
        &self,
        shell: &pty::TestShell,
        tag: &str,
        key: SubscriberKey,
        channel: Channel,
    ) -> Result<TerminalInfo, String> {
        let prefs = self.prefs.get();
        self.spawn_for_with_spec(
            shell.cwd(),
            80,
            24,
            CursorPosition::default(),
            tag,
            key,
            channel,
            shell.spec(),
            &prefs,
        )
    }

    #[cfg(test)]
    fn with_notifiers(notify_exit: ExitNotifier, notify_view: ViewNotifier) -> Self {
        Self::with_environment(
            notify_exit,
            notify_view,
            PrefsState::new(Preferences::default()),
            std::env::var_os("HOME")
                .map(PathBuf::from)
                .unwrap_or_else(std::env::temp_dir),
            Arc::new(SystemProcs::default()),
        )
    }

    /// Troca a pasta pessoal do gerenciador, para um teste apontar para uma
    /// arvore sintetica em vez do `HOME` de quem roda a suite. Existe onde
    /// existe quem o chama, e quem o chama e um teste de shell POSIX.
    #[cfg(all(test, unix))]
    fn with_home(mut self, home: PathBuf) -> Self {
        self.home = home;
        self
    }

    #[cfg(test)]
    fn with_proc_source(notify_exit: ExitNotifier, procs: Arc<dyn ProcSource>) -> Self {
        Self::with_environment(
            notify_exit,
            Arc::new(|_| {}),
            PrefsState::new(Preferences::default()),
            std::env::var_os("HOME")
                .map(PathBuf::from)
                .unwrap_or_else(std::env::temp_dir),
            procs,
        )
    }

    fn with_environment(
        notify_exit: ExitNotifier,
        notify_view: ViewNotifier,
        prefs: PrefsState,
        home: PathBuf,
        procs: Arc<dyn ProcSource>,
    ) -> Self {
        let manager = Self {
            broto: None,
            inner: Arc::new(Mutex::new(Inner {
                next_id: 0,
                sessions: HashMap::new(),
            })),
            notify_exit,
            notify_view: notify_view.clone(),
            samples: Arc::new(Mutex::new(HashMap::new())),
            metrics_cache: Arc::new(Mutex::new(None)),
            metrics_epoch: Arc::new(AtomicU64::new(0)),
            commands: Arc::new(Mutex::new(CommandCache::default())),
            background: Arc::new(Mutex::new(HashMap::new())),
            codex_homes: Arc::new(Mutex::new(Vec::new())),
            procs,
            journal: None,
            closing: Arc::new(AtomicBool::new(false)),
            prefs,
            home,
            agent_menu: false,
            broto_host_state_dir: None,
        };
        // Weak ownership prevents this watchdog from keeping a manager alive.
        let weak = Arc::downgrade(&manager.inner);
        thread::spawn(move || {
            loop {
                thread::sleep(Duration::from_millis(250));
                let Some(inner) = weak.upgrade() else {
                    break;
                };
                let changes: Vec<_> = lock(&inner)
                    .sessions
                    .values_mut()
                    .filter_map(|session| {
                        let expired = session
                            .view_deadline
                            .is_some_and(|deadline| deadline <= Instant::now());
                        let detached = session.view_owner != SubscriberKey::Webview
                            && !session.subscribed(session.view_owner);
                        if expired || detached {
                            session.restore_local().ok()
                        } else {
                            None
                        }
                    })
                    .collect();
                for view in changes {
                    notify_view(view);
                }
            }
        });
        manager
    }

    /// Liga o historico em disco e a thread que grava o estado de cada sessao
    /// a cada [`SNAPSHOT_INTERVAL`], com o agente e a conversa em uso.
    pub(crate) fn with_journal(mut self, dir: PathBuf) -> Self {
        let store = Arc::new(JournalStore::new(dir));
        self.journal = Some(store.clone());
        let weak = Arc::downgrade(&self.inner);
        let commands = self.commands.clone();
        let home = self.home.clone();
        let source = self.procs.clone();
        let closing = self.closing.clone();
        let _ = thread::Builder::new()
            .name("terminais-estado".into())
            .spawn(move || {
                loop {
                    thread::sleep(SNAPSHOT_INTERVAL);
                    let Some(inner) = weak.upgrade() else {
                        break;
                    };
                    snapshot(&inner, &store, &commands, &home, source.as_ref(), &closing);
                }
            });
        self
    }

    #[allow(clippy::too_many_arguments)]
    pub fn spawn(
        &self,
        cwd: &str,
        cols: u16,
        rows: u16,
        cursor: CursorPosition,
        tag: &str,
        session: Option<&str>,
        restore: bool,
        channel: Channel,
    ) -> Result<TerminalInfo, String> {
        self.spawn_configured(
            cwd,
            cols,
            rows,
            cursor,
            tag,
            session,
            restore,
            SubscriberKey::Webview,
            channel,
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn spawn_for(
        &self,
        cwd: &str,
        cols: u16,
        rows: u16,
        cursor: CursorPosition,
        tag: &str,
        session: Option<&str>,
        restore: bool,
        key: SubscriberKey,
        channel: Channel,
    ) -> Result<TerminalInfo, String> {
        self.spawn_configured(cwd, cols, rows, cursor, tag, session, restore, key, channel)
    }

    #[allow(clippy::too_many_arguments)]
    fn spawn_configured(
        &self,
        cwd: &str,
        cols: u16,
        rows: u16,
        cursor: CursorPosition,
        tag: &str,
        session: Option<&str>,
        restore: bool,
        key: SubscriberKey,
        channel: Channel,
    ) -> Result<TerminalInfo, String> {
        let prefs = self.prefs.get();
        let shell = platform::default_shell(&prefs);
        self.spawn_owned_with_spec(
            cwd, cols, rows, cursor, tag, session, restore, key, channel, &shell, &prefs,
        )
    }

    /// Terminal sem sessao dona, como antes das abas, que retoma o que a tag
    /// guardou, como a reabertura. So os testes abrem assim; os comandos
    /// passam pela sessao e pela marca pedidas.
    #[cfg(test)]
    #[allow(clippy::too_many_arguments)]
    fn spawn_for_with_spec(
        &self,
        cwd: &str,
        cols: u16,
        rows: u16,
        cursor: CursorPosition,
        tag: &str,
        key: SubscriberKey,
        channel: Channel,
        shell: &ShellSpec,
        prefs: &Preferences,
    ) -> Result<TerminalInfo, String> {
        self.spawn_owned_with_spec(
            cwd, cols, rows, cursor, tag, None, true, key, channel, shell, prefs,
        )
    }

    #[allow(clippy::too_many_arguments)]
    fn spawn_owned_with_spec(
        &self,
        cwd: &str,
        cols: u16,
        rows: u16,
        cursor: CursorPosition,
        tag: &str,
        session: Option<&str>,
        restore: bool,
        key: SubscriberKey,
        channel: Channel,
        shell: &ShellSpec,
        prefs: &Preferences,
    ) -> Result<TerminalInfo, String> {
        // A sessao dona chega de cliente nao confiavel, o celular inclusive,
        // e e conferida antes de qualquer processo nascer.
        if !valid_session(session) {
            return Err(tf("native.error.argumentInvalid", &[("name", &"session")]));
        }
        // Pasta sempre explicita: no AppImage a pasta herdada e `$APPDIR/usr`.
        let Some(dir) = platform::child_env::pty_cwd(
            cwd,
            &self.home,
            platform::child_env::original_dir().as_deref(),
        ) else {
            return Err(tf("native.error.folderNotFoundPath", &[("path", &cwd)]));
        };
        // A sessao publica a pasta na forma portatil, como o resto da
        // interface espera; o proprio PTY continua abrindo em `dir`.
        let cwd = platform::to_portable(&dir);
        let cols = cols.max(2);
        let rows = rows.max(1);

        // Menu de contas ao digitar `codex` ou `claude`: o shell nasce com os
        // arquivos de inicializacao do Cialai, que carregam os do usuario antes.
        let menu = self
            .agent_menu
            .then(|| agent_menu::for_session(shell, prefs.terminal.args.is_empty(), &self.home))
            .flatten();
        let mut command = CommandBuilder::new(&shell.path);
        for arg in menu.as_ref().map_or(&shell.args, |menu| &menu.args) {
            command.arg(arg);
        }
        command.cwd(&dir);
        command.env("TERM", "xterm-256color");
        command.env("COLORTERM", "truecolor");
        command.env("TERM_PROGRAM", "Cialai");
        command.env("TERM_PROGRAM_VERSION", env!("CARGO_PKG_VERSION"));
        if let Some(dir) = &self.broto_host_state_dir {
            command.env("CIALAI_BROTO_HOST_STATE_DIR", dir);
        }
        command.env("PATH", platform::path_env(prefs, &self.home));
        // O app pode ter sido aberto de dentro de um agente, e ai o ambiente
        // traz marcadores de sessao filha que fariam um Claude Code novo
        // desligar o historico. Os shells nascem sem isso.
        for (name, _) in std::env::vars_os()
            .filter_map(|(name, value)| name.into_string().ok().map(|name| (name, value)))
        {
            if is_inherited_agent_marker(&name) {
                command.env_remove(&name);
            }
        }
        // Conta escolhida na interface. Vem depois da limpeza de marcadores, e
        // o cliente nunca manda variavel nem caminho: o servidor resolve a
        // pasta a partir da propria preferencia e da pasta pessoal. Um perfil
        // padrao ativo remove as variaveis; um nomeado as define. Se o arquivo
        // de inicializacao do shell exportar a variavel, ele vence, e o card
        // mostra a verdade lida do processo.
        for (agent, id) in [
            (
                agent_profiles::Agent::Claude,
                prefs.agents.active_profile.get("claude"),
            ),
            (
                agent_profiles::Agent::Codex,
                prefs.agents.active_profile.get("codex"),
            ),
        ] {
            let Some(id) = id else { continue };
            for (name, value) in agent_profiles::env_for(&self.home, agent, id) {
                match value {
                    Some(value) => command.env(name, value),
                    None => command.env_remove(name),
                }
            }
        }
        if needs_lang() {
            if let Some(lang) = platform::default_lang(prefs) {
                // Apps abertos pela interface grafica podem chegar sem LANG.
                command.env("LANG", lang);
            }
        }
        platform::child_env::sanitize(&mut command);
        for (name, value) in menu.iter().flat_map(|menu| menu.env.iter()) {
            command.env(name, value);
        }

        let spawned = pty::spawn_shell(
            command,
            PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            },
        )?;
        let pair = spawned.pair;
        let mut child = spawned.child;
        let tree = spawned.tree;
        // Sem soltar o slave aqui a leitora nunca ve EOF quando o shell sai.
        drop(pair.slave);

        let mut reader = pair
            .master
            .try_clone_reader()
            .map_err(|error| error.to_string())?;
        let mut writer = pair
            .master
            .take_writer()
            .map_err(|error| error.to_string())?;
        let killer = child.clone_killer();
        let pid = child.process_id();

        let id = {
            let mut guard = self.lock();
            guard.next_id += 1;
            guard.next_id
        };
        let info = TerminalInfo {
            device_id: None,
            broto_name: None,
            id,
            tag: tag.to_string(),
            session: session.map(str::to_string),
            cwd: cwd.clone(),
            shell: shell.path.clone(),
            shell_flavor: shell.flavor,
            pid,
            alive: true,
            exit_code: None,
            cols,
            rows,
            view: Some(TerminalView {
                id,
                cols,
                rows,
                owner: "local".into(),
                lease_id: 1,
                revision: 1,
            }),
            presentation: None,
        };
        let link = Arc::new(match key {
            SubscriberKey::Webview => OutputLink::new(channel),
            _ => OutputLink::with_subscriber(key, channel),
        });
        let journal = self.journal.as_ref().and_then(|store| store.writer(tag));

        let (tx, rx) = mpsc::sync_channel::<Message>(QUEUE_DEPTH);
        let tx_exit = tx.clone();
        let (drained_tx, drained_rx) = mpsc::channel();
        let (write_tx, write_rx) = mpsc::sync_channel::<Vec<u8>>(QUEUE_DEPTH);
        let mut startup = pty::StartupCursorQuery::for_platform(cursor);
        let mut answer = startup.active().then(|| write_tx.clone());
        thread::spawn(move || {
            let mut buffer = [0u8; READ_BUFFER];
            loop {
                match reader.read(&mut buffer) {
                    Ok(0) | Err(_) => break,
                    Ok(read) => {
                        let (output, reply) = startup.filter(&buffer[..read]);
                        if let (Some(reply), Some(writer)) = (reply, answer.as_ref()) {
                            let _ = writer.try_send(reply);
                        }
                        if !startup.active() {
                            answer = None;
                        }
                        if !output.is_empty() && tx.send(Message::Data(output)).is_err() {
                            break;
                        }
                    }
                }
            }
            let held = startup.finish();
            if !held.is_empty() {
                let _ = tx.send(Message::Data(held));
            }
            let _ = drained_tx.send(());
        });
        let exit_cause = Arc::new(AtomicU8::new(EXIT_RUNNING));
        let waited = exit_cause.clone();
        thread::spawn(move || {
            let status = child.wait().ok();
            // Sem pedido antes disto, o processo saiu sozinho ou por sinal de
            // fora do Cialai. Um pedido ja feito continua valendo.
            let _ = waited.compare_exchange(
                EXIT_RUNNING,
                EXIT_ON_ITS_OWN,
                Ordering::SeqCst,
                Ordering::SeqCst,
            );
            send_exit_after_drain(tx_exit, status, drained_rx);
        });

        thread::spawn(move || {
            for bytes in write_rx {
                if writer.write_all(&bytes).is_err() {
                    break;
                }
                let _ = writer.flush();
            }
        });

        let manager = self.clone();
        let pump_link = link.clone();
        // So a reabertura de uma aba que o app perdeu, ou que a pessoa fechou,
        // herda a conversa guardada. Sem `restore`, como ao reiniciar ou trocar
        // de pasta, o shell nasce limpo e a conversa velha sai do disco aqui.
        let resume_record = self
            .journal
            .as_ref()
            .filter(|_| restore)
            .and_then(|store| store.saved_agent(tag));
        self.lock().sessions.insert(
            id,
            Session {
                info: info.clone(),
                master: pair.master,
                writer: write_tx,
                killer,
                tree,
                link,
                spawned_at: Instant::now(),
                view_owner: SubscriberKey::Webview,
                view_deadline: None,
                local_size: (key == SubscriberKey::Webview).then_some((cols, rows)),
                #[cfg(test)]
                pty_resizes: 0,
                resume_record: resume_record.clone(),
                observed_agent: None,
                resume_attempts: 0,
                resume_output: String::new(),
                resume_at: None,
                user_input: false,
                exit_cause,
            },
        );
        if let Some(store) = &self.journal {
            store.write_meta(
                &SavedMeta::sample(tag, &cwd, cols, rows, resume_record),
                || true,
            );
        }
        // Publish the session before the pump can observe a fast child exit.
        self.metrics_epoch.fetch_add(1, Ordering::Relaxed);
        thread::spawn(move || manager.pump(id, rx, pump_link, journal));
        Ok(info)
    }

    pub fn write_as(&self, id: u32, bytes: &[u8], actor: &str) -> Result<(), String> {
        if id >= broto::FIRST_ID {
            return self
                .broto
                .as_ref()
                .ok_or_else(closed_error)?
                .write_as(id, bytes, actor);
        }
        self.write(id, bytes)
    }
    pub fn kill_as(&self, id: u32, actor: &str) -> Result<(), String> {
        if id >= broto::FIRST_ID {
            return self
                .broto
                .as_ref()
                .ok_or_else(closed_error)?
                .kill_as(id, actor);
        }
        self.kill(id)
    }
    pub fn write(&self, id: u32, bytes: &[u8]) -> Result<(), String> {
        if id >= broto::FIRST_ID {
            return self
                .broto
                .as_ref()
                .ok_or_else(closed_error)?
                .write(id, bytes);
        }
        self.metrics_epoch.fetch_add(1, Ordering::Relaxed);
        let writer = {
            let mut guard = self.lock();
            let session = guard.sessions.get_mut(&id).ok_or_else(closed_error)?;
            // A resposta do xterm a uma consulta do shell nao e digitacao e
            // nao cancela a retomada do agente.
            if !super::replies::is_terminal_reply(bytes) {
                session.user_input = true;
            }
            session.writer.clone()
        };
        writer
            .try_send(bytes.to_vec())
            .map_err(|error| match error {
                mpsc::TrySendError::Full(_) => t("native.error.terminalBusy"),
                mpsc::TrySendError::Disconnected(_) => t("native.error.sessionEnded"),
            })
    }

    /// Checks the saved association and the owned PTY again after potentially
    /// slow compatibility probes. No client-provided command is executed.
    pub fn resume_agent(
        &self,
        id: u32,
        tag: &str,
        session_id: &str,
        retry: bool,
    ) -> Result<serde_json::Value, String> {
        let record = {
            let guard = self.lock();
            let session = guard.sessions.get(&id).ok_or_else(closed_error)?;
            if session.info.tag != tag || self.closing.load(Ordering::SeqCst) {
                return Err("A sessão mudou durante a recuperação.".into());
            }
            if session.resume_record.is_none() && session.resume_attempts > 0 {
                return Ok(serde_json::json!({"status":"already_started"}));
            }
            let record = session
                .resume_record
                .clone()
                .ok_or_else(|| "Não há conversa pendente para retomar.".to_string())?;
            if record.session_id != session_id {
                return Err("A conversa salva não corresponde à solicitação.".into());
            }
            if session.resume_attempts > 0
                && (!retry || !transient_resume_failure(&session.resume_output))
            {
                return Ok(serde_json::json!({"status":"already_started"}));
            }
            if session.resume_attempts >= 3 {
                return Err("O agente não recuperou a conexão após três tentativas. O histórico e o identificador foram preservados; tente manualmente quando o serviço estiver disponível.".into());
            }
            if session.user_input {
                return Err("O terminal recebeu entrada; a retomada automática foi cancelada para preservar sua digitação.".into());
            }
            record
        };
        let (cwd, flavor) = {
            let guard = self.lock();
            let session = guard.sessions.get(&id).ok_or_else(closed_error)?;
            (session.info.cwd.clone(), session.info.shell_flavor)
        };
        let app_path = platform::path_env(&self.prefs.get(), &self.home);
        let checked =
            resume::compatibility::validate(&record, &cwd, flavor, &self.home, &app_path)?;
        let search_path = resume::compatibility::executable_search_path(&record, &app_path);
        self.procs.refresh();
        let mut guard = self.lock();
        let session = guard.sessions.get_mut(&id).ok_or_else(closed_error)?;
        if session.info.tag != tag
            || session.resume_record.as_ref() != Some(&record)
            || session.user_input
            || self.closing.load(Ordering::SeqCst)
        {
            return Err("A sessão mudou durante a verificação. Nenhum comando foi enviado.".into());
        }
        if session.resume_attempts > 0
            && (!retry || !transient_resume_failure(&session.resume_output))
        {
            return Ok(serde_json::json!({"status":"already_started"}));
        }
        let foreground = pty::foreground_pid(
            session.master.as_ref(),
            session.info.pid,
            self.procs.as_ref(),
        );
        let shell_owned = session.info.pid.is_some_and(|pid| {
            resume_shell_identity(self.procs.as_ref(), pid, &session.info.shell)
        });
        let shell_ready = shell_owned
            && shell_holds_foreground(foreground, session.info.pid)
            && session
                .link
                .last_output()
                .is_some_and(|at| at.elapsed() >= Duration::from_millis(350));
        if !shell_ready {
            // A known failed launch can still own the foreground while it
            // disconnects. Wait without writing into it; an unrelated job
            // must continue to fail the readiness gate.
            if session.resume_attempts > 0
                && shell_owned
                && (shell_holds_foreground(foreground, session.info.pid)
                    || foreground.is_some_and(|pid| {
                        resume_foreground_matches(
                            self.procs.as_ref(),
                            pid,
                            session.info.pid,
                            &record,
                            &cwd,
                            &search_path,
                        )
                    }))
            {
                return Ok(
                    serde_json::json!({"status":"waiting", "retryAfterMs":1000, "compatibility":checked}),
                );
            }
            return Err("O shell ainda não está pronto ou outro programa ocupa o terminal. O histórico foi preservado; saia do programa antes de tentar novamente.".into());
        }
        if checked.daemon_status == "draining" {
            return Ok(
                serde_json::json!({"status":"waiting", "retryAfterMs":1000, "compatibility":checked}),
            );
        }
        if session.resume_attempts >= 3 {
            return Err("Limite de tentativas de retomada atingido.".into());
        }
        session
            .writer
            .try_send(format!("{}\r", checked.command).into_bytes())
            .map_err(|_| {
                "O terminal não aceitou o comando de retomada. Tente novamente.".to_string()
            })?;
        session.resume_attempts += 1;
        session.resume_at = Some(Instant::now());
        session.resume_output.clear();
        Ok(
            serde_json::json!({"status":"sent", "compatibility":checked, "attempt":session.resume_attempts}),
        )
    }

    /// Abre um agente numa conta escolhida, no terminal que ja esta aberto.
    ///
    /// Um terminal vivo nao muda de ambiente, entao a troca acontece digitando
    /// a linha com as variaveis na frente. So escreve com o shell no prompt e
    /// sem processo em primeiro plano: no meio de um agente rodando, a linha
    /// viraria texto na conversa dele.
    ///
    /// Com `login`, a linha faz o login da conta em vez de abrir o agente. Um
    /// perfil recem-criado ainda pode nao ter marcador nenhum, e por isso o
    /// login so exige que a pasta exista.
    pub fn launch_agent(
        &self,
        id: u32,
        agent: &str,
        profile_id: &str,
        login: bool,
    ) -> Result<(), String> {
        let kind =
            agent_profiles::Agent::parse(agent).ok_or_else(|| t("native.error.agentUnknown"))?;
        let slug = agent_profiles::slug_of(kind, profile_id)
            .ok_or_else(|| t("native.error.profileUnknown"))?;
        let dir = agent_profiles::dir_of(&self.home, kind, profile_id)
            .filter(|dir| {
                if login {
                    dir.is_dir()
                } else {
                    agent_profiles::is_profile_dir(dir, kind)
                }
            })
            .ok_or_else(|| t("native.error.profileUnknown"))?;
        let (flavor, busy) = {
            let guard = self.lock();
            let session = guard.sessions.get(&id).ok_or_else(closed_error)?;
            let foreground = pty::foreground_pid(
                session.master.as_ref(),
                session.info.pid,
                self.procs.as_ref(),
            );
            let busy = foreground.is_some_and(|pgid| Some(pgid) != session.info.pid);
            (session.info.shell_flavor, busy)
        };
        if busy {
            return Err(t("native.error.shellBusy"));
        }
        // O perfil padrao abre o agente sem variavel nenhuma, para ele cair no
        // proprio padrao; um nomeado leva caminho e nome, citados.
        let portable = crate::platform::to_portable(&dir);
        if login {
            let line = agent_profiles::login_line(
                kind,
                slug.map(|name| (portable.as_str(), name)),
                flavor,
            );
            return self.write(id, format!("{line}\r").as_bytes());
        }
        let line = match slug {
            None => resume::launch_command(
                if kind == agent_profiles::Agent::Claude {
                    resume::CLAUDE
                } else {
                    resume::CODEX
                },
                None,
                None,
                flavor,
            ),
            Some(name) => resume::launch_command(
                if kind == agent_profiles::Agent::Claude {
                    resume::CLAUDE
                } else {
                    resume::CODEX
                },
                Some(&portable),
                Some(name),
                flavor,
            ),
        }
        .ok_or_else(|| t("native.error.profileUnknown"))?;
        self.write(id, format!("{line}\r").as_bytes())
    }

    pub fn resize(&self, id: u32, cols: u16, rows: u16) -> Result<(), String> {
        if id >= broto::FIRST_ID {
            self.broto.as_ref().ok_or_else(closed_error)?.view(
                id,
                SubscriberKey::Webview,
                cols,
                rows,
                false,
                None,
            )?;
            return Ok(());
        }
        let mut guard = self.lock();
        let session = guard.sessions.get_mut(&id).ok_or_else(closed_error)?;
        let cols = cols.clamp(2, 500);
        let rows = rows.clamp(1, 300);
        session.local_size = Some((cols, rows));
        if session.view_owner != SubscriberKey::Webview {
            return Ok(());
        }
        if (session.info.cols, session.info.rows) == (cols, rows) {
            return Ok(());
        }
        let view = session.apply_view(SubscriberKey::Webview, cols, rows, false)?;
        drop(guard);
        (self.notify_view)(view);
        Ok(())
    }

    pub fn view_claim(
        &self,
        id: u32,
        key: SubscriberKey,
        cols: u16,
        rows: u16,
    ) -> Result<TerminalView, String> {
        if id >= broto::FIRST_ID {
            return self
                .broto
                .as_ref()
                .ok_or_else(closed_error)?
                .view(id, key, cols, rows, true, None);
        }
        validate_view_size(cols, rows)?;
        let mut guard = self.lock();
        let session = guard.sessions.get_mut(&id).ok_or_else(closed_error)?;
        if !session.subscribed(key) {
            return Err(t("native.error.subscribeBeforeControl"));
        }
        let view = session.apply_view(key, cols, rows, true)?;
        if key == SubscriberKey::Webview {
            session.local_size = Some((cols, rows));
        }
        drop(guard);
        (self.notify_view)(view.clone());
        Ok(view)
    }

    pub fn view_renew(
        &self,
        id: u32,
        key: SubscriberKey,
        lease: u64,
        cols: u16,
        rows: u16,
    ) -> Result<TerminalView, String> {
        if id >= broto::FIRST_ID {
            return self.broto.as_ref().ok_or_else(closed_error)?.view(
                id,
                key,
                cols,
                rows,
                false,
                Some(lease),
            );
        }
        validate_view_size(cols, rows)?;
        let mut guard = self.lock();
        let session = guard.sessions.get_mut(&id).ok_or_else(closed_error)?;
        if !session.lease_matches(key, lease) {
            return Err(t("native.error.controlExpired"));
        }
        let view = session.apply_view(key, cols, rows, false)?;
        if key == SubscriberKey::Webview {
            session.local_size = Some((cols, rows));
        }
        drop(guard);
        (self.notify_view)(view.clone());
        Ok(view)
    }

    pub fn view_release(
        &self,
        id: u32,
        key: SubscriberKey,
        lease: u64,
    ) -> Result<TerminalView, String> {
        if id >= broto::FIRST_ID {
            return self
                .broto
                .as_ref()
                .ok_or_else(closed_error)?
                .release(id, key, lease);
        }
        let mut guard = self.lock();
        let session = guard.sessions.get_mut(&id).ok_or_else(closed_error)?;
        if !session.lease_matches(key, lease) {
            return Err(t("native.error.controlExpired"));
        }
        let view = session.restore_local()?;
        drop(guard);
        (self.notify_view)(view.clone());
        Ok(view)
    }

    /// Grava a apresentacao e devolve a revisao atribuida. Os campos sao
    /// conferidos aqui para qualquer cliente, o celular pela ponte inclusive,
    /// e para terminal local e do Broto. Valor invalido e recusado inteiro,
    /// sem gravar e sem consumir revisao.
    pub fn presentation(&self, id: u32, presentation: TerminalPresentation) -> Result<u64, String> {
        if !presentation_fields_valid(&presentation) {
            return Err(t("native.error.presentationInvalid"));
        }
        if id >= broto::FIRST_ID {
            return self
                .broto
                .as_ref()
                .ok_or_else(closed_error)?
                .presentation(id, presentation);
        }
        if !valid_session(presentation.session.as_deref()) {
            return Err(t("native.error.presentationInvalid"));
        }
        let mut guard = self.lock();
        let entry = guard.sessions.get_mut(&id).ok_or_else(closed_error)?;
        // A sessao dona nao muda depois de definida: ausente na entrada fica a
        // conhecida, e outra e recusada.
        let owner = match (
            entry.info.session.as_deref(),
            presentation.session.as_deref(),
        ) {
            (Some(known), Some(asked)) if known != asked => {
                return Err(t("native.error.presentationInvalid"));
            }
            (known, asked) => asked.or(known).map(str::to_string),
        };
        let revision = entry
            .info
            .presentation
            .as_ref()
            .map(|current| current.revision)
            .unwrap_or(0)
            .saturating_add(1);
        entry.info.session = owner.clone();
        entry.info.presentation = Some(TerminalPresentation {
            session: owner,
            revision,
            ..presentation
        });
        Ok(revision)
    }

    pub fn subscribed_cwd(&self, id: u32, key: SubscriberKey) -> Result<String, String> {
        let guard = self.lock();
        let session = guard.sessions.get(&id).ok_or_else(closed_error)?;
        if !session.subscribed(key) {
            return Err(t("native.error.subscribeBeforeFiles"));
        }
        Ok(session.info.cwd.clone())
    }

    pub fn ack(&self, id: u32, bytes: usize) -> Result<(), String> {
        if id >= broto::FIRST_ID {
            self.output(id)?.0.ack(bytes);
            return Ok(());
        }
        let link = {
            let guard = self.lock();
            guard
                .sessions
                .get(&id)
                .ok_or_else(closed_error)?
                .link
                .clone()
        };
        link.ack(bytes);
        Ok(())
    }

    /// Reencaminha a saida para um canal novo, depois de uma recarga do
    /// webview em desenvolvimento.
    pub fn attach(&self, id: u32, channel: Channel) -> Result<TerminalInfo, String> {
        let (link, info) = self.output(id)?;
        if !link.reset(channel) {
            return Err(closed_error());
        }
        Ok(info)
    }

    fn output(&self, id: u32) -> Result<(Arc<OutputLink>, TerminalInfo), String> {
        if id >= broto::FIRST_ID {
            return self.broto.as_ref().ok_or_else(closed_error)?.output(id);
        }
        let guard = self.lock();
        let session = guard.sessions.get(&id).ok_or_else(closed_error)?;
        Ok((session.link.clone(), session.info.clone()))
    }

    pub fn ack_for(&self, id: u32, key: SubscriberKey, bytes: usize) -> Result<(), String> {
        self.output(id)?.0.ack_for(key, bytes);
        Ok(())
    }

    pub fn attach_for(
        &self,
        id: u32,
        key: SubscriberKey,
        channel: Channel,
    ) -> Result<TerminalInfo, String> {
        self.resume_for(id, key, channel, None)
    }

    /// Como `attach_for`, com o replay comecando em `have` quando o cliente
    /// diz ate onde ja recebeu a saida.
    pub fn resume_for(
        &self,
        id: u32,
        key: SubscriberKey,
        channel: Channel,
        have: Option<u64>,
    ) -> Result<TerminalInfo, String> {
        let (link, info) = self.output(id)?;
        if !link.attach_from(key, channel, have) {
            return Err(closed_error());
        }
        Ok(info)
    }

    pub fn detach(&self, id: u32, key: SubscriberKey) -> Result<(), String> {
        self.output(id)?.0.detach(key);
        self.release_disconnected(key);
        Ok(())
    }

    /// Query a live subscription without nesting the manager and output
    /// locks. Bridge channel accounting also uses this after lag eviction.
    pub fn has_subscriber(&self, id: u32, key: SubscriberKey) -> bool {
        let Ok((link, _)) = self.output(id) else {
            return false;
        };
        let state = lock(&link.state);
        !link.closed.load(Ordering::SeqCst) && state.subscribers.contains_key(&key)
    }

    pub fn detach_all(&self, key: SubscriberKey) {
        if let Some(broto) = &self.broto {
            broto.detach_all(key);
        }
        let links: Vec<_> = self
            .lock()
            .sessions
            .values()
            .map(|session| session.link.clone())
            .collect();
        for link in links {
            link.detach(key);
        }
        self.release_disconnected(key);
    }

    fn release_disconnected(&self, key: SubscriberKey) {
        let changes: Vec<_> = self
            .lock()
            .sessions
            .values_mut()
            .filter_map(|session| {
                if session.view_owner == key && !session.subscribed(key) {
                    session.restore_local().ok()
                } else {
                    None
                }
            })
            .collect();
        for view in changes {
            (self.notify_view)(view);
        }
    }

    /// SIGHUP no shell, que repassa aos jobs. Se em 400 ms a sessao ainda
    /// existe, SIGKILL. O fim chega ao webview pela thread de lote, marcado
    /// como pedido, venha o `pty_kill` de qual cliente vier.
    pub fn kill(&self, id: u32) -> Result<(), String> {
        if id >= broto::FIRST_ID {
            return self.broto.as_ref().ok_or_else(closed_error)?.kill(id);
        }
        let (mut killer, pid, tree) = {
            let guard = self.lock();
            let session = guard.sessions.get(&id).ok_or_else(closed_error)?;
            session.link.drain();
            // O processo pode ja ter saido sozinho; ai a morte nao foi pedida.
            session.request_exit();
            (
                session.killer.clone_killer(),
                session.info.pid,
                session.tree.clone(),
            )
        };
        pty::graceful_kill(killer.as_mut());
        let manager = self.clone();
        thread::spawn(move || {
            thread::sleep(KILL_GRACE);
            if manager.lock().sessions.contains_key(&id) {
                pty::force_kill_tree(pid, tree.as_ref());
            }
        });
        Ok(())
    }

    /// Encerra todas as sessoes ao sair do app. Bloqueia por no maximo a
    /// graca de encerramento, para nao segurar a saida.
    pub fn kill_all_blocking(&self) {
        // A ultima amostra pode ter ate cinco segundos: um `/clear` ou um
        // agente aberto agora ainda nao estariam no disco.
        if let Some(store) = &self.journal {
            snapshot(
                &self.inner,
                store,
                &self.commands,
                &self.home,
                self.procs.as_ref(),
                &self.closing,
            );
        }
        self.closing.store(true, Ordering::SeqCst);
        self.capture_codex_conversations();
        self.metrics_epoch.fetch_add(1, Ordering::Relaxed);
        let targets: Vec<KillTarget> = {
            let guard = self.lock();
            guard
                .sessions
                .values()
                .map(|session| {
                    session.link.drain();
                    session.request_exit();
                    (
                        session.info.id,
                        session.killer.clone_killer(),
                        session.info.pid,
                        session.tree.clone(),
                    )
                })
                .collect()
        };
        if targets.is_empty() {
            return;
        }
        for (_, mut killer, _, _) in targets
            .iter()
            .map(|(id, killer, pid, tree)| (*id, killer.clone_killer(), *pid, tree.clone()))
        {
            pty::graceful_kill(killer.as_mut());
        }
        thread::sleep(KILL_GRACE);
        let mut guard = self.lock();
        for (id, _, pid, tree) in targets {
            if guard.sessions.remove(&id).is_some() {
                pty::force_kill_tree(pid, tree.as_ref());
            }
        }
        self.metrics_epoch.fetch_add(1, Ordering::Relaxed);
    }

    /// O Codex servido pelo daemon compartilhado nao prova, enquanto roda,
    /// qual conversa e de qual terminal (decisao 055). Ao sair, ele mesmo
    /// imprime `codex resume <id>` no terminal em que estava. Na saida do app,
    /// cada sessao com um Codex sem conversa provada recebe Ctrl+C ate ele
    /// sair e anunciar o id, que vira a conversa guardada da sessao (decisao
    /// 079). Sem anuncio, nada e gravado; nada e deduzido de pasta ou data.
    fn capture_codex_conversations(&self) {
        let Some(store) = self.journal.as_ref() else {
            return;
        };
        struct Pending {
            tag: String,
            cwd: String,
            cols: u16,
            rows: u16,
            link: Arc<OutputLink>,
            writer: SyncSender<Vec<u8>>,
            from: u64,
            command: procs::CommandLine,
            agent_cwd: Option<String>,
        }
        self.procs.refresh();
        let source = self.procs.as_ref();
        let mut pending: Vec<Pending> = {
            let guard = self.lock();
            guard
                .sessions
                .values()
                .filter(|session| {
                    journal::valid_tag(&session.info.tag) && session.observed_agent.is_none()
                })
                .filter_map(|session| {
                    let (pid, command) = nearest_codex_tui(source, session.info.pid?)?;
                    let (cols, rows) = session
                        .local_size
                        .unwrap_or((session.info.cols, session.info.rows));
                    Some(Pending {
                        tag: session.info.tag.clone(),
                        cwd: session.info.cwd.clone(),
                        cols,
                        rows,
                        link: session.link.clone(),
                        writer: session.writer.clone(),
                        from: session.link.sequence(),
                        agent_cwd: source.cwd(pid),
                        command,
                    })
                })
                .collect()
        };
        if pending.is_empty() {
            return;
        }
        let started = Instant::now();
        let mut presses = 0;
        let mut next_press = started;
        while !pending.is_empty() && started.elapsed() < CODEX_EXIT_WAIT {
            if presses < CODEX_EXIT_PRESSES && Instant::now() >= next_press {
                // Interrompe o turno, arma a saida e sai: o Codex pede o
                // segundo Ctrl+C e o primeiro so limpa um rascunho.
                for item in &pending {
                    let _ = item.writer.try_send(vec![0x03]);
                }
                presses += 1;
                next_press = Instant::now() + CODEX_EXIT_STEP;
            }
            thread::sleep(Duration::from_millis(50));
            pending.retain(|item| {
                // A janela pode ter parado de confirmar a saida; a thread de
                // lote precisa seguir lendo o PTY.
                item.link.drain();
                let Some(session_id) =
                    resume::announced_codex_id(&item.link.output_since(item.from))
                else {
                    return true;
                };
                if let Some(record) = resume::announced_codex_session(
                    &item.command,
                    item.agent_cwd.clone(),
                    &session_id,
                    &self.home,
                ) {
                    store.write_meta(
                        &SavedMeta::sample(
                            &item.tag,
                            &item.cwd,
                            item.cols,
                            item.rows,
                            Some(record),
                        ),
                        || true,
                    );
                }
                false
            });
        }
    }

    pub fn list(&self) -> Vec<TerminalInfo> {
        let remote = self
            .broto
            .as_ref()
            .map(|broto| broto.list())
            .unwrap_or_default();
        let guard = self.lock();
        let mut sessions: Vec<TerminalInfo> = guard
            .sessions
            .values()
            .map(|session| session.info.clone())
            .collect();
        sessions.extend(remote);
        sessions.sort_by_key(|info| info.id);
        sessions
    }

    /// Sessoes com PTY vivo, para a saida do app pedir confirmacao.
    pub fn live_count(&self) -> usize {
        self.lock().sessions.len()
    }

    /// Estado guardado de uma sessao, com o comando de retomada do agente.
    pub fn saved(&self, tag: &str) -> Option<SavedTerminal> {
        let flavor = platform::default_shell(&self.prefs.get()).flavor;
        self.journal.as_ref()?.saved(tag, flavor)
    }

    /// Historico gravado da sessao, vazio quando nao ha.
    pub fn saved_history(&self, tag: &str) -> Vec<u8> {
        self.journal
            .as_ref()
            .map(|store| store.history(tag))
            .unwrap_or_default()
    }

    /// A sessao foi encerrada de proposito: historico e estado saem do disco.
    pub fn forget(&self, tag: &str) {
        if let Some(store) = &self.journal {
            store.forget(tag);
        }
    }

    /// Apaga o que ficou de sessoes fora de `keep` e sem PTY vivo.
    pub fn prune(&self, keep: &[String]) {
        let Some(store) = &self.journal else { return };
        let mut tags: HashSet<String> = keep.iter().cloned().collect();
        tags.extend(
            self.lock()
                .sessions
                .values()
                .map(|session| session.info.tag.clone()),
        );
        store.prune(&tags);
    }

    /// Amostra CPU, memoria, primeiro plano e diretorio de cada sessao viva.
    /// As chamadas ao kernel ficam fora do lock das sessoes.
    pub fn metrics(&self) -> Vec<SessionMetrics> {
        // One bounded sample shared by desktop and mobile callers. Serialize
        // cache misses so concurrent windows never rescan the same processes.
        let mut cache = lock(&self.metrics_cache);
        let epoch = self.metrics_epoch.load(Ordering::Relaxed);
        if let Some(cached) = cache
            .as_ref()
            .filter(|entry| entry.epoch == epoch && entry.at.elapsed() < METRICS_CACHE_TTL)
        {
            return cached.values.clone();
        }
        let values = self.sample_metrics();
        *cache = Some(MetricsCache {
            at: Instant::now(),
            epoch,
            values: values.clone(),
        });
        values
    }

    fn sample_metrics(&self) -> Vec<SessionMetrics> {
        if self.lock().sessions.is_empty() {
            lock(&self.samples).clear();
            lock(&self.commands).retain(&[]);
            lock(&self.background).clear();
            background::forget_verdicts();
            lock(&self.codex_homes).clear();
            return Vec::new();
        }
        let source = self.procs.as_ref();
        source.refresh();
        let targets: Vec<MetricsTarget> = {
            let guard = self.lock();
            guard
                .sessions
                .values()
                .map(|session| MetricsTarget {
                    id: session.info.id,
                    tag: session.info.tag.clone(),
                    pid: session.info.pid,
                    foreground_pgid: pty::foreground_pid(
                        session.master.as_ref(),
                        session.info.pid,
                        self.procs.as_ref(),
                    ),
                    last_output: session.link.last_output(),
                    link: session.link.clone(),
                })
                .collect()
        };
        let now = Instant::now();
        let home = self.home.clone();
        let mut samples = lock(&self.samples);
        let mut commands = lock(&self.commands);
        let mut trackers = lock(&self.background);
        trackers.retain(|id, _| targets.iter().any(|target| target.id == *id));
        let mut verdicts = HashMap::new();
        // CPU de cada processo nesta amostra: a arvore da sessao e o trabalho
        // em segundo plano leem o mesmo numero, sem medir duas vezes.
        let mut shares: HashMap<u32, f64> = HashMap::new();
        let mut alive = Vec::new();
        let mut result = Vec::new();
        let mut codex_homes = Vec::new();
        for MetricsTarget {
            id,
            tag,
            pid,
            foreground_pgid,
            last_output,
            link,
        } in targets
        {
            let output_age_ms = last_output.map(|at| {
                now.saturating_duration_since(at)
                    .as_millis()
                    .min(u128::from(u64::MAX)) as u64
            });
            let Some(pid) = pid else {
                result.push(SessionMetrics {
                    id,
                    tag,
                    pid: None,
                    available: false,
                    cpu_percent: None,
                    memory_bytes: None,
                    processes: 0,
                    foreground: None,
                    agent: None,
                    agent_profile: None,
                    agent_config_dir: None,
                    agent_profile_name: None,
                    shell_cwd: None,
                    agent_turn: None,
                    agent_session_id: None,
                    output_age_ms,
                    cpu_cores: cpu_cores(),
                });
                continue;
            };
            let mut tree = vec![pid];
            tree.extend(source.descendants(pid));
            // O daemon `codex app-server` e compartilhado: nasce filho da aba
            // que abriu o Codex primeiro e atende todas. O que ele segura,
            // gasta ou executa pode ser de qualquer aba, entao fica fora da
            // arvore desta sessao.
            exclude_shared_servers(source, &mut tree, &mut commands);
            alive.extend_from_slice(&tree);

            let mut cpu = 0f64;
            let mut cpu_known = false;
            let mut memory = 0u64;
            let mut memory_known = false;
            for &member in &tree {
                let Some((usage, share)) = sample_usage(source, &mut samples, member, now) else {
                    continue;
                };
                memory = memory.saturating_add(usage.footprint);
                memory_known = true;
                if let Some(share) = share {
                    cpu += share;
                    cpu_known = true;
                    shares.insert(member, share);
                }
            }

            let mut agent = None;
            let mut agent_profile = None;
            for &member in &tree {
                let Some(info) = source.info(member) else {
                    continue;
                };
                let Some(command) = commands.get_from(source, member, info.start_sec) else {
                    continue;
                };
                if let Some(found) = procs::agent_of(&command) {
                    let command = agent_command(source, member, command, found, &mut commands);
                    agent = Some(found.to_string());
                    agent_profile = procs::agent_profile(&command, found, &home);
                    break;
                }
            }
            let foreground = foreground_pgid
                .filter(|pgid| *pgid != pid)
                .and_then(|pgid| describe_foreground(source, pgid, &tree, &mut commands, &home));
            if agent.as_deref() == Some("Codex") {
                codex_homes.extend(
                    agent_profile
                        .as_ref()
                        .map(|profile| profile.config_dir.clone()),
                );
            }
            if let Some(found) = foreground
                .as_ref()
                .filter(|found| found.agent.as_deref() == Some("Codex"))
            {
                codex_homes.extend(found.config_dir.clone());
            }
            // O estado do turno vem do arquivo do proprio agente, nunca de
            // silencio ou de CPU. Sem agente na arvore, nao ha o que ler. A
            // mesma deteccao diz qual e a conversa, e o id vai junto.
            let detected = agent
                .is_some()
                .then(|| resume::detect_process_from(source, pid, &tree, &mut commands, &home))
                .flatten();
            let agent_process = detected.as_ref().map(|(pid, _, _)| *pid);
            let evidence = detected
                .as_ref()
                .map(|(_, _, found)| found.evidence.clone());
            let (file_turn, agent_session_id) = agent_fields(detected.map(|(_, _, found)| found));
            // O Codex anuncia o turno na saida do proprio terminal, e so esse
            // anuncio e desta sessao com certeza. Vale o agente que o card
            // mostra: o do primeiro plano, senao o da arvore. Sem Codex aqui o
            // anuncio de uma execucao anterior e esquecido.
            let shown_agent = foreground
                .as_ref()
                .and_then(|found| found.agent.as_deref())
                .or(agent.as_deref());
            let agent_turn = if shown_agent == Some(resume::CODEX) {
                link.codex_turn().or(file_turn)
            } else {
                link.clear_codex_turn();
                file_turn
            };
            // O turno fechou, mas o agente pode ter deixado trabalho rodando.
            let tracker = trackers.entry(id).or_default();
            let agent_turn = match agent_turn {
                Some(turn) if background::is_closed(turn.state) => {
                    let jobs = if shown_agent == Some(resume::CODEX) {
                        let known = evidence.as_ref().and_then(|found| match found {
                            AgentEvidence::CodexRollout(path) => Some(path.as_path()),
                            AgentEvidence::ClaudeRecord(_) => None,
                        });
                        codex_background(
                            source,
                            &tree,
                            known,
                            link.codex_closed_turn(),
                            &mut tracker.codex,
                            &mut commands,
                            &home,
                        )
                    } else {
                        agent_process
                            .map(|agent| {
                                background::claude_jobs(
                                    source,
                                    &mut commands,
                                    agent,
                                    turn.background,
                                )
                            })
                            .unwrap_or_default()
                    };
                    let readings = jobs
                        .iter()
                        .map(|job| {
                            let mut cpu = |member: u32| {
                                // O comando do Codex roda no daemon, fora da
                                // arvore desta sessao, e e medido aqui.
                                alive.push(member);
                                if let Some(share) = shares.get(&member) {
                                    return Some(*share);
                                }
                                let share = sample_usage(source, &mut samples, member, now)?.1?;
                                shares.insert(member, share);
                                Some(share)
                            };
                            let reading = background::read_job(source, job, &mut cpu);
                            (job.key.clone(), reading)
                        })
                        .collect::<Vec<_>>();
                    let holds = tracker.watch.holds(&readings, now, super::ai::now_ms());
                    if let Some(agent) = agent_process.filter(|_| turn.background) {
                        verdicts.insert(agent, holds);
                    }
                    Some(background::settle(turn, holds))
                }
                other => {
                    tracker.watch.reset();
                    other
                }
            };

            result.push(SessionMetrics {
                id,
                tag,
                pid: Some(pid),
                available: memory_known,
                cpu_percent: cpu_known.then_some(cpu as f32),
                memory_bytes: memory_known.then_some(memory),
                processes: tree.len() as u32,
                foreground,
                agent,
                agent_profile: agent_profile.as_ref().map(|profile| profile.slug.clone()),
                agent_config_dir: agent_profile
                    .as_ref()
                    .map(|profile| profile.config_dir.clone()),
                agent_profile_name: agent_profile
                    .as_ref()
                    .and_then(|profile| profile.name.clone()),
                shell_cwd: source.cwd(pid),
                agent_turn,
                agent_session_id,
                output_age_ms,
                cpu_cores: cpu_cores(),
            });
        }
        samples.retain(|member, _| alive.contains(member));
        commands.retain(&alive);
        background::publish_verdicts(verdicts);
        let mut codex_homes = codex_homes
            .into_iter()
            .map(PathBuf::from)
            .collect::<Vec<_>>();
        codex_homes.sort();
        codex_homes.dedup();
        *lock(&self.codex_homes) = codex_homes;
        result.sort_by_key(|metrics| metrics.id);
        result
    }

    /// Homes do Codex em uso nas sessoes, pela ultima amostra de metricas.
    pub fn codex_homes(&self) -> Vec<PathBuf> {
        lock(&self.codex_homes).clone()
    }

    fn pump(
        &self,
        id: u32,
        rx: Receiver<Message>,
        link: Arc<OutputLink>,
        mut journal: Option<JournalWriter>,
    ) {
        while let Ok(first) = rx.recv() {
            let mut exit: Option<Option<ExitStatus>> = None;
            let mut batch = Vec::new();
            match first {
                Message::Data(data) => batch = data,
                Message::Exit(status) => exit = Some(status),
            }
            if exit.is_none() {
                let deadline = Instant::now() + COALESCE_WINDOW;
                while batch.len() < MAX_BATCH {
                    let remaining = deadline.saturating_duration_since(Instant::now());
                    match rx.recv_timeout(remaining) {
                        Ok(Message::Data(more)) => batch.extend_from_slice(&more),
                        Ok(Message::Exit(status)) => {
                            exit = Some(status);
                            break;
                        }
                        Err(RecvTimeoutError::Timeout) | Err(RecvTimeoutError::Disconnected) => {
                            break;
                        }
                    }
                }
            }
            if !batch.is_empty() {
                {
                    let mut guard = self.lock();
                    if let Some(session) = guard.sessions.get_mut(&id) {
                        if !session.user_input
                            && session
                                .resume_at
                                .is_some_and(|at| at.elapsed() < Duration::from_secs(20))
                        {
                            session
                                .resume_output
                                .push_str(&String::from_utf8_lossy(&batch));
                            // Bounded startup evidence only, never a second transcript.
                            if session.resume_output.len() > 8192 {
                                let mut cut = session.resume_output.len() - 8192;
                                while !session.resume_output.is_char_boundary(cut) {
                                    cut += 1;
                                }
                                session.resume_output.drain(..cut);
                            }
                        }
                    }
                }
                if !link.wait_for_room(batch.len()) {
                    break;
                }
                if let Some(journal) = journal.as_mut() {
                    journal.append(&batch);
                }
                link.send(InvokeResponseBody::Raw(batch));
            }
            if let Some(status) = exit {
                let (code, signal) = match status {
                    Some(status) => (
                        status.exit_code() as i32,
                        status.signal().map(str::to_string),
                    ),
                    None => (-1, None),
                };
                let (early, requested) = self.finish(id, code, signal.clone());
                let mut payload = serde_json::json!({
                    "type": "exit",
                    "code": code,
                    "signal": signal,
                    "early": early,
                });
                if requested {
                    payload["requested"] = serde_json::Value::Bool(true);
                }
                link.send(InvokeResponseBody::Json(payload.to_string()));
                break;
            }
        }
    }

    /// Remove a sessao e avisa o app. Devolve se o shell saiu cedo demais e se
    /// a morte foi pedida.
    fn finish(&self, id: u32, code: i32, signal: Option<String>) -> (bool, bool) {
        self.metrics_epoch.fetch_add(1, Ordering::Relaxed);
        // Reiniciar abre o shell novo da mesma tag antes de o velho terminar.
        // O estado guardado passa a ser do novo, e o velho nao o reescreve.
        let (removed, superseded) = {
            let mut guard = self.lock();
            let removed = guard.sessions.remove(&id);
            let superseded = removed.as_ref().is_some_and(|session| {
                guard
                    .sessions
                    .values()
                    .any(|other| other.info.tag == session.info.tag)
            });
            (removed, superseded)
        };
        let early = removed
            .as_ref()
            .map(|session| session.spawned_at.elapsed() < EARLY_EXIT_WINDOW)
            .unwrap_or(false);
        let requested = removed
            .as_ref()
            .is_some_and(|session| session.exit_cause.load(Ordering::SeqCst) == EXIT_REQUESTED);
        if let Some(session) = removed {
            session.link.close();
            // Shell que saiu sozinho com o app aberto: nao ha agente rodando,
            // so fica a conversa guardada que ainda nao foi retomada. Morte
            // pedida, como fechar a aba, guarda tambem a conversa do agente
            // que rodava, na mesma precedencia da amostra, para a aba
            // reaberta retomar: a amostra tira a conversa de `resume_record`
            // quando ve o agente. Na saida do app, vale a ultima amostra.
            if let Some(store) = self
                .journal
                .as_ref()
                .filter(|_| !self.closing.load(Ordering::SeqCst) && !superseded)
            {
                let (cols, rows) = session
                    .local_size
                    .unwrap_or((session.info.cols, session.info.rows));
                let agent = if requested {
                    session
                        .observed_agent
                        .map(|observed| observed.record)
                        .or(session.resume_record)
                } else {
                    session.resume_record
                };
                store.write_meta(
                    &SavedMeta::sample(&session.info.tag, &session.info.cwd, cols, rows, agent),
                    || true,
                );
            }
        }
        (self.notify_exit)(TerminalExit {
            id,
            code,
            signal,
            early,
            requested,
        });
        (early, requested)
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        lock(&self.inner)
    }
}

/// Grava pasta, tamanho e agente de cada sessao viva. As leituras do kernel
/// ficam fora do lock das sessoes, e a escrita confere de novo que a sessao
/// continua a mesma, para uma amostra atrasada nao desfazer o fim dela.
fn snapshot(
    inner: &Mutex<Inner>,
    store: &JournalStore,
    commands: &Mutex<CommandCache>,
    home: &Path,
    source: &dyn ProcSource,
    closing: &AtomicBool,
) {
    // Shutdown kills the CLIs. Their disappearance must not replace the last
    // proven conversation with an empty record while the app is closing.
    if closing.load(Ordering::SeqCst) {
        return;
    }
    let targets = lock(inner)
        .sessions
        .values()
        .filter(|session| journal::valid_tag(&session.info.tag))
        .map(|session| {
            let (cols, rows) = session
                .local_size
                .unwrap_or((session.info.cols, session.info.rows));
            (
                session.info.id,
                session.info.tag.clone(),
                session.info.cwd.clone(),
                cols,
                rows,
                session.info.pid,
                session.resume_record.clone(),
                session.observed_agent.clone(),
            )
        })
        .collect::<Vec<_>>();
    if targets.is_empty() {
        return;
    }
    source.refresh();
    for (id, tag, cwd, cols, rows, pid, retained, observed) in targets {
        let agent = pid.and_then(|pid| {
            let mut tree = vec![pid];
            tree.extend(source.descendants(pid));
            resume::detect_process_from(source, pid, &tree, &mut lock(commands), home)
                .map(|(pid, start_sec, found)| ObservedAgent {
                    pid,
                    start_sec,
                    record: found.session,
                })
                .or_else(|| {
                    observed.filter(|known| {
                        tree.contains(&known.pid)
                            && source
                                .info(known.pid)
                                .is_some_and(|info| info.start_sec == known.start_sec)
                    })
                })
        });
        // A failed CLI start must not erase the conversation while the new
        // shell is idle. Only successful detection replaces the saved record.
        store.write_meta(
            &SavedMeta::sample(
                &tag,
                &cwd,
                cols,
                rows,
                agent
                    .as_ref()
                    .map(|found| found.record.clone())
                    .or(retained),
            ),
            || {
                // Um PTY que esta morrendo a pedido nao grava mais: o `finish`
                // dele ou o shell novo da mesma tag decidem o estado.
                !closing.load(Ordering::SeqCst)
                    && lock(inner).sessions.get(&id).is_some_and(|session| {
                        session.info.pid == pid
                            && session.exit_cause.load(Ordering::SeqCst) == EXIT_RUNNING
                    })
            },
        );
        if closing.load(Ordering::SeqCst) {
            return;
        }
        if let Some(session) = lock(inner).sessions.get_mut(&id) {
            if session.info.pid == pid {
                // Opening a rollout does not prove a daemon handshake
                // succeeded. Keep the retry target until user interaction;
                // a transient launch may already have exited by this sample.
                if agent.is_some() && (session.resume_attempts == 0 || session.user_input) {
                    session.resume_record = None;
                }
                session.observed_agent = agent;
            }
        }
    }
}

fn transient_resume_failure(output: &str) -> bool {
    output.contains("Server is draining; retry after reconnecting")
        || output.contains("Background server is not available")
}

fn resume_foreground_matches(
    source: &dyn ProcSource,
    pid: u32,
    shell_pid: Option<u32>,
    record: &resume::AgentSession,
    shell_cwd: &str,
    search_path: &str,
) -> bool {
    if !source
        .info(pid)
        .is_some_and(|info| Some(info.ppid) == shell_pid)
    {
        return false;
    }
    let Some(command) = source.command_line(pid) else {
        return false;
    };
    let (program, resume_flag) = match record.agent.as_str() {
        resume::CODEX => ("codex", "resume"),
        resume::CLAUDE => ("claude", "--resume"),
        _ => return false,
    };
    let cwd = record.cwd.as_deref().unwrap_or(shell_cwd);
    let same_path = |actual: &Path, expected: &Path| matches!((dunce::canonicalize(actual), dunce::canonicalize(expected)), (Ok(actual), Ok(expected)) if actual == expected);
    let Ok(executable) = which::which_in(program, Some(search_path), cwd) else {
        return false;
    };
    // Scripts may expose their interpreter in argv[0]. The saved options
    // can precede the resume target or follow it, but must still match.
    let launch_matches = command.argv.iter().take(2).enumerate().any(|(index, arg)| {
        if !same_path(Path::new(arg), &executable) {
            return false;
        }
        let args = &command.argv[index + 1..];
        args.windows(2).enumerate().any(|(target, pair)| {
            pair[0] == resume_flag
                && pair[1].eq_ignore_ascii_case(&record.session_id)
                && args[..target]
                    .iter()
                    .chain(&args[target + 2..])
                    .eq(record.args.iter())
        })
    });
    launch_matches
        && source
            .cwd(pid)
            .is_some_and(|actual| same_path(Path::new(&actual), Path::new(cwd)))
}

/// Codex interativo mais perto do shell, com a linha de comando dele.
fn nearest_codex_tui(source: &dyn ProcSource, shell: u32) -> Option<(u32, procs::CommandLine)> {
    let mut best: Option<(usize, u32, procs::CommandLine)> = None;
    for pid in source.descendants(shell) {
        let Some(command) = source.command_line(pid) else {
            continue;
        };
        if !resume::is_codex_conversation_tui(&command) {
            continue;
        }
        let mut depth = 0;
        let mut current = pid;
        while current != shell && depth < 64 {
            let Some(info) = source.info(current) else {
                depth = usize::MAX;
                break;
            };
            current = info.ppid;
            depth += 1;
        }
        if best.as_ref().is_none_or(|(known, _, _)| depth < *known) {
            best = Some((depth, pid, command));
        }
    }
    best.map(|(_, pid, command)| (pid, command))
}

/// O shell ocupa sozinho o primeiro plano do terminal. No Unix o grupo de
/// primeiro plano precisa ser o do shell. No Windows nao existe esse grupo: o
/// backend aponta a folha viva mais nova abaixo do shell e nada quando ele
/// esta ocioso no prompt, a mesma leitura que `launch_agent` faz.
fn shell_holds_foreground(foreground: Option<u32>, shell: Option<u32>) -> bool {
    if cfg!(windows) {
        foreground.is_none() || foreground == shell
    } else {
        foreground.is_some() && foreground == shell
    }
}

fn resume_shell_identity(source: &dyn ProcSource, pid: u32, expected: &str) -> bool {
    let Some(actual) = source.exe_path(pid) else {
        return false;
    };
    let normalize = |path: &str| {
        let name = procs::basename(path).to_ascii_lowercase();
        name.strip_suffix(".exe").unwrap_or(&name).to_string()
    };
    match (dunce::canonicalize(&actual), dunce::canonicalize(expected)) {
        (Ok(actual), Ok(expected)) => {
            // macOS sh(1) is a launcher that re-execs bash/dash/zsh. Linux
            // commonly uses a symlink, handled by canonicalization itself.
            #[cfg(target_os = "macos")]
            if expected == Path::new("/bin/sh")
                && ["/bin/bash", "/bin/dash", "/bin/zsh"]
                    .iter()
                    .any(|shell| actual == Path::new(shell))
            {
                return true;
            }
            if cfg!(windows) {
                actual
                    .to_string_lossy()
                    .eq_ignore_ascii_case(&expected.to_string_lossy())
            } else {
                actual == expected
            }
        }
        // Bare shell commands and kernels reporting a removed executable can
        // still prove the executable name; argv[0] alone would be spoofable.
        _ => normalize(&actual) == normalize(expected),
    }
}

/// Alvo de uma amostra de metricas, colhido dentro do lock das sessoes para
/// as chamadas ao kernel ficarem fora dele.
struct MetricsTarget {
    id: u32,
    tag: String,
    pid: Option<u32>,
    foreground_pgid: Option<u32>,
    last_output: Option<Instant>,
    link: Arc<OutputLink>,
}

/// Le o uso de um processo e quanto de CPU ele gastou desde a amostra
/// anterior, em percentual de um nucleo. A primeira amostra so fixa a
/// referencia.
fn sample_usage(
    source: &dyn ProcSource,
    samples: &mut HashMap<u32, (u64, Instant)>,
    pid: u32,
    now: Instant,
) -> Option<(procs::Usage, Option<f64>)> {
    let usage = source.usage(pid)?;
    let share = samples.get(&pid).and_then(|(previous, at)| {
        let wall = now.saturating_duration_since(*at).as_nanos() as f64;
        (wall > 0.0).then(|| usage.cpu_nanos.saturating_sub(*previous) as f64 / wall * 100.0)
    });
    samples.insert(pid, (usage.cpu_nanos, now));
    Some((usage, share))
}

/// Comandos que o Codex deste terminal deixou rodando. Quem os executa e o
/// daemon compartilhado, quando existe, senao o proprio Codex.
fn codex_background(
    source: &dyn ProcSource,
    tree: &[u32],
    known: Option<&Path>,
    window: Option<(u64, u64)>,
    link: &mut background::CodexLink,
    commands: &mut CommandCache,
    home: &Path,
) -> Vec<background::Job> {
    if known.is_none() && window.is_none() {
        return Vec::new();
    }
    let found = tree
        .iter()
        .filter_map(|&pid| {
            let info = source.info(pid)?;
            let command = commands.get_from(source, pid, info.start_sec)?;
            resume::is_codex_conversation_tui(&command).then_some((info, command))
        })
        .collect::<Vec<_>>();
    // O lancador em node e o binario que ele abre servem os dois; quem executa
    // os comandos e o de baixo.
    let Some((info, command)) = found
        .iter()
        .find(|(info, _)| found.iter().all(|(other, _)| other.ppid != info.pid))
    else {
        return Vec::new();
    };
    let codex = info.pid;
    let Some(profile) = procs::agent_profile(command, resume::CODEX, home) else {
        return Vec::new();
    };
    let codex_home = PathBuf::from(&profile.config_dir);
    let open = link.open_commands(
        known,
        &codex_home.join("sessions"),
        source.cwd(codex).as_deref(),
        window,
        info.start_sec,
    );
    if open.is_empty() {
        return Vec::new();
    }
    let parent = background::codex_daemon(source, commands, &codex_home).unwrap_or(codex);
    background::codex_jobs(source, Some(parent), &open)
}

/// Tira da arvore o servidor compartilhado do Codex e tudo abaixo dele.
fn exclude_shared_servers(
    source: &dyn ProcSource,
    tree: &mut Vec<u32>,
    commands: &mut CommandCache,
) {
    let servers: Vec<u32> = tree
        .iter()
        .copied()
        .filter(|&member| {
            source
                .info(member)
                .and_then(|info| commands.get_from(source, member, info.start_sec))
                .is_some_and(|command| resume::is_codex_app_server(&command))
        })
        .collect();
    if servers.is_empty() {
        return;
    }
    let mut excluded: HashSet<u32> = servers.iter().copied().collect();
    for server in servers {
        excluded.extend(source.descendants(server));
    }
    tree.retain(|member| !excluded.contains(member));
}

/// Turno do agente pelo arquivo que a deteccao apontou.
fn turn_of(evidence: &AgentEvidence) -> Option<AgentTurn> {
    match evidence {
        AgentEvidence::ClaudeRecord(path) => agent_state::claude_turn(path),
        AgentEvidence::CodexRollout(path) => agent_state::codex_turn(path),
    }
}

/// O que `pty_metrics` publica da conversa detectada: o turno, lido da
/// evidencia, e o id da conversa. O id sai mesmo quando a evidencia nao diz
/// nada que se entenda, porque identificar a conversa nao depende do turno.
fn agent_fields(detected: Option<resume::Detected>) -> (Option<AgentTurn>, Option<String>) {
    let Some(found) = detected else {
        return (None, None);
    };
    (turn_of(&found.evidence), Some(found.session.session_id))
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn closed_error() -> String {
    t("native.error.sessionEnded")
}

/// Descreve o lider do grupo em primeiro plano. Se o lider ja saiu, vale o
/// primeiro processo da arvore que ainda esta nesse grupo.
fn describe_foreground(
    source: &dyn ProcSource,
    pgid: u32,
    tree: &[u32],
    commands: &mut CommandCache,
    home: &Path,
) -> Option<ForegroundProcess> {
    let candidate = if tree.contains(&pgid) {
        Some(pgid)
    } else {
        tree.iter().copied().find(|member| {
            source
                .info(*member)
                .map(|info| info.pgid == pgid)
                .unwrap_or(false)
        })
    }?;
    let candidate = agent_in_group(source, candidate, pgid, tree, commands).unwrap_or(candidate);
    let info = source.info(candidate)?;
    if info.state == ProcState::Zombie {
        return None;
    }
    let command = commands.get_from(source, candidate, info.start_sec);
    let found = command.as_ref().and_then(procs::agent_of);
    let profile = match (command.clone(), found) {
        (Some(line), Some(found)) => {
            let line = agent_command(source, candidate, line, found, commands);
            procs::agent_profile(&line, found, home)
        }
        _ => None,
    };
    let agent = found.map(str::to_string);
    let name = source.name(candidate).unwrap_or_else(|| info.comm.clone());
    let argv0 = command
        .as_ref()
        .and_then(|line| line.argv.first().cloned())
        .map(|value| procs::basename(&value))
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| name.clone());
    Some(ForegroundProcess {
        pid: candidate,
        name,
        command: argv0,
        agent,
        stopped: info.state == ProcState::Stopped,
        cwd: source.cwd(candidate),
        config_dir: profile.as_ref().map(|value| value.config_dir.clone()),
        profile: profile.as_ref().map(|value| value.slug.clone()),
        profile_name: profile.as_ref().and_then(|value| value.name.clone()),
    })
}

/// Agente que roda no grupo em primeiro plano quando o lider dele nao e um.
/// Um subshell, como `( export X; claude )`, um script que abre o agente ou
/// `make` com um agente dentro deixam o shell ou o lancador na frente do
/// grupo; o card mostra o agente, que e o que a pessoa esta usando. Vale o
/// primeiro achado na ordem da arvore, o mais perto do shell da sessao.
fn agent_in_group(
    source: &dyn ProcSource,
    leader: u32,
    pgid: u32,
    tree: &[u32],
    commands: &mut CommandCache,
) -> Option<u32> {
    let is_agent = |pid: u32, commands: &mut CommandCache| {
        source
            .info(pid)
            .filter(|info| info.state != ProcState::Zombie)
            .and_then(|info| commands.get_from(source, pid, info.start_sec))
            .is_some_and(|line| procs::agent_of(&line).is_some())
    };
    if is_agent(leader, commands) {
        return None;
    }
    tree.iter().copied().find(|&member| {
        member != leader
            && source.info(member).is_some_and(|info| info.pgid == pgid)
            && is_agent(member, commands)
    })
}

/// Linha de comando de onde sai o perfil do agente achado em `pid`. Um
/// lancador como `python3 wrai.py claude` ou `node codex.js` e reconhecido
/// pelo argumento, mas o perfil so existe no ambiente do CLI que ele abre.
/// Quando um descendente e o proprio agente, vale a linha dele.
fn agent_command(
    source: &dyn ProcSource,
    pid: u32,
    command: CommandLine,
    agent: &str,
    commands: &mut CommandCache,
) -> CommandLine {
    if procs::direct_agent_of(&command).is_some() {
        return command;
    }
    source
        .descendants(pid)
        .into_iter()
        .find_map(|member| {
            let info = source.info(member)?;
            let line = commands.get_from(source, member, info.start_sec)?;
            (procs::direct_agent_of(&line) == Some(agent)).then_some(line)
        })
        .unwrap_or(command)
}

fn needs_lang() -> bool {
    match std::env::var("LANG") {
        Ok(value) => value.is_empty() || value == "C" || value == "POSIX",
        Err(_) => true,
    }
}

fn validate_view_size(cols: u16, rows: u16) -> Result<(), String> {
    if !(2..=500).contains(&cols) || !(1..=300).contains(&rows) {
        return Err(t("native.error.terminalSize"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn metrics_carry_the_logical_cores_and_the_awake_reads_busy_agents() {
        let cores = super::cpu_cores().expect("nucleos do computador");
        assert!(cores >= 1);
        assert_eq!(
            Some(cores as usize),
            std::thread::available_parallelism()
                .ok()
                .map(|count| count.get())
        );
        let sample =
            |state: Option<super::agent_state::TurnState>, age: Option<u64>| SessionMetrics {
                id: 1,
                tag: "t".into(),
                pid: Some(1),
                available: true,
                cpu_percent: Some(449.0),
                memory_bytes: Some(1),
                processes: 1,
                foreground: None,
                agent: Some("Claude Code".into()),
                agent_profile: None,
                agent_config_dir: None,
                agent_profile_name: None,
                shell_cwd: None,
                agent_turn: state.map(|state| AgentTurn {
                    background: false,
                    state,
                    since_ms: 1,
                    waiting_for: None,
                }),
                agent_session_id: None,
                output_age_ms: age,
                cpu_cores: Some(10),
            };
        let json = serde_json::to_value(sample(None, None)).unwrap();
        assert_eq!(
            json["cpuCores"], 10,
            "a pagina recebe os nucleos junto das metricas"
        );
        assert_eq!(
            json["cpuPercent"], 449.0,
            "o valor por nucleo continua o mesmo"
        );
        use super::agent_state::TurnState;
        assert!(super::any_agent_busy(&[sample(
            Some(TurnState::Busy),
            Some(1_000)
        )]));
        assert!(
            !super::any_agent_busy(&[sample(Some(TurnState::Waiting), Some(1_000))]),
            "esperando aprovacao nao segura o computador"
        );
        assert!(
            !super::any_agent_busy(&[sample(Some(TurnState::Busy), Some(31 * 60 * 1000))]),
            "sem saida ha 30 min nao conta"
        );
        assert!(!super::any_agent_busy(&[sample(
            Some(TurnState::Busy),
            None
        )]));
        assert!(!super::any_agent_busy(&[sample(None, Some(10))]));

        // Segundo plano nao escreve no terminal: a saida velha nao solta a
        // maquina, e o teto de 4 horas contadas do fim do turno solta.
        let mut background = sample(Some(TurnState::Busy), Some(77 * 60 * 1000));
        let turn = background.agent_turn.as_mut().unwrap();
        turn.background = true;
        turn.since_ms = 1_000;
        let hours = |count: u64| 1_000 + count * 60 * 60 * 1000;
        assert!(super::any_agent_busy_at(&[background.clone()], hours(2)));
        assert!(!super::any_agent_busy_at(&[background], hours(4)));
    }

    use super::*;

    #[cfg(unix)]
    fn with_resume_foreground_fixture(
        check: impl FnOnce(&procs::FakeProcs, &resume::AgentSession, &str, &str),
    ) {
        use std::os::unix::fs::PermissionsExt;
        let mut nonce = [0; 16];
        getrandom::fill(&mut nonce).unwrap();
        let root = std::env::temp_dir().join(format!(
            "cialai-resume-foreground-{:032x}",
            u128::from_le_bytes(nonce)
        ));
        std::fs::create_dir_all(root.join("bin")).unwrap();
        struct Cleanup(PathBuf);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.0);
            }
        }
        let _cleanup = Cleanup(root.clone());
        let executable = root.join("bin/codex");
        std::fs::write(&executable, "#!/bin/sh\nexit 99\n").unwrap();
        std::fs::set_permissions(&executable, std::fs::Permissions::from_mode(0o700)).unwrap();
        let source = procs::FakeProcs::default();
        let record = resume::AgentSession {
            agent: resume::CODEX.into(),
            session_id: "12345678-1234-4234-8234-123456789abc".into(),
            cwd: Some(root.to_string_lossy().into_owned()),
            config_dir: None,
            profile_name: None,
            args: vec!["--yolo".into()],
            search_path: None,
        };
        source.set_info(procs::ProcInfo {
            pid: 84,
            ppid: 42,
            ..Default::default()
        });
        source.set_cwd(84, root.to_string_lossy());
        source.set_exe_path(84, executable.to_string_lossy());
        source.set_command(
            84,
            CommandLine {
                exe: executable.to_string_lossy().into_owned(),
                argv: vec![
                    executable.to_string_lossy().into_owned(),
                    "--yolo".into(),
                    "resume".into(),
                    record.session_id.clone(),
                ],
                ..Default::default()
            },
        );
        check(
            &source,
            &record,
            root.to_str().unwrap(),
            root.join("bin").to_str().unwrap(),
        );
    }

    #[cfg(unix)]
    #[test]
    fn resume_foreground_matches_global_options_before_resume() {
        with_resume_foreground_fixture(|source, record, cwd, search_path| {
            assert!(
                resume_foreground_matches(source, 84, Some(42), record, cwd, search_path),
                "the saved --yolo option before resume still identifies the exact conversation"
            );
        });
    }

    #[cfg(unix)]
    #[test]
    fn resume_foreground_matches_node_launcher_with_global_options() {
        with_resume_foreground_fixture(|source, record, cwd, search_path| {
            source.set_exe_path(84, "/usr/bin/node");
            source.set_command(
                84,
                CommandLine {
                    exe: "/usr/bin/node".into(),
                    argv: vec![
                        "/usr/bin/node".into(),
                        format!("{search_path}/codex"),
                        "--yolo".into(),
                        "resume".into(),
                        record.session_id.clone(),
                    ],
                    ..Default::default()
                },
            );
            assert!(
                resume_foreground_matches(source, 84, Some(42), record, cwd, search_path),
                "the Node launcher preserves the validated CLI, options and exact UUID"
            );
        });
    }

    #[cfg(unix)]
    #[test]
    fn resume_foreground_matches_rejects_another_uuid_parent_executable_or_directory() {
        with_resume_foreground_fixture(|source, record, cwd, search_path| {
            let matches = |record: &resume::AgentSession| {
                resume_foreground_matches(source, 84, Some(42), record, cwd, search_path)
            };
            let mut other_record = record.clone();
            other_record.session_id = "00000000-0000-4000-8000-000000000000".into();
            assert!(
                !matches(&other_record),
                "another UUID cannot authorize waiting"
            );
            source.set_info(procs::ProcInfo {
                pid: 84,
                ppid: 99,
                ..Default::default()
            });
            assert!(
                !matches(record),
                "another parent cannot own the shell's resume"
            );
            source.set_info(procs::ProcInfo {
                pid: 84,
                ppid: 42,
                ..Default::default()
            });
            source.set_cwd(84, format!("{cwd}/elsewhere"));
            assert!(
                !matches(record),
                "another directory cannot authorize waiting"
            );
            source.set_cwd(84, cwd);
            source.set_exe_path(84, "/usr/bin/unrelated");
            source.set_command(
                84,
                CommandLine {
                    exe: "/usr/bin/unrelated".into(),
                    argv: vec![
                        "/usr/bin/unrelated".into(),
                        "--yolo".into(),
                        "resume".into(),
                        record.session_id.clone(),
                    ],
                    ..Default::default()
                },
            );
            assert!(
                !matches(record),
                "an unrelated executable cannot authorize waiting"
            );
        });
    }

    #[test]
    fn resume_readiness_rejects_an_agent_that_exec_replaced_the_shell_pid() {
        let source = procs::FakeProcs::default();
        source.set_exe_path(42, "/usr/local/bin/codex");
        assert!(!resume_shell_identity(&source, 42, "/bin/zsh"));
        source.set_exe_path(42, "/bin/zsh");
        assert!(resume_shell_identity(&source, 42, "/bin/zsh"));
        assert!(
            !resume_shell_identity(&source, 43, "/bin/zsh"),
            "unknown executable cannot prove shell ownership"
        );
    }

    #[test]
    fn metrics_share_one_sample_and_invalidate_when_a_terminal_changes() {
        let source = Arc::new(procs::FakeProcs::default());
        let manager = TerminalManager::with_proc_source(Arc::new(|_| {}), source.clone());
        assert!(manager.metrics().is_empty());
        assert_eq!(
            source.refresh_count(),
            0,
            "empty workspaces must not scan processes"
        );
        let shell = pty::TestShell::isolated();
        let info = spawn_test_shell(
            &manager,
            &shell,
            "cache_fixture",
            SubscriberKey::Webview,
            Channel::new(|_| Ok(())),
        );
        for _ in 0..100 {
            assert_eq!(manager.metrics().len(), 1);
        }
        assert_eq!(
            source.refresh_count(),
            1,
            "hot reads must share the process sample"
        );
        manager
            .write(info.id, &shell.print("invalidate_fixture"))
            .unwrap();
        assert_eq!(manager.metrics().len(), 1);
        assert_eq!(
            source.refresh_count(),
            2,
            "input must invalidate foreground evidence"
        );
        manager.kill_all_blocking();
        assert!(
            manager.metrics().is_empty(),
            "removed sessions must not survive in the cache"
        );
    }

    #[cfg(unix)]
    #[test]
    fn resume_recovers_draining_once_without_losing_history_or_target() {
        use std::os::unix::fs::PermissionsExt;
        let mut nonce = [0; 16];
        getrandom::fill(&mut nonce).unwrap();
        let dir =
            std::env::temp_dir().join(format!("cialai-resume-{:032x}", u128::from_le_bytes(nonce)));
        std::fs::create_dir_all(dir.join("bin")).unwrap();
        let config = dir.join("profile");
        std::fs::create_dir_all(config.join("sessions")).unwrap();
        let uuid = "12345678-1234-4234-8234-123456789abc";
        std::fs::write(config.join(format!("sessions/rollout-2026-10-15-{uuid}.jsonl")),
            serde_json::json!({"type":"session_meta", "payload":{"id":uuid,"cwd":dir.to_str().unwrap()}}).to_string()).unwrap();
        let executable = dir.join("bin/codex");
        std::fs::write(
            &executable,
            r#"#!/bin/sh
case "$*" in
  --version) echo 'codex-cli 0.162.1'; exit 0;;
  'resume --help') echo 'resume SESSION_ID'; exit 0;;
esac
printf '%s\n' "$*" >> "$CODEX_HOME/invocations"
if [ ! -f "$CODEX_HOME/attempted" ]; then
  : > "$CODEX_HOME/attempted"
  echo 'Server is draining; retry after reconnecting (code -32600)'
  /bin/sleep 0.7
  while [ ! -f "$CODEX_HOME/release-first-attempt" ]; do /bin/sleep 0.02; done
  exit 1
fi
echo 'recovered-fixture'
"#,
        )
        .unwrap();
        std::fs::set_permissions(&executable, std::fs::Permissions::from_mode(0o700)).unwrap();
        let mut prefs = Preferences::default();
        prefs.terminal.path_prefix = vec![dir.join("bin").to_string_lossy().into_owned()];
        let manager = TerminalManager::with_environment(
            Arc::new(|_| {}),
            Arc::new(|_| {}),
            PrefsState::new(prefs),
            dir.clone(),
            Arc::new(SystemProcs::default()),
        )
        .with_journal(dir.join("journal"));
        struct Cleanup(TerminalManager, PathBuf);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                self.0.kill_all_blocking();
                let _ = std::fs::remove_dir_all(&self.1);
            }
        }
        let _cleanup = Cleanup(manager.clone(), dir.clone());
        let record = resume::AgentSession {
            agent: resume::CODEX.into(),
            session_id: uuid.into(),
            cwd: Some(dir.to_string_lossy().into_owned()),
            config_dir: Some(config.to_string_lossy().into_owned()),
            profile_name: Some("isolated".into()),
            args: vec![],
            search_path: None,
        };
        manager.journal.as_ref().unwrap().write_meta(
            &SavedMeta::sample(
                "resume_fixture",
                dir.to_str().unwrap(),
                80,
                24,
                Some(record.clone()),
            ),
            || true,
        );
        let shell = pty::TestShell::isolated();
        let info = spawn_test_shell(
            &manager,
            &shell,
            "resume_fixture",
            SubscriberKey::Webview,
            Channel::new(|_| Ok(())),
        );
        assert_eq!(
            manager
                .saved("resume_fixture")
                .unwrap()
                .resume
                .unwrap()
                .session_id,
            uuid
        );
        let quiet = || {
            let start = Instant::now();
            loop {
                if manager
                    .lock()
                    .sessions
                    .get(&info.id)
                    .unwrap()
                    .link
                    .last_output()
                    .is_some_and(|at| at.elapsed() > Duration::from_millis(400))
                {
                    break;
                }
                assert!(
                    start.elapsed() < Duration::from_secs(5),
                    "fixture prompt timed out"
                );
                thread::sleep(Duration::from_millis(20));
            }
        };
        quiet();
        // Simulate a startup file leaving a child in the foreground. This
        // uses only this fixture's writer and does not count as user input.
        manager
            .lock()
            .sessions
            .get(&info.id)
            .unwrap()
            .writer
            .try_send(b"printf 'startup-job\\n'; /bin/sleep 2\n".to_vec())
            .unwrap();
        thread::sleep(Duration::from_millis(100));
        quiet();
        assert!(
            manager
                .resume_agent(info.id, "resume_fixture", uuid, false)
                .unwrap_err()
                .contains("ocupa")
        );
        thread::sleep(Duration::from_millis(1800));
        quiet();
        assert!(
            manager
                .resume_agent(info.id, "wrong_generation", uuid, false)
                .is_err()
        );
        assert!(
            manager
                .resume_agent(
                    info.id,
                    "resume_fixture",
                    "00000000-0000-4000-8000-000000000000",
                    false
                )
                .is_err()
        );
        assert_eq!(
            manager
                .resume_agent(info.id, "resume_fixture", uuid, false)
                .unwrap_or_else(|error| panic!(
                    "{error}: expected shell {}, kernel executable {:?}",
                    info.shell,
                    manager.procs.exe_path(info.pid.unwrap())
                ))["status"],
            "sent"
        );
        thread::sleep(Duration::from_millis(100));
        quiet();
        assert!(transient_resume_failure(
            &manager.lock().sessions.get(&info.id).unwrap().resume_output
        ));
        // A failed CLI may remain in the foreground while it disconnects.
        // The gate makes this observation deterministic even on slow hosts;
        // only this isolated fixture controls when its first CLI may exit.
        assert_eq!(
            manager
                .resume_agent(info.id, "resume_fixture", uuid, true)
                .expect("the original CLI is still disconnecting; retry must wait")["status"],
            "waiting"
        );
        assert_eq!(
            std::fs::read_to_string(config.join("invocations")).unwrap(),
            format!("resume {uuid}\n"),
            "waiting on the original foreground CLI must not enqueue another command"
        );
        std::fs::write(config.join("release-first-attempt"), "fixture release").unwrap();
        thread::sleep(Duration::from_millis(400));
        quiet();
        // A process existing briefly during a failed start is not evidence
        // that the agent connected successfully. A journal sample must not
        // erase the pending retry association.
        let source = procs::FakeProcs::default();
        let shell_pid = info.pid.unwrap();
        source.set_children(shell_pid, vec![424242]);
        source.set_info(procs::ProcInfo {
            pid: 424242,
            ppid: shell_pid,
            ..Default::default()
        });
        source.set_cwd(424242, dir.to_string_lossy());
        source.set_command(
            424242,
            CommandLine {
                exe: "codex".into(),
                argv: vec!["codex".into(), "resume".into(), uuid.into()],
                env: [
                    ("CODEX_HOME".into(), config.to_string_lossy().into_owned()),
                    ("CODEX_PROFILE".into(), "isolated".into()),
                ]
                .into(),
            },
        );
        source.set_open_files(
            424242,
            vec![
                config
                    .join(format!("sessions/rollout-2026-10-15-{uuid}.jsonl"))
                    .to_string_lossy()
                    .into_owned(),
            ],
        );
        snapshot(
            &manager.inner,
            manager.journal.as_ref().unwrap(),
            &manager.commands,
            &dir,
            &source,
            &manager.closing,
        );
        assert_eq!(
            manager
                .resume_agent(info.id, "resume_fixture", uuid, false)
                .unwrap()["status"],
            "already_started"
        );
        assert_eq!(
            manager
                .resume_agent(info.id, "resume_fixture", uuid, true)
                .unwrap()["attempt"],
            2
        );
        thread::sleep(Duration::from_millis(100));
        quiet();
        assert_eq!(
            manager
                .resume_agent(info.id, "resume_fixture", uuid, true)
                .unwrap()["status"],
            "already_started"
        );
        assert_eq!(
            std::fs::read_to_string(config.join("invocations")).unwrap(),
            format!("resume {uuid}\nresume {uuid}\n")
        );
        let store = manager.journal.as_ref().unwrap();
        store.write_meta(
            &SavedMeta::sample(
                "typing_fixture",
                dir.to_str().unwrap(),
                80,
                24,
                Some(record.clone()),
            ),
            || true,
        );
        let typing = spawn_test_shell(
            &manager,
            &shell,
            "typing_fixture",
            SubscriberKey::Webview,
            Channel::new(|_| Ok(())),
        );
        manager
            .write(typing.id, b"# typed by fixture user\n")
            .unwrap();
        assert!(
            manager
                .resume_agent(typing.id, "typing_fixture", uuid, false)
                .unwrap_err()
                .contains("digitação")
        );
        // Close the application while the compatibility subprocess is in
        // flight. The final generation check must forbid delivery afterward.
        store.write_meta(
            &SavedMeta::sample(
                "closing_fixture",
                dir.to_str().unwrap(),
                80,
                24,
                Some(record),
            ),
            || true,
        );
        let closing = spawn_test_shell(
            &manager,
            &shell,
            "closing_fixture",
            SubscriberKey::Webview,
            Channel::new(|_| Ok(())),
        );
        std::fs::write(&executable, "#!/bin/sh\n: > \"$CODEX_HOME/probe-entered\"\n/bin/sleep 0.3\ncase \"$1\" in --version) echo 'codex-cli 0.162.1';; *) echo SESSION_ID;; esac\n").unwrap();
        let probing = manager.clone();
        let recovery =
            thread::spawn(move || probing.resume_agent(closing.id, "closing_fixture", uuid, false));
        let start = Instant::now();
        while !config.join("probe-entered").exists() {
            assert!(start.elapsed() < Duration::from_secs(3));
            thread::sleep(Duration::from_millis(10));
        }
        manager.kill_all_blocking();
        assert!(recovery.join().unwrap().is_err());
        assert_eq!(
            std::fs::read_to_string(config.join("invocations"))
                .unwrap()
                .lines()
                .count(),
            2
        );
        assert!(
            manager
                .resume_agent(info.id, "resume_fixture", uuid, true)
                .is_err()
        );
        assert_eq!(
            manager
                .saved("resume_fixture")
                .unwrap()
                .resume
                .unwrap()
                .session_id,
            uuid
        );
        assert!(
            String::from_utf8_lossy(&manager.saved_history("resume_fixture"))
                .contains("Server is draining")
        );
    }

    /// Local fixture benchmark. No personal shell startup files or agent state.
    /// Run with --ignored --nocapture --test-threads=1; debug timings compare
    /// only equivalent builds, and are not application/WebView measurements.
    #[test]
    #[ignore = "configurable local resource microbenchmark"]
    fn benchmark_isolated_terminal_metrics() {
        let rounds = std::env::var("CIALAI_BENCH_ROUNDS")
            .ok()
            .and_then(|s| s.parse::<usize>().ok())
            .unwrap_or(100)
            .clamp(10, 10000);
        for count in [0, 1, 10, 30] {
            let manager = TerminalManager::with_notifier(Arc::new(|_| {}));
            let shell = pty::TestShell::isolated();
            let start = Instant::now();
            for index in 0..count {
                spawn_test_shell(
                    &manager,
                    &shell,
                    &format!("bench_{index}"),
                    SubscriberKey::Webview,
                    Channel::new(|_| Ok(())),
                );
            }
            let open_ms = start.elapsed().as_secs_f64() * 1000.0;
            let idle_before = procs::usage(std::process::id());
            thread::sleep(Duration::from_millis(250));
            let idle_after = procs::usage(std::process::id());
            manager.metrics();
            let before = procs::usage(std::process::id());
            let mut elapsed = Vec::with_capacity(rounds);
            for _ in 0..rounds {
                let start = Instant::now();
                std::hint::black_box(manager.metrics());
                elapsed.push(start.elapsed().as_secs_f64() * 1000.0);
            }
            elapsed.sort_by(f64::total_cmp);
            let after = procs::usage(std::process::id());
            println!(
                "METRICS_BENCH {}",
                serde_json::json!({
                    "sessions":count, "rounds":rounds, "openMs":open_ms,
                    "meanMs":elapsed.iter().sum::<f64>() / rounds as f64,
                    "p50Ms":elapsed[rounds / 2], "p95Ms":elapsed[rounds * 95 / 100],
                    "cpuMs":before.zip(after).map(|(a,b)| b.cpu_nanos.saturating_sub(a.cpu_nanos) as f64 / 1_000_000.0),
                    "footprintBytes":after.map(|u| u.footprint),
                    "idleCpuMsPer250ms":idle_before.zip(idle_after).map(|(a,b)| b.cpu_nanos.saturating_sub(a.cpu_nanos) as f64 / 1_000_000.0),
                    "resources":fixture_resources(),
                })
            );
            manager.kill_all_blocking();
            assert_eq!(manager.live_count(), 0);
            assert!(manager.metrics().is_empty());
            thread::sleep(Duration::from_millis(100));
            println!("CLOSED_RESOURCES {}", fixture_resources());
        }
    }

    /// Prova manual da ABA-23 com o Claude Code ou o Codex instalado: abre um
    /// shell, digita `CIALAI_WATCH_KEYS`, uma lista JSON de segundo e texto, e
    /// imprime cada mudanca do turno durante `CIALAI_WATCH_SECS`. Rodar com
    /// --ignored --nocapture, fora de outra sessao de agente.
    #[cfg(unix)]
    #[test]
    #[ignore = "abre um agente de verdade, pelas variaveis CIALAI_WATCH_*"]
    fn watch_a_real_agent_turn() {
        let Ok(script) = std::env::var("CIALAI_WATCH_KEYS") else {
            return;
        };
        let mut keys: std::collections::VecDeque<(f64, String)> =
            serde_json::from_str(&script).expect("lista JSON de segundo e texto");
        let limit = std::env::var("CIALAI_WATCH_SECS")
            .ok()
            .and_then(|value| value.parse().ok())
            .unwrap_or(60.0);
        let manager = TerminalManager::with_notifier(Arc::new(|_| {}));
        let shell = pty::TestShell::isolated();
        let info = spawn_test_shell(
            &manager,
            &shell,
            "watch",
            SubscriberKey::Webview,
            Channel::new(|_| Ok(())),
        );
        let start = Instant::now();
        let mut last = String::new();
        let mut costs = Vec::new();
        while start.elapsed().as_secs_f64() < limit {
            let at = start.elapsed().as_secs_f64();
            while keys.front().is_some_and(|(due, _)| *due <= at) {
                let (_, text) = keys.pop_front().unwrap();
                manager.write(info.id, text.as_bytes()).unwrap();
            }
            let sampled = Instant::now();
            let metrics = manager.sample_metrics();
            costs.push(sampled.elapsed().as_secs_f64() * 1000.0);
            let turn = metrics[0].agent_turn.as_ref();
            let line = format!(
                "{:?} background={} vigilia={} agente={:?}",
                turn.map(|turn| &turn.state),
                turn.is_some_and(|turn| turn.background),
                any_agent_busy(&metrics),
                metrics[0].agent,
            );
            if line != last {
                println!("WATCH {at:6.1}s {line}");
                last = line;
            }
            thread::sleep(Duration::from_millis(1000));
        }
        costs.sort_by(f64::total_cmp);
        println!(
            "WATCH custo da amostra: p50 {:.1} ms, p95 {:.1} ms, {} amostras",
            costs[costs.len() / 2],
            costs[costs.len() * 95 / 100],
            costs.len()
        );
        manager.kill_all_blocking();
    }

    fn fixture_resources() -> serde_json::Value {
        #[cfg(target_os = "macos")]
        {
            let mut task: libc::proc_taskinfo = unsafe { std::mem::zeroed() };
            let size = std::mem::size_of_val(&task) as i32;
            // SAFETY: task is a correctly sized proc_taskinfo output buffer.
            let read = unsafe {
                libc::proc_pidinfo(
                    std::process::id() as i32,
                    libc::PROC_PIDTASKINFO,
                    0,
                    &mut task as *mut _ as *mut libc::c_void,
                    size,
                )
            };
            serde_json::json!({"rssBytes":(read == size).then_some(task.pti_resident_size),
                "threads":(read == size).then_some(task.pti_threadnum),
                "fds":std::fs::read_dir("/dev/fd").ok().map(|fds| fds.count()),
                "childProcesses":procs::system().descendants(std::process::id()).len()})
        }
        #[cfg(not(target_os = "macos"))]
        serde_json::json!({"childProcesses":procs::system().descendants(std::process::id()).len()})
    }

    #[cfg(unix)]
    #[test]
    fn resource_agent_fixture() {
        if std::env::var("CIALAI_RESOURCE_AGENT").as_deref() != Ok("1") {
            return;
        }
        use std::io::Write;
        let mut memory = vec![0_u8; 8 * 1024 * 1024];
        for (index, page) in memory.chunks_mut(4096).enumerate() {
            page[0] = index as u8;
        }
        println!("resource-fixture-ready");
        std::io::stdout().flush().unwrap();
        let deadline = Instant::now() + Duration::from_secs(60);
        while Instant::now() < deadline {
            for byte in memory.iter_mut().step_by(4096) {
                *byte = std::hint::black_box(byte.wrapping_add(1));
            }
            thread::sleep(Duration::from_millis(10));
        }
        std::hint::black_box(memory);
    }

    #[cfg(unix)]
    #[test]
    #[ignore = "local isolated 5/10-agent resource benchmark"]
    fn benchmark_simulated_agents_and_resource_release() {
        let mut nonce = [0; 16];
        getrandom::fill(&mut nonce).unwrap();
        let root = std::env::temp_dir().join(format!(
            "cialai-resource-{:032x}",
            u128::from_le_bytes(nonce)
        ));
        std::fs::create_dir_all(&root).unwrap();
        let exe = root.join("codex");
        std::os::unix::fs::symlink(std::env::current_exe().unwrap(), &exe).unwrap();
        let cycles = std::env::var("CIALAI_NATIVE_SOAK_CYCLES")
            .ok()
            .and_then(|s| s.parse::<usize>().ok())
            .unwrap_or(2)
            .clamp(1, 100);
        for cycle in 0..cycles {
            for count in [5, 10] {
                let baseline = fixture_resources();
                let manager =
                    TerminalManager::with_notifier(Arc::new(|_| {})).with_home(root.clone());
                struct Cleanup(TerminalManager);
                impl Drop for Cleanup {
                    fn drop(&mut self) {
                        self.0.kill_all_blocking();
                    }
                }
                let _cleanup = Cleanup(manager.clone());
                let shell = pty::TestShell::isolated();
                for i in 0..count {
                    let info = spawn_test_shell(
                        &manager,
                        &shell,
                        &format!("agent_fixture_{i}"),
                        SubscriberKey::Webview,
                        Channel::new(|_| Ok(())),
                    );
                    let command = format!(
                        "CIALAI_RESOURCE_AGENT=1 {} --exact workspace::terminal::tests::resource_agent_fixture --nocapture\n",
                        resume::shell_quote(exe.to_str().unwrap(), ShellFlavor::Posix)
                    );
                    manager.write(info.id, command.as_bytes()).unwrap();
                }
                let start = Instant::now();
                while procs::system().descendants(std::process::id()).len() < count * 2 {
                    assert!(start.elapsed() < Duration::from_secs(5));
                    thread::sleep(Duration::from_millis(20));
                }
                thread::sleep(Duration::from_millis(250));
                let before = procs::usage(std::process::id()).unwrap();
                let start = Instant::now();
                for _ in 0..10 {
                    manager.sample_metrics();
                    thread::sleep(Duration::from_millis(100));
                }
                let elapsed = start.elapsed();
                let after = procs::usage(std::process::id()).unwrap();
                let live = fixture_resources();
                manager.kill_all_blocking();
                assert_eq!(manager.live_count(), 0);
                thread::sleep(Duration::from_millis(500));
                let released = fixture_resources();
                assert!(
                    procs::system().descendants(std::process::id()).is_empty(),
                    "fixture process survived close"
                );
                println!(
                    "AGENT_RESOURCE_BENCH {}",
                    serde_json::json!({"cycle":cycle,"agents":count,"baseline":baseline,"live":live,"released":released,
                    "samplingWallMs":elapsed.as_secs_f64()*1000.0,"samplingCpuMs":(after.cpu_nanos-before.cpu_nanos) as f64/1_000_000.0})
                );
            }
        }
        std::fs::remove_dir_all(root).unwrap();
    }

    fn spawn_test_shell(
        manager: &TerminalManager,
        shell: &pty::TestShell,
        tag: &str,
        key: SubscriberKey,
        channel: Channel,
    ) -> TerminalInfo {
        let prefs = manager.prefs.get();
        manager
            .spawn_for_with_spec(
                shell.cwd(),
                80,
                24,
                CursorPosition::default(),
                tag,
                key,
                channel,
                shell.spec(),
                &prefs,
            )
            .expect("spawn")
    }

    #[test]
    fn mobile_presentation_accepts_default_color_and_rejects_wrong_types() {
        let value = serde_json::json!({"name":"Codex", "subtitle":"Projeto", "color":null, "pinned":true, "order":3});
        assert!(serde_json::from_value::<TerminalPresentation>(value.clone()).is_ok());
        for (field, wrong) in [
            ("name", serde_json::json!(4)),
            ("pinned", serde_json::json!("true")),
            ("order", serde_json::json!(-1)),
            ("color", serde_json::json!([])),
        ] {
            let mut malformed = value.clone();
            malformed[field] = wrong;
            assert!(serde_json::from_value::<TerminalPresentation>(malformed).is_err());
        }
        let mut extra = value.clone();
        extra["owner"] = serde_json::json!("remote");
        assert!(serde_json::from_value::<TerminalPresentation>(extra).is_err());

        // O icone e opcional na entrada, para clientes anteriores ao campo, e
        // sai sempre, `null` quando o card usa o icone padrao.
        let old = serde_json::from_value::<TerminalPresentation>(value.clone()).unwrap();
        assert_eq!(old.icon, None);
        assert_eq!(
            serde_json::to_value(&old).unwrap()["icon"],
            serde_json::Value::Null
        );
        let mut with_icon = value.clone();
        with_icon["icon"] = serde_json::json!("git-branch");
        let parsed = serde_json::from_value::<TerminalPresentation>(with_icon).unwrap();
        assert_eq!(parsed.icon.as_deref(), Some("git-branch"));
        let mut wrong_icon = value;
        wrong_icon["icon"] = serde_json::json!(7);
        assert!(serde_json::from_value::<TerminalPresentation>(wrong_icon).is_err());
    }

    #[test]
    fn mobile_view_serializes_passive_resizes_and_remote_renewals() {
        let manager = TerminalManager::with_notifier(Arc::new(|_| {}));
        struct Cleanup(TerminalManager);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                self.0.kill_all_blocking();
            }
        }
        let _cleanup = Cleanup(manager.clone());
        let shell = pty::TestShell::isolated();
        let id = spawn_test_shell(
            &manager,
            &shell,
            "resize-isolated",
            SubscriberKey::Webview,
            Channel::new(|_| Ok(())),
        )
        .id;
        let key = SubscriberKey::Remote(8);
        assert!(manager.subscribed_cwd(id, key).is_err());
        manager
            .attach_for(id, key, Channel::new(|_| Ok(())))
            .unwrap();
        assert_eq!(
            manager.subscribed_cwd(id, key).unwrap(),
            crate::platform::to_portable(shell.cwd())
        );
        let view = manager.view_claim(id, key, 40, 20).unwrap();
        let local = manager.clone();
        let resize = thread::spawn(move || {
            for _ in 0..100 {
                local.resize(id, 150, 40).unwrap();
            }
        });
        for _ in 0..100 {
            manager.view_renew(id, key, view.lease_id, 45, 21).unwrap();
        }
        resize.join().unwrap();
        let remote = manager.list()[0].view.clone().unwrap();
        assert_eq!(
            (remote.cols, remote.rows, remote.lease_id),
            (45, 21, view.lease_id)
        );
        assert_eq!(remote.revision, view.revision + 100);
        let restored = manager.view_release(id, key, view.lease_id).unwrap();
        assert_eq!((restored.cols, restored.rows), (150, 40));
        manager.resize(id, 160, 42).unwrap();
        let local = manager.list()[0].view.clone().unwrap();
        assert_eq!(local.lease_id, restored.lease_id);
        assert!(local.revision > restored.revision);
        manager.detach(id, key).unwrap();
        assert!(manager.subscribed_cwd(id, key).is_err());
    }

    #[test]
    fn same_size_requests_never_reach_the_pty() {
        let manager = TerminalManager::with_notifier(Arc::new(|_| {}));
        struct Cleanup(TerminalManager);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                self.0.kill_all_blocking();
            }
        }
        let _cleanup = Cleanup(manager.clone());
        let shell = pty::TestShell::isolated();
        let id = spawn_test_shell(
            &manager,
            &shell,
            "same-size-isolated",
            SubscriberKey::Webview,
            Channel::new(|_| Ok(())),
        )
        .id;
        let resizes = |manager: &TerminalManager| manager.lock().sessions[&id].pty_resizes;
        let (cols, rows) = {
            let list = manager.list();
            (list[0].cols, list[0].rows)
        };
        let local = manager
            .view_claim(id, SubscriberKey::Webview, cols, rows)
            .unwrap();
        for _ in 0..20 {
            manager
                .view_renew(id, SubscriberKey::Webview, local.lease_id, cols, rows)
                .unwrap();
        }
        manager.resize(id, cols, rows).unwrap();
        assert_eq!(
            resizes(&manager),
            0,
            "a renovacao no mesmo tamanho nao pede nada ao PTY"
        );

        let (wide, tall) = (cols + 10, rows + 2);
        let renewed = manager
            .view_renew(id, SubscriberKey::Webview, local.lease_id, wide, tall)
            .unwrap();
        assert_eq!((renewed.cols, renewed.rows), (wide, tall));
        assert_eq!(resizes(&manager), 1, "tamanho novo chega ao PTY");

        let remote = SubscriberKey::Remote(9);
        manager
            .attach_for(id, remote, Channel::new(|_| Ok(())))
            .unwrap();
        let lease = manager.view_claim(id, remote, wide, tall).unwrap();
        manager.view_release(id, remote, lease.lease_id).unwrap();
        assert_eq!(
            resizes(&manager),
            1,
            "posse remota e devolucao no mesmo tamanho tambem nao"
        );
        let size = manager.lock().sessions[&id].master.get_size().unwrap();
        assert_eq!(
            (size.cols, size.rows),
            (wide, tall),
            "o PTY tem o tamanho que a vista anuncia"
        );
    }

    #[test]
    fn mobile_view_ownership_restores_local_size_and_rejects_stale_leases() {
        let manager = TerminalManager::with_notifier(Arc::new(|_| {}));
        struct Cleanup(TerminalManager);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                self.0.kill_all_blocking();
            }
        }
        let _cleanup = Cleanup(manager.clone());
        let shell = pty::TestShell::isolated();
        let id = spawn_test_shell(
            &manager,
            &shell,
            "mobile-isolated",
            SubscriberKey::Webview,
            Channel::new(|_| Ok(())),
        )
        .id;
        let a = SubscriberKey::Remote(1);
        let b = SubscriberKey::Remote(2);
        assert!(manager.view_claim(id, a, 40, 20).is_err());
        for key in [a, b] {
            manager
                .attach_for(id, key, Channel::new(|_| Ok(())))
                .unwrap();
        }
        let first = manager.view_claim(id, a, 40, 20).unwrap();
        manager.resize(id, 120, 35).unwrap();
        assert_eq!((manager.list()[0].cols, manager.list()[0].rows), (40, 20));
        let second = manager.view_claim(id, b, 50, 21).unwrap();
        assert!(second.lease_id > first.lease_id && second.revision > first.revision);
        assert!(manager.view_renew(id, a, first.lease_id, 60, 22).is_err());
        assert!(manager.view_release(id, a, first.lease_id).is_err());
        let renewed = manager.view_renew(id, b, second.lease_id, 60, 22).unwrap();
        assert_eq!(renewed.lease_id, second.lease_id);
        assert!(renewed.revision > second.revision);
        manager.detach_all(b);
        let restored = manager.list()[0].view.clone().unwrap();
        assert_eq!(
            (restored.cols, restored.rows, restored.owner.as_str()),
            (120, 35, "local")
        );
        assert!(manager.view_renew(id, b, second.lease_id, 60, 22).is_err());
        let third = manager.view_claim(id, a, 40, 20).unwrap();
        let local = manager
            .view_claim(id, SubscriberKey::Webview, 100, 30)
            .unwrap();
        assert!(local.lease_id > third.lease_id);
        assert!(manager.view_renew(id, a, third.lease_id, 60, 22).is_err());
        assert!(manager.view_claim(id, a, 501, 20).is_err());
        assert!(manager.view_claim(id, a, 40, 301).is_err());
    }

    #[test]
    fn mobile_view_expires_on_server_without_api_calls() {
        let (tx, rx) = mpsc::channel();
        let manager = TerminalManager::with_notifiers(
            Arc::new(|_| {}),
            Arc::new(move |view| {
                let _ = tx.send(view);
            }),
        );
        struct Cleanup(TerminalManager);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                self.0.kill_all_blocking();
            }
        }
        let _cleanup = Cleanup(manager.clone());
        let shell = pty::TestShell::isolated();
        let id = spawn_test_shell(
            &manager,
            &shell,
            "expiry-isolated",
            SubscriberKey::Webview,
            Channel::new(|_| Ok(())),
        )
        .id;
        let key = SubscriberKey::Remote(7);
        manager
            .attach_for(id, key, Channel::new(|_| Ok(())))
            .unwrap();
        manager.view_claim(id, key, 40, 20).unwrap();
        assert_eq!(
            rx.recv_timeout(Duration::from_secs(1)).unwrap().owner,
            "remote"
        );
        manager.lock().sessions.get_mut(&id).unwrap().view_deadline =
            Some(Instant::now() - Duration::from_secs(1));
        let released = rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(
            (released.owner.as_str(), released.cols, released.rows),
            ("local", 80, 24)
        );
    }

    fn sink() -> (Channel, Receiver<InvokeResponseBody>) {
        let (tx, rx) = mpsc::channel();
        (
            Channel::new(move |body| {
                tx.send(body).unwrap();
                Ok(())
            }),
            rx,
        )
    }

    #[test]
    fn two_subscribers_receive_the_same_output() {
        let (local, a) = sink();
        let (remote, b) = sink();
        let link = OutputLink::new(local);
        link.attach(SubscriberKey::Remote(7), remote);
        let _ = b.recv().unwrap(); // empty replay marker
        link.send(InvokeResponseBody::Raw(b"shared".to_vec()));
        for rx in [a, b] {
            assert!(
                matches!(rx.recv().unwrap(), InvokeResponseBody::Raw(data) if data == b"shared")
            );
        }
    }

    #[test]
    fn attach_replays_the_scrollback_with_offset() {
        let link = OutputLink::new(Channel::new(|_| Ok(())));
        link.send(InvokeResponseBody::Raw(vec![b'a'; 300_000]));
        let (remote, rx) = sink();
        link.attach(SubscriberKey::Remote(2), remote);
        let InvokeResponseBody::Json(marker) = rx.recv().unwrap() else {
            panic!("replay marker");
        };
        let marker: serde_json::Value = serde_json::from_str(&marker).unwrap();
        assert_eq!(marker["offset"], 37_856);
        assert_eq!(marker["length"], 262_144);
        assert!(
            matches!(rx.recv().unwrap(), InvokeResponseBody::Raw(data) if data == vec![b'a'; 262_144])
        );
        link.send(InvokeResponseBody::Raw(b"next".to_vec()));
        assert!(matches!(rx.recv().unwrap(), InvokeResponseBody::Raw(data) if data == b"next"));
    }

    /// Quem religa dizendo ate onde ja recebeu ganha so o que falta. Um
    /// deslocamento fora do historico devolve o historico inteiro.
    #[test]
    fn attach_from_an_offset_replays_only_the_missing_tail() {
        let replay = |link: &OutputLink, key: u64, have: Option<u64>| {
            let (remote, rx) = sink();
            link.attach_from(SubscriberKey::Remote(key), remote, have);
            let InvokeResponseBody::Json(marker) = rx.recv().unwrap() else {
                panic!("replay marker");
            };
            let marker: serde_json::Value = serde_json::from_str(&marker).unwrap();
            let length = marker["length"].as_u64().unwrap();
            let data = if length == 0 {
                Vec::new()
            } else {
                let InvokeResponseBody::Raw(data) = rx.recv().unwrap() else {
                    panic!("replay bytes");
                };
                data
            };
            assert_eq!(data.len() as u64, length);
            (marker["offset"].as_u64().unwrap(), data)
        };

        let link = OutputLink::new(Channel::new(|_| Ok(())));
        link.send(InvokeResponseBody::Raw(vec![b'a'; 300_000]));
        link.send(InvokeResponseBody::Raw(b"tail".to_vec()));
        // O historico guarda de 37_860 a 300_004.
        assert_eq!(replay(&link, 1, Some(300_000)), (300_000, b"tail".to_vec()));
        assert_eq!(replay(&link, 2, Some(300_004)), (300_004, Vec::new()));
        let whole = 262_144;
        for outside in [None, Some(0), Some(37_859), Some(300_005)] {
            let (offset, data) = replay(&link, 3, outside);
            assert_eq!((offset, data.len()), (37_860, whole), "have {outside:?}");
        }
        let (offset, data) = replay(&link, 4, Some(37_860));
        assert_eq!((offset, data.len()), (37_860, whole));

        // A conta de bytes em voo segue o replay reduzido: confirmar o que
        // chegou libera o assinante por inteiro.
        let (remote, rx) = sink();
        link.attach_from(SubscriberKey::Remote(9), remote, Some(300_000));
        let _ = rx.recv().unwrap();
        let _ = rx.recv().unwrap();
        assert_eq!(
            lock(&link.state).subscribers[&SubscriberKey::Remote(9)].in_flight,
            4
        );
    }

    /// O replay nao pode carregar consulta nenhuma, nem a que chegou cortada
    /// entre dois trechos; ao vivo a mesma saida passa intacta.
    #[test]
    fn replay_neutralizes_terminal_queries_even_when_split_between_chunks() {
        let (local, live) = sink();
        let link = OutputLink::new(local);
        let chunks: [&[u8]; 3] = [
            b"prompt \x1b[6n\x1b[",
            b"c\x1b]11;?",
            b"\x1b\\ \x1b[>0c\x1b[?25l fim",
        ];
        let mut seen = Vec::new();
        for chunk in chunks {
            link.send(InvokeResponseBody::Raw(chunk.to_vec()));
            let InvokeResponseBody::Raw(data) = live.recv().unwrap() else {
                panic!("saida ao vivo");
            };
            assert_eq!(data, chunk);
            seen.extend_from_slice(chunk);
        }
        let (remote, rx) = sink();
        link.attach(SubscriberKey::Remote(4), remote);
        let InvokeResponseBody::Json(marker) = rx.recv().unwrap() else {
            panic!("replay marker");
        };
        let marker: serde_json::Value = serde_json::from_str(&marker).unwrap();
        assert_eq!(marker["offset"], 0);
        assert_eq!(marker["length"], seen.len() as u64);
        let InvokeResponseBody::Raw(replay) = rx.recv().unwrap() else {
            panic!("replay");
        };
        assert_eq!(replay.len(), seen.len());
        for query in TERMINAL_QUERIES {
            assert!(
                !replay.windows(query.len()).any(|window| window == *query),
                "{query:?}"
            );
        }
        let visible: Vec<u8> = replay.iter().copied().filter(|byte| *byte != 0).collect();
        assert_eq!(visible, b"prompt  \x1b[?25l fim");
        // Um comeco de consulta que nao se completa volta a valer como saida.
        link.send(InvokeResponseBody::Raw(b"\x1b[".to_vec()));
        link.send(InvokeResponseBody::Raw(b"1;1H".to_vec()));
        let (again, rx) = sink();
        link.attach(SubscriberKey::Remote(5), again);
        let _ = rx.recv().unwrap();
        let InvokeResponseBody::Raw(replay) = rx.recv().unwrap() else {
            panic!("replay");
        };
        assert!(replay.ends_with(b"\x1b[1;1H"));
    }

    #[test]
    fn remote_that_never_acks_is_detached_and_shell_keeps_going() {
        let (remote, rx) = sink();
        let link = OutputLink::with_subscriber(SubscriberKey::Remote(9), remote);
        link.send(InvokeResponseBody::Raw(vec![0; HIGH_WATER + 1]));
        let started = Instant::now();
        assert!(link.wait_for_room(1));
        assert!(started.elapsed() >= REMOTE_LAG_GRACE);
        assert!(started.elapsed() < REMOTE_LAG_GRACE + Duration::from_secs(2));
        let _ = rx.recv().unwrap();
        assert!(
            matches!(rx.recv().unwrap(), InvokeResponseBody::Json(data) if data.contains("lagged"))
        );
        assert!(link.wait_for_room(1));
    }

    #[test]
    fn synchronous_remote_ack_does_not_deadlock_delivery() {
        let link = Arc::new(OutputLink::new(Channel::new(|_| Ok(()))));
        let target = Arc::downgrade(&link);
        link.attach(
            SubscriberKey::Webview,
            Channel::new(move |body| {
                if let InvokeResponseBody::Raw(bytes) = body {
                    target
                        .upgrade()
                        .unwrap()
                        .ack_for(SubscriberKey::Webview, bytes.len());
                }
                Ok(())
            }),
        );
        let (tx, rx) = mpsc::channel();
        thread::spawn(move || {
            link.send(InvokeResponseBody::Raw(vec![0; HIGH_WATER + 1]));
            tx.send(link.wait_for_room(1)).unwrap();
        });
        assert!(rx.recv_timeout(Duration::from_secs(2)).unwrap());
    }

    #[test]
    fn remote_ack_cannot_release_a_stalled_webview() {
        let link = Arc::new(OutputLink::new(Channel::new(|_| Ok(()))));
        link.attach(SubscriberKey::Remote(8), Channel::new(|_| Ok(())));
        link.send(InvokeResponseBody::Raw(vec![0; HIGH_WATER + 1]));
        link.ack_for(SubscriberKey::Remote(8), HIGH_WATER + 1);
        let waiting = link.clone();
        let (tx, rx) = mpsc::channel();
        thread::spawn(move || tx.send(waiting.wait_for_room(1)).unwrap());
        assert!(rx.recv_timeout(Duration::from_millis(100)).is_err());
        link.ack_for(SubscriberKey::Webview, HIGH_WATER + 1);
        assert!(rx.recv_timeout(Duration::from_secs(1)).unwrap());
    }

    #[test]
    fn replay_and_live_output_never_overlap_during_concurrent_attach() {
        let link = Arc::new(OutputLink::new(Channel::new(|_| Ok(()))));
        let writer = link.clone();
        let barrier = Arc::new(std::sync::Barrier::new(2));
        let start = barrier.clone();
        let thread = thread::spawn(move || {
            start.wait();
            for number in 0..1000u32 {
                writer.send(InvokeResponseBody::Raw(number.to_be_bytes().to_vec()));
            }
        });
        let (channel, rx) = sink();
        barrier.wait();
        link.attach(SubscriberKey::Remote(3), channel);
        thread.join().unwrap();
        let mut bytes = Vec::new();
        let mut marker_seen = false;
        for frame in rx.try_iter() {
            match frame {
                InvokeResponseBody::Json(text) => {
                    assert!(!marker_seen);
                    marker_seen = true;
                    assert_eq!(
                        serde_json::from_str::<serde_json::Value>(&text).unwrap()["offset"],
                        0
                    );
                }
                InvokeResponseBody::Raw(data) => {
                    assert!(marker_seen);
                    bytes.extend(data);
                }
            }
        }
        let values: Vec<_> = bytes
            .chunks_exact(4)
            .map(|chunk| u32::from_be_bytes(chunk.try_into().unwrap()))
            .collect();
        assert_eq!(values, (0..1000).collect::<Vec<_>>());
    }

    #[test]
    fn detach_all_removes_a_connection_from_every_session() {
        let manager = TerminalManager::with_notifier(Arc::new(|_| {}));
        struct Cleanup(TerminalManager);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                self.0.kill_all_blocking();
            }
        }
        let _cleanup = Cleanup(manager.clone());
        let shell = pty::TestShell::isolated();
        let first = spawn_test_shell(
            &manager,
            &shell,
            "isolated-one",
            SubscriberKey::Remote(4),
            Channel::new(|_| Ok(())),
        );
        let second = spawn_test_shell(
            &manager,
            &shell,
            "isolated-two",
            SubscriberKey::Remote(4),
            Channel::new(|_| Ok(())),
        );
        manager
            .attach_for(first.id, SubscriberKey::Remote(5), Channel::new(|_| Ok(())))
            .unwrap();
        assert!(manager.has_subscriber(first.id, SubscriberKey::Remote(4)));
        assert!(manager.has_subscriber(second.id, SubscriberKey::Remote(4)));
        manager.detach_all(SubscriberKey::Remote(4));
        for id in [first.id, second.id] {
            assert!(!manager.has_subscriber(id, SubscriberKey::Remote(4)));
            let (link, _) = manager.output(id).unwrap();
            assert!(
                !lock(&link.state)
                    .subscribers
                    .contains_key(&SubscriberKey::Remote(4))
            );
            assert!(
                !lock(&link.state)
                    .subscribers
                    .contains_key(&SubscriberKey::Webview)
            );
            manager.write(id, &shell.print("isolated")).unwrap();
        }
        assert!(
            lock(&manager.output(first.id).unwrap().0.state)
                .subscribers
                .contains_key(&SubscriberKey::Remote(5))
        );
        assert!(manager.has_subscriber(first.id, SubscriberKey::Remote(5)));
        assert!(!manager.has_subscriber(u32::MAX, SubscriberKey::Remote(5)));
        assert_eq!(manager.list().len(), 2);
    }

    #[test]
    fn inherited_agent_markers_are_recognised() {
        assert!(is_inherited_agent_marker("CLAUDECODE"));
        assert!(is_inherited_agent_marker("CLAUDE_CODE_CHILD_SESSION"));
        assert!(is_inherited_agent_marker("CLAUDE_CODE_SESSION_ID"));
        assert!(is_inherited_agent_marker("CLAUDE_PID"));
        assert!(is_inherited_agent_marker("CODEX_SANDBOX_NETWORK_DISABLED"));
        assert!(!is_inherited_agent_marker("CLAUDE_HOME"));
        assert!(!is_inherited_agent_marker("CLAUDE_CONFIG_DIR"));
        assert!(!is_inherited_agent_marker("CODEX_HOME"));
        assert!(!is_inherited_agent_marker("PATH"));
    }
    use std::sync::mpsc::channel;

    #[test]
    fn configured_path_prefix_wins() {
        let mut prefs = Preferences::default();
        let home = std::env::temp_dir();
        let prefix = home.join("cialai-test-bin");
        prefs.terminal.path_prefix = vec![prefix.to_string_lossy().into_owned()];
        let path = platform::path_env(&prefs, &home);
        assert_eq!(
            std::env::split_paths(&path).next().as_deref(),
            Some(prefix.as_path())
        );
    }

    /// Perguntas de cursor que chegam ao canal depois da abertura, quando o gerenciador
    /// já respondeu a primeira. No app quem responde a essas é o xterm à vista; aqui o
    /// leitor responde como ele e escreve no log da CI quantas vieram em cada teste.
    struct LaterCursorQueries {
        name: &'static str,
        manager: TerminalManager,
        id: u32,
        answered: usize,
        tail: Vec<u8>,
    }

    impl LaterCursorQueries {
        fn new(name: &'static str, manager: &TerminalManager, id: u32) -> Self {
            Self {
                name,
                manager: manager.clone(),
                id,
                answered: 0,
                tail: Vec::new(),
            }
        }

        fn observe(&mut self, bytes: &[u8]) {
            let mut window = std::mem::take(&mut self.tail);
            window.extend_from_slice(bytes);
            let asked = window
                .windows(4)
                .filter(|candidate| *candidate == b"\x1b[6n")
                .count();
            for _ in 0..asked {
                let _ = self.manager.write(self.id, b"\x1b[1;1R");
                self.answered += 1;
                // Fora da captura do libtest, para aparecer no log mesmo com o teste verde.
                let _ = writeln!(
                    std::io::stderr(),
                    "[cialai-test] {}: pergunta de cursor {} depois da abertura",
                    self.name,
                    self.answered
                );
            }
            let keep = window.len().min(3);
            self.tail = window[window.len() - keep..].to_vec();
        }
    }

    /// Espera o texto aparecer duas vezes, no eco do comando e na saída. No Windows a
    /// saída de um comando seguido de exit na mesma linha pode se perder quando o ConPTY
    /// fecha, então o teste só sai depois de ver o texto.
    /// Espera a resposta do shell aparecer na saida.
    fn collect_until_printed(
        rx: &Receiver<InvokeResponseBody>,
        queries: &mut LaterCursorQueries,
        output: &mut Vec<u8>,
        text: &str,
    ) -> bool {
        let deadline = Instant::now() + Duration::from_secs(20);
        while Instant::now() < deadline {
            if answered(output, text) {
                return true;
            }
            match rx.recv_timeout(Duration::from_millis(200)) {
                Ok(InvokeResponseBody::Raw(bytes)) => {
                    queries.observe(&bytes);
                    output.extend_from_slice(&bytes);
                }
                Ok(InvokeResponseBody::Json(_)) | Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => break,
            }
        }
        false
    }

    /// A resposta e a linha que comeca pelo texto.
    ///
    /// Contar aparicoes nao distingue pergunta de resposta, porque o terminal
    /// ecoa o que foi escrito e um shell que ainda estava abrindo redesenha a
    /// mesma linha depois do prompt, as vezes pela metade: o eco sozinho ja da
    /// duas aparicoes e o teste segue antes da resposta chegar. Olhar so o
    /// comeco da linha tambem nao basta, porque o `dash` escreve o prompt e a
    /// resposta na mesma linha. Entao o texto tem que abrir a linha, ou abrir o
    /// que vem logo depois do fim de um prompt.
    fn answered(output: &[u8], text: &str) -> bool {
        visible_lines(&String::from_utf8_lossy(output))
            .iter()
            .any(|line| opens_the_line(line, text))
    }

    fn opens_the_line(line: &str, text: &str) -> bool {
        let line = line.trim_start();
        if line.starts_with(text) {
            return true;
        }
        // Fim de prompt: `$ ` e `# ` do POSIX, `>` do `cmd`. O espaco depois do
        // cifrao evita confundir com `$VARIAVEL` dentro do comando ecoado.
        ["$ ", "# ", ">"]
            .iter()
            .filter_map(|mark| line.find(mark).map(|at| at + mark.len()))
            .min()
            .is_some_and(|at| line[at..].trim_start().starts_with(text))
    }

    /// Quebra a saida crua nas linhas que ela mostra.
    ///
    /// Tira as sequencias de escape e trata a que move o cursor como quebra de
    /// linha, porque o `cmd` posiciona o cursor em vez de escrever uma quebra e
    /// sem isso o banner, o prompt e a resposta virariam uma linha so.
    fn visible_lines(text: &str) -> Vec<String> {
        let mut lines = vec![String::new()];
        let mut chars = text.chars().peekable();
        while let Some(ch) = chars.next() {
            if ch == '\n' || ch == '\r' {
                lines.push(String::new());
                continue;
            }
            if ch != '\u{1b}' {
                lines.last_mut().expect("sempre ha uma linha").push(ch);
                continue;
            }
            match chars.next() {
                // CSI: parametros ate um final entre `@` e `~`. `H` e `f`
                // posicionam o cursor, o que na pratica abre outra linha.
                Some('[') => {
                    let mut last = '\0';
                    for next in chars.by_ref() {
                        if ('\u{40}'..='\u{7e}').contains(&next) {
                            last = next;
                            break;
                        }
                    }
                    if last == 'H' || last == 'f' {
                        lines.push(String::new());
                    }
                }
                // OSC: termina em BEL ou em ESC seguido de barra invertida.
                Some(']') => {
                    while let Some(next) = chars.next() {
                        if next == '\u{7}' {
                            break;
                        }
                        if next == '\u{1b}' {
                            chars.next();
                            break;
                        }
                    }
                }
                _ => {}
            }
        }
        lines
    }

    /// A regra de `answered` vale contra saida gravada de verdade, de cada
    /// shell que a suite abre. As tres transcricoes vieram de execucao real: o
    /// `cmd` do runner `windows-2022`, o `dash` do Ubuntu e o `bash` que o
    /// macOS instala como `/bin/sh`. Sem elas, cada engano sobre eco, prompt e
    /// redesenho de linha so aparece uma plataforma por vez, e cada volta custa
    /// uma rodada inteira de CI.
    #[test]
    fn the_answer_is_told_apart_from_the_echo_in_every_shell() {
        // `cmd`: o banner, o prompt e a resposta sao separados por sequencias
        // que movem o cursor, nao por quebra de linha, e o eco do comando vem
        // colado no prompt.
        let cmd = concat!(
            "\u{1b}[m\u{1b}]0;C:\\Windows\\system32\\cmd.exe\u{7}\u{1b}[?25h\u{1b}[?25l",
            "Microsoft Windows [Version 10.0.20348.5622]\r\n",
            "(c) Microsoft Corporation. All rights reserved.",
            "\u{1b}[4;1HC:\\Users\\RUNNER~1\\AppData\\Local\\Temp>echo pty-ok-42\r\n",
            "pty-ok-42",
            "\u{1b}[7;1HC:\\Users\\RUNNER~1\\AppData\\Local\\Temp>",
        );
        assert!(answered(cmd.as_bytes(), "pty-ok-42"), "cmd: {cmd:?}");

        // `dash`: o eco sai numa linha propria e o prompt abre a linha da
        // resposta.
        let dash = "printf '%s\\n' 'pty-ok-42'\r\n$ pty-ok-42\r\n$ ";
        assert!(answered(dash.as_bytes(), "pty-ok-42"), "dash: {dash:?}");

        // `bash`: redesenha a linha depois de escrever o prompt, entao o eco
        // aparece duas vezes, a segunda as vezes pela metade.
        let bash_half = concat!(
            "echo \"casa=[$CODEX_HOME]\"\r\n",
            "\u{1b}[?1034hsh-3.2$ echo \"casa=[",
        );
        assert!(
            !answered(bash_half.as_bytes(), "casa=["),
            "o eco do bash nao pode passar por resposta: {bash_half:?}"
        );
        let bash = format!("{bash_half}$CODEX_HOME]\"\r\ncasa=[]\r\nsh-3.2$ ");
        assert!(answered(bash.as_bytes(), "casa=["), "bash: {bash:?}");

        // O eco sozinho nunca conta, em nenhum dos tres.
        for eco in [
            "C:\\Users\\RUNNER~1>echo pty-ok-42\r\n",
            "printf '%s\\n' 'pty-ok-42'\r\n",
            "$ echo idade-da-saida\r\n",
        ] {
            assert!(
                !answered(eco.as_bytes(), "pty-ok-42")
                    && !answered(eco.as_bytes(), "idade-da-saida"),
                "so eco: {eco:?}"
            );
        }
    }

    /// Esvazia o canal em segundo plano e devolve a mensagem de fim quando ela chega.
    fn drain_until_exit_in_background(
        rx: Receiver<InvokeResponseBody>,
        mut queries: LaterCursorQueries,
    ) -> thread::JoinHandle<Option<serde_json::Value>> {
        thread::spawn(move || {
            let deadline = Instant::now() + Duration::from_secs(60);
            while Instant::now() < deadline {
                match rx.recv_timeout(Duration::from_millis(200)) {
                    Ok(InvokeResponseBody::Raw(bytes)) => queries.observe(&bytes),
                    Err(RecvTimeoutError::Timeout) => {}
                    Ok(InvokeResponseBody::Json(json)) => {
                        let value: serde_json::Value = serde_json::from_str(&json).unwrap();
                        if value["type"] == "exit" {
                            return Some(value);
                        }
                    }
                    Err(RecvTimeoutError::Disconnected) => break,
                }
            }
            None
        })
    }

    fn collect_until_exit(
        rx: &Receiver<InvokeResponseBody>,
        queries: &mut LaterCursorQueries,
    ) -> (Vec<u8>, Option<serde_json::Value>) {
        let mut output = Vec::new();
        let deadline = Instant::now() + Duration::from_secs(20);
        while Instant::now() < deadline {
            match rx.recv_timeout(Duration::from_millis(200)) {
                Ok(InvokeResponseBody::Raw(bytes)) => {
                    queries.observe(&bytes);
                    output.extend_from_slice(&bytes);
                }
                Ok(InvokeResponseBody::Json(json)) => {
                    let value: serde_json::Value = serde_json::from_str(&json).unwrap();
                    if value["type"] == "exit" {
                        return (output, Some(value));
                    }
                }
                Err(RecvTimeoutError::Timeout) => continue,
                Err(RecvTimeoutError::Disconnected) => break,
            }
        }
        (output, None)
    }

    /// Pasta temporaria propria deste teste, sempre sintetica: nenhum
    /// registro ou credencial real e lido aqui.
    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "cialai-turno-{name}-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn claude_record_at(dir: &Path, pid: u32, body: serde_json::Value) -> PathBuf {
        let sessions = dir.join("sessions");
        std::fs::create_dir_all(&sessions).unwrap();
        let path = sessions.join(format!("{pid}.json"));
        std::fs::write(&path, body.to_string()).unwrap();
        path
    }

    fn rollout_at(dir: &Path, name: &str, events: &[&str]) -> PathBuf {
        let day = dir.join("sessions/2026/09/18");
        std::fs::create_dir_all(&day).unwrap();
        let path = day.join(name);
        let body = events
            .iter()
            .map(|kind| format!("{{\"type\":\"event_msg\",\"payload\":{{\"type\":\"{kind}\"}}}}"))
            .collect::<Vec<_>>()
            .join("\n");
        std::fs::write(&path, format!("{body}\n")).unwrap();
        path
    }

    #[test]
    fn the_claude_record_decides_the_turn_and_only_a_stamped_idle_counts_as_answered() {
        let dir = scratch("claude");
        let started = 1_789_000_000_000u64;

        let busy = claude_record_at(
            &dir,
            11,
            serde_json::json!({"pid":11,"cwd":"/p","status":"busy","startedAt":started,"statusUpdatedAt":started + 500}),
        );
        let turn = turn_of(&AgentEvidence::ClaudeRecord(busy)).expect("turno");
        assert_eq!(turn.state, agent_state::TurnState::Busy);
        assert_eq!(turn.since_ms, started + 500);

        let waiting = claude_record_at(
            &dir,
            12,
            serde_json::json!({"pid":12,"cwd":"/p","status":"waiting","waitingFor":"permission","startedAt":started,"statusUpdatedAt":started + 900}),
        );
        let turn = turn_of(&AgentEvidence::ClaudeRecord(waiting)).expect("turno");
        assert_eq!(turn.state, agent_state::TurnState::Waiting);
        assert_eq!(turn.waiting_for.as_deref(), Some("permission"));

        // Sessao recem aberta: o carimbo de estado e o proprio inicio.
        let fresh = claude_record_at(
            &dir,
            13,
            serde_json::json!({"pid":13,"cwd":"/p","status":"idle","startedAt":started}),
        );
        assert_eq!(
            turn_of(&AgentEvidence::ClaudeRecord(fresh)).map(|turn| turn.state),
            Some(agent_state::TurnState::Idle)
        );

        // Mesmo `idle`, mas depois de um turno: o carimbo andou.
        let answered = claude_record_at(
            &dir,
            14,
            serde_json::json!({"pid":14,"cwd":"/p","status":"idle","startedAt":started,"statusUpdatedAt":started + 60_000}),
        );
        assert_eq!(
            turn_of(&AgentEvidence::ClaudeRecord(answered)).map(|turn| turn.state),
            Some(agent_state::TurnState::Done)
        );

        // Registro que nao diz nada que se entenda nao vira turno nenhum.
        let mute = claude_record_at(
            &dir,
            15,
            serde_json::json!({"pid":15,"cwd":"/p","entrypoint":"claude-desktop","startedAt":started}),
        );
        assert!(turn_of(&AgentEvidence::ClaudeRecord(mute)).is_none());

        let _ = std::fs::remove_dir_all(dir);
    }

    /// Processo falso para o primeiro plano: pid, pai, grupo, executavel,
    /// argumentos e ambiente.
    fn fake_proc(
        source: &procs::FakeProcs,
        pid: u32,
        ppid: u32,
        pgid: u32,
        exe: &str,
        argv: &[&str],
        env: &[(&str, &str)],
    ) {
        source.set_info(procs::ProcInfo {
            pid,
            ppid,
            pgid,
            state: ProcState::Sleeping,
            comm: procs::basename(exe),
            name: procs::basename(exe),
            start_sec: 1_790_000_000,
        });
        source.set_command(
            pid,
            CommandLine {
                exe: exe.into(),
                argv: argv.iter().map(|arg| arg.to_string()).collect(),
                env: env
                    .iter()
                    .map(|(key, value)| (key.to_string(), value.to_string()))
                    .collect(),
            },
        );
    }

    /// De ponta a ponta, pelo mesmo caminho do app: a sessao nasce com o menu
    /// de contas injetado no zsh, a pessoa digita `codex`, escolhe a conta com
    /// a seta e Enter, e as metricas que o card le trazem o agente e a conta
    /// em primeiro plano. Na 0.4.0 o card mostrava `zsh` e nenhum perfil.
    #[cfg(unix)]
    #[test]
    fn the_card_reads_the_agent_and_the_account_picked_in_the_menu() {
        use std::os::unix::fs::PermissionsExt;
        let Ok(real_zsh) = which::which("zsh") else {
            eprintln!("sem zsh neste sistema; o teste nao rodou");
            return;
        };
        let home = scratch("menu-card");
        let home = home.canonicalize().unwrap();
        // Wait for this fixture's prompt before sending input. A new zsh can
        // still be initializing its line editor when spawn returns, and an
        // empty home can invoke the distribution's first-run setup wizard.
        std::fs::write(
            home.join(".zshrc"),
            "PROMPT='CIALAI_MENU_READY> '; RPROMPT=''\n",
        )
        .unwrap();
        let bin = home.join("bin");
        std::fs::create_dir_all(&bin).unwrap();
        // O shell da sessao e um zsh de mentira que fixa o HOME da pasta de
        // teste e vira o zsh de verdade, no mesmo pid, com o menu injetado.
        // -d skips global startup files: the CI image's compinit can prompt
        // about its own completion directories before our .zshrc is loaded.
        let zsh = bin.join("zsh");
        std::fs::write(
            &zsh,
            format!(
                "#!/bin/sh\nHOME='{}'; export HOME\nunset CIALAI_USER_ZDOTDIR\nexec '{}' -d \"$@\"\n",
                home.display(),
                real_zsh.display()
            ),
        )
        .unwrap();
        std::fs::set_permissions(&zsh, std::fs::Permissions::from_mode(0o755)).unwrap();
        // O agente e o proprio binario de teste dormindo, com o nome do Codex no
        // argv, que e por onde o app o reconhece. Binario do sistema nao serve:
        // o macOS mata a copia dele e esconde o ambiente do original.
        let Ok(bash) = which::which("bash") else {
            return;
        };
        let fake = bin.join("codex");
        std::fs::write(
            &fake,
            format!(
                "#!{}\nexport CIALAI_FAKE_AGENT_SECS=30\nexec -a codex '{}' --ignored --exact workspace::terminal::tests::fake_agent_sleeps --test-threads 1 -q\n",
                bash.display(),
                std::env::current_exe().unwrap().display()
            ),
        )
        .unwrap();
        std::fs::set_permissions(&fake, std::fs::Permissions::from_mode(0o755)).unwrap();
        for folder in [".codex", ".codex-time_b"] {
            std::fs::create_dir_all(home.join(folder)).unwrap();
            std::fs::write(home.join(folder).join("config.toml"), "").unwrap();
        }
        let entry = |id: &str, label: &str| agent_menu::MenuEntry {
            id: id.into(),
            label: label.into(),
            state: "free".into(),
            ..agent_menu::MenuEntry::default()
        };
        agent_menu::publish(
            &home,
            "codex",
            &[entry("codex", "padrão"), entry("codex-time_b", "time_b")],
            &agent_menu::MenuStrings {
                question: "Qual conta?".into(),
                enter: "↑ ↓, Enter usa {name}".into(),
                missing: "Nenhuma conta {name}".into(),
            },
        )
        .unwrap();

        let mut prefs = Preferences::default();
        prefs.terminal.path_prefix = vec![bin.to_string_lossy().into_owned()];
        let mut manager = TerminalManager::with_environment(
            Arc::new(|_| {}),
            Arc::new(|_| {}),
            PrefsState::new(prefs.clone()),
            home.clone(),
            Arc::new(SystemProcs::default()),
        );
        manager.agent_menu = true;
        struct Cleanup(TerminalManager, PathBuf);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                self.0.kill_all_blocking();
                let _ = std::fs::remove_dir_all(&self.1);
            }
        }
        let _cleanup = Cleanup(manager.clone(), home.clone());
        let (tx, rx) = channel::<InvokeResponseBody>();
        let sink = Channel::new(move |body| {
            let _ = tx.send(body);
            Ok(())
        });
        let spec = ShellSpec::new(zsh.to_string_lossy().into_owned(), Vec::new());
        let info = manager
            .spawn_for_with_spec(
                home.to_str().unwrap(),
                120,
                30,
                CursorPosition::default(),
                "menu_card",
                SubscriberKey::Webview,
                sink,
                &spec,
                &prefs,
            )
            .expect("spawn");
        let mut queries = LaterCursorQueries::new("menu-card", &manager, info.id);
        let mut output = Vec::new();
        assert!(
            collect_until_printed(&rx, &mut queries, &mut output, "CIALAI_MENU_READY>"),
            "o prompt do zsh abriu; saida: {:?}",
            String::from_utf8_lossy(&output)
        );
        manager.write(info.id, b"echo READY$((40+2))\r").unwrap();
        assert!(
            collect_until_printed(&rx, &mut queries, &mut output, "READY42"),
            "o zsh com o menu respondeu; saida: {:?}",
            String::from_utf8_lossy(&output)
        );
        manager.write(info.id, b"codex 30\r").unwrap();
        assert!(
            collect_until_printed(&rx, &mut queries, &mut output, "Qual conta?"),
            "o menu apareceu"
        );
        assert!(
            collect_until_printed(&rx, &mut queries, &mut output, "↑ ↓, Enter usa padrão"),
            "a dica apareceu"
        );
        std::thread::sleep(Duration::from_millis(150));
        manager.write(info.id, b"\x1b[B").unwrap();
        std::thread::sleep(Duration::from_millis(150));
        manager.write(info.id, b"\r").unwrap();

        let deadline = Instant::now() + Duration::from_secs(15);
        let foreground = loop {
            let found = manager
                .sample_metrics()
                .into_iter()
                .find(|metrics| metrics.tag == "menu_card")
                .and_then(|metrics| metrics.foreground);
            if found.as_ref().is_some_and(|found| found.agent.is_some()) {
                break found.unwrap();
            }
            if Instant::now() >= deadline {
                let _ = collect_until_printed(&rx, &mut queries, &mut output, "nunca-aparece-xyz");
                panic!(
                    "o agente nao apareceu em primeiro plano: {found:?}\nsaida:\n{}",
                    String::from_utf8_lossy(&output)
                );
            }
            std::thread::sleep(Duration::from_millis(100));
        };
        assert_eq!(
            foreground.agent.as_deref(),
            Some("Codex"),
            "o card mostra o agente, nao o zsh"
        );
        assert_eq!(foreground.command, "codex");
        assert_eq!(
            foreground.profile.as_deref(),
            Some("codex-time_b"),
            "a conta escolhida com a seta"
        );
        assert_eq!(
            foreground.config_dir.as_deref(),
            Some(crate::platform::to_portable(home.join(".codex-time_b")).as_str())
        );
        assert_eq!(foreground.profile_name.as_deref(), Some("time_b"));
    }

    /// Agente de mentira dos testes de ponta a ponta: o binario de teste
    /// dorme enquanto a variavel pede e sai na hora fora deles.
    #[test]
    #[ignore]
    fn fake_agent_sleeps() {
        if let Ok(secs) = std::env::var("CIALAI_FAKE_AGENT_SECS") {
            std::thread::sleep(Duration::from_secs(secs.parse().unwrap_or(30)));
        }
    }

    #[test]
    fn an_agent_under_a_subshell_in_the_foreground_group_is_what_the_card_shows() {
        // O caso da 0.4.0: o menu de contas rodava o agente num `( ... )`, e o
        // grupo em primeiro plano tinha um zsh na frente, com o node do Claude
        // Code e o binario dele no mesmo grupo.
        let home = Path::new("/home/fixture");
        let env = [
            ("CLAUDE_CONFIG_DIR", "/home/fixture/.claude-felipe"),
            ("CLAUDE_PROFILE", "felipe"),
        ];
        let source = procs::FakeProcs::default();
        fake_proc(&source, 100, 1, 100, "/bin/zsh", &["-zsh"], &[]);
        fake_proc(&source, 200, 100, 200, "/bin/zsh", &["-zsh"], &env);
        fake_proc(
            &source,
            300,
            200,
            200,
            "/usr/local/bin/node",
            &["node", "/home/fixture/.npm-global/bin/claude"],
            &env,
        );
        fake_proc(
            &source,
            400,
            300,
            200,
            "/home/fixture/.npm-global/lib/claude",
            &["claude"],
            &env,
        );
        let tree = [100, 200, 300, 400];
        let mut commands = CommandCache::default();
        let found =
            describe_foreground(&source, 200, &tree, &mut commands, home).expect("primeiro plano");
        assert_eq!(
            found.agent.as_deref(),
            Some("Claude Code"),
            "o card mostra o agente, nao o zsh"
        );
        assert_eq!(found.pid, 300);
        assert_eq!(
            found.config_dir.as_deref(),
            Some("/home/fixture/.claude-felipe")
        );
        assert_eq!(found.profile.as_deref(), Some("claude-felipe"));
        assert_eq!(found.profile_name.as_deref(), Some("felipe"));

        // Um agente que roda direto continua sendo o lider, sem desvio.
        let direct = procs::FakeProcs::default();
        fake_proc(&direct, 100, 1, 100, "/bin/zsh", &["-zsh"], &[]);
        fake_proc(
            &direct,
            300,
            100,
            300,
            "/usr/local/bin/node",
            &["node", "/home/fixture/.npm-global/bin/claude"],
            &env,
        );
        let found = describe_foreground(
            &direct,
            300,
            &[100, 300],
            &mut CommandCache::default(),
            home,
        )
        .unwrap();
        assert_eq!(
            (found.pid, found.agent.as_deref()),
            (300, Some("Claude Code"))
        );

        // Um agente fora do grupo em primeiro plano, como um que ficou em
        // segundo plano com &, nao toma o lugar do que esta na frente.
        let background = procs::FakeProcs::default();
        fake_proc(&background, 100, 1, 100, "/bin/zsh", &["-zsh"], &[]);
        fake_proc(
            &background,
            300,
            100,
            300,
            "/usr/local/bin/node",
            &["node", "/x/bin/claude"],
            &env,
        );
        fake_proc(
            &background,
            500,
            100,
            500,
            "/usr/bin/vim",
            &["vim", "notas.md"],
            &[],
        );
        let found = describe_foreground(
            &background,
            500,
            &[100, 300, 500],
            &mut CommandCache::default(),
            home,
        )
        .unwrap();
        assert_eq!(
            (found.pid, found.agent.as_deref(), found.command.as_str()),
            (500, None, "vim")
        );
    }

    /// Processo falso na arvore de uma sessao, com o perfil do Codex no
    /// ambiente, como o `agent_profile` le.
    #[cfg(unix)]
    fn fake_codex(
        source: &procs::FakeProcs,
        pid: u32,
        ppid: u32,
        argv: &[&str],
        home: &Path,
        cwd: &Path,
    ) {
        source.set_info(procs::ProcInfo {
            pid,
            ppid,
            pgid: pid,
            state: ProcState::Sleeping,
            comm: "codex".into(),
            name: "codex".into(),
            start_sec: 1_790_000_000,
        });
        source.set_command(
            pid,
            CommandLine {
                exe: "/usr/local/bin/codex".into(),
                argv: argv.iter().map(|arg| arg.to_string()).collect(),
                env: HashMap::from([(
                    "CODEX_HOME".to_string(),
                    home.to_string_lossy().into_owned(),
                )]),
            },
        );
        source.set_cwd(pid, cwd.to_string_lossy());
    }

    /// Escreve no terminal o que o Codex escreve a cada mudanca de turno.
    #[cfg(unix)]
    fn announce(manager: &TerminalManager, id: u32, body: &str) {
        let line = format!("printf '\\033]7501;{body}\\007'\n");
        manager.write(id, line.as_bytes()).unwrap();
    }

    #[cfg(unix)]
    fn turn_by_tag(
        manager: &TerminalManager,
        tag: &str,
    ) -> Option<(agent_state::TurnState, Option<String>)> {
        manager
            .sample_metrics()
            .into_iter()
            .find(|metrics| metrics.tag == tag)
            .and_then(|metrics| metrics.agent_turn)
            .map(|turn| (turn.state, turn.waiting_for))
    }

    #[cfg(unix)]
    fn wait_turn(
        manager: &TerminalManager,
        tag: &str,
        expected: agent_state::TurnState,
    ) -> Option<(agent_state::TurnState, Option<String>)> {
        for _ in 0..200 {
            let turn = turn_by_tag(manager, tag);
            if turn.as_ref().map(|(state, _)| *state) == Some(expected) {
                return turn;
            }
            std::thread::sleep(Duration::from_millis(25));
        }
        turn_by_tag(manager, tag)
    }

    #[cfg(unix)]
    #[test]
    fn three_codex_cards_in_one_folder_keep_their_own_turn_with_the_shared_daemon() {
        use agent_state::TurnState::{Busy, Done, Idle, Waiting};
        let dir = scratch("tres-codex");
        let home = dir.join("perfil");
        let project = dir.join("projeto");
        std::fs::create_dir_all(&project).unwrap();
        // O rollout que o daemon segura e da conversa da aba 3, ja entregue.
        let theirs = rollout_at(
            &home,
            "rollout-2026-10-25T19-52-59-01a17544-6756-7161-b57f-f833f529b0e6.jsonl",
            &["task_started", "task_complete"],
        );
        let source = Arc::new(procs::FakeProcs::default());
        let manager = TerminalManager::with_proc_source(Arc::new(|_| {}), source.clone());
        struct Cleanup(TerminalManager, PathBuf);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                self.0.kill_all_blocking();
                let _ = std::fs::remove_dir_all(&self.1);
            }
        }
        let _cleanup = Cleanup(manager.clone(), dir.clone());
        let shell = pty::TestShell::isolated();
        let tabs: Vec<TerminalInfo> = ["aba1", "aba2", "aba3"]
            .iter()
            .map(|tag| {
                spawn_test_shell(
                    &manager,
                    &shell,
                    tag,
                    SubscriberKey::Webview,
                    Channel::new(|_| Ok(())),
                )
            })
            .collect();
        // Cada aba roda o proprio Codex na mesma pasta e no mesmo perfil.
        for (index, tab) in tabs.iter().enumerate() {
            let cli = 40_001 + index as u32;
            source.set_children(tab.pid.unwrap(), vec![cli]);
            fake_codex(&source, cli, tab.pid.unwrap(), &["codex"], &home, &project);
        }
        // O daemon nasceu filho do Codex da aba 1 e segura o rollout da aba 3.
        source.set_children(40_001, vec![40_900]);
        fake_codex(
            &source,
            40_900,
            40_001,
            &["codex", "app-server", "--listen", "unix:/tmp/x.sock"],
            &home,
            &project,
        );
        source.set_open_files(40_900, vec![theirs.to_string_lossy().into_owned()]);

        // Antes de qualquer anuncio a aba 1 nao herda a conversa do daemon.
        let first = manager
            .sample_metrics()
            .into_iter()
            .find(|metrics| metrics.tag == "aba1")
            .unwrap();
        assert!(
            first.agent_turn.is_none(),
            "a aba 1 nao pode ler o rollout de outra aba"
        );
        assert!(
            first.agent_session_id.is_none(),
            "o id da conversa da aba 3 nao pode ir para a aba 1"
        );
        assert_eq!(
            first.processes, 2,
            "o daemon compartilhado fica fora da arvore da aba 1"
        );

        // Uma executando, uma com resposta entregue, uma aguardando voce.
        announce(&manager, tabs[0].id, "state=working:app=codex");
        announce(&manager, tabs[1].id, "state=done:app=codex");
        announce(
            &manager,
            tabs[2].id,
            "state=blocked:app=codex:kind=permission",
        );
        assert_eq!(wait_turn(&manager, "aba1", Busy), Some((Busy, None)));
        assert_eq!(wait_turn(&manager, "aba2", Done), Some((Done, None)));
        assert_eq!(
            wait_turn(&manager, "aba3", Waiting),
            Some((Waiting, Some("permission".into())))
        );

        // Uma mensagem nova so na aba 2 muda so o card dela.
        announce(&manager, tabs[1].id, "state=working:app=codex");
        assert_eq!(wait_turn(&manager, "aba2", Busy), Some((Busy, None)));
        assert_eq!(turn_by_tag(&manager, "aba1"), Some((Busy, None)));
        assert_eq!(
            turn_by_tag(&manager, "aba3"),
            Some((Waiting, Some("permission".into())))
        );

        // Encerrar a aba 2 nao mexe nas outras.
        manager.kill(tabs[1].id).unwrap();
        for _ in 0..200 {
            if manager
                .sample_metrics()
                .iter()
                .all(|metrics| metrics.tag != "aba2")
            {
                break;
            }
            std::thread::sleep(Duration::from_millis(25));
        }
        assert_eq!(turn_by_tag(&manager, "aba1"), Some((Busy, None)));
        assert_eq!(
            turn_by_tag(&manager, "aba3"),
            Some((Waiting, Some("permission".into())))
        );

        // O Codex da aba 3 sai: o anuncio da execucao anterior e esquecido e
        // nao volta quando outro Codex abre na mesma aba.
        source.set_children(tabs[2].pid.unwrap(), Vec::new());
        assert_eq!(turn_by_tag(&manager, "aba3"), None);
        source.set_children(tabs[2].pid.unwrap(), vec![40_003]);
        assert_eq!(
            turn_by_tag(&manager, "aba3"),
            None,
            "o estado antigo nao pode voltar sozinho"
        );
        announce(&manager, tabs[2].id, "state=idle:app=codex");
        assert_eq!(wait_turn(&manager, "aba3", Idle), Some((Idle, None)));
        assert_eq!(turn_by_tag(&manager, "aba1"), Some((Busy, None)));
    }

    #[cfg(unix)]
    #[test]
    fn another_agent_in_the_same_folder_ignores_what_a_codex_announced() {
        let dir = scratch("provedores");
        let home = dir.join("perfil");
        let project = dir.join("projeto");
        std::fs::create_dir_all(&project).unwrap();
        let source = Arc::new(procs::FakeProcs::default());
        let manager = TerminalManager::with_proc_source(Arc::new(|_| {}), source.clone());
        struct Cleanup(TerminalManager, PathBuf);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                self.0.kill_all_blocking();
                let _ = std::fs::remove_dir_all(&self.1);
            }
        }
        let _cleanup = Cleanup(manager.clone(), dir.clone());
        let shell = pty::TestShell::isolated();
        let codex = spawn_test_shell(
            &manager,
            &shell,
            "codex",
            SubscriberKey::Webview,
            Channel::new(|_| Ok(())),
        );
        let other = spawn_test_shell(
            &manager,
            &shell,
            "outro",
            SubscriberKey::Webview,
            Channel::new(|_| Ok(())),
        );
        source.set_children(codex.pid.unwrap(), vec![41_001]);
        fake_codex(
            &source,
            41_001,
            codex.pid.unwrap(),
            &["codex"],
            &home,
            &project,
        );
        // A aba vizinha roda outro agente na mesma pasta, e um Codex antigo
        // deixou um anuncio na saida dela.
        announce(&manager, other.id, "state=done:app=codex");
        announce(&manager, codex.id, "state=working:app=codex");
        assert_eq!(
            wait_turn(&manager, "codex", agent_state::TurnState::Busy),
            Some((agent_state::TurnState::Busy, None))
        );
        source.set_children(other.pid.unwrap(), vec![41_002]);
        source.set_info(procs::ProcInfo {
            pid: 41_002,
            ppid: other.pid.unwrap(),
            pgid: 41_002,
            state: ProcState::Sleeping,
            comm: "claude".into(),
            name: "claude".into(),
            start_sec: 1_790_000_000,
        });
        source.set_command(
            41_002,
            CommandLine {
                exe: "/usr/local/bin/claude".into(),
                argv: vec!["claude".into()],
                env: HashMap::from([(
                    "CLAUDE_CONFIG_DIR".to_string(),
                    home.to_string_lossy().into_owned(),
                )]),
            },
        );
        // A espera garante que o anuncio velho ja passou pela saida.
        std::thread::sleep(Duration::from_millis(300));
        assert_eq!(
            turn_by_tag(&manager, "outro"),
            None,
            "o Claude Code nao herda o anuncio do Codex"
        );
        assert_eq!(
            turn_by_tag(&manager, "codex"),
            Some((agent_state::TurnState::Busy, None))
        );
    }

    #[test]
    fn two_codex_rollouts_in_one_profile_get_independent_turns() {
        let dir = scratch("codex");
        let working = rollout_at(
            &dir,
            "rollout-2026-09-18T10-00-00-aaaa.jsonl",
            &["task_started"],
        );
        let answered = rollout_at(
            &dir,
            "rollout-2026-09-18T10-05-00-bbbb.jsonl",
            &["task_started", "item_completed", "task_complete"],
        );
        let aborted = rollout_at(
            &dir,
            "rollout-2026-09-18T10-06-00-cccc.jsonl",
            &["task_started", "turn_aborted"],
        );

        assert_eq!(
            turn_of(&AgentEvidence::CodexRollout(working)).map(|turn| turn.state),
            Some(agent_state::TurnState::Busy)
        );
        // A segunda conversa do mesmo perfil nao herda o estado da primeira.
        assert_eq!(
            turn_of(&AgentEvidence::CodexRollout(answered)).map(|turn| turn.state),
            Some(agent_state::TurnState::Done)
        );
        // Turno abortado nao e conclusao: a conversa volta a aberta e parada.
        assert_eq!(
            turn_of(&AgentEvidence::CodexRollout(aborted)).map(|turn| turn.state),
            Some(agent_state::TurnState::Idle)
        );
        assert!(turn_of(&AgentEvidence::CodexRollout(dir.join("nao-existe.jsonl"))).is_none());

        let _ = std::fs::remove_dir_all(dir);
    }

    /// A conversa detectada rende os dois campos de `pty_metrics`: o turno,
    /// lido da evidencia, e o id que o hook da linha de estado tambem publica.
    #[test]
    fn the_detected_conversation_yields_the_turn_and_the_id_the_hook_publishes() {
        let dir = scratch("campos-do-agente");
        let started = 1_789_000_000_000u64;
        let session_id = "8c4f5f6e-1c2d-4e3f-9a0b-1c2d3e4f5a6b";
        let busy = claude_record_at(
            &dir,
            21,
            serde_json::json!({"pid":21,"cwd":"/p","status":"busy","startedAt":started,"statusUpdatedAt":started + 500}),
        );
        let detect = |evidence: PathBuf| {
            Some(resume::Detected {
                session: resume::AgentSession {
                    agent: resume::CLAUDE.to_string(),
                    session_id: session_id.to_string(),
                    cwd: Some("/p".to_string()),
                    config_dir: None,
                    profile_name: None,
                    args: Vec::new(),
                    search_path: None,
                },
                evidence: AgentEvidence::ClaudeRecord(evidence),
            })
        };

        let (turn, id) = agent_fields(detect(busy));
        assert_eq!(
            turn.map(|turn| turn.state),
            Some(agent_state::TurnState::Busy)
        );
        assert_eq!(id.as_deref(), Some(session_id));

        // Registro que nao diz o turno continua identificando a conversa.
        let mute = claude_record_at(
            &dir,
            22,
            serde_json::json!({"pid":22,"cwd":"/p","entrypoint":"claude-desktop","startedAt":started}),
        );
        let (turn, id) = agent_fields(detect(mute));
        assert!(turn.is_none());
        assert_eq!(id.as_deref(), Some(session_id));

        // Sem conversa detectada, nenhum dos dois.
        assert_eq!(agent_fields(None), (None, None));

        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn metrics_carry_the_age_of_the_last_output_and_serialize_the_new_fields() {
        let manager = TerminalManager::with_notifier(Arc::new(|_| {}));
        let shell = pty::TestShell::isolated();
        let (tx, rx) = channel::<InvokeResponseBody>();
        let sink = Channel::new(move |body| {
            let _ = tx.send(body);
            Ok(())
        });
        let prefs = manager.prefs.get();
        let info = manager
            .spawn_for_with_spec(
                shell.cwd(),
                80,
                24,
                CursorPosition::default(),
                "t_age",
                SubscriberKey::Webview,
                sink,
                shell.spec(),
                &prefs,
            )
            .expect("spawn");
        let mut queries = LaterCursorQueries::new("age", &manager, info.id);
        let mut output = Vec::new();
        // Pelo `shell`, que sabe o comando e o fim de linha de cada sistema: o
        // `cmd` nao envia a linha com `\n` sozinho.
        manager
            .write(info.id, &shell.print("idade-da-saida"))
            .unwrap();
        assert!(collect_until_printed(
            &rx,
            &mut queries,
            &mut output,
            "idade-da-saida"
        ));

        let sample = manager
            .metrics()
            .into_iter()
            .find(|metrics| metrics.tag == "t_age")
            .expect("metrica da sessao");
        let age = sample.output_age_ms.expect("idade da ultima saida");
        assert!(age < 20_000, "a saida acabou de chegar, veio {age} ms");
        // Um shell parado no prompt nao tem agente e, portanto, nao tem turno
        // nem conversa.
        assert!(sample.agent_turn.is_none());
        assert!(sample.agent_session_id.is_none());

        let json = serde_json::to_value(&sample).unwrap();
        assert!(json.get("outputAgeMs").is_some(), "camelCase no protocolo");
        assert!(
            json.get("agentTurn").is_none(),
            "campo ausente nao vai no fio"
        );
        assert!(
            json.get("agentSessionId").is_none(),
            "sem agente, o id da conversa tambem fica fora do fio"
        );

        manager.kill(info.id).ok();
        let _ = rx;
    }

    /// Contrato de barra normal na fronteira do PTY. No Windows a pasta
    /// resolvida vem com barra invertida e, publicada crua, nunca casava com o
    /// que o explorador e os recentes guardavam.
    /// Conta escolhida na interface chega ao shell novo como variavel de
    /// ambiente. O cliente nunca manda caminho: a pasta sai da preferencia e
    /// da pasta pessoal.
    ///
    /// A ida ao shell fica no POSIX porque a leitura da variavel e escrita na
    /// sintaxe dele. Quais variaveis cada escolha produz, inclusive a pasta que
    /// nao existe e a pasta sem marcador, e o `agent_profiles::env_for` que
    /// responde, com teste proprio e em todo sistema.
    #[cfg(unix)]
    #[test]
    fn the_active_profile_reaches_the_new_shell_as_environment() {
        let home = scratch("perfil-ativo");
        std::fs::create_dir_all(home.join(".codex-work")).unwrap();
        std::fs::write(home.join(".codex-work/auth.json"), "{}").unwrap();
        std::fs::create_dir_all(home.join(".codex")).unwrap();
        std::fs::write(home.join(".codex/config.toml"), "").unwrap();

        let echo = |prefs: &Preferences, tag: &'static str| -> String {
            let manager = TerminalManager::with_notifier(Arc::new(|_| {})).with_home(home.clone());
            let shell = pty::TestShell::isolated();
            let (tx, rx) = channel::<InvokeResponseBody>();
            let sink = Channel::new(move |body| {
                let _ = tx.send(body);
                Ok(())
            });
            let info = manager
                .spawn_for_with_spec(
                    shell.cwd(),
                    80,
                    24,
                    CursorPosition::default(),
                    tag,
                    SubscriberKey::Webview,
                    sink,
                    shell.spec(),
                    prefs,
                )
                .expect("spawn");
            let mut queries = LaterCursorQueries::new(tag, &manager, info.id);
            let mut output = Vec::new();
            manager
                .write(info.id, b"echo \"casa=[$CODEX_HOME]\"\n")
                .unwrap();
            assert!(
                collect_until_printed(&rx, &mut queries, &mut output, "casa=["),
                "{tag}: o shell nao respondeu dentro do prazo"
            );
            manager.kill(info.id).ok();
            String::from_utf8_lossy(&output).to_string()
        };

        let mut named = Preferences::default();
        named.agents.active_profile.set("codex", "codex-work");
        let seen = echo(&named, "t_perfil_nomeado");
        assert!(
            seen.contains(&format!(
                "casa=[{}]",
                crate::platform::to_portable(home.join(".codex-work"))
            )),
            "o perfil nomeado define CODEX_HOME: {seen}"
        );

        // Perfil padrao ativo remove a variavel, para o agente cair no proprio
        // padrao dele.
        let mut default = Preferences::default();
        default.agents.active_profile.set("codex", "codex");
        let seen = echo(&default, "t_perfil_padrao");
        assert!(
            seen.contains("casa=[]"),
            "o perfil padrao tira a variavel: {seen}"
        );

        let _ = std::fs::remove_dir_all(home);
    }

    /// A apresentacao e do card, e o Rust e a fonte de verdade dela. Cada
    /// gravacao recebe uma revisao maior, e e por ela que computador e celular
    /// decidem quem venceu sem um apagar o nome do outro.
    #[test]
    fn every_presentation_write_gets_a_higher_revision() {
        let manager = TerminalManager::with_notifier(Arc::new(|_| {}));
        let shell = pty::TestShell::isolated();
        let (tx, rx) = channel::<InvokeResponseBody>();
        let sink = Channel::new(move |body| {
            let _ = tx.send(body);
            Ok(())
        });
        let prefs = manager.prefs.get();
        let info = manager
            .spawn_for_with_spec(
                shell.cwd(),
                80,
                24,
                CursorPosition::default(),
                "t_presentation",
                SubscriberKey::Webview,
                sink,
                shell.spec(),
                &prefs,
            )
            .expect("spawn");

        let card = |name: &str| TerminalPresentation {
            name: name.to_string(),
            subtitle: String::new(),
            color: None,
            icon: None,
            pinned: false,
            order: 0,
            session: None,
            tab_order: 0,
            title: None,
            // O cliente nunca escolhe a revisao; o valor enviado e ignorado.
            revision: 999,
        };
        assert_eq!(manager.presentation(info.id, card("primeiro")), Ok(1));
        assert_eq!(manager.presentation(info.id, card("segundo")), Ok(2));
        assert_eq!(manager.presentation(info.id, card("terceiro")), Ok(3));

        let listed = manager
            .list()
            .into_iter()
            .find(|item| item.tag == "t_presentation")
            .expect("sessao na lista");
        let presentation = listed.presentation.expect("apresentacao publicada");
        assert_eq!(presentation.name, "terceiro");
        assert_eq!(presentation.revision, 3);
        assert_eq!(
            serde_json::to_value(&presentation).unwrap()["revision"],
            serde_json::json!(3)
        );

        // Nome invalido nao grava e nao consome revisao.
        let invalid = TerminalPresentation {
            name: "com\u{0007}sino".to_string(),
            ..card("x")
        };
        assert!(manager.presentation(info.id, invalid).is_err());
        assert_eq!(manager.presentation(info.id, card("quarto")), Ok(4));

        // Icone do registro grava; fora do formato nao grava e nao consome
        // revisao.
        let with_icon = TerminalPresentation {
            icon: Some("rocket".to_string()),
            ..card("quinto")
        };
        assert_eq!(manager.presentation(info.id, with_icon), Ok(5));
        for wrong in ["", "Rocket", "rocket!", &"a".repeat(33)] {
            let invalid = TerminalPresentation {
                icon: Some(wrong.to_string()),
                ..card("x")
            };
            assert!(manager.presentation(info.id, invalid).is_err(), "{wrong}");
        }
        let listed = manager
            .list()
            .into_iter()
            .find(|item| item.tag == "t_presentation")
            .expect("sessao na lista");
        assert_eq!(
            listed.presentation.and_then(|value| value.icon).as_deref(),
            Some("rocket")
        );
        assert_eq!(manager.presentation(info.id, card("sexto")), Ok(6));

        manager.kill(info.id).ok();
        let _ = rx;
    }

    fn tab_presentation(
        session: Option<&str>,
        tab_order: u16,
        title: Option<&str>,
    ) -> TerminalPresentation {
        TerminalPresentation {
            name: "Projeto".into(),
            subtitle: String::new(),
            color: None,
            icon: None,
            pinned: false,
            order: 0,
            session: session.map(str::to_string),
            tab_order,
            title: title.map(str::to_string),
            revision: 0,
        }
    }

    /// Cliente anterior as abas manda so os campos de sempre e continua
    /// funcionando. Os campos novos tem tipo fixo no fio, em camelCase, e
    /// `order` continua sendo a posicao do card.
    #[test]
    fn tab_fields_are_optional_for_old_clients_and_typed_on_the_wire() {
        use serde_json::{Value, json};
        let old =
            json!({"name":"Codex", "subtitle":"Projeto", "color":null, "pinned":false, "order":2});
        let parsed = serde_json::from_value::<TerminalPresentation>(old).unwrap();
        assert_eq!(parsed.session, None);
        assert_eq!(parsed.tab_order, 0);
        assert_eq!(parsed.title, None);
        assert!(presentation_fields_valid(&parsed));
        let wire = serde_json::to_value(&parsed).unwrap();
        assert_eq!(wire["session"], Value::Null);
        assert_eq!(wire["tabOrder"], json!(0));
        assert_eq!(wire["title"], Value::Null);
        assert_eq!(wire["order"], json!(2));

        let tab = json!({"name":"Codex", "subtitle":"", "color":null, "pinned":false, "order":2,
            "session":"s_sessao", "tabOrder":1, "title":"Revisão"});
        let parsed = serde_json::from_value::<TerminalPresentation>(tab.clone()).unwrap();
        assert_eq!(parsed.session.as_deref(), Some("s_sessao"));
        assert_eq!(parsed.tab_order, 1);
        assert_eq!(parsed.title.as_deref(), Some("Revisão"));
        let mut untitled = tab.clone();
        untitled["session"] = Value::Null;
        untitled["title"] = Value::Null;
        assert!(serde_json::from_value::<TerminalPresentation>(untitled).is_ok());
        for (field, wrong) in [
            ("session", json!(4)),
            ("session", json!(["s_sessao"])),
            ("tabOrder", json!(-1)),
            ("tabOrder", json!(70_000)),
            ("tabOrder", json!(1.5)),
            ("tabOrder", json!("1")),
            ("title", json!(7)),
        ] {
            let mut malformed = tab.clone();
            malformed[field] = wrong;
            assert!(
                serde_json::from_value::<TerminalPresentation>(malformed).is_err(),
                "{field}"
            );
        }
        let mut snake = tab;
        snake["tab_order"] = json!(1);
        assert!(serde_json::from_value::<TerminalPresentation>(snake).is_err());
    }

    /// Titulo, posicao da aba e sessao dona sao conferidos no Rust, para
    /// qualquer cliente. Invalido e recusado inteiro, nao truncado, e nao
    /// consome revisao.
    #[test]
    fn tab_fields_are_validated_before_the_presentation_is_written() {
        let manager = TerminalManager::with_notifier(Arc::new(|_| {}));
        struct Cleanup(TerminalManager);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                self.0.kill_all_blocking();
            }
        }
        let _cleanup = Cleanup(manager.clone());
        let shell = pty::TestShell::isolated();
        let info = spawn_test_shell(
            &manager,
            &shell,
            "t_validacao",
            SubscriberKey::Webview,
            Channel::new(|_| Ok(())),
        );
        let invalid = Err(t("native.error.presentationInvalid"));
        let mut revision = 0;
        let mut accept = |presentation: TerminalPresentation, case: &str| {
            revision += 1;
            assert_eq!(
                manager.presentation(info.id, presentation),
                Ok(revision),
                "{case}"
            );
        };

        let at_limit = "a".repeat(TITLE_MAX_CHARS);
        let accented = "é".repeat(TITLE_MAX_CHARS);
        for title in [
            None,
            Some(""),
            Some("Revisão do código"),
            Some("Codex 🚀 👨‍👩‍👧"),
            Some(at_limit.as_str()),
            Some(accented.as_str()),
        ] {
            accept(tab_presentation(None, 0, title), &format!("{title:?}"));
        }
        accept(tab_presentation(None, TAB_ORDER_MAX, None), "teto da aba");

        let long = "a".repeat(TITLE_MAX_CHARS + 1);
        let mut wrong_titles = vec![
            long,
            "com\u{7}sino".into(),
            "linha\nnova".into(),
            "com\ttab".into(),
            "\u{1b}[31mvermelho".into(),
            "fim\u{7f}".into(),
        ];
        for mark in [
            '\u{200E}', '\u{200F}', '\u{061C}', '\u{202A}', '\u{202B}', '\u{202C}', '\u{202D}',
            '\u{202E}', '\u{2066}', '\u{2067}', '\u{2068}', '\u{2069}',
        ] {
            wrong_titles.push(format!("abc{mark}fed"));
        }
        for title in &wrong_titles {
            assert_eq!(
                manager.presentation(info.id, tab_presentation(None, 0, Some(title.as_str()))),
                invalid,
                "{title:?}"
            );
        }
        for tab_order in [TAB_ORDER_MAX + 1, u16::MAX] {
            assert_eq!(
                manager.presentation(info.id, tab_presentation(None, tab_order, None)),
                invalid,
                "{tab_order}"
            );
        }
        let long_session = "s".repeat(81);
        for session in [
            "",
            "broto:alpha:ia",
            "s sessao",
            "../s",
            "ação",
            long_session.as_str(),
        ] {
            assert_eq!(
                manager.presentation(info.id, tab_presentation(Some(session), 0, None)),
                invalid,
                "{session}"
            );
        }
        assert!(valid_session(None));
        assert!(valid_session(Some("t_mtvmbuj4c40nxp")));
        assert!(valid_session(Some(&"s".repeat(80))));

        // O primeiro dono e gravado; depois, ausente mantem e outro e recusado.
        accept(tab_presentation(Some("s_sessao"), 1, None), "primeiro dono");
        accept(tab_presentation(None, 1, None), "ausente mantem");
        assert_eq!(
            manager.presentation(info.id, tab_presentation(Some("s_outra"), 1, None)),
            invalid
        );
        accept(
            tab_presentation(Some("s_sessao"), 2, Some("Aba")),
            "mesmo dono",
        );
        let listed = manager
            .list()
            .into_iter()
            .find(|item| item.id == info.id)
            .expect("terminal na lista");
        assert_eq!(listed.session.as_deref(), Some("s_sessao"));
        let presentation = listed.presentation.expect("apresentacao gravada");
        assert_eq!(presentation.session.as_deref(), Some("s_sessao"));
        assert_eq!(
            (presentation.tab_order, presentation.title.as_deref()),
            (2, Some("Aba"))
        );
        assert_eq!(
            presentation.revision, revision,
            "recusa nao consome revisao"
        );
    }

    /// A sessao dona nasce com o PTY: a lista ja mostra o dono antes de
    /// qualquer apresentacao, e sessao fora da regra nao abre shell nenhum.
    #[test]
    fn the_owner_session_is_born_with_the_pty() {
        let dir = std::env::temp_dir().join(format!("oc-terminal-tabs-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let manager = TerminalManager::with_notifier(Arc::new(|_| {})).with_journal(dir.clone());
        struct Cleanup(TerminalManager, PathBuf);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                self.0.kill_all_blocking();
                let _ = std::fs::remove_dir_all(&self.1);
            }
        }
        let _cleanup = Cleanup(manager.clone(), dir);
        let shell = pty::TestShell::isolated();
        let prefs = manager.prefs.get();
        let open = |tag: &str, session: Option<&str>| {
            manager.spawn_owned_with_spec(
                shell.cwd(),
                80,
                24,
                CursorPosition::default(),
                tag,
                session,
                false,
                SubscriberKey::Webview,
                Channel::new(|_| Ok(())),
                shell.spec(),
                &prefs,
            )
        };
        let first = open("s_dono", Some("s_dono")).expect("primeira aba");
        let second = open("t_segunda", Some("s_dono")).expect("segunda aba");
        assert_eq!(first.session.as_deref(), Some("s_dono"));
        assert_eq!(second.session.as_deref(), Some("s_dono"));
        let listed = manager.list();
        let owned = listed
            .iter()
            .find(|item| item.tag == "t_segunda")
            .expect("segunda aba na lista");
        assert_eq!(owned.session.as_deref(), Some("s_dono"));
        assert!(
            owned.presentation.is_none(),
            "dono visivel antes da apresentacao"
        );
        let wire = serde_json::to_value(&second).unwrap();
        assert_eq!(
            (wire["tag"].as_str(), wire["session"].as_str()),
            (Some("t_segunda"), Some("s_dono"))
        );
        // Sem sessao, como clientes antigos: o campo nem vai no fio.
        let alone = open("s_sozinha", None).expect("sessao sem abas");
        assert_eq!(alone.session, None);
        assert!(
            serde_json::to_value(&alone)
                .unwrap()
                .get("session")
                .is_none()
        );

        // Sessao fora da regra e recusada antes de qualquer shell nascer.
        let live = manager.live_count();
        let long_session = "s".repeat(81);
        for wrong in [
            "",
            "broto:alpha:ia",
            "s dono",
            "../s",
            long_session.as_str(),
        ] {
            let error = open("t_recusada", Some(wrong)).unwrap_err();
            assert!(error.contains("session"), "{wrong}: {error}");
        }
        assert_eq!(manager.live_count(), live, "nenhum shell nasceu");
        assert!(manager.saved("t_recusada").is_none());

        // Historico e por tag: a segunda aba tem o seu, e o `prune` de uma
        // pagina que so conhece o id da sessao nao apaga aba viva.
        assert!(manager.saved("s_dono").is_some());
        assert!(manager.saved("t_segunda").is_some());
        manager.prune(&["s_dono".to_string()]);
        assert!(manager.saved("t_segunda").is_some());
    }

    /// A retomada confere a tag do PTY, nao a sessao: a segunda aba, cuja tag
    /// e diferente do id da sessao, so aceita a propria tag.
    #[test]
    fn resuming_a_second_tab_checks_its_own_tag_not_the_session() {
        let manager = TerminalManager::with_notifier(Arc::new(|_| {}));
        struct Cleanup(TerminalManager);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                self.0.kill_all_blocking();
            }
        }
        let _cleanup = Cleanup(manager.clone());
        let shell = pty::TestShell::isolated();
        let prefs = manager.prefs.get();
        let open = |tag: &str| {
            manager
                .spawn_owned_with_spec(
                    shell.cwd(),
                    80,
                    24,
                    CursorPosition::default(),
                    tag,
                    Some("s_sessao"),
                    false,
                    SubscriberKey::Webview,
                    Channel::new(|_| Ok(())),
                    shell.spec(),
                    &prefs,
                )
                .expect("spawn")
        };
        let first = open("s_sessao");
        let second = open("t_segunda");
        let changed = "A sessão mudou durante a recuperação.";
        for (id, tag) in [
            (second.id, "s_sessao"),
            (first.id, "t_segunda"),
            (second.id, ""),
        ] {
            assert_eq!(
                manager.resume_agent(id, tag, "conversa", false),
                Err(changed.to_string()),
                "{tag}"
            );
        }
        // Com a propria tag a conferencia passa e so para por falta de
        // conversa salva.
        for (id, tag) in [(first.id, "s_sessao"), (second.id, "t_segunda")] {
            assert_eq!(
                manager.resume_agent(id, tag, "conversa", false),
                Err("Não há conversa pendente para retomar.".to_string()),
                "{tag}"
            );
        }
    }

    /// Os campos sao conferidos antes de a chamada seguir para o Broto: o
    /// celular nao grava titulo forjado num terminal de outro aparelho.
    #[test]
    fn broto_presentations_pass_the_same_field_checks() {
        let manager = TerminalManager::with_notifier(Arc::new(|_| {}));
        let valid = tab_presentation(None, 0, Some("Alpha"));
        // Sem Broto ligado, um pedido valido segue e acha a sessao fechada.
        assert_eq!(
            manager.presentation(broto::FIRST_ID, valid.clone()),
            Err(closed_error())
        );
        for invalid in [
            tab_presentation(None, 0, Some("a\u{202E}b")),
            tab_presentation(None, TAB_ORDER_MAX + 1, None),
            TerminalPresentation {
                name: "x\u{7}".into(),
                ..valid.clone()
            },
        ] {
            assert_eq!(
                manager.presentation(broto::FIRST_ID, invalid),
                Err(t("native.error.presentationInvalid"))
            );
        }
    }

    #[test]
    fn the_session_publishes_its_folder_in_the_portable_form() {
        let manager = TerminalManager::with_notifier(Arc::new(|_| {}));
        let shell = pty::TestShell::isolated();
        let (tx, rx) = channel::<InvokeResponseBody>();
        let sink = Channel::new(move |body| {
            let _ = tx.send(body);
            Ok(())
        });
        let prefs = manager.prefs.get();
        let info = manager
            .spawn_for_with_spec(
                shell.cwd(),
                80,
                24,
                CursorPosition::default(),
                "t_portable",
                SubscriberKey::Webview,
                sink,
                shell.spec(),
                &prefs,
            )
            .expect("spawn");
        assert!(
            !info.cwd.contains('\\'),
            "a pasta da sessao nao pode sair com barra invertida: {}",
            info.cwd
        );
        #[cfg(windows)]
        assert!(
            info.cwd.as_bytes().get(1) == Some(&b':') && info.cwd.contains('/'),
            "no Windows a pasta sai como C:/..., e nao como C:\\...: {}",
            info.cwd
        );
        manager.kill(info.id).ok();
        let _ = rx;
    }

    #[test]
    #[cfg(unix)]
    fn broto_mcp_inherits_this_hosts_state_directory() {
        let mut manager = TerminalManager::with_notifier(Arc::new(|_| {}));
        manager.broto_host_state_dir = Some(PathBuf::from("/private/host-state"));
        let shell = pty::TestShell::isolated();
        let (channel, rx) = sink();
        let prefs = manager.prefs.get();
        let info = manager
            .spawn_for_with_spec(
                shell.cwd(),
                200,
                24,
                CursorPosition::default(),
                "broto-env",
                SubscriberKey::Webview,
                channel,
                shell.spec(),
                &prefs,
            )
            .expect("spawn");
        manager
            .write(
                info.id,
                b"printf 'host-state=%s\\n' \"$CIALAI_BROTO_HOST_STATE_DIR\"; exit 0\n",
            )
            .unwrap();
        let mut queries = LaterCursorQueries::new("broto-env", &manager, info.id);
        let (output, exit) = collect_until_exit(&rx, &mut queries);
        assert!(exit.is_some());
        assert!(
            String::from_utf8_lossy(&output).contains("host-state=/private/host-state"),
            "output: {:?}",
            String::from_utf8_lossy(&output)
        );
    }

    #[test]
    fn terminal_exit_is_published_after_the_reader_sends_final_output() {
        let (tx, rx) = mpsc::sync_channel(8);
        let (drained_tx, drained_rx) = mpsc::channel();
        let exit_tx = tx.clone();
        let waiter = thread::spawn(move || send_exit_after_drain(exit_tx, None, drained_rx));
        assert!(rx.recv_timeout(Duration::from_millis(20)).is_err());
        tx.send(Message::Data(b"final output".to_vec())).unwrap();
        drained_tx.send(()).unwrap();
        assert!(
            matches!(rx.recv_timeout(Duration::from_secs(2)).unwrap(), Message::Data(bytes) if bytes == b"final output")
        );
        assert!(matches!(
            rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            Message::Exit(_)
        ));
        waiter.join().unwrap();
    }

    #[test]
    fn terminal_exit_does_not_wait_forever_for_a_descendant_holding_the_pty() {
        let (tx, rx) = mpsc::sync_channel(8);
        let (_drained_tx, drained_rx) = mpsc::channel();
        let waiter = thread::spawn(move || send_exit_after_drain(tx, None, drained_rx));
        assert!(matches!(
            rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            Message::Exit(_)
        ));
        waiter.join().unwrap();
    }

    #[test]
    fn spawns_a_shell_streams_output_and_reports_exit() {
        let manager = TerminalManager::with_notifier(Arc::new(|_| {}));
        let shell = pty::TestShell::isolated();
        let (tx, rx) = channel::<InvokeResponseBody>();
        let sink = Channel::new(move |body| {
            let _ = tx.send(body);
            Ok(())
        });

        let prefs = manager.prefs.get();
        let info = manager
            .spawn_for_with_spec(
                shell.cwd(),
                80,
                24,
                CursorPosition::default(),
                "t1",
                SubscriberKey::Webview,
                sink,
                shell.spec(),
                &prefs,
            )
            .expect("spawn");
        assert!(info.alive);
        assert_eq!(info.shell_flavor, ShellFlavor::from_path(&info.shell));
        assert_eq!(
            serde_json::to_value(&info).unwrap()["shellFlavor"],
            serde_json::to_value(info.shell_flavor).unwrap()
        );
        assert_eq!(manager.list().len(), 1);
        manager.resize(info.id, 100, 30).expect("resize");
        manager
            .write(info.id, &shell.print("pty-ok-42"))
            .expect("write");
        let mut queries = LaterCursorQueries::new("spawns_a_shell", &manager, info.id);
        let mut printed = Vec::new();
        let seen = collect_until_printed(&rx, &mut queries, &mut printed, "pty-ok-42");
        assert!(seen, "saida: {}", String::from_utf8_lossy(&printed));
        assert_eq!(
            queries.answered, 0,
            "a pergunta de cursor da abertura do ConPTY nao pode chegar ao app"
        );
        manager.write(info.id, &shell.exit_with(3)).expect("write");

        let (_, exit) = collect_until_exit(&rx, &mut queries);
        let exit = exit.expect("mensagem de fim");
        assert_eq!(exit["type"], "exit");
        assert_eq!(exit["code"], 3);
        assert!(manager.list().is_empty());
        assert!(manager.write(info.id, b"x").is_err());
    }

    // O daemon do Codex nao prova de quem e cada conversa; ao fechar o app,
    // cada terminal guarda o id que o proprio Codex anuncia ao sair, mesmo
    // com os dois na mesma pasta.
    #[cfg(unix)]
    #[test]
    fn closing_the_app_keeps_the_conversation_each_codex_announces() {
        let root = tempfile::tempdir().unwrap();
        let home = root.path().canonicalize().unwrap();
        std::fs::create_dir_all(home.join(".codex")).unwrap();
        let source = Arc::new(procs::FakeProcs::default());
        let manager = TerminalManager::with_environment(
            Arc::new(|_| {}),
            Arc::new(|_| {}),
            PrefsState::new(Preferences::default()),
            home.clone(),
            source.clone(),
        )
        .with_journal(home.join("journal"));
        let ids = [
            "12345678-1234-4234-8234-123456789abc",
            "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
        ];
        let shell = pty::TestShell::isolated();
        let mut tabs = Vec::new();
        for (i, id) in ids.iter().enumerate() {
            let tag = format!("codex_{i}");
            let (tx, rx) = channel::<InvokeResponseBody>();
            let info = manager
                .spawn_for_with_spec(
                    home.to_str().unwrap(),
                    80,
                    24,
                    CursorPosition::default(),
                    &tag,
                    SubscriberKey::Webview,
                    Channel::new(move |body| {
                        let _ = tx.send(body);
                        Ok(())
                    }),
                    shell.spec(),
                    &manager.prefs.get(),
                )
                .unwrap();
            let shell_pid = info.pid.unwrap();
            let agent_pid = 910_000 + i as u32;
            source.set_children(shell_pid, vec![agent_pid]);
            source.set_info(procs::ProcInfo {
                pid: shell_pid,
                ..Default::default()
            });
            source.set_info(procs::ProcInfo {
                pid: agent_pid,
                ppid: shell_pid,
                start_sec: 100,
                ..Default::default()
            });
            source.set_cwd(agent_pid, home.to_string_lossy());
            source.set_command(
                agent_pid,
                CommandLine {
                    exe: "/x/codex".into(),
                    argv: vec!["/x/codex".into(), "--yolo".into()],
                    env: HashMap::from([("PATH".to_string(), "/x:/usr/bin".to_string())]),
                },
            );
            // Faz o papel do Codex no terminal: espera o Ctrl+C e anuncia a
            // conversa como o Codex faz ao sair.
            let script = home.join(format!("codex-{i}.sh"));
            std::fs::write(
                &script,
                format!(
                    "trap 'printf \"To continue this session, run \\033[1mcodex resume {id}\\033[0m\\n\"; exit 0' INT\nprintf 'pronto-{i}\\n'\nwhile :; do sleep 0.05; done\n"
                ),
            )
            .unwrap();
            manager
                .write(info.id, format!("sh '{}'\n", script.display()).as_bytes())
                .unwrap();
            let mut queries = LaterCursorQueries::new("codex_announces", &manager, info.id);
            let mut printed = Vec::new();
            assert!(
                collect_until_printed(&rx, &mut queries, &mut printed, &format!("pronto-{i}")),
                "saida: {}",
                String::from_utf8_lossy(&printed)
            );
            tabs.push(tag);
        }
        manager.kill_all_blocking();
        let store = JournalStore::new(home.join("journal"));
        for (i, tag) in tabs.iter().enumerate() {
            let saved = store.saved_agent(tag).expect("conversa anunciada");
            assert_eq!(saved.agent, resume::CODEX);
            assert_eq!(saved.session_id, ids[i]);
            assert_eq!(saved.config_dir, None);
            assert_eq!(
                saved.args,
                vec!["--dangerously-bypass-approvals-and-sandbox".to_string()]
            );
            assert_eq!(saved.search_path.as_deref(), Some("/x:/usr/bin"));
            assert!(
                String::from_utf8_lossy(&store.history(tag)).contains(ids[i]),
                "o anuncio fica no historico da propria aba"
            );
        }
    }

    #[test]
    fn idle_prompt_holds_the_foreground_on_each_system() {
        if cfg!(windows) {
            assert!(shell_holds_foreground(None, Some(10)));
            assert!(!shell_holds_foreground(Some(11), Some(10)));
        } else {
            assert!(shell_holds_foreground(Some(10), Some(10)));
            assert!(!shell_holds_foreground(None, Some(10)));
            assert!(!shell_holds_foreground(Some(11), Some(10)));
        }
    }

    #[test]
    fn three_cards_keep_proven_conversations_through_snapshot_and_restart() {
        for agent in [resume::CODEX, resume::CLAUDE] {
            let root = tempfile::tempdir().unwrap();
            let home = root.path().canonicalize().unwrap();
            let config = home.join(if agent == resume::CODEX {
                ".codex"
            } else {
                ".claude"
            });
            std::fs::create_dir_all(config.join("sessions")).unwrap();
            let source = Arc::new(procs::FakeProcs::default());
            let manager = TerminalManager::with_environment(
                Arc::new(|_| {}),
                Arc::new(|_| {}),
                PrefsState::new(Preferences::default()),
                home.clone(),
                source.clone(),
            );
            struct Cleanup(TerminalManager);
            impl Drop for Cleanup {
                fn drop(&mut self) {
                    self.0.kill_all_blocking();
                }
            }
            let cleanup = Cleanup(manager.clone());
            // An independent store keeps periodic background snapshots out of
            // this fixture; every sample below uses the real snapshot path.
            let store = JournalStore::new(home.join("journal"));
            let ids = [
                "12345678-1234-4234-8234-123456789abc",
                "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
                "11111111-2222-3333-4444-555555555555",
            ];
            let shell = pty::TestShell::isolated();
            let mut cards = Vec::new();
            for (i, uuid) in ids.iter().enumerate() {
                let tag = format!("same_cwd_{i}");
                let info = manager
                    .spawn_for_with_spec(
                        home.to_str().unwrap(),
                        80,
                        24,
                        CursorPosition::default(),
                        &tag,
                        SubscriberKey::Webview,
                        Channel::new(|_| Ok(())),
                        shell.spec(),
                        &manager.prefs.get(),
                    )
                    .unwrap();
                let shell_pid = info.pid.unwrap();
                let agent_pid = 900_000 + i as u32;
                source.set_children(shell_pid, vec![agent_pid]);
                source.set_info(procs::ProcInfo {
                    pid: shell_pid,
                    ..Default::default()
                });
                source.set_info(procs::ProcInfo {
                    pid: agent_pid,
                    ppid: shell_pid,
                    start_sec: 100,
                    ..Default::default()
                });
                source.set_cwd(agent_pid, home.to_string_lossy());
                let program = if agent == resume::CODEX {
                    "codex"
                } else {
                    "claude"
                };
                source.set_command(
                    agent_pid,
                    CommandLine {
                        exe: program.into(),
                        argv: vec![program.into()],
                        env: Default::default(),
                    },
                );
                let path = if agent == resume::CODEX {
                    config.join(format!("sessions/rollout-2026-10-16-{uuid}.jsonl"))
                } else {
                    config.join(format!("sessions/{agent_pid}.json"))
                };
                let record = if agent == resume::CODEX {
                    serde_json::json!({"type":"session_meta","payload":{"id":uuid,"cwd":home}})
                } else {
                    serde_json::json!({"pid":agent_pid,"sessionId":uuid,"cwd":home,"startedAt":100000,"kind":"interactive"})
                };
                std::fs::write(&path, record.to_string()).unwrap();
                source.set_open_files(agent_pid, vec![path.to_string_lossy().into_owned()]);
                cards.push((tag, shell_pid, agent_pid, path));
            }
            let sample = || {
                snapshot(
                    &manager.inner,
                    &store,
                    &manager.commands,
                    &home,
                    source.as_ref(),
                    &manager.closing,
                )
            };
            sample();
            for (i, (tag, _, _, _)) in cards.iter().enumerate() {
                assert_eq!(store.saved_agent(tag).unwrap().session_id, ids[i]);
            }
            // Losing process file access must not erase an association or
            // replace it with another card's recent file in the same cwd.
            for (_, _, pid, path) in &cards {
                source.set_open_files(*pid, vec![]);
                if agent == resume::CLAUDE {
                    std::fs::remove_file(path).unwrap();
                }
            }
            sample();
            // Process teardown during app shutdown cannot erase the saved
            // IDs, even if another sample runs before the shells are removed.
            manager.closing.store(true, Ordering::SeqCst);
            for (_, shell_pid, _, _) in &cards {
                source.set_children(*shell_pid, vec![]);
            }
            sample();
            drop(cleanup); // close all three shells, then reopen the store
            let reopened = JournalStore::new(home.join("journal"));
            for (i, (tag, _, _, _)) in cards.iter().enumerate() {
                let plan = reopened
                    .saved(tag, ShellFlavor::Posix)
                    .unwrap()
                    .resume
                    .unwrap();
                assert_eq!(
                    plan.session_id, ids[i],
                    "{agent} card {i} keeps its own UUID after restart"
                );
            }
        }
    }

    #[test]
    fn proven_conversation_is_not_inherited_by_a_reused_agent_pid() {
        let root = tempfile::tempdir().unwrap();
        let source = procs::FakeProcs::default();
        let record = resume::AgentSession {
            agent: resume::CODEX.into(),
            session_id: "12345678-1234-4234-8234-123456789abc".into(),
            cwd: None,
            config_dir: None,
            profile_name: None,
            args: vec![],
            search_path: None,
        };
        let manager = TerminalManager::with_notifier(Arc::new(|_| {}));
        struct Cleanup(TerminalManager);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                self.0.kill_all_blocking();
            }
        }
        let _cleanup = Cleanup(manager.clone());
        let shell = pty::TestShell::isolated();
        let info = spawn_test_shell(
            &manager,
            &shell,
            "pid_reuse",
            SubscriberKey::Webview,
            Channel::new(|_| Ok(())),
        );
        let pid = 900_100;
        source.set_children(info.pid.unwrap(), vec![pid]);
        source.set_info(procs::ProcInfo {
            pid,
            ppid: info.pid.unwrap(),
            start_sec: 200,
            ..Default::default()
        });
        manager
            .lock()
            .sessions
            .get_mut(&info.id)
            .unwrap()
            .observed_agent = Some(ObservedAgent {
            pid,
            start_sec: 100,
            record,
        });
        let store = JournalStore::new(root.path().join("journal"));
        snapshot(
            &manager.inner,
            &store,
            &manager.commands,
            root.path(),
            &source,
            &manager.closing,
        );
        assert!(
            store.saved_agent("pid_reuse").is_none(),
            "a new process cannot inherit the previous conversation"
        );
    }

    #[test]
    fn history_and_state_outlive_the_shell_on_disk() {
        let dir = std::env::temp_dir().join(format!("oc-terminal-journal-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let manager = TerminalManager::with_notifier(Arc::new(|_| {})).with_journal(dir.clone());
        let shell = pty::TestShell::isolated();
        let (tx, rx) = channel::<InvokeResponseBody>();
        let sink = Channel::new(move |body| {
            let _ = tx.send(body);
            Ok(())
        });
        let info = spawn_test_shell(&manager, &shell, "s_journal", SubscriberKey::Webview, sink);
        let saved = manager.saved("s_journal").expect("estado gravado ao abrir");
        // A pasta e publicada na forma portatil, o mesmo contrato do
        // `the_session_publishes_its_folder_in_the_portable_form`.
        assert_eq!(
            (saved.cwd.as_str(), saved.cols, saved.rows),
            (crate::platform::to_portable(shell.cwd()).as_str(), 80, 24)
        );
        assert!(saved.resume.is_none());
        assert_eq!(manager.live_count(), 1);
        manager
            .write(info.id, &shell.print("historico-42"))
            .expect("write");
        let mut queries = LaterCursorQueries::new("history", &manager, info.id);
        let mut printed = Vec::new();
        assert!(collect_until_printed(
            &rx,
            &mut queries,
            &mut printed,
            "historico-42"
        ));
        manager.write(info.id, &shell.exit_with(0)).expect("write");
        let (_, exit) = collect_until_exit(&rx, &mut queries);
        assert!(exit.is_some());
        let history = manager.saved_history("s_journal");
        assert!(String::from_utf8_lossy(&history).contains("historico-42"));
        assert!(history.ends_with(journal::TERMINAL_RESET));
        manager.forget("s_journal");
        assert!(manager.saved("s_journal").is_none());
        assert!(manager.saved_history("s_journal").is_empty());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn rejects_missing_directory() {
        let manager = TerminalManager::with_notifier(Arc::new(|_| {}));
        let sink = Channel::new(|_| Ok(()));
        let missing = std::env::temp_dir().join(format!(
            "cialai-missing-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        let _ = std::fs::remove_dir_all(&missing);
        let error = manager
            .spawn(
                &missing.to_string_lossy(),
                80,
                24,
                CursorPosition::default(),
                "t2",
                None,
                false,
                sink,
            )
            .unwrap_err();
        assert!(error.contains("Pasta não encontrada"));
    }

    /// Marca o processo de teste que roda com o ambiente simulado de um AppImage.
    #[cfg(unix)]
    const APPIMAGE_TEST_CHILD: &str = "CIALAI_TEST_APPIMAGE_PTY";

    /// Abre um PTY real num processo de teste próprio, com as variáveis que o `AppRun` e
    /// o hook do GTK exportam e a pasta dentro do bundle, e confere pelo `env` do shell
    /// que nenhuma variável aponta para o `APPDIR`. O ambiente simulado existe só nesse
    /// processo; os outros testes seguem com o ambiente de sempre.
    #[cfg(unix)]
    #[test]
    fn appimage_environment_never_reaches_the_shell() {
        if std::env::var_os(APPIMAGE_TEST_CHILD).is_some() {
            return appimage_shell_in_simulated_bundle();
        }
        let home = std::env::temp_dir().canonicalize().unwrap();
        let appdir = home.join(format!(".mount_CialaiTeste{}", std::process::id()));
        let usr = appdir.join("usr");
        std::fs::create_dir_all(&usr).unwrap();
        let bundle = |rest: &str| format!("{}{rest}", appdir.display());
        let mut path = vec![bundle("/usr/bin/"), bundle("/usr/sbin/"), String::new()];
        path.extend(
            std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())
                .map(|entry| entry.to_string_lossy().into_owned()),
        );
        path.push(String::new());

        let output = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "workspace::terminal::tests::appimage_environment_never_reaches_the_shell",
                "--nocapture",
            ])
            .current_dir(&usr)
            .env(APPIMAGE_TEST_CHILD, "1")
            .env("HOME", &home)
            .env("PWD", &usr)
            .env("APPDIR", &appdir)
            .env("APPIMAGE", home.join("Cialai_amd64.AppImage"))
            .env("ARGV0", "./Cialai_amd64.AppImage")
            .env("OWD", &home)
            .env("PATH", path.join(":"))
            .env(
                "LD_LIBRARY_PATH",
                format!(
                    "{}:{}:",
                    bundle("/usr/lib/"),
                    bundle("/usr/lib/x86_64-linux-gnu/")
                ),
            )
            .env("PYTHONHOME", bundle("/usr/"))
            .env(
                "PYTHONPATH",
                format!(
                    "{}:/opt/cialai-teste/python",
                    bundle("/usr/share/pyshared/")
                ),
            )
            .env("PYTHONDONTWRITEBYTECODE", "1")
            .env("PERLLIB", format!("{}:", bundle("/usr/share/perl5/")))
            .env(
                "QT_PLUGIN_PATH",
                format!("{}:", bundle("/usr/lib/qt5/plugins/")),
            )
            .env(
                "GST_PLUGIN_SYSTEM_PATH_1_0",
                format!("{}:", bundle("/usr/lib/gstreamer-1.0")),
            )
            .env("GDK_BACKEND", "x11")
            .env("GTK_THEME", "Adwaita:light")
            .env("GTK_PATH", bundle("//usr/lib/gtk-3.0"))
            .env("GTK_EXE_PREFIX", bundle("//usr"))
            .env("GTK_DATA_PREFIX", &appdir)
            .env(
                "GTK_IM_MODULE_FILE",
                bundle("//usr/lib/gtk-3.0/3.0.0/immodules.cache"),
            )
            .env(
                "GDK_PIXBUF_MODULE_FILE",
                bundle("//usr/lib/gdk-pixbuf-2.0/2.10.0/loaders.cache"),
            )
            .env("GIO_EXTRA_MODULES", bundle("//usr/lib/gio/modules"))
            .env(
                "GSETTINGS_SCHEMA_DIR",
                bundle("//usr/share/glib-2.0/schemas"),
            )
            .env(
                "XDG_DATA_DIRS",
                format!(
                    "{}:{}:/usr/share:",
                    bundle("/usr/share/"),
                    bundle("/usr/share")
                ),
            )
            .output()
            .unwrap();
        let _ = std::fs::remove_dir_all(&appdir);
        let stdout = String::from_utf8_lossy(&output.stdout);
        // Um filtro que não casasse rodaria zero testes e sairia com sucesso.
        assert!(
            output.status.success() && stdout.contains("test result: ok. 1 passed"),
            "processo com ambiente de AppImage falhou:\n{stdout}\n{}",
            String::from_utf8_lossy(&output.stderr)
        );
    }

    #[cfg(unix)]
    fn appimage_shell_in_simulated_bundle() {
        let appdir = std::env::var("APPDIR").expect("APPDIR simulado");
        let home = PathBuf::from(std::env::var_os("HOME").expect("HOME simulado"));
        let manager = TerminalManager::with_notifier(Arc::new(|_| {}));
        let shell = pty::TestShell::isolated();
        let (channel, rx) = sink();
        let prefs = manager.prefs.get();
        // Sem pasta pedida o shell abre na pasta pessoal, não na pasta herdada do bundle.
        let info = manager
            .spawn_for_with_spec(
                "",
                200,
                24,
                CursorPosition::default(),
                "appimage",
                SubscriberKey::Webview,
                channel,
                shell.spec(),
                &prefs,
            )
            .expect("spawn");
        assert_eq!(Path::new(&info.cwd), home);
        manager
            .write(
                info.id,
                b"env; printf 'pasta=%s\\n' \"$(pwd -P)\"; exit 0\n",
            )
            .expect("write");
        let mut queries = LaterCursorQueries::new("appimage", &manager, info.id);
        let (output, exit) = collect_until_exit(&rx, &mut queries);
        let output = String::from_utf8_lossy(&output).replace('\r', "");
        assert!(exit.is_some(), "o shell não terminou: {output}");
        let variable = |name: &str| {
            output
                .lines()
                .find_map(|line| line.strip_prefix(&format!("{name}=")))
                .map(str::to_string)
        };
        assert_eq!(
            variable("TERM_PROGRAM").as_deref(),
            Some("Cialai"),
            "{output}"
        );
        assert!(
            !output.contains(&appdir),
            "o bundle vazou para o shell:\n{output}"
        );
        for name in [
            "APPDIR",
            "APPIMAGE",
            "ARGV0",
            "OWD",
            "PYTHONHOME",
            "PYTHONDONTWRITEBYTECODE",
            "LD_LIBRARY_PATH",
            "PERLLIB",
            "QT_PLUGIN_PATH",
            "GDK_BACKEND",
            "GTK_THEME",
            "GTK_PATH",
            "GIO_EXTRA_MODULES",
            "GSETTINGS_SCHEMA_DIR",
        ] {
            assert_eq!(variable(name), None, "{name} chegou ao shell:\n{output}");
        }
        assert_eq!(
            variable("PYTHONPATH").as_deref(),
            Some("/opt/cialai-teste/python")
        );
        assert_eq!(variable("XDG_DATA_DIRS").as_deref(), Some("/usr/share"));
        let path = variable("PATH").expect("PATH no shell");
        assert!(
            !path.split(':').any(str::is_empty),
            "PATH com entrada vazia: {path}"
        );
        assert!(
            output.contains(&format!("pasta={}", home.display())),
            "pasta do shell:\n{output}"
        );
    }

    #[test]
    fn kill_ends_the_session() {
        let manager = TerminalManager::with_notifier(Arc::new(|_| {}));
        let shell = pty::TestShell::isolated();
        let (tx, rx) = channel::<InvokeResponseBody>();
        let sink = Channel::new(move |body| {
            let _ = tx.send(body);
            Ok(())
        });
        let prefs = manager.prefs.get();
        let info = manager
            .spawn_for_with_spec(
                shell.cwd(),
                80,
                24,
                CursorPosition::default(),
                "t1",
                SubscriberKey::Webview,
                sink,
                shell.spec(),
                &prefs,
            )
            .expect("spawn");
        manager.kill(info.id).expect("kill");
        let mut queries = LaterCursorQueries::new("kill", &manager, info.id);
        let (_, exit) = collect_until_exit(&rx, &mut queries);
        assert!(exit.is_some(), "o fim da sessao deve chegar pelo canal");
        assert!(manager.list().is_empty());
    }

    /// Manager que guarda cada `TerminalExit`, o mesmo valor que vira
    /// `pty://exit` no webview e na ponte.
    fn exit_recorder() -> (TerminalManager, Arc<Mutex<Vec<TerminalExit>>>) {
        let exits = Arc::new(Mutex::new(Vec::new()));
        let seen = exits.clone();
        let manager = TerminalManager::with_notifier(Arc::new(move |exit| {
            seen.lock().unwrap().push(exit);
        }));
        (manager, exits)
    }

    fn wait_for_exit(exits: &Mutex<Vec<TerminalExit>>, id: u32) -> TerminalExit {
        let deadline = Instant::now() + Duration::from_secs(20);
        loop {
            if let Some(exit) = exits.lock().unwrap().iter().find(|exit| exit.id == id) {
                return exit.clone();
            }
            assert!(Instant::now() < deadline, "o fim do PTY {id} nao chegou");
            thread::sleep(Duration::from_millis(20));
        }
    }

    // Duas abas da mesma sessao: o celular fecha uma e o computador, que nao
    // pediu, precisa saber que nao foi falha. Todo assinante e o evento
    // recebem a marca.
    #[test]
    fn requested_kill_is_marked_for_every_subscriber() {
        let (manager, exits) = exit_recorder();
        let shell = pty::TestShell::isolated();
        let (tx, rx) = channel::<InvokeResponseBody>();
        let sink = Channel::new(move |body| {
            let _ = tx.send(body);
            Ok(())
        });
        let info = spawn_test_shell(
            &manager,
            &shell,
            "kill_marked",
            SubscriberKey::Webview,
            sink,
        );
        let (phone_tx, phone_rx) = channel::<InvokeResponseBody>();
        manager
            .attach_for(
                info.id,
                SubscriberKey::Remote(7),
                Channel::new(move |body| {
                    let _ = phone_tx.send(body);
                    Ok(())
                }),
            )
            .expect("o celular assina o mesmo PTY");
        manager.kill(info.id).expect("kill vindo do celular");
        let mut queries = LaterCursorQueries::new("kill_marked", &manager, info.id);
        let (_, desktop) = collect_until_exit(&rx, &mut queries);
        let desktop = desktop.expect("fim no computador");
        assert_eq!(desktop["requested"], true);
        let mut phone_queries = LaterCursorQueries::new("kill_marked_phone", &manager, info.id);
        let (_, phone) = collect_until_exit(&phone_rx, &mut phone_queries);
        assert_eq!(phone.expect("fim no celular")["requested"], true);
        let event = wait_for_exit(&exits, info.id);
        assert!(event.requested);
        assert_eq!(serde_json::to_value(&event).unwrap()["requested"], true);
    }

    #[test]
    fn requested_kill_without_subscribers_is_still_marked() {
        let (manager, exits) = exit_recorder();
        let shell = pty::TestShell::isolated();
        let info = spawn_test_shell(
            &manager,
            &shell,
            "kill_alone",
            SubscriberKey::Webview,
            Channel::new(|_| Ok(())),
        );
        manager
            .detach(info.id, SubscriberKey::Webview)
            .expect("detach");
        manager.kill(info.id).expect("kill");
        let event = wait_for_exit(&exits, info.id);
        assert!(event.requested);
        assert_eq!(serde_json::to_value(&event).unwrap()["requested"], true);
        assert!(manager.list().is_empty());
    }

    // Um processo que sai sozinho com erro continua sendo falha: sem a marca,
    // nem no canal nem no evento, onde o campo nem aparece.
    #[test]
    fn spontaneous_exit_with_an_error_is_not_marked() {
        let (manager, exits) = exit_recorder();
        let shell = pty::TestShell::isolated();
        let (tx, rx) = channel::<InvokeResponseBody>();
        let sink = Channel::new(move |body| {
            let _ = tx.send(body);
            Ok(())
        });
        let info = spawn_test_shell(&manager, &shell, "exit_alone", SubscriberKey::Webview, sink);
        manager.write(info.id, &shell.exit_with(3)).expect("write");
        let mut queries = LaterCursorQueries::new("exit_alone", &manager, info.id);
        let (_, exit) = collect_until_exit(&rx, &mut queries);
        let exit = exit.expect("fim pelo canal");
        assert_eq!(exit["code"], 3);
        assert!(exit.get("requested").is_none(), "fim: {exit}");
        let event = wait_for_exit(&exits, info.id);
        assert!(!event.requested);
        assert!(
            serde_json::to_value(&event)
                .unwrap()
                .get("requested")
                .is_none()
        );
    }

    // O shell sai sozinho e o pedido de fim chega antes de o `finish` remover
    // a sessao. O teste segura a trava do manager, que o `finish` precisa,
    // espera o processo sair e da o mesmo passo que o `kill` da com a trava.
    // Depois o `kill` de verdade, que chega antes ou depois do `finish`.
    // Em nenhum dos casos a saida vira morte pedida.
    #[cfg(unix)]
    #[test]
    fn kill_after_the_process_exited_on_its_own_is_not_marked() {
        let (manager, exits) = exit_recorder();
        let shell = pty::TestShell::isolated();
        let mut held = false;
        for attempt in 0..3 {
            let (tx, rx) = channel::<InvokeResponseBody>();
            let sink = Channel::new(move |body| {
                let _ = tx.send(body);
                Ok(())
            });
            let tag = format!("late_kill_{attempt}");
            let info = spawn_test_shell(&manager, &shell, &tag, SubscriberKey::Webview, sink);
            manager.write(info.id, &shell.exit_with(7)).expect("write");
            {
                let guard = manager.lock();
                if let Some(session) = guard.sessions.get(&info.id) {
                    let deadline = Instant::now() + Duration::from_secs(20);
                    while session.exit_cause.load(Ordering::SeqCst) != EXIT_ON_ITS_OWN {
                        assert!(Instant::now() < deadline, "o shell nao saiu");
                        thread::sleep(Duration::from_millis(1));
                    }
                    session.request_exit();
                    assert_eq!(session.exit_cause.load(Ordering::SeqCst), EXIT_ON_ITS_OWN);
                    held = true;
                }
            }
            let _ = manager.kill(info.id);
            let mut queries = LaterCursorQueries::new("late_kill", &manager, info.id);
            let (_, exit) = collect_until_exit(&rx, &mut queries);
            let exit = exit.expect("fim pelo canal");
            assert_eq!(exit["code"], 7);
            assert!(exit.get("requested").is_none(), "fim: {exit}");
            assert!(!wait_for_exit(&exits, info.id).requested);
            if held {
                break;
            }
        }
        assert!(held, "a sessao precisa seguir aberta depois da saida");
    }

    // A amostra ve o agente e tira a conversa de `resume_record`, porque ela
    // passa a viver em `observed_agent`. Fechar a aba com o app aberto
    // guarda essa conversa, para o ⇧⌘T retomar. Um shell que sai sozinho
    // segue sem retomada.
    #[test]
    fn probe_closed_tab_keeps_its_resume_plan() {
        for agent in [resume::CLAUDE, resume::CODEX] {
            let root = tempfile::tempdir().unwrap();
            let home = root.path().canonicalize().unwrap();
            let config = home.join(if agent == resume::CODEX {
                ".codex"
            } else {
                ".claude"
            });
            std::fs::create_dir_all(config.join("sessions")).unwrap();
            let source = Arc::new(procs::FakeProcs::default());
            let manager = TerminalManager::with_environment(
                Arc::new(|_| {}),
                Arc::new(|_| {}),
                PrefsState::new(Preferences::default()),
                home.clone(),
                source.clone(),
            )
            .with_journal(home.join("journal"));
            struct Cleanup(TerminalManager);
            impl Drop for Cleanup {
                fn drop(&mut self) {
                    self.0.kill_all_blocking();
                }
            }
            let _cleanup = Cleanup(manager.clone());
            let shell = pty::TestShell::isolated();
            let ids = [
                "12345678-1234-4234-8234-123456789abc",
                "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
            ];
            let mut tabs = Vec::new();
            for (i, uuid) in ids.iter().enumerate() {
                let tag = format!("closed_tab_{i}");
                let (tx, rx) = channel::<InvokeResponseBody>();
                let info = manager
                    .spawn_for_with_spec(
                        home.to_str().unwrap(),
                        80,
                        24,
                        CursorPosition::default(),
                        &tag,
                        SubscriberKey::Webview,
                        Channel::new(move |body| {
                            let _ = tx.send(body);
                            Ok(())
                        }),
                        shell.spec(),
                        &manager.prefs.get(),
                    )
                    .unwrap();
                let shell_pid = info.pid.unwrap();
                let agent_pid = 910_000 + i as u32;
                source.set_children(shell_pid, vec![agent_pid]);
                source.set_info(procs::ProcInfo {
                    pid: shell_pid,
                    ..Default::default()
                });
                source.set_info(procs::ProcInfo {
                    pid: agent_pid,
                    ppid: shell_pid,
                    start_sec: 100,
                    ..Default::default()
                });
                source.set_cwd(agent_pid, home.to_string_lossy());
                let program = if agent == resume::CODEX {
                    "codex"
                } else {
                    "claude"
                };
                source.set_command(
                    agent_pid,
                    CommandLine {
                        exe: program.into(),
                        argv: vec![program.into()],
                        env: Default::default(),
                    },
                );
                let path = if agent == resume::CODEX {
                    config.join(format!("sessions/rollout-2026-10-16-{uuid}.jsonl"))
                } else {
                    config.join(format!("sessions/{agent_pid}.json"))
                };
                let record = if agent == resume::CODEX {
                    serde_json::json!({"type":"session_meta","payload":{"id":uuid,"cwd":home}})
                } else {
                    serde_json::json!({"pid":agent_pid,"sessionId":uuid,"cwd":home,"startedAt":100000,"kind":"interactive"})
                };
                std::fs::write(&path, record.to_string()).unwrap();
                source.set_open_files(agent_pid, vec![path.to_string_lossy().into_owned()]);
                tabs.push((tag, info, rx));
            }
            snapshot(
                &manager.inner,
                manager.journal.as_deref().unwrap(),
                &manager.commands,
                &home,
                source.as_ref(),
                &manager.closing,
            );
            for (tag, info, _) in &tabs {
                let guard = manager.lock();
                let session = &guard.sessions[&info.id];
                assert!(session.resume_record.is_none(), "{agent} {tag}");
                assert!(session.observed_agent.is_some(), "{agent} {tag}");
            }

            let (closed_tag, closed, closed_rx) = &tabs[0];
            manager.kill(closed.id).expect("fechar a aba");
            let mut queries = LaterCursorQueries::new("closed_tab", &manager, closed.id);
            let (_, exit) = collect_until_exit(closed_rx, &mut queries);
            assert_eq!(exit.expect("fim da aba fechada")["requested"], true);
            let plan = manager
                .saved(closed_tag)
                .and_then(|saved| saved.resume)
                .unwrap_or_else(|| panic!("{agent}: a aba fechada perdeu a retomada"));
            assert_eq!(plan.agent, agent);
            assert_eq!(plan.session_id, ids[0]);

            let (ended_tag, ended, ended_rx) = &tabs[1];
            manager.write(ended.id, &shell.exit_with(0)).expect("write");
            let mut queries = LaterCursorQueries::new("ended_shell", &manager, ended.id);
            let (_, exit) = collect_until_exit(ended_rx, &mut queries);
            assert!(exit.expect("fim do shell").get("requested").is_none());
            assert!(
                manager
                    .saved(ended_tag)
                    .is_some_and(|saved| saved.resume.is_none()),
                "{agent}: shell que saiu sozinho nao deixa retomada"
            );
        }
    }

    /// Ambiente de um agente falso no shell de uma aba, com o registro da
    /// conversa que a amostra real reconhece. Nada aqui le registro real.
    struct AgentFixture {
        _root: tempfile::TempDir,
        home: PathBuf,
        config: PathBuf,
        agent: &'static str,
        source: Arc<procs::FakeProcs>,
        manager: TerminalManager,
        shell: pty::TestShell,
    }

    impl AgentFixture {
        fn new(agent: &'static str) -> Self {
            let root = tempfile::tempdir().unwrap();
            let home = root.path().canonicalize().unwrap();
            let config = home.join(if agent == resume::CODEX {
                ".codex"
            } else {
                ".claude"
            });
            std::fs::create_dir_all(config.join("sessions")).unwrap();
            std::fs::create_dir_all(home.join("outra")).unwrap();
            let source = Arc::new(procs::FakeProcs::default());
            let manager = TerminalManager::with_environment(
                Arc::new(|_| {}),
                Arc::new(|_| {}),
                PrefsState::new(Preferences::default()),
                home.clone(),
                source.clone(),
            )
            .with_journal(home.join("journal"));
            Self {
                _root: root,
                home,
                config,
                agent,
                source,
                manager,
                shell: pty::TestShell::isolated(),
            }
        }

        fn open(
            &self,
            tag: &str,
            cwd: &Path,
            restore: bool,
        ) -> (TerminalInfo, Receiver<InvokeResponseBody>) {
            let (tx, rx) = channel::<InvokeResponseBody>();
            let info = self
                .manager
                .spawn_owned_with_spec(
                    cwd.to_str().unwrap(),
                    80,
                    24,
                    CursorPosition::default(),
                    tag,
                    None,
                    restore,
                    SubscriberKey::Webview,
                    Channel::new(move |body| {
                        let _ = tx.send(body);
                        Ok(())
                    }),
                    self.shell.spec(),
                    &self.manager.prefs.get(),
                )
                .unwrap();
            (info, rx)
        }

        /// Poe um agente com a conversa `uuid` no shell e roda a amostra.
        fn run_agent(&self, info: &TerminalInfo, agent_pid: u32, uuid: &str) {
            let shell_pid = info.pid.unwrap();
            self.source.set_children(shell_pid, vec![agent_pid]);
            self.source.set_info(procs::ProcInfo {
                pid: shell_pid,
                ..Default::default()
            });
            self.source.set_info(procs::ProcInfo {
                pid: agent_pid,
                ppid: shell_pid,
                start_sec: 100,
                ..Default::default()
            });
            self.source.set_cwd(agent_pid, self.home.to_string_lossy());
            let program = if self.agent == resume::CODEX {
                "codex"
            } else {
                "claude"
            };
            self.source.set_command(
                agent_pid,
                CommandLine {
                    exe: program.into(),
                    argv: vec![program.into()],
                    env: Default::default(),
                },
            );
            let (path, record) = if self.agent == resume::CODEX {
                (
                    self.config
                        .join(format!("sessions/rollout-2026-10-16-{uuid}.jsonl")),
                    serde_json::json!({"type":"session_meta","payload":{"id":uuid,"cwd":self.home}}),
                )
            } else {
                (
                    self.config.join(format!("sessions/{agent_pid}.json")),
                    serde_json::json!({"pid":agent_pid,"sessionId":uuid,"cwd":self.home,"startedAt":100000,"kind":"interactive"}),
                )
            };
            std::fs::write(&path, record.to_string()).unwrap();
            self.source
                .set_open_files(agent_pid, vec![path.to_string_lossy().into_owned()]);
            self.sample();
            let guard = self.manager.lock();
            assert!(guard.sessions[&info.id].observed_agent.is_some());
        }

        fn sample(&self) {
            snapshot(
                &self.manager.inner,
                self.manager.journal.as_deref().unwrap(),
                &self.manager.commands,
                &self.home,
                self.source.as_ref(),
                &self.manager.closing,
            );
        }

        fn wait_exit(&self, info: &TerminalInfo, rx: &Receiver<InvokeResponseBody>) {
            let mut queries = LaterCursorQueries::new("agent_fixture", &self.manager, info.id);
            let (_, exit) = collect_until_exit(rx, &mut queries);
            assert_eq!(exit.expect("fim do shell velho")["requested"], true);
        }

        /// Conversa no plano de retomada que o disco guarda para a tag.
        fn saved_plan(&self, tag: &str) -> Option<String> {
            self.manager
                .saved(tag)
                .and_then(|saved| saved.resume)
                .map(|plan| plan.session_id)
        }

        /// Conversa que o shell vivo aceitaria retomar.
        fn inherited(&self, info: &TerminalInfo) -> Option<String> {
            self.manager.lock().sessions[&info.id]
                .resume_record
                .as_ref()
                .map(|record| record.session_id.clone())
        }
    }

    impl Drop for AgentFixture {
        fn drop(&mut self) {
            self.manager.kill_all_blocking();
        }
    }

    // Fechar a aba e reabrir com ⇧⌘T retoma; reiniciar e trocar de pasta abrem
    // um shell limpo, sem conversa velha no disco nem no shell novo, e so um
    // agente novo aberto nele volta a ser guardado.
    #[test]
    fn reopening_keeps_while_restart_and_folder_change_forget_the_conversation() {
        for agent in [resume::CLAUDE, resume::CODEX] {
            let fixture = AgentFixture::new(agent);
            let home = fixture.home.clone();
            let ids = [
                "12345678-1234-4234-8234-123456789abc",
                "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
                "11111111-2222-3333-4444-555555555555",
                "99999999-8888-4777-8666-555555555555",
            ];

            // Fechar e reabrir: a reabertura pede `restore`.
            let (closed, rx) = fixture.open("t_fechada", &home, false);
            fixture.run_agent(&closed, 920_000, ids[0]);
            fixture.manager.kill(closed.id).unwrap();
            fixture.wait_exit(&closed, &rx);
            assert_eq!(fixture.saved_plan("t_fechada").as_deref(), Some(ids[0]));
            let (reopened, _) = fixture.open("t_fechada", &home, true);
            assert_eq!(
                fixture.inherited(&reopened).as_deref(),
                Some(ids[0]),
                "{agent}: a aba reaberta retoma"
            );

            // Reiniciar com o shell velho terminando depois do novo nascer.
            let (old, old_rx) = fixture.open("t_reiniciada", &home, false);
            fixture.run_agent(&old, 920_001, ids[1]);
            let (fresh, _) = fixture.open("t_reiniciada", &home, false);
            fixture.manager.kill(old.id).unwrap();
            fixture.wait_exit(&old, &old_rx);
            assert_eq!(fixture.inherited(&fresh), None, "{agent}: reiniciar");
            assert_eq!(
                fixture.saved_plan("t_reiniciada"),
                None,
                "{agent}: reiniciar"
            );
            fixture.sample();
            assert_eq!(fixture.saved_plan("t_reiniciada"), None, "{agent}: amostra");
            // Um agente novo nesse shell volta a ser guardado.
            fixture.run_agent(&fresh, 920_002, ids[3]);
            assert_eq!(fixture.saved_plan("t_reiniciada").as_deref(), Some(ids[3]));

            // Reiniciar com o shell velho ja encerrado.
            let (old, old_rx) = fixture.open("t_depois", &home, false);
            fixture.run_agent(&old, 920_003, ids[2]);
            fixture.manager.kill(old.id).unwrap();
            fixture.wait_exit(&old, &old_rx);
            let (fresh, _) = fixture.open("t_depois", &home, false);
            assert_eq!(fixture.inherited(&fresh), None, "{agent}: reiniciar depois");
            assert_eq!(
                fixture.saved_plan("t_depois"),
                None,
                "{agent}: reiniciar depois"
            );

            // Trocar de pasta: o shell novo nasce na outra pasta e limpo.
            let (old, old_rx) = fixture.open("t_pasta", &home, false);
            fixture.run_agent(&old, 920_004, ids[0]);
            fixture.manager.kill(old.id).unwrap();
            fixture.wait_exit(&old, &old_rx);
            let (moved, _) = fixture.open("t_pasta", &home.join("outra"), false);
            assert_eq!(fixture.inherited(&moved), None, "{agent}: trocar de pasta");
            assert_eq!(
                fixture.saved_plan("t_pasta"),
                None,
                "{agent}: trocar de pasta"
            );
        }
    }

    // Aba que o app perdeu ao fechar: reabrir retoma, e reiniciar ou trocar a
    // pasta dela antes de reabrir esquece a conversa, sem `pty_kill` antes.
    #[test]
    fn a_tab_lost_with_the_app_forgets_its_conversation_unless_reopened() {
        let fixture = AgentFixture::new(resume::CLAUDE);
        let home = fixture.home.clone();
        let store = fixture.manager.journal.clone().unwrap();
        let record = resume::AgentSession {
            agent: resume::CLAUDE.into(),
            session_id: "12345678-1234-4234-8234-123456789abc".into(),
            cwd: None,
            config_dir: None,
            profile_name: None,
            args: vec![],
            search_path: None,
        };
        for tag in ["t_relancada", "t_limpa", "t_movida"] {
            store.write_meta(
                &SavedMeta::sample(tag, home.to_str().unwrap(), 80, 24, Some(record.clone())),
                || true,
            );
            assert!(fixture.saved_plan(tag).is_some());
        }
        let (relaunched, _) = fixture.open("t_relancada", &home, true);
        assert_eq!(
            fixture.inherited(&relaunched).as_deref(),
            Some(record.session_id.as_str())
        );
        let (restarted, _) = fixture.open("t_limpa", &home, false);
        assert_eq!(fixture.inherited(&restarted), None);
        assert_eq!(fixture.saved_plan("t_limpa"), None);
        let (moved, _) = fixture.open("t_movida", &home.join("outra"), false);
        assert_eq!(fixture.inherited(&moved), None);
        assert_eq!(fixture.saved_plan("t_movida"), None);
    }

    #[test]
    fn metrics_follow_the_foreground_job_and_measure_cpu() {
        let manager = TerminalManager::with_notifier(Arc::new(|_| {}));
        let shell = pty::TestShell::isolated();
        let (tx, rx) = channel::<InvokeResponseBody>();
        let sink = Channel::new(move |body| {
            let _ = tx.send(body);
            Ok(())
        });
        let info = spawn_test_shell(&manager, &shell, "m1", SubscriberKey::Webview, sink);
        let reader = drain_until_exit_in_background(
            rx,
            LaterCursorQueries::new("metrics", &manager, info.id),
        );
        // Espera o prompt: o shell em primeiro plano e sem job.
        let deadline = Instant::now() + Duration::from_secs(10);
        let mut idle = false;
        while Instant::now() < deadline {
            let sample = manager.metrics();
            if sample.len() == 1
                && sample[0].available
                && sample[0].foreground.is_none()
                && sample[0].shell_cwd.is_some()
            {
                idle = true;
                break;
            }
            thread::sleep(Duration::from_millis(100));
        }
        assert!(idle, "o shell deveria ficar em primeiro plano sem job");
        assert_eq!(manager.metrics()[0].tag, "m1");

        // Um job que ocupa a CPU: o lider do grupo em primeiro plano e o yes
        // e a soma de CPU da arvore precisa aparecer na segunda amostra.
        manager.write(info.id, &shell.burn_cpu()).expect("write");
        let deadline = Instant::now() + Duration::from_secs(10);
        let mut seen = None;
        while Instant::now() < deadline {
            thread::sleep(Duration::from_millis(250));
            let sample = manager.metrics().remove(0);
            if let Some(foreground) = &sample.foreground {
                if shell.cpu_process(&foreground.command) {
                    if let Some(cpu) = sample.cpu_percent {
                        if cpu > 20.0 {
                            seen = Some((foreground.clone(), cpu, sample.memory_bytes));
                            break;
                        }
                    }
                }
            }
        }
        let (foreground, cpu, memory) = seen.expect("yes em primeiro plano com CPU medida");
        assert!(shell.cpu_process(&foreground.command));
        assert!(foreground.agent.is_none());
        assert!(cpu > 20.0 && cpu < 800.0, "cpu fora da faixa: {cpu}");
        assert!(
            memory.unwrap_or(0) > 100 * 1024,
            "memoria da arvore muito baixa"
        );

        // O exit só vai depois de o job sair do primeiro plano: no Windows a linha digitada
        // junto do Ctrl C se perde enquanto o console entrega o sinal ao processo. Na CI do
        // Windows o PowerShell às vezes ignorou o primeiro Ctrl C, então ele se repete a
        // cada 3 s, como faria quem está no teclado.
        let deadline = Instant::now() + Duration::from_secs(15);
        let mut next_interrupt = Instant::now();
        let mut interrupted = false;
        while Instant::now() < deadline {
            if Instant::now() >= next_interrupt {
                manager.write(info.id, &[0x03]).expect("ctrl-c");
                next_interrupt = Instant::now() + Duration::from_secs(3);
            }
            thread::sleep(Duration::from_millis(100));
            if manager
                .metrics()
                .first()
                .is_some_and(|sample| sample.foreground.is_none())
            {
                interrupted = true;
                break;
            }
        }
        assert!(
            interrupted,
            "o Ctrl C deveria encerrar o job em primeiro plano"
        );
        manager.write(info.id, &shell.exit()).expect("exit");
        let exit = reader.join().expect("leitor do terminal");
        assert!(exit.is_some());
        assert!(manager.metrics().is_empty());
    }

    #[test]
    fn metrics_use_the_injected_process_source() {
        use super::procs::{CommandLine, FakeProcs, ProcInfo, ProcState, Usage};

        let fake = Arc::new(FakeProcs::default());
        let manager = TerminalManager::with_proc_source(Arc::new(|_| {}), fake.clone());
        struct Cleanup(TerminalManager);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                self.0.kill_all_blocking();
            }
        }
        let _cleanup = Cleanup(manager.clone());
        let test_shell = pty::TestShell::isolated();
        let info = spawn_test_shell(
            &manager,
            &test_shell,
            "fake-metrics",
            SubscriberKey::Webview,
            Channel::new(|_| Ok(())),
        );
        let shell = info.pid.expect("pid do shell");
        let agent = shell.saturating_add(10_000);
        fake.set_children(shell, vec![agent]);
        fake.set_info(ProcInfo {
            pid: shell,
            ppid: std::process::id(),
            pgid: shell,
            state: ProcState::Sleeping,
            comm: "zsh".into(),
            name: "zsh".into(),
            start_sec: 10,
        });
        fake.set_info(ProcInfo {
            pid: agent,
            ppid: shell,
            pgid: agent,
            state: ProcState::Running,
            comm: "node".into(),
            name: "node".into(),
            start_sec: 11,
        });
        fake.set_usages(
            shell,
            [
                Usage {
                    cpu_nanos: 1_000,
                    footprint: 4_096,
                },
                Usage {
                    cpu_nanos: 2_000_000,
                    footprint: 4_096,
                },
            ],
        );
        fake.set_usages(
            agent,
            [
                Usage {
                    cpu_nanos: 2_000,
                    footprint: 8_192,
                },
                Usage {
                    cpu_nanos: 4_000_000,
                    footprint: 8_192,
                },
            ],
        );
        fake.set_command(
            agent,
            CommandLine {
                exe: "/opt/cialai/bin/claude".into(),
                argv: vec!["claude".into()],
                ..Default::default()
            },
        );
        fake.set_name(agent, "claude");
        let project = std::env::temp_dir().join("projeto");
        fake.set_cwd(shell, project.to_string_lossy());

        let first = manager.sample_metrics().remove(0);
        assert_eq!(first.cpu_percent, None);
        std::thread::sleep(Duration::from_millis(10));
        let second = manager.sample_metrics().remove(0);
        assert_eq!(second.processes, 2);
        assert_eq!(second.memory_bytes, Some(12_288));
        assert!(second.cpu_percent.is_some_and(|cpu| cpu > 0.0));
        assert_eq!(second.agent.as_deref(), Some("Claude Code"));
        assert_eq!(second.agent_profile.as_deref(), Some("claude"));
        assert_eq!(
            second.shell_cwd.as_deref(),
            Some(project.to_string_lossy().as_ref())
        );
    }

    #[test]
    fn metrics_take_the_agent_profile_from_the_cli_behind_a_launcher() {
        use super::procs::{FakeProcs, ProcInfo, Usage};

        let fake = Arc::new(FakeProcs::default());
        let manager = TerminalManager::with_proc_source(Arc::new(|_| {}), fake.clone());
        struct Cleanup(TerminalManager);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                self.0.kill_all_blocking();
            }
        }
        let _cleanup = Cleanup(manager.clone());
        let test_shell = pty::TestShell::isolated();
        let info = spawn_test_shell(
            &manager,
            &test_shell,
            "lancador",
            SubscriberKey::Webview,
            Channel::new(|_| Ok(())),
        );
        let shell = info.pid.expect("pid do shell");
        let launcher = shell.saturating_add(10_000);
        let agent = shell.saturating_add(10_001);
        fake.set_children(shell, vec![launcher]);
        fake.set_children(launcher, vec![agent]);
        for (pid, ppid, name) in [
            (shell, std::process::id(), "sh"),
            (launcher, shell, "python3"),
            (agent, launcher, "codex"),
        ] {
            fake.set_info(ProcInfo {
                pid,
                ppid,
                pgid: launcher,
                comm: name.into(),
                name: name.into(),
                start_sec: 10,
                ..Default::default()
            });
            fake.set_usages(
                pid,
                [Usage {
                    cpu_nanos: 1,
                    footprint: 1,
                }],
            );
        }
        // O lancador cita o agente no argumento, sem o perfil no ambiente.
        fake.set_command(
            launcher,
            CommandLine {
                exe: "/usr/bin/python3".into(),
                argv: vec![
                    "python3".into(),
                    "/h/.local/lib/webrota-ai/wrai.py".into(),
                    "codex".into(),
                ],
                ..Default::default()
            },
        );
        fake.set_command(
            agent,
            CommandLine {
                exe: "/h/.codex/packages/standalone/current/bin/codex".into(),
                argv: vec!["codex".into()],
                env: HashMap::from([(
                    "CODEX_HOME".to_string(),
                    "/h/.local/share/webrota-ai/codex/7".to_string(),
                )]),
            },
        );

        let sample = manager.metrics().remove(0);
        assert_eq!(sample.processes, 3);
        assert_eq!(sample.agent.as_deref(), Some("Codex"));
        assert_eq!(sample.agent_profile.as_deref(), Some("7"));
        let homes = manager.codex_homes();
        assert_eq!(homes.len(), 1, "{homes:?}");
        assert!(homes[0].to_string_lossy().ends_with("codex/7"), "{homes:?}");
    }

    /// Lancador do teste abaixo, como o `python3 wrai.py claude` de quem usa
    /// perfis: abre o agente de `CIALAI_TEST_AGENT` com o perfil so no
    /// ambiente do filho e espera por ele.
    #[test]
    fn metrics_launcher_helper_opens_the_agent() {
        let Ok(agent) = std::env::var("CIALAI_TEST_AGENT") else {
            return;
        };
        let mut child = std::process::Command::new(agent)
            .args([
                "--exact",
                "workspace::terminal::tests::metrics_load_helper_holds_cpu_and_memory",
                "--nocapture",
            ])
            .env(
                "CLAUDE_CONFIG_DIR",
                std::env::var("CIALAI_TEST_PROFILE").unwrap(),
            )
            .env("CIALAI_TEST_ALLOC_MB", "200")
            .spawn()
            .unwrap();
        let _ = child.wait();
    }

    /// Carga do agente de teste: toca a memoria pedida e ocupa um nucleo ate o
    /// teste principal encerrar a sessao.
    #[test]
    fn metrics_load_helper_holds_cpu_and_memory() {
        let Ok(megabytes) = std::env::var("CIALAI_TEST_ALLOC_MB") else {
            return;
        };
        let block = vec![1u8; megabytes.parse::<usize>().unwrap() * 1024 * 1024];
        let deadline = Instant::now() + Duration::from_secs(45);
        let mut spins = 0u64;
        while Instant::now() < deadline {
            spins = std::hint::black_box(spins.wrapping_add(1));
        }
        std::hint::black_box(&block);
    }

    /// Soma do PSS da arvore lida direto do `/proc`, a referencia do Linux.
    #[cfg(target_os = "linux")]
    fn proc_pss_of_tree(root: u32) -> u64 {
        let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
        for entry in std::fs::read_dir("/proc").unwrap().flatten() {
            let Ok(pid) = entry.file_name().to_string_lossy().parse::<u32>() else {
                continue;
            };
            let Ok(stat) = std::fs::read_to_string(entry.path().join("stat")) else {
                continue;
            };
            let Some(close) = stat.rfind(')') else {
                continue;
            };
            if let Some(ppid) = stat[close + 1..]
                .split_ascii_whitespace()
                .nth(1)
                .and_then(|value| value.parse::<u32>().ok())
            {
                children.entry(ppid).or_default().push(pid);
            }
        }
        let mut tree = vec![root];
        let mut index = 0;
        while index < tree.len() {
            tree.extend(children.get(&tree[index]).cloned().unwrap_or_default());
            index += 1;
        }
        tree.iter()
            .filter_map(|pid| std::fs::read_to_string(format!("/proc/{pid}/smaps_rollup")).ok())
            .filter_map(|rollup| {
                rollup
                    .lines()
                    .find(|line| line.starts_with("Pss:"))
                    .and_then(|line| line.split_ascii_whitespace().nth(1))
                    .and_then(|value| value.parse::<u64>().ok())
            })
            .sum::<u64>()
            * 1024
    }

    /// Ponta a ponta num PTY real: o shell troca de pasta, um lancador abre o
    /// agente com o perfil so no ambiente do filho, e o agente ocupa um nucleo
    /// e 200 MB. As metricas precisam seguir a pasta nova, achar o perfil do
    /// agente e medir CPU e memoria na ordem de grandeza da carga.
    #[cfg(unix)]
    #[test]
    fn metrics_follow_cwd_agent_profile_cpu_and_memory_of_a_launched_agent() {
        let root =
            std::env::temp_dir().join(format!("cialai-metricas-agente-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        // O kernel devolve a pasta resolvida, como /private/var no macOS.
        let root = root.canonicalize().unwrap();
        let bin = root.join("bin");
        let profile = root.join("perfis").join("conta-7");
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::create_dir_all(&profile).unwrap();
        let exe = std::env::current_exe().unwrap();
        for name in ["python3", "claude"] {
            let _ = std::fs::remove_file(bin.join(name));
            std::os::unix::fs::symlink(&exe, bin.join(name)).unwrap();
        }
        struct Cleanup(TerminalManager, PathBuf);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                self.0.kill_all_blocking();
                let _ = std::fs::remove_dir_all(&self.1);
            }
        }
        let manager = TerminalManager::with_notifier(Arc::new(|_| {}));
        let _cleanup = Cleanup(manager.clone(), root.clone());
        let shell = pty::TestShell::isolated();
        let (tx, rx) = channel::<InvokeResponseBody>();
        let sink = Channel::new(move |body| {
            let _ = tx.send(body);
            Ok(())
        });
        let info = spawn_test_shell(&manager, &shell, "agente", SubscriberKey::Webview, sink);
        let _reader = drain_until_exit_in_background(
            rx,
            LaterCursorQueries::new("agente", &manager, info.id),
        );
        let pid = info.pid.expect("pid do shell");

        // A primeira leitura ve o shell na pasta inicial; a troca vem depois.
        let deadline = Instant::now() + Duration::from_secs(10);
        while Instant::now() < deadline {
            let sample = manager.metrics();
            if sample.first().is_some_and(|sample| {
                sample.available && sample.foreground.is_none() && sample.shell_cwd.is_some()
            }) {
                break;
            }
            thread::sleep(Duration::from_millis(100));
        }
        let quote = |path: &Path| format!("'{}'", path.display());
        let command = format!(
            "cd {}; unset CLAUDE_CONFIG_DIR CODEX_HOME; CIALAI_TEST_AGENT={} CIALAI_TEST_PROFILE={} {} --exact workspace::terminal::tests::metrics_launcher_helper_opens_the_agent claude\n",
            quote(&root),
            quote(&bin.join("claude")),
            quote(&profile),
            quote(&bin.join("python3")),
        );
        manager.write(info.id, command.as_bytes()).expect("write");

        let expected_cwd = root.to_string_lossy().to_string();
        let deadline = Instant::now() + Duration::from_secs(20);
        let mut last = None;
        let mut passed = false;
        while Instant::now() < deadline {
            thread::sleep(Duration::from_secs(1));
            let sample = manager.metrics().remove(0);
            let foreground = sample.foreground.clone();
            let memory = sample.memory_bytes.unwrap_or(0);
            let ok = sample.shell_cwd.as_deref() == Some(expected_cwd.as_str())
                && foreground.as_ref().and_then(|value| value.agent.as_deref())
                    == Some("Claude Code")
                && foreground
                    .as_ref()
                    .and_then(|value| value.profile.as_deref())
                    == Some("conta-7")
                && sample.agent_profile.as_deref() == Some("conta-7")
                && sample.cpu_percent.is_some_and(|cpu| cpu > 20.0)
                && memory >= 150 * 1024 * 1024;
            let _ = writeln!(
                std::io::stderr(),
                "[cialai-test] agente: cpu={:?} memoria={} MB processos={} pasta={:?} primeiro plano={:?} perfil={:?}/{:?}",
                sample.cpu_percent,
                memory / 1024 / 1024,
                sample.processes,
                sample.shell_cwd,
                foreground
                    .as_ref()
                    .map(|value| (&value.command, &value.agent)),
                foreground.as_ref().and_then(|value| value.profile.clone()),
                sample.agent_profile,
            );
            last = Some(sample);
            if ok {
                passed = true;
                break;
            }
        }
        let sample = last.expect("amostra das metricas");
        assert!(
            passed,
            "metricas do agente lancado fora do esperado: {sample:?}"
        );
        let cpu = sample.cpu_percent.unwrap();
        let cores = thread::available_parallelism().map_or(1, |value| value.get()) as f32;
        assert!(cpu < cores * 100.0 + 50.0, "cpu acima dos nucleos: {cpu}");
        let memory = sample.memory_bytes.unwrap();
        assert!(
            memory < 2 * 1024 * 1024 * 1024,
            "memoria fora da ordem da carga: {memory}"
        );
        #[cfg(target_os = "linux")]
        {
            let reference = proc_pss_of_tree(pid) as f64;
            let measured = memory as f64;
            assert!(
                (measured - reference).abs() <= reference * 0.2,
                "memoria {measured} longe do PSS do /proc {reference}"
            );
        }
        #[cfg(not(target_os = "linux"))]
        let _ = pid;
        manager.write(info.id, &[0x03]).expect("ctrl-c");
    }
}
