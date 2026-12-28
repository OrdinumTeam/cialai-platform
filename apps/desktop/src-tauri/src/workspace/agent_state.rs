// SPDX-License-Identifier: Apache-2.0
//! Estado do turno de um agente, lido dos arquivos que o proprio agente
//! grava. Leitores puros, sem estado e sem toque no processo.
//!
//! Duas fontes, cada uma com o que sabe dizer:
//!
//! - **Claude Code** grava `<perfil>/sessions/<pid>.json` com `status` e
//!   `tempo`. E a unica fonte que sabe dizer "parei para perguntar", porque o
//!   pedido de permissao nao deixa rastro no transcript.
//! - **Codex** so tem o proprio arquivo de rollout, que recebe `event_msg` a
//!   cada passo. Dai sai trabalhando e terminou, nunca aguardando.
//!
//! Regra que vale para as duas: **nada e inferido por silencio**. Um agente
//! quieto pode estar rodando um comando longo. A Barra de IA em
//! [`crate::notch::sessions`] e o estudio em
//! [`crate::workspace::terminal`] leem daqui, para os dois dizerem a mesma
//! coisa sobre a mesma sessao.

use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

use serde::{Deserialize, Serialize};

/// Cauda lida do rollout do Codex.
pub const CODEX_TAIL_BYTES: u64 = 256 * 1024;
/// Cauda lida do transcript do Claude Code.
pub const CLAUDE_TAIL_BYTES: u64 = 64 * 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SessionState {
    /// Trabalhando agora.
    Busy,
    /// Parou para perguntar alguma coisa.
    Waiting,
    /// Terminou o turno.
    Success,
    /// Aberta e parada.
    Idle,
}

impl SessionState {
    /// Ordem de exibicao: quem precisa de voce primeiro.
    pub fn rank(self) -> u8 {
        match self {
            SessionState::Waiting => 0,
            SessionState::Busy => 1,
            SessionState::Success => 2,
            SessionState::Idle => 3,
        }
    }
}

/* ── turno publicado ao estudio ────────────────────────────────────── */

/// Estado do turno como o card o entende. Vem sempre de um arquivo escrito
/// pelo proprio agente, nunca de silencio nem de uso de CPU.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TurnState {
    /// Um turno esta correndo.
    Busy,
    /// O agente parou para perguntar.
    Waiting,
    /// O turno fechou e a resposta esta entregue.
    Done,
    /// Aberto, sem turno nenhum ate agora.
    Idle,
}

/// Turno do agente que roda numa sessao do estudio.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentTurn {
    pub state: TurnState,
    /// Quando o estado mudou, em milissegundos do epoch.
    pub since_ms: u64,
    /// O que o agente espera de voce, quando espera, como ele mesmo gravou.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub waiting_for: Option<String>,
    /// O turno fechou e o agente deixou trabalho rodando, decisao 086. Quem
    /// decide se esse trabalho ainda conta e [`super::background`].
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub background: bool,
}

/// Turno lido do registro `<perfil>/sessions/<pid>.json` do Claude Code.
///
/// O registro nao tem estado de concluido. Um `idle` cujo carimbo de estado e
/// posterior ao inicio da sessao prova que houve pelo menos um turno, e so
/// por isso vira [`TurnState::Done`]. Um `idle` sem esse carimbo e uma sessao
/// recem aberta. Um registro que nao diz nada que se entenda nao vira turno
/// nenhum: o card cai para a evidencia de saida e de CPU.
pub fn claude_turn(path: &Path) -> Option<AgentTurn> {
    let record = claude_record(path)?;
    if !record.reports_status {
        return None;
    }
    let state = match record.state {
        SessionState::Busy => TurnState::Busy,
        SessionState::Waiting => TurnState::Waiting,
        SessionState::Success => TurnState::Done,
        SessionState::Idle => {
            let after_start = record
                .started_at_ms
                .is_some_and(|start| record.since_ms > start);
            if after_start {
                TurnState::Done
            } else {
                TurnState::Idle
            }
        }
    };
    Some(AgentTurn {
        state,
        since_ms: record.since_ms,
        waiting_for: record.waiting_for,
        background: record.background,
    })
}

/// Turno lido do rollout de uma conversa do Codex.
///
/// O Codex nunca diz que espera voce: nao ha evento para isso. Um turno
/// abortado nao e conclusao, entao a conversa volta a aberta e parada.
pub fn codex_turn(path: &Path) -> Option<AgentTurn> {
    let since_ms = modified_ms(path)?;
    let state = match state_of(path) {
        Some(SessionState::Busy) => TurnState::Busy,
        Some(SessionState::Success) => TurnState::Done,
        Some(SessionState::Waiting) => TurnState::Waiting,
        Some(SessionState::Idle) | None => TurnState::Idle,
    };
    Some(AgentTurn {
        state,
        since_ms,
        waiting_for: None,
        background: false,
    })
}

/* ── estado que o Codex escreve no proprio terminal ────────────────── */

/// Inicio da sequencia que o Codex escreve no terminal a cada mudanca de
/// turno: `ESC ] 7501 ; state=<estado>:app=codex`, terminada por BEL ou ST.
const CODEX_OSC: &[u8] = b"\x1b]7501;";
/// Teto de uma sequencia ainda sem terminador guardada entre dois lotes.
const CODEX_OSC_MAX: usize = 512;

/// Turno do Codex lido da saida do PTY de uma sessao.
///
/// A sequencia viaja dentro da saida daquele terminal, entao ela identifica a
/// sessao sem depender de qual processo segura o rollout. Com o daemon
/// `codex app-server`, quem segura os rollouts de todas as abas e um processo
/// so, filho da aba que o abriu primeiro; o arquivo aberto deixa de provar de
/// quem e a conversa, e este sinal continua certo. Le em pedacos, porque a
/// sequencia pode chegar cortada entre dois lotes de saida.
#[derive(Debug, Default)]
pub struct CodexOsc {
    pending: Vec<u8>,
    turn: Option<AgentTurn>,
    /// Quando o turno corrente, ou o ultimo, comecou.
    started_ms: Option<u64>,
}

impl CodexOsc {
    /// Consome um lote de saida. `now_ms` carimba a mudanca de estado.
    pub fn feed(&mut self, bytes: &[u8], now_ms: u64) {
        let mut data = std::mem::take(&mut self.pending);
        data.extend_from_slice(bytes);
        let mut index = 0;
        loop {
            let Some(start) = find(&data[index..], CODEX_OSC).map(|at| index + at) else {
                // O lote pode terminar no meio do comeco da sequencia.
                if let Some(from) = partial_prefix(&data, index) {
                    self.pending = data[from..].to_vec();
                }
                return;
            };
            let body = start + CODEX_OSC.len();
            let Some(end) = data[body..]
                .iter()
                .position(|byte| *byte == 0x07 || *byte == 0x1b)
                .map(|at| body + at)
            else {
                if data.len() - start <= CODEX_OSC_MAX {
                    self.pending = data[start..].to_vec();
                }
                return;
            };
            if data[end] == 0x07 {
                self.apply(&data[body..end], now_ms);
                index = end + 1;
                continue;
            }
            // ESC so termina a sequencia como ST, `ESC \`.
            match data.get(end + 1) {
                None => {
                    self.pending = data[start..].to_vec();
                    return;
                }
                Some(b'\\') => {
                    self.apply(&data[body..end], now_ms);
                    index = end + 2;
                }
                Some(_) => index = end,
            }
        }
    }

    /// Ultimo turno que o terminal anunciou, se algum.
    pub fn turn(&self) -> Option<AgentTurn> {
        self.turn.clone()
    }

    /// Comeco e fim do ultimo turno que este terminal anunciou fechado.
    pub fn closed_turn(&self) -> Option<(u64, u64)> {
        let turn = self.turn.as_ref()?;
        matches!(turn.state, TurnState::Done | TurnState::Idle)
            .then_some((self.started_ms?, turn.since_ms))
    }

    /// Esquece o que foi anunciado. Chamado quando o Codex sai da sessao, para
    /// o estado de uma execucao anterior nao valer para a proxima.
    pub fn clear(&mut self) {
        self.pending.clear();
        self.turn = None;
        self.started_ms = None;
    }

    fn apply(&mut self, payload: &[u8], now_ms: u64) {
        let Some((state, waiting_for)) = codex_osc_state(payload) else {
            return;
        };
        let unchanged = self
            .turn
            .as_ref()
            .is_some_and(|turn| turn.state == state && turn.waiting_for == waiting_for);
        if !unchanged {
            // Voltar da espera por aprovacao continua o mesmo turno.
            let continues = self
                .turn
                .as_ref()
                .is_some_and(|turn| turn.state == TurnState::Waiting);
            if state == TurnState::Busy && !continues {
                self.started_ms = Some(now_ms);
            }
            self.turn = Some(AgentTurn {
                state,
                since_ms: now_ms,
                waiting_for,
                background: false,
            });
        }
    }
}

/// Estado de um corpo `state=...:app=codex[:kind=...]`. So vale com
/// `app=codex`, porque o numero 7501 nao e reservado a ninguem; um estado
/// desconhecido nao muda nada.
fn codex_osc_state(payload: &[u8]) -> Option<(TurnState, Option<String>)> {
    let text = std::str::from_utf8(payload).ok()?;
    let mut state = None;
    let mut app = None;
    let mut kind = None;
    for field in text.split(':') {
        let (key, value) = field.split_once('=')?;
        match key.trim() {
            "state" => state = Some(value.trim().to_ascii_lowercase()),
            "app" => app = Some(value.trim().to_ascii_lowercase()),
            "kind" => kind = Some(value.trim().to_string()).filter(|value| !value.is_empty()),
            _ => {}
        }
    }
    if app.as_deref() != Some("codex") {
        return None;
    }
    let turn = match state.as_deref()? {
        "working" | "busy" | "running" => (TurnState::Busy, None),
        "done" | "complete" | "completed" => (TurnState::Done, None),
        "idle" | "ready" => (TurnState::Idle, None),
        "blocked" | "waiting" => (TurnState::Waiting, kind),
        _ => return None,
    };
    Some(turn)
}

fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack
        .windows(needle.len())
        .position(|window| window == needle)
}

/// Onde comeca, no fim de `data`, um pedaco do inicio da sequencia.
fn partial_prefix(data: &[u8], from: usize) -> Option<usize> {
    (1..CODEX_OSC.len())
        .rev()
        .find(|&size| data.len() >= from + size && data.ends_with(&CODEX_OSC[..size]))
        .map(|size| data.len() - size)
}

/* ── registro de sessao do Claude Code ─────────────────────────────── */

#[derive(Clone, Debug, PartialEq)]
pub struct SessionRecord {
    pub pid: u32,
    pub cwd: String,
    pub session_id: Option<String>,
    pub name: String,
    /// Codigo de onde a sessao roda: `terminal`, `desktop`, `vscode`, `agent`.
    pub surface: &'static str,
    pub state: SessionState,
    /// O registro disse algo que se entende. Falso para sessao do Desktop e
    /// para estado desconhecido, e so ai o transcript opina.
    pub reports_status: bool,
    /// O turno fechou com um comando do agente ainda rodando.
    pub background: bool,
    pub waiting_for: Option<String>,
    pub since_ms: u64,
    pub started_at_ms: Option<u64>,
}

/// Leitura tolerante: um campo novo nunca descarta a sessao.
pub fn parse_record(raw: &str) -> Option<SessionRecord> {
    let parsed: serde_json::Value = serde_json::from_str(raw).ok()?;
    let pid = parsed.get("pid").and_then(|value| value.as_u64())? as u32;
    let cwd = parsed
        .get("cwd")
        .and_then(|value| value.as_str())?
        .to_string();

    let status = parsed
        .get("status")
        .and_then(|value| value.as_str())
        .unwrap_or_default();
    let tempo = parsed
        .get("tempo")
        .and_then(|value| value.as_str())
        .unwrap_or_default();
    // `tempo` e a forma normalizada e vence `status` quando os dois vem. O
    // `shell`, visto no Claude Code 2.1.358, e o turno fechado com um comando
    // em segundo plano.
    let background = status == "shell" && !matches!(tempo, "blocked" | "active");
    let (state, reports_status) = match (tempo, status) {
        _ if background => (SessionState::Success, true),
        ("blocked", _) | (_, "waiting") => (SessionState::Waiting, true),
        ("active", _) | (_, "busy") => (SessionState::Busy, true),
        ("idle", _) | (_, "idle") => (SessionState::Idle, true),
        _ => (SessionState::Idle, false),
    };

    let started_at_ms = parsed
        .get("startedAt")
        .and_then(|value| value.as_u64())
        .or_else(|| {
            parsed
                .get("procStart")
                .and_then(|value| value.as_str())
                .and_then(parse_proc_start)
        });
    // `since` e quando o estado mudou. Sem carimbo, cai para o inicio da
    // sessao: usar o relogio faria a animacao renascer a cada varredura.
    let since_ms = parsed
        .get("statusUpdatedAt")
        .and_then(|value| value.as_u64())
        .or_else(|| parsed.get("updatedAt").and_then(|value| value.as_u64()))
        .or(started_at_ms)
        .unwrap_or(0);

    let entrypoint = parsed
        .get("entrypoint")
        .and_then(|value| value.as_str())
        .unwrap_or("cli");
    let name = parsed
        .get("name")
        .and_then(|value| value.as_str())
        .filter(|value| !value.trim().is_empty())
        .map(|value| value.to_string())
        .unwrap_or_else(|| folder_of(&cwd));

    Some(SessionRecord {
        pid,
        session_id: parsed
            .get("sessionId")
            .and_then(|value| value.as_str())
            .map(|value| value.to_string()),
        name,
        surface: surface_of(entrypoint),
        state,
        reports_status,
        background,
        waiting_for: parsed
            .get("waitingFor")
            .or_else(|| parsed.get("needs"))
            .and_then(|value| value.as_str())
            .map(|value| value.to_string()),
        since_ms,
        started_at_ms,
        cwd,
    })
}

fn surface_of(entrypoint: &str) -> &'static str {
    match entrypoint {
        "claude-desktop" | "claude-desktop-3p" => "desktop",
        "claude-vscode" => "vscode",
        "local-agent" => "agent",
        _ => "terminal",
    }
}

/// Ultimo componente da pasta, com barra de qualquer sistema.
pub fn folder_of(cwd: &str) -> String {
    cwd.rsplit(['/', '\\'])
        .find(|part| !part.is_empty())
        .unwrap_or(cwd)
        .to_string()
}

/// `procStart` vem em UTC, com o dia preenchido por espaco: `Wed Sep 16
/// 17:38:53 2026` para um processo que comecou as 14:38 em Sao Paulo. Ler
/// como hora local descartaria sessoes vivas por tres horas de diferenca.
pub fn parse_proc_start(text: &str) -> Option<u64> {
    let cleaned = text.split_whitespace().collect::<Vec<&str>>().join(" ");
    let naive = chrono::NaiveDateTime::parse_from_str(&cleaned, "%a %b %d %H:%M:%S %Y").ok()?;
    Some(naive.and_utc().timestamp_millis().max(0) as u64)
}

/// Le o registro `<perfil>/sessions/<pid>.json` de uma sessao do Claude Code.
/// O texto vem de [`super::small_file`], que so volta ao disco quando o
/// arquivo muda.
pub fn claude_record(path: &Path) -> Option<SessionRecord> {
    let raw = super::small_file::read(path, super::small_file::AGENT_RECORD_LIMIT)?;
    parse_record(&raw)
}

/* ── rollout do Codex ──────────────────────────────────────────────── */

/// Ultimo evento que diz alguma coisa sobre o turno.
///
/// `item_completed` nao conta: subitens tambem o emitem no meio do trabalho.
pub fn state_of(path: &Path) -> Option<SessionState> {
    let tail = read_tail(path, CODEX_TAIL_BYTES)?;
    state_in(&tail)
}

pub fn state_in(tail: &str) -> Option<SessionState> {
    let mut found: Option<SessionState> = None;
    for line in tail.lines() {
        let Ok(parsed) = serde_json::from_str::<serde_json::Value>(line) else {
            continue;
        };
        if parsed.get("type").and_then(|value| value.as_str()) != Some("event_msg") {
            continue;
        }
        match parsed
            .pointer("/payload/type")
            .and_then(|value| value.as_str())
        {
            Some("task_started") => found = Some(SessionState::Busy),
            Some("task_complete") => found = Some(SessionState::Success),
            // Turno abortado nao e conclusao, e tambem nao e trabalho: a
            // sessao sai da lista quando o arquivo esfriar.
            Some("turn_aborted") => found = None,
            _ => continue,
        }
    }
    found
}

/// Cauda do rollout lida para achar comandos em segundo plano. Maior que a do
/// estado, porque o comando pode ter sido aberto varios turnos atras.
const CODEX_COMMANDS_TAIL_BYTES: u64 = 1024 * 1024;

/// Comando que o Codex deixou rodando, com o numero que ele mesmo deu.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OpenCommand {
    pub id: u64,
    pub started_ms: u64,
}

/// Comandos anunciados e ainda sem fim num rollout do Codex.
pub fn codex_open_commands(path: &Path) -> Vec<OpenCommand> {
    read_tail(path, CODEX_COMMANDS_TAIL_BYTES)
        .map(|tail| open_commands_in(&tail))
        .unwrap_or_default()
}

/// O Codex responde a chamada com um `session_id` quando o comando continua
/// vivo, e grava o fim dele num item com o mesmo numero em `process_id`.
pub fn open_commands_in(tail: &str) -> Vec<OpenCommand> {
    let mut open: Vec<OpenCommand> = Vec::new();
    let mut ended: Vec<u64> = Vec::new();
    for line in tail.lines() {
        // Uma conversa longa tem megabytes de texto: so vira JSON a linha que
        // pode dizer alguma coisa.
        let may_open = line.contains("session_id") || line.contains("session ID");
        if !may_open && !line.contains("process_id") {
            continue;
        }
        let Ok(parsed) = serde_json::from_str::<serde_json::Value>(line) else {
            continue;
        };
        let Some(payload) = parsed.get("payload") else {
            continue;
        };
        let kind = payload.get("type").and_then(|value| value.as_str());
        match kind {
            Some("item_completed" | "exec_command_end") => {
                let id = payload
                    .pointer("/item/process_id")
                    .or_else(|| payload.get("process_id"))
                    .and_then(number);
                if let Some(id) = id {
                    open.retain(|command| command.id != id);
                    ended.push(id);
                }
            }
            Some("function_call_output" | "custom_tool_call_output") => {
                let Some(at) = line_ms(&parsed) else { continue };
                let mut texts = Vec::new();
                collect_text(payload.get("output"), &mut texts);
                for (id, wall_ms) in texts.into_iter().filter_map(running_command) {
                    if !ended.contains(&id) && open.iter().all(|command| command.id != id) {
                        open.push(OpenCommand {
                            id,
                            started_ms: at.saturating_sub(wall_ms),
                        });
                    }
                }
            }
            _ => {}
        }
    }
    open
}

/// Numero e tempo decorrido de um comando que segue rodando, nas duas formas
/// em que o Codex responde: o objeto JSON do modo de codigo e o texto simples.
fn running_command(text: &str) -> Option<(u64, u64)> {
    let millis = |seconds: f64| (seconds.max(0.0) * 1000.0) as u64;
    if let Ok(result) = serde_json::from_str::<serde_json::Value>(text) {
        // `chunk_id` e do Codex: um comando que imprime um JSON com
        // `session_id` proprio nao vira trabalho em segundo plano.
        result.get("chunk_id")?;
        let id = result.get("session_id").and_then(number)?;
        let wall = result.get("wall_time_seconds").and_then(|v| v.as_f64());
        return Some((id, millis(wall.unwrap_or(0.0))));
    }
    // O cabecalho vem antes de `Output:`; o que o comando imprimiu nao conta.
    let header = text.split("Output:").next().unwrap_or(text);
    let after = |mark: &str| {
        let rest = header.split_once(mark)?.1.trim_start();
        let end = rest
            .find(|c: char| !(c.is_ascii_digit() || c == '.'))
            .unwrap_or(rest.len());
        Some(&rest[..end])
    };
    let id = after("Process running with session ID")?.parse().ok()?;
    let wall = after("Wall time:").and_then(|value| value.parse().ok());
    Some((id, millis(wall.unwrap_or(0.0))))
}

fn number(value: &serde_json::Value) -> Option<u64> {
    value
        .as_u64()
        .or_else(|| value.as_str().and_then(|text| text.parse().ok()))
}

fn collect_text<'a>(value: Option<&'a serde_json::Value>, texts: &mut Vec<&'a str>) {
    match value {
        Some(serde_json::Value::String(text)) => texts.push(text),
        Some(serde_json::Value::Array(items)) => {
            for item in items {
                collect_text(item.get("text").or(Some(item)), texts);
            }
        }
        _ => {}
    }
}

fn line_ms(line: &serde_json::Value) -> Option<u64> {
    let text = line.get("timestamp")?.as_str()?;
    let at = chrono::DateTime::parse_from_rfc3339(text).ok()?;
    u64::try_from(at.timestamp_millis()).ok()
}

/// Comeco e fim do ultimo turno de um rollout, quando ele ja fechou.
pub fn codex_closed_turn(path: &Path) -> Option<(u64, u64)> {
    let tail = read_tail(path, CODEX_TAIL_BYTES)?;
    let mut started = None;
    let mut closed = None;
    for line in tail.lines() {
        if !line.contains("task_started")
            && !line.contains("task_complete")
            && !line.contains("turn_aborted")
        {
            continue;
        }
        let Ok(parsed) = serde_json::from_str::<serde_json::Value>(line) else {
            continue;
        };
        if parsed.get("type").and_then(|value| value.as_str()) != Some("event_msg") {
            continue;
        }
        match parsed
            .pointer("/payload/type")
            .and_then(|value| value.as_str())
        {
            Some("task_started") => {
                started = line_ms(&parsed);
                closed = None;
            }
            Some("task_complete" | "turn_aborted") => closed = line_ms(&parsed),
            _ => {}
        }
    }
    Some((started?, closed?))
}

/// Pasta gravada na primeira linha de um rollout. A linha leva as instrucoes
/// inteiras do agente, entao o teto e folgado.
pub fn codex_cwd(path: &Path) -> Option<String> {
    use std::io::BufRead;
    let file = std::fs::File::open(path).ok()?;
    let mut line = String::new();
    std::io::BufReader::new(file)
        .take(CODEX_COMMANDS_TAIL_BYTES)
        .read_line(&mut line)
        .ok()?;
    let parsed: serde_json::Value = serde_json::from_str(&line).ok()?;
    parsed
        .pointer("/payload/cwd")
        .and_then(|value| value.as_str())
        .map(str::to_string)
}

/// Ultimos `bytes` de um arquivo, como texto tolerante a corte no meio de um
/// caractere. A decisao esta sempre nas ultimas linhas.
pub fn read_tail(path: &Path, bytes: u64) -> Option<String> {
    let mut file = std::fs::File::open(path).ok()?;
    let size = file.metadata().ok()?.len();
    file.seek(SeekFrom::Start(size.saturating_sub(bytes)))
        .ok()?;
    let mut buffer = Vec::new();
    file.read_to_end(&mut buffer).ok()?;
    Some(String::from_utf8_lossy(&buffer).to_string())
}

/// Instante em que o arquivo foi escrito pela ultima vez, em milissegundos.
pub fn modified_ms(path: &Path) -> Option<u64> {
    std::fs::metadata(path)
        .and_then(|meta| meta.modified())
        .ok()
        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|value| value.as_millis() as u64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_record_and_the_rollout_are_read_by_one_module() {
        let record = parse_record(
            r#"{"pid":321,"cwd":"/Users/ana/projeto","sessionId":"abc","status":"waiting","waitingFor":"permission","statusUpdatedAt":1700000000000,"entrypoint":"cli"}"#,
        )
        .expect("registro");
        assert_eq!(record.pid, 321);
        assert_eq!(record.surface, "terminal");
        assert_eq!(record.state, SessionState::Waiting);
        assert_eq!(record.waiting_for.as_deref(), Some("permission"));
        assert_eq!(record.since_ms, 1_700_000_000_000);
        assert_eq!(record.name, "projeto");
        assert_eq!(
            state_in(r#"{"type":"event_msg","payload":{"type":"task_complete"}}"#),
            Some(SessionState::Success)
        );
    }

    #[test]
    fn a_closed_turn_with_a_shell_running_is_told_apart() {
        // Registro do Claude Code 2.1.358 com `sleep` em segundo plano.
        let raw = r#"{"pid":80063,"cwd":"/tmp/p","sessionId":"abc","startedAt":1798423198680,"status":"shell","statusUpdatedAt":1798423733730,"entrypoint":"cli","kind":"interactive"}"#;
        let record = parse_record(raw).expect("registro");
        assert!(record.background && record.reports_status);
        assert_eq!(record.state, SessionState::Success);
        for (status, tempo) in [
            ("busy", ""),
            ("idle", ""),
            ("waiting", ""),
            ("shell", "blocked"),
        ] {
            let other = raw.replace(
                r#""status":"shell""#,
                &format!(r#""status":"{status}","tempo":"{tempo}""#),
            );
            assert!(
                !parse_record(&other).unwrap().background,
                "{status} {tempo}"
            );
        }
    }

    fn row(at: &str, kind: &str, payload: serde_json::Value) -> String {
        serde_json::json!({"timestamp": at, "type": kind, "payload": payload}).to_string()
    }

    /// Saidas copiadas do Codex 0.174 com `sleep 30` em segundo plano.
    #[test]
    fn a_codex_command_is_open_until_its_own_item_ends() {
        let result = r#"{"chunk_id":"cb2b5c","wall_time_seconds":1.0,"session_id":12963,"original_token_count":0,"output":""}"#;
        let opened = row(
            "2026-12-28T02:13:00.000Z",
            "response_item",
            serde_json::json!({"type":"custom_tool_call_output","call_id":"c","output":[
                {"type":"input_text","text":"Script completed\nWall time 1.3 seconds\nOutput:\n"},
                {"type":"input_text","text":result}]}),
        );
        let ended = |id: &str| {
            row(
                "2026-12-28T02:13:30.000Z",
                "event_msg",
                serde_json::json!({"type":"item_completed","item":{"type":"CommandExecution","process_id":id,"exit_code":0}}),
            )
        };
        let open = open_commands_in(&opened);
        let at = chrono::DateTime::parse_from_rfc3339("2026-12-28T02:12:59.000Z").unwrap();
        assert_eq!(
            open,
            [OpenCommand {
                id: 12963,
                started_ms: at.timestamp_millis() as u64
            }]
        );
        // Perguntar de novo pelo mesmo comando nao abre outro.
        assert_eq!(open_commands_in(&format!("{opened}\n{opened}")).len(), 1);
        assert_eq!(
            open_commands_in(&format!("{opened}\n{}", ended("7"))).len(),
            1
        );
        assert!(open_commands_in(&format!("{opened}\n{}", ended("12963"))).is_empty());
        assert!(open_commands_in(&format!("{}\n{opened}", ended("12963"))).is_empty());
    }

    #[test]
    fn the_plain_codex_answer_counts_and_printed_text_does_not() {
        let answer = |text: &str| {
            row(
                "2026-12-28T02:13:00.000Z",
                "response_item",
                serde_json::json!({"type":"function_call_output","call_id":"c","output":text}),
            )
        };
        let live = "Wall time: 1.5000 seconds\nProcess running with session ID 41\nOutput:\n";
        let open = open_commands_in(&answer(live));
        assert_eq!(open.len(), 1);
        assert_eq!(open[0].id, 41);
        assert_eq!(open[0].started_ms % 1000, 500);
        for printed in [
            r#"{"session_id": 99, "user": "ana"}"#,
            "Process exited with code 0\nOutput:\nProcess running with session ID 7",
        ] {
            assert!(open_commands_in(&answer(printed)).is_empty(), "{printed}");
        }
    }

    #[test]
    fn the_codex_terminal_remembers_when_the_turn_ran() {
        let mut tracker = CodexOsc::default();
        tracker.feed(&osc("idle"), 1);
        assert_eq!(tracker.closed_turn(), None);
        tracker.feed(&osc("working"), 10);
        assert_eq!(tracker.closed_turn(), None);
        // Parar para pedir aprovacao nao comeca outro turno.
        tracker.feed(&osc("blocked"), 20);
        tracker.feed(&osc("working"), 30);
        tracker.feed(&osc("done"), 40);
        assert_eq!(tracker.closed_turn(), Some((10, 40)));
        tracker.clear();
        assert_eq!(tracker.closed_turn(), None);
    }

    #[test]
    fn the_rank_puts_whoever_needs_you_first() {
        assert!(SessionState::Waiting.rank() < SessionState::Busy.rank());
        assert!(SessionState::Busy.rank() < SessionState::Success.rank());
        assert!(SessionState::Success.rank() < SessionState::Idle.rank());
    }

    #[test]
    fn a_tail_shorter_than_the_window_comes_back_whole() {
        let dir = std::env::temp_dir().join(format!("cialai-agent-state-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("rollout.jsonl");
        std::fs::write(
            &path,
            "{\"type\":\"event_msg\",\"payload\":{\"type\":\"task_started\"}}\n",
        )
        .unwrap();
        assert_eq!(state_of(&path), Some(SessionState::Busy));
        assert!(modified_ms(&path).is_some());
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn osc(state: &str) -> Vec<u8> {
        format!("\x1b]7501;state={state}:app=codex\x07").into_bytes()
    }

    #[test]
    fn the_codex_terminal_announces_each_turn_in_order() {
        let mut tracker = CodexOsc::default();
        assert!(tracker.turn().is_none());
        // Sequencia vista no Codex 0.163: abre parado, trabalha, entrega.
        tracker.feed(&osc("idle"), 1);
        assert_eq!(tracker.turn().map(|turn| turn.state), Some(TurnState::Idle));
        tracker.feed(&osc("working"), 2);
        assert_eq!(tracker.turn().map(|turn| turn.state), Some(TurnState::Busy));
        tracker.feed(&osc("done"), 3);
        let done = tracker.turn().unwrap();
        assert_eq!((done.state, done.since_ms), (TurnState::Done, 3));
        // Repetir o mesmo estado nao muda o carimbo.
        tracker.feed(&osc("done"), 9);
        assert_eq!(tracker.turn().unwrap().since_ms, 3);
    }

    #[test]
    fn a_permission_request_is_waiting_with_its_reason() {
        let mut tracker = CodexOsc::default();
        tracker.feed(
            b"\x1b]7501;state=blocked:app=codex:kind=permission\x1b\\",
            5,
        );
        let turn = tracker.turn().unwrap();
        assert_eq!(turn.state, TurnState::Waiting);
        assert_eq!(turn.waiting_for.as_deref(), Some("permission"));
    }

    #[test]
    fn a_sequence_cut_between_two_batches_is_still_read() {
        let full = osc("working");
        for cut in 1..full.len() {
            let mut tracker = CodexOsc::default();
            tracker.feed(b"saida comum ", 1);
            tracker.feed(&full[..cut], 1);
            assert!(tracker.turn().is_none(), "corte em {cut} leu cedo demais");
            tracker.feed(&full[cut..], 2);
            assert_eq!(
                tracker.turn().map(|turn| turn.state),
                Some(TurnState::Busy),
                "corte em {cut}"
            );
        }
        // Terminador ST cortado entre o ESC e a barra.
        let mut tracker = CodexOsc::default();
        tracker.feed(b"\x1b]7501;state=done:app=codex\x1b", 1);
        assert!(tracker.turn().is_none());
        tracker.feed(b"\\", 2);
        assert_eq!(tracker.turn().map(|turn| turn.state), Some(TurnState::Done));
    }

    #[test]
    fn other_apps_unknown_states_and_noise_change_nothing() {
        let mut tracker = CodexOsc::default();
        tracker.feed(&osc("working"), 1);
        tracker.feed(b"\x1b]7501;state=done:app=outro\x07", 2);
        tracker.feed(b"\x1b]7501;state=sonhando:app=codex\x07", 3);
        tracker.feed(b"\x1b]0;titulo\x07\x1b]9;aviso\x07texto com 7501; solto", 4);
        assert_eq!(tracker.turn().map(|turn| turn.state), Some(TurnState::Busy));
        // Uma sequencia que nunca termina nao cresce sem fim.
        tracker.feed(b"\x1b]7501;", 5);
        tracker.feed(&vec![b'x'; CODEX_OSC_MAX * 2], 5);
        assert!(tracker.pending.len() <= CODEX_OSC_MAX);
    }

    #[test]
    fn clearing_forgets_the_previous_run() {
        let mut tracker = CodexOsc::default();
        tracker.feed(&osc("done"), 1);
        tracker.feed(b"\x1b]7501;sta", 1);
        tracker.clear();
        assert!(tracker.turn().is_none());
        // O pedaco pendente tambem some: o resto dele nao vira estado depois.
        tracker.feed(b"te=working:app=codex\x07", 2);
        assert!(tracker.turn().is_none());
    }
}
