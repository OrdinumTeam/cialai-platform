// SPDX-License-Identifier: Apache-2.0
//! Trabalho que o agente deixa rodando depois de fechar o turno, decisao 086.
//!
//! O turno fecha, mas o shell, a transcricao ou o build continuam. Para quem
//! olha o card, o agente ainda trabalha, entao o turno fechado com trabalho
//! vivo volta a valer como ocupado ate o trabalho acabar.
//!
//! De onde vem a prova, por agente, conferido com as versoes de 27/12/2026:
//!
//! - **Claude Code** grava `status: "shell"` no registro da sessao enquanto ha
//!   comando em segundo plano, e segue `busy` enquanto ha subagente. Versoes
//!   anteriores gravavam `idle` nos dois momentos; nelas a prova e o processo:
//!   todo comando do agente nasce de um shell que carrega o arquivo
//!   `shell-snapshots` dele. Os servidores MCP e o `caffeinate`, que tambem
//!   sao filhos do agente, nao carregam, e por isso nunca contam.
//! - **Codex** devolve um `session_id` para o comando que fica rodando e grava
//!   um `CommandExecution` com o mesmo numero quando ele termina. O que foi
//!   anunciado e ainda nao terminou esta em segundo plano.
//!
//! Um servidor esquecido nao pode prender o estado. Quem fica 10 minutos sem
//! CPU e sem saida deixa de contar, e um servidor, reconhecido pela porta
//! aberta, deixa de contar em 15 segundos de sossego. O descarte vale ate o
//! proximo turno: um `npm run dev` acordado por uma visita ao navegador nao
//! volta a trabalhar nem toca o som de entregue outra vez.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use super::agent_state::{self, AgentTurn, OpenCommand, TurnState};
use super::procs::{self, CommandCache, ProcSource, ProcState};
use super::resume;

/// Sossego que tira da conta um trabalho comum.
pub const QUIET_LIMIT: Duration = Duration::from_secs(10 * 60);
/// Sossego que tira da conta um servidor.
pub const SERVER_QUIET_LIMIT: Duration = Duration::from_secs(15);
/// CPU, em percentual de um nucleo, que prova trabalho.
pub const CPU_FLOOR: f64 = 1.0;
/// O mesmo para um servidor, que gasta um pouco so por estar de pe.
pub const SERVER_CPU_FLOOR: f64 = 10.0;
/// Pasta dos instantaneos de shell do Claude Code, presente na linha de
/// comando de tudo o que ele executa.
const CLAUDE_SHELL_MARK: &str = "shell-snapshots";
/// Folga entre o relogio do Codex e o inicio que o sistema da ao processo.
const START_SLACK_MS: u64 = 3_000;
/// Folga entre o anuncio do turno no terminal e a linha gravada na conversa.
const TURN_SLACK_MS: u64 = 3_000;
/// Amostras que procuram a conversa de um turno antes de desistir.
const LINK_ATTEMPTS: u8 = 5;
/// Pastas de dia da conversa do Codex olhadas numa busca.
const LINK_DAYS: i64 = 14;

/// Identidade de um trabalho entre duas amostras.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum JobKey {
    Process {
        pid: u32,
        start_sec: u64,
    },
    /// Comando que o Codex anunciou e cujo processo nao foi achado.
    Command(u64),
    /// O agente disse que ha trabalho, e nenhum processo explica qual.
    Reported,
}

/// Trabalho vivo, com o processo que o executa quando se sabe qual e.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Job {
    pub key: JobKey,
    pub pid: Option<u32>,
}

/// O que uma amostra mediu de um trabalho.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Reading {
    /// CPU da arvore do trabalho desde a amostra anterior.
    pub cpu: Option<f64>,
    /// Instante da ultima saida, em milissegundos do epoch.
    pub output_ms: Option<u64>,
    /// A arvore do trabalho segura uma porta aberta.
    pub server: bool,
}

#[derive(Debug)]
struct Seen {
    active_at: Instant,
    output_ms: Option<u64>,
    dropped: bool,
}

/// Relogio de sossego dos trabalhos de um terminal, do fim de um turno ao
/// comeco do outro.
#[derive(Debug, Default)]
pub struct Watch {
    closed_at: Option<Instant>,
    jobs: HashMap<JobKey, Seen>,
}

impl Watch {
    /// Um turno novo comecou: os trabalhos voltam a ser contados do zero.
    pub fn reset(&mut self) {
        self.closed_at = None;
        self.jobs.clear();
    }

    /// Algum trabalho ainda conta como o agente trabalhando.
    pub fn holds(&mut self, jobs: &[(JobKey, Reading)], now: Instant, now_ms: u64) -> bool {
        let closed_at = *self.closed_at.get_or_insert(now);
        self.jobs
            .retain(|key, _| jobs.iter().any(|(live, _)| live == key));
        let mut holds = false;
        for (key, reading) in jobs {
            let (floor, limit) = if reading.server {
                (SERVER_CPU_FLOOR, SERVER_QUIET_LIMIT)
            } else {
                (CPU_FLOOR, QUIET_LIMIT)
            };
            let seen = self.jobs.entry(key.clone()).or_insert_with(|| Seen {
                active_at: first_active(key, reading, closed_at, now, now_ms),
                output_ms: reading.output_ms,
                dropped: false,
            });
            if seen.dropped {
                continue;
            }
            let wrote = reading.output_ms != seen.output_ms;
            seen.output_ms = reading.output_ms;
            if wrote || reading.cpu.is_some_and(|cpu| cpu >= floor) {
                seen.active_at = now;
            }
            if now.saturating_duration_since(seen.active_at) >= limit {
                seen.dropped = true;
            } else {
                holds = true;
            }
        }
        holds
    }
}

/// De quando vale o sossego de um trabalho visto pela primeira vez. Um
/// servidor quieto ha tempo ja nasce fora da conta. O trabalho sem processo
/// conta do fim do turno, para uma leitura falha nao recomecar o relogio.
fn first_active(
    key: &JobKey,
    reading: &Reading,
    closed_at: Instant,
    now: Instant,
    now_ms: u64,
) -> Instant {
    if *key == JobKey::Reported {
        return closed_at;
    }
    if reading.server
        && let Some(output_ms) = reading.output_ms
    {
        let quiet = Duration::from_millis(now_ms.saturating_sub(output_ms));
        return now.checked_sub(quiet).unwrap_or(now);
    }
    now
}

/* ── achados por agente ────────────────────────────────────────────── */

/// Comandos do Claude Code vivos abaixo de `agent`. `reported` diz que o
/// proprio registro anunciou segundo plano.
pub fn claude_jobs(
    source: &dyn ProcSource,
    commands: &mut CommandCache,
    agent: u32,
    reported: bool,
) -> Vec<Job> {
    let mut jobs = source
        .children(agent)
        .into_iter()
        .filter_map(|pid| {
            let info = source.info(pid)?;
            if info.state == ProcState::Zombie {
                return None;
            }
            let command = commands.get_from(source, pid, info.start_sec)?;
            let own = command
                .argv
                .iter()
                .any(|arg| arg.contains(CLAUDE_SHELL_MARK));
            // A ferramenta PowerShell do Windows nao usa instantaneo de shell.
            // So vale com o anuncio do proprio agente.
            let powershell = reported && command.argv.first().is_some_and(|arg| is_powershell(arg));
            (own || powershell).then_some(Job {
                key: JobKey::Process {
                    pid,
                    start_sec: info.start_sec,
                },
                pid: Some(pid),
            })
        })
        .collect::<Vec<_>>();
    if jobs.is_empty() && reported {
        jobs.push(Job {
            key: JobKey::Reported,
            pid: None,
        });
    }
    jobs
}

fn is_powershell(program: &str) -> bool {
    let name = procs::basename(program).to_ascii_lowercase();
    matches!(name.trim_end_matches(".exe"), "pwsh" | "powershell")
}

/// Comandos do Codex ainda abertos, cada um com o processo de `parent` que
/// nasceu na mesma hora, quando so um serve. `parent` e o proprio Codex ou o
/// daemon compartilhado, conforme quem executa os comandos.
pub fn codex_jobs(source: &dyn ProcSource, parent: Option<u32>, open: &[OpenCommand]) -> Vec<Job> {
    let children = parent
        .map(|parent| source.children(parent))
        .unwrap_or_default()
        .into_iter()
        .filter_map(|pid| source.info(pid))
        .filter(|info| info.state != ProcState::Zombie)
        .collect::<Vec<_>>();
    open.iter()
        .map(|command| {
            let mut same = children.iter().filter(|info| {
                (info.start_sec * 1000).abs_diff(command.started_ms) <= START_SLACK_MS
            });
            match (same.next(), same.next()) {
                (Some(info), None) => Job {
                    key: JobKey::Process {
                        pid: info.pid,
                        start_sec: info.start_sec,
                    },
                    pid: Some(info.pid),
                },
                _ => Job {
                    key: JobKey::Command(command.id),
                    pid: None,
                },
            }
        })
        .collect()
}

/// Processo do daemon `codex app-server` de um perfil, conferido pela linha de
/// comando, porque o arquivo pode ter sobrado de um que ja saiu.
pub fn codex_daemon(
    source: &dyn ProcSource,
    commands: &mut CommandCache,
    codex_home: &Path,
) -> Option<u32> {
    let path = codex_home.join("app-server-daemon/daemon.pid");
    let raw = super::small_file::read(&path, super::small_file::AGENT_RECORD_LIMIT)?;
    let parsed: serde_json::Value = serde_json::from_str(&raw).ok()?;
    let pid = parsed
        .get("pid")
        .or(Some(&parsed))
        .and_then(serde_json::Value::as_u64)
        .and_then(|pid| u32::try_from(pid).ok())?;
    let info = source.info(pid)?;
    let command = commands.get_from(source, pid, info.start_sec)?;
    resume::is_codex_app_server(&command).then_some(pid)
}

/// Mede um trabalho. `cpu` devolve o percentual de um processo desde a
/// amostra anterior.
pub fn read_job(
    source: &dyn ProcSource,
    job: &Job,
    cpu: &mut dyn FnMut(u32) -> Option<f64>,
) -> Reading {
    let Some(pid) = job.pid else {
        return Reading::default();
    };
    let mut members = vec![pid];
    members.extend(source.descendants(pid));
    let mut total = None;
    for &member in &members {
        if let Some(value) = cpu(member) {
            total = Some(total.unwrap_or(0.0) + value);
        }
    }
    Reading {
        cpu: total,
        output_ms: source
            .open_files(pid)
            .iter()
            .filter(|path| path.ends_with(".output"))
            .filter_map(|path| agent_state::modified_ms(Path::new(path)))
            .max(),
        server: members.iter().any(|&member| source.listens(member)),
    }
}

/* ── conversa do Codex com o daemon ────────────────────────────────── */

/// Conversa do Codex ligada a um terminal so para ler o estado.
///
/// Com o daemon compartilhado, nenhum processo prova de qual aba e a conversa.
/// O que prova e a coincidencia: a mesma pasta, e um turno que comecou e
/// terminou nos mesmos instantes em que este terminal anunciou os dele. Se
/// duas conversas servem, nenhuma vale. O achado nunca serve para retomar nem
/// identificar a conversa, so para saber se um comando dela ainda roda.
#[derive(Debug, Default)]
pub struct CodexLink {
    window: Option<(u64, u64)>,
    attempts: u8,
    path: Option<PathBuf>,
    read: Option<(PathBuf, u64, Vec<OpenCommand>)>,
}

impl CodexLink {
    /// Comandos abertos da conversa do turno fechado em `window`.
    pub fn open_commands(
        &mut self,
        known: Option<&Path>,
        sessions: &Path,
        cwd: Option<&str>,
        window: Option<(u64, u64)>,
        since_sec: u64,
    ) -> Vec<OpenCommand> {
        let path = match known {
            Some(path) => Some(path.to_path_buf()),
            None => self.locate(sessions, cwd, window, since_sec),
        };
        path.map(|path| self.read(path)).unwrap_or_default()
    }

    fn locate(
        &mut self,
        sessions: &Path,
        cwd: Option<&str>,
        window: Option<(u64, u64)>,
        since_sec: u64,
    ) -> Option<PathBuf> {
        let window = window?;
        if self.window != Some(window) {
            self.window = Some(window);
            self.attempts = 0;
            // A conversa costuma ser a mesma do turno anterior.
            self.path = self
                .path
                .take()
                .filter(|path| closed_the_turn(path, window));
        }
        if self.path.is_none() && self.attempts < LINK_ATTEMPTS {
            self.attempts += 1;
            self.path = conversation_of_turn(sessions, cwd?, window, since_sec);
        }
        self.path.clone()
    }

    fn read(&mut self, path: PathBuf) -> Vec<OpenCommand> {
        let Ok(size) = std::fs::metadata(&path).map(|meta| meta.len()) else {
            return Vec::new();
        };
        if let Some((known, known_size, open)) = &self.read
            && *known == path
            && *known_size == size
        {
            return open.clone();
        }
        let open = agent_state::codex_open_commands(&path);
        self.read = Some((path, size, open.clone()));
        open
    }
}

fn closed_the_turn(path: &Path, (started_ms, closed_ms): (u64, u64)) -> bool {
    agent_state::codex_closed_turn(path).is_some_and(|(started, closed)| {
        started.abs_diff(started_ms) <= TURN_SLACK_MS && closed.abs_diff(closed_ms) <= TURN_SLACK_MS
    })
}

/// Unica conversa da pasta `cwd` que abriu e fechou um turno na janela. So
/// olha os dias desde que o Codex deste terminal abriu.
fn conversation_of_turn(
    sessions: &Path,
    cwd: &str,
    window: (u64, u64),
    since_sec: u64,
) -> Option<PathBuf> {
    let expected = dunce::canonicalize(cwd).ok()?;
    let mut found = None;
    for day in day_folders(sessions, since_sec, window.1) {
        let Ok(entries) = std::fs::read_dir(day) else {
            continue;
        };
        for path in entries.flatten().map(|entry| entry.path()) {
            if path.extension().is_none_or(|ext| ext != "jsonl")
                || agent_state::modified_ms(&path).is_none_or(|at| at + TURN_SLACK_MS < window.1)
                || !closed_the_turn(&path, window)
                || agent_state::codex_cwd(&path)
                    .and_then(|cwd| dunce::canonicalize(cwd).ok())
                    .as_ref()
                    != Some(&expected)
            {
                continue;
            }
            if found.replace(path).is_some() {
                return None;
            }
        }
    }
    found
}

/// Pastas `AAAA/MM/DD` entre a abertura do Codex e o fim do turno. O nome sai
/// da hora local, e a vespera entra por quem abriu perto da meia-noite.
fn day_folders(sessions: &Path, since_sec: u64, until_ms: u64) -> Vec<PathBuf> {
    let local = |ms: i64| {
        chrono::DateTime::from_timestamp_millis(ms)
            .map(|at| at.with_timezone(&chrono::Local).date_naive())
    };
    let Some(last) = local(until_ms as i64) else {
        return Vec::new();
    };
    let first = local((since_sec as i64) * 1000)
        .unwrap_or(last)
        .max(last - chrono::Duration::days(LINK_DAYS))
        - chrono::Duration::days(1);
    first
        .iter_days()
        .take_while(|day| *day <= last)
        .map(|day| sessions.join(day.format("%Y/%m/%d").to_string()))
        .collect()
}

/* ── estado final do turno ─────────────────────────────────────────── */

/// Memoria de segundo plano de um terminal entre duas amostras.
#[derive(Debug, Default)]
pub struct Tracker {
    pub watch: Watch,
    pub codex: CodexLink,
}

/// Turno que o card mostra. Um turno fechado com trabalho que ainda conta
/// volta a ocupado, com o carimbo de quando fechou.
pub fn settle(turn: AgentTurn, holds: bool) -> AgentTurn {
    if holds && is_closed(turn.state) {
        AgentTurn {
            state: TurnState::Busy,
            background: true,
            ..turn
        }
    } else {
        AgentTurn {
            background: false,
            ..turn
        }
    }
}

/* ── recado para a Barra de IA ─────────────────────────────────────── */

/// Se o segundo plano de cada agente ainda conta, por pid, pela ultima
/// amostra dos terminais. A Barra de IA le daqui para dizer o mesmo que o
/// card sobre a mesma sessao.
static VERDICTS: Mutex<Option<HashMap<u32, bool>>> = Mutex::new(None);

pub fn publish_verdicts(verdicts: HashMap<u32, bool>) {
    *VERDICTS.lock().unwrap_or_else(|e| e.into_inner()) = Some(verdicts);
}

pub fn forget_verdicts() {
    *VERDICTS.lock().unwrap_or_else(|e| e.into_inner()) = None;
}

/// Agente fora do Cialai nao tem medida: vale o prazo do sossego contado do
/// fim do turno.
pub fn still_counts(agent: u32, closed_ms: u64, now_ms: u64) -> bool {
    VERDICTS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .and_then(|known| known.get(&agent).copied())
        .unwrap_or_else(|| u128::from(now_ms.saturating_sub(closed_ms)) < QUIET_LIMIT.as_millis())
}

/// O turno terminou, com ou sem resposta.
pub fn is_closed(state: TurnState) -> bool {
    matches!(state, TurnState::Done | TurnState::Idle)
}

#[cfg(test)]
mod tests {
    use super::super::procs::{CommandLine, FakeProcs, ProcInfo};
    use super::*;

    const MINUTE: Duration = Duration::from_secs(60);

    fn process(pid: u32) -> JobKey {
        JobKey::Process { pid, start_sec: 1 }
    }

    fn reading(cpu: f64, output_ms: Option<u64>, server: bool) -> Reading {
        Reading {
            cpu: Some(cpu),
            output_ms,
            server,
        }
    }

    fn source_with(agent: u32, children: &[(u32, &[&str])]) -> FakeProcs {
        let source = FakeProcs::default();
        source.set_children(agent, children.iter().map(|(pid, _)| *pid).collect());
        for (pid, argv) in children {
            source.set_info(ProcInfo {
                pid: *pid,
                ppid: agent,
                start_sec: u64::from(*pid),
                ..ProcInfo::default()
            });
            source.set_command(
                *pid,
                CommandLine {
                    argv: argv.iter().map(|arg| arg.to_string()).collect(),
                    ..CommandLine::default()
                },
            );
        }
        source
    }

    #[test]
    fn a_long_job_holds_the_turn_for_as_long_as_it_works() {
        let mut watch = Watch::default();
        let start = Instant::now();
        // Os 77 minutos de transcricao que motivaram a decisao 086.
        for minute in 0..77 {
            let now = start + MINUTE * minute;
            assert!(watch.holds(&[(process(1), reading(380.0, None, false))], now, 0));
        }
        assert!(!watch.holds(&[], start + MINUTE * 77, 0));
    }

    #[test]
    fn a_quiet_job_stops_counting_after_ten_minutes_until_the_next_turn() {
        let mut watch = Watch::default();
        let start = Instant::now();
        let quiet = [(process(1), reading(0.0, Some(5), false))];
        assert!(watch.holds(&quiet, start, 0));
        assert!(watch.holds(&quiet, start + MINUTE * 9, 0));
        // Uma linha nova na saida conta como trabalho.
        let wrote = [(process(1), reading(0.0, Some(6), false))];
        assert!(watch.holds(&wrote, start + MINUTE * 9, 0));
        assert!(watch.holds(&wrote, start + MINUTE * 18, 0));
        assert!(!watch.holds(&wrote, start + MINUTE * 19, 0));
        // Descartado, nao volta sozinho e nao toca o som outra vez.
        let woke = [(process(1), reading(90.0, Some(7), false))];
        assert!(!watch.holds(&woke, start + MINUTE * 20, 0));
        watch.reset();
        assert!(watch.holds(&woke, start + MINUTE * 21, 0));
    }

    #[test]
    fn a_server_that_is_already_quiet_never_holds_the_turn() {
        let mut watch = Watch::default();
        let now = Instant::now() + MINUTE * 60;
        let now_ms = 10_000_000;
        // Ultima saida ha um minuto, porta aberta, CPU de servidor parado.
        let server = [(process(1), reading(2.0, Some(now_ms - 60_000), true))];
        assert!(!watch.holds(&server, now, now_ms));
        // Compilando ainda, com a porta ja aberta.
        let mut watch = Watch::default();
        let building = [(process(1), reading(140.0, Some(now_ms), true))];
        assert!(watch.holds(&building, now, now_ms));
        let ready = [(process(1), reading(0.4, Some(now_ms), true))];
        assert!(watch.holds(&ready, now + Duration::from_secs(10), now_ms));
        assert!(!watch.holds(&ready, now + Duration::from_secs(16), now_ms));
    }

    #[test]
    fn a_forgotten_server_does_not_hide_a_job_that_works() {
        let mut watch = Watch::default();
        let start = Instant::now() + MINUTE * 60;
        let both = |cpu: f64| {
            [
                (process(1), reading(0.0, Some(0), true)),
                (process(2), reading(cpu, None, false)),
            ]
        };
        assert!(watch.holds(&both(50.0), start, 10_000_000));
        assert!(watch.holds(&both(50.0), start + MINUTE * 30, 10_000_000));
        assert!(!watch.holds(&both(0.0)[..1], start + MINUTE * 31, 10_000_000));
    }

    #[test]
    fn work_without_a_process_counts_from_the_end_of_the_turn() {
        let mut watch = Watch::default();
        let start = Instant::now();
        let unseen = [(JobKey::Reported, Reading::default())];
        let seen = [(process(1), reading(50.0, None, false))];
        assert!(watch.holds(&seen, start, 0));
        // Uma leitura falha no meio nao recomeca o prazo.
        assert!(watch.holds(&unseen, start + MINUTE * 5, 0));
        assert!(!watch.holds(&unseen, start + MINUTE * 11, 0));
    }

    #[test]
    fn only_commands_of_the_agent_are_jobs() {
        let shell =
            "source /Users/ana/.claude/shell-snapshots/snapshot-zsh-x.sh && eval 'sleep 25'";
        let source = source_with(
            10,
            &[
                (11, &["npm", "exec", "n8n-mcp"]),
                (12, &["caffeinate", "-i", "-t", "300"]),
                (13, &["/bin/zsh", "-c", shell]),
            ],
        );
        let mut commands = CommandCache::default();
        let jobs = claude_jobs(&source, &mut commands, 10, true);
        assert_eq!(jobs.len(), 1);
        assert_eq!(jobs[0].pid, Some(13));
        // Versao antiga, que grava `idle`: vale so a prova do processo.
        assert_eq!(claude_jobs(&source, &mut commands, 10, false), jobs);

        let bare = source_with(20, &[(21, &["caffeinate"])]);
        assert!(claude_jobs(&bare, &mut commands, 20, false).is_empty());
        let reported = claude_jobs(&bare, &mut commands, 20, true);
        assert_eq!(reported[0].key, JobKey::Reported);

        let windows = source_with(30, &[(31, &["C:\\pwsh\\pwsh.exe", "-Command", "x"])]);
        assert_eq!(
            claude_jobs(&windows, &mut commands, 30, true)[0].pid,
            Some(31)
        );
        assert!(claude_jobs(&windows, &mut commands, 30, false).is_empty());
    }

    #[test]
    fn a_codex_command_finds_its_process_by_the_hour_it_started() {
        let source = source_with(5, &[(100, &["sleep"]), (200, &["codex-code-mode-host"])]);
        let open = [
            OpenCommand {
                id: 1,
                started_ms: 101_000,
            },
            OpenCommand {
                id: 2,
                started_ms: 900_000,
            },
        ];
        let jobs = codex_jobs(&source, Some(5), &open);
        assert_eq!(jobs[0].pid, Some(100));
        assert_eq!(jobs[1].key, JobKey::Command(2));
        assert_eq!(codex_jobs(&source, None, &open)[0].key, JobKey::Command(1));
    }

    #[test]
    fn a_conversation_belongs_to_a_terminal_only_when_the_turn_matches() {
        let root = std::env::temp_dir().join(format!("cialai-elo-codex-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let project = root.join("projeto");
        let other = root.join("outro");
        std::fs::create_dir_all(&project).unwrap();
        std::fs::create_dir_all(&other).unwrap();
        let sessions = root.join("sessions");
        let closed_ms = agent_state::modified_ms(&project).unwrap();
        let window = (closed_ms - 20_000, closed_ms);
        let day = day_folders(&sessions, closed_ms / 1000, closed_ms)
            .pop()
            .unwrap();
        std::fs::create_dir_all(&day).unwrap();
        let write = |name: &str, cwd: &Path, (started, closed): (u64, u64)| {
            let at = |ms: u64| {
                chrono::DateTime::from_timestamp_millis(ms as i64)
                    .unwrap()
                    .to_rfc3339()
            };
            let event = |ms: u64, kind: &str| serde_json::json!({"timestamp":at(ms),"type":"event_msg","payload":{"type":kind}});
            let meta = serde_json::json!({"type":"session_meta","payload":{"cwd":cwd}});
            let body = format!(
                "{meta}\n{}\n{}\n",
                event(started, "task_started"),
                event(closed, "task_complete")
            );
            let path = day.join(name);
            std::fs::write(&path, body).unwrap();
            path
        };
        let cwd = project.to_str().unwrap();
        let find = || conversation_of_turn(&sessions, cwd, window, closed_ms / 1000);

        write("rollout-pasta.jsonl", &other, window);
        write("rollout-hora.jsonl", &project, (window.0 - 9_000, window.1));
        assert_eq!(find(), None);
        let mine = write(
            "rollout-meu.jsonl",
            &project,
            (window.0 + 400, window.1 - 700),
        );
        assert_eq!(find(), Some(mine));
        // Duas abas na mesma pasta com o mesmo turno: nenhuma prova, nenhum elo.
        write("rollout-gemeo.jsonl", &project, window);
        assert_eq!(find(), None);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn the_card_shows_working_only_while_the_background_counts() {
        let done = AgentTurn {
            state: TurnState::Done,
            since_ms: 7,
            waiting_for: None,
            background: true,
        };
        let working = settle(done.clone(), true);
        assert_eq!((working.state, working.background), (TurnState::Busy, true));
        assert_eq!(working.since_ms, 7);
        let delivered = settle(done, false);
        assert_eq!(
            (delivered.state, delivered.background),
            (TurnState::Done, false)
        );
        // Pedir aprovacao segue acima do segundo plano.
        let waiting = AgentTurn {
            state: TurnState::Waiting,
            ..delivered
        };
        assert_eq!(settle(waiting, true).state, TurnState::Waiting);
    }

    /// Um processo de verdade, da arvore do sistema: trabalha, para e abre
    /// porta, com a leitura que o app usa.
    #[test]
    #[cfg(unix)]
    fn a_real_process_is_read_with_its_cpu_and_its_port() {
        let source = procs::system();
        let mut child = std::process::Command::new("sleep")
            .arg("20")
            .spawn()
            .unwrap();
        source.refresh();
        let job = |pid: u32| Job {
            key: process(pid),
            pid: Some(pid),
        };
        let quiet = read_job(source, &job(child.id()), &mut |_| Some(0.0));
        let _ = child.kill();
        let _ = child.wait();
        assert_eq!(quiet.cpu, Some(0.0));
        assert!(!quiet.server);
        let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        assert!(read_job(source, &job(std::process::id()), &mut |_| None).server);
        drop(port);
    }
}
