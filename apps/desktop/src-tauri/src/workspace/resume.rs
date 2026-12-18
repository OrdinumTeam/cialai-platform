// SPDX-License-Identifier: Apache-2.0
//! Retomada dos agentes de codigo depois que o app fecha.
//!
//! O shell de uma sessao morre com o app, e o agente que rodava nele morre
//! junto. A conversa continua gravada pelo proprio agente, e cada um diz qual
//! e a sua sem precisar adivinhar:
//!
//! - **Claude Code** grava `<perfil>/sessions/<pid>.json` com o `sessionId`
//!   do processo. O perfil e a pasta de `CLAUDE_CONFIG_DIR`, lida do ambiente
//!   do proprio processo, ou `~/.claude`.
//! - **Codex** mantem aberto o `rollout-<data>-<id>.jsonl` da conversa em
//!   `<CODEX_HOME>/sessions`. O id sai do nome desse arquivo, achado entre os
//!   descritores do processo.
//!
//! [`detect_from`] roda a cada amostra do estado da sessao e [`resume_command`]
//! monta, na hora de reabrir e conforme o sabor do shell, `claude --resume
//! <id>` ou `codex resume <id>` com o perfil, a pasta e as opcoes de permissao
//! e modelo da linha de comando original. As opcoes passam por listas fechadas
//! tambem ao montar o comando e todo valor vai citado, entao um arquivo de
//! estado alterado nao injeta nada no shell.

use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::platform::ShellFlavor;

use super::procs::{self, CommandCache, CommandLine};

pub mod compatibility;
mod daemon;

pub const CLAUDE: &str = "Claude Code";
pub const CODEX: &str = "Codex";

/// Maior arquivo de sessao do Claude Code que vale a pena ler.
const SESSION_FILE_LIMIT: u64 = 64 * 1024;
/// Maior valor de opcao repassado ao comando de retomada.
const VALUE_LIMIT: usize = 1024;
/// Maior PATH guardado com a conversa. PATHs longos sao comuns; acima disto
/// o valor e tratado como lixo.
const SEARCH_PATH_LIMIT: usize = 32 * 1024;
/// Folga entre o inicio do processo e o `startedAt` do arquivo de sessao.
const STARTED_SLACK_SECS: u64 = 5;
/// Profundidade dada a um processo cuja cadeia nao chega ao shell.
const DETACHED_DEPTH: usize = 1024;
/// Limite defensivo para uma busca de reserva nas sessoes do Codex.
const CODEX_FILE_LIMIT: usize = 4096;

/// Conversa de um agente que pode ser retomada num shell novo.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSession {
    /// [`CLAUDE`] ou [`CODEX`].
    pub agent: String,
    pub session_id: String,
    /// Pasta em que o agente rodava.
    pub cwd: Option<String>,
    /// Pasta de configuracao, so quando veio de variavel de ambiente.
    pub config_dir: Option<String>,
    /// Nome do perfil, de `CLAUDE_PROFILE` ou `CODEX_PROFILE`.
    pub profile_name: Option<String>,
    /// Opcoes da linha de comando original que valem de novo na retomada.
    pub args: Vec<String>,
    /// PATH do processo do agente quando ele foi visto. A retomada procura o
    /// CLI nele antes do PATH do app, que aberto pelo Dock ou pelo menu do
    /// sistema nao tem as pastas que o shell do usuario acrescenta. Fica no
    /// estado local da sessao e nao vai ao celular.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub search_path: Option<String>,
}

/// Arquivo do proprio agente que prova o estado do turno desta conversa.
/// Fica fora de [`AgentSession`] porque e caminho de maquina: serve ao
/// estudio, que le o arquivo, e nunca ao cliente remoto.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum AgentEvidence {
    /// `<perfil>/sessions/<pid>.json`, a unica fonte que sabe dizer que o
    /// Claude Code parou para perguntar.
    ClaudeRecord(PathBuf),
    /// `<CODEX_HOME>/sessions/AAAA/MM/DD/rollout-<data>-<id>.jsonl`.
    CodexRollout(PathBuf),
}

/// Conversa encontrada mais o arquivo que a prova.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Detected {
    pub session: AgentSession,
    pub evidence: AgentEvidence,
}

/// Opcoes repassadas na retomada, cada uma com a forma longa usada no
/// comando. Opcao fora das listas e argumento solto, como um prompt, ficam
/// de fora.
struct FlagSpec {
    switches: &'static [(&'static str, &'static str)],
    values: &'static [(&'static str, &'static str)],
    /// Opcoes que aceitam varios valores seguidos, como `--add-dir a b`.
    lists: &'static [(&'static str, &'static str)],
}

const CLAUDE_FLAGS: FlagSpec = FlagSpec {
    switches: &[
        (
            "--dangerously-skip-permissions",
            "--dangerously-skip-permissions",
        ),
        (
            "--allow-dangerously-skip-permissions",
            "--allow-dangerously-skip-permissions",
        ),
        ("--chrome", "--chrome"),
        ("--no-chrome", "--no-chrome"),
        ("--ide", "--ide"),
        ("--verbose", "--verbose"),
        ("--strict-mcp-config", "--strict-mcp-config"),
    ],
    values: &[
        ("--permission-mode", "--permission-mode"),
        ("--model", "--model"),
        ("--effort", "--effort"),
        ("--agent", "--agent"),
        ("--fallback-model", "--fallback-model"),
        ("--settings", "--settings"),
        // As instrucoes acrescentadas por arquivo voltam com a conversa; o
        // texto solto de `--append-system-prompt` nao cabe numa linha digitada.
        ("--append-system-prompt-file", "--append-system-prompt-file"),
    ],
    lists: &[("--add-dir", "--add-dir"), ("--mcp-config", "--mcp-config")],
};

const CODEX_FLAGS: FlagSpec = FlagSpec {
    switches: &[
        ("--no-daemon", "--no-daemon"),
        ("--yolo", "--dangerously-bypass-approvals-and-sandbox"),
        (
            "--dangerously-bypass-approvals-and-sandbox",
            "--dangerously-bypass-approvals-and-sandbox",
        ),
        ("--approve-for-me", "--approve-for-me"),
        ("--search", "--search"),
        ("--no-alt-screen", "--no-alt-screen"),
        ("--oss", "--oss"),
    ],
    values: &[
        ("-m", "--model"),
        ("--model", "--model"),
        ("-p", "--profile"),
        ("--profile", "--profile"),
        ("-s", "--sandbox"),
        ("--sandbox", "--sandbox"),
        ("-a", "--ask-for-approval"),
        ("--ask-for-approval", "--ask-for-approval"),
        ("-C", "--cd"),
        ("--cd", "--cd"),
        ("-c", "--config"),
        ("--config", "--config"),
        ("--add-dir", "--add-dir"),
        ("--enable", "--enable"),
        ("--disable", "--disable"),
        ("--local-provider", "--local-provider"),
    ],
    lists: &[],
};

/// Conversa do agente mais proximo do shell na arvore da sessao. `tree`
/// inclui o proprio shell. Um Codex aberto por um Claude Code, por exemplo,
/// perde para o Claude Code.
pub fn detect_from(
    source: &dyn procs::ProcSource,
    shell: u32,
    tree: &[u32],
    commands: &mut CommandCache,
    home: &Path,
) -> Option<Detected> {
    detect_process_from(source, shell, tree, commands, home).map(|(_, _, found)| found)
}

/// The process identity lets the journal retain a proven conversation through
/// a temporary loss of file access, without transferring it to another CLI.
pub(super) fn detect_process_from(
    source: &dyn procs::ProcSource,
    shell: u32,
    tree: &[u32],
    commands: &mut CommandCache,
    home: &Path,
) -> Option<(u32, u64, Detected)> {
    let mut parents = HashMap::new();
    let mut best: Option<(usize, u32, u64, Detected)> = None;
    let mut found = Vec::new();
    for &pid in tree {
        let Some(info) = source.info(pid) else {
            continue;
        };
        parents.insert(pid, info.ppid);
        if pid != shell {
            found.push((pid, info.start_sec));
        }
    }
    for (pid, start_sec) in found {
        let Some(command) = commands.get_from(source, pid, start_sec) else {
            continue;
        };
        let session = match procs::agent_of(&command) {
            Some(CLAUDE) => claude_session_from(source, &command, pid, start_sec, home),
            Some(CODEX) => codex_session_from(source, &command, pid, start_sec, home),
            _ => None,
        };
        let Some(session) = session else { continue };
        let depth = depth_below(pid, shell, &parents);
        if best.as_ref().is_none_or(|(known, _, _, _)| depth < *known) {
            best = Some((depth, pid, start_sec, session));
        }
    }
    best.map(|(_, pid, started, session)| (pid, started, session))
}

/// Degraus entre o processo e o shell, pela cadeia de pais.
fn depth_below(pid: u32, shell: u32, parents: &HashMap<u32, u32>) -> usize {
    let mut current = pid;
    let mut depth = 0;
    while current != shell {
        let Some(parent) = parents.get(&current) else {
            return DETACHED_DEPTH;
        };
        current = *parent;
        depth += 1;
        if depth >= DETACHED_DEPTH {
            return DETACHED_DEPTH;
        }
    }
    depth
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ClaudeSessionFile {
    pid: Option<u32>,
    session_id: Option<String>,
    cwd: Option<String>,
    started_at: Option<u64>,
    kind: Option<String>,
}

#[cfg(test)]
fn claude_session(
    command: &CommandLine,
    pid: u32,
    start_sec: u64,
    home: &Path,
) -> Option<Detected> {
    claude_session_from(procs::system(), command, pid, start_sec, home)
}

fn claude_session_from(
    source: &dyn procs::ProcSource,
    command: &CommandLine,
    pid: u32,
    start_sec: u64,
    home: &Path,
) -> Option<Detected> {
    let profile = procs::agent_profile(command, CLAUDE, home)?;
    // `config_dir` ja vem portatil; o `join` acrescentaria a barra do sistema e
    // deixaria o caminho com os dois separadores misturados.
    let path = PathBuf::from(crate::platform::to_portable(
        Path::new(&profile.config_dir)
            .join("sessions")
            .join(format!("{pid}.json")),
    ));
    let file: ClaudeSessionFile = serde_json::from_str(&read_small(&path)?).ok()?;
    if file.pid.is_some_and(|value| value != pid)
        || file
            .kind
            .as_deref()
            .is_some_and(|kind| kind != "interactive")
    {
        return None;
    }
    // Arquivo deixado por um processo anterior com o mesmo pid.
    if file
        .started_at
        .is_some_and(|ms| ms / 1000 + STARTED_SLACK_SECS < start_sec)
    {
        return None;
    }
    let session_id = file.session_id.filter(|id| is_session_id(id))?;
    Some(Detected {
        session: AgentSession {
            agent: CLAUDE.to_string(),
            session_id,
            cwd: file
                .cwd
                .filter(|cwd| valid_value(cwd))
                .or_else(|| source.cwd(pid)),
            config_dir: profile.explicit.then_some(profile.config_dir),
            profile_name: profile.name,
            args: keep_flags(program_args(&command.argv), &CLAUDE_FLAGS),
            search_path: search_path_of(command),
        },
        evidence: AgentEvidence::ClaudeRecord(path),
    })
}

#[cfg(all(test, unix))]
fn codex_session(command: &CommandLine, pid: u32, start_sec: u64, home: &Path) -> Option<Detected> {
    codex_session_from(procs::system(), command, pid, start_sec, home)
}

fn codex_session_from(
    source: &dyn procs::ProcSource,
    command: &CommandLine,
    pid: u32,
    _start_sec: u64,
    home: &Path,
) -> Option<Detected> {
    // O servidor compartilhado segura os rollouts de todas as abas que falam
    // com ele; o que ele tem aberto nao diz de quem e a conversa.
    if is_codex_app_server(command) {
        return None;
    }
    let profile = procs::agent_profile(command, CODEX, home)?;
    let sessions = dunce::canonicalize(Path::new(&profile.config_dir).join("sessions")).ok()?;
    let cwd = source.cwd(pid);
    let explicit_id = command
        .argv
        .windows(2)
        .find(|args| args[0] == "resume" && is_session_id(&args[1]))
        .map(|args| args[1].as_str());
    let mut opened = source
        .open_files(pid)
        .into_iter()
        .filter_map(|path| dunce::canonicalize(path).ok())
        .filter(|path| path.starts_with(&sessions))
        .filter_map(|path| rollout_session_id(path.to_str()?).map(|id| (path, id)))
        .filter(|(_, id)| explicit_id.is_none_or(|expected| id.eq_ignore_ascii_case(expected)))
        .collect::<Vec<_>>();
    opened.sort();
    opened.dedup();
    // An app-server may have several rollouts open. Their enumeration order
    // does not establish which conversation belongs to this terminal.
    if opened.len() > 1 {
        return None;
    }
    let (rollout, session_id) = opened.pop().or_else(|| {
        // A cwd and a recent mtime never prove ownership, even if there is
        // just one candidate: every card in that cwd could claim it. Without
        // a process-owned handle, only an explicit UUID can identify a log.
        find_codex_rollout(&sessions, cwd.as_deref()?, explicit_id?)
    })?;
    Some(Detected {
        session: AgentSession {
            agent: CODEX.to_string(),
            session_id,
            cwd,
            config_dir: profile.explicit.then_some(profile.config_dir),
            profile_name: profile.name,
            args: keep_flags(program_args(&command.argv), &CODEX_FLAGS),
            search_path: search_path_of(command),
        },
        evidence: AgentEvidence::CodexRollout(rollout),
    })
}

#[derive(Deserialize)]
struct CodexRecord {
    #[serde(rename = "type")]
    kind: String,
    payload: CodexSessionMeta,
}

#[derive(Deserialize)]
struct CodexSessionMeta {
    id: Option<String>,
    cwd: String,
}

/// Finds the exact UUID named by the CLI, including on Windows where open
/// handles are unavailable. This search must never infer a UUID from cwd.
fn find_codex_rollout(sessions: &Path, cwd: &str, explicit_id: &str) -> Option<(PathBuf, String)> {
    let expected_cwd = dunce::canonicalize(cwd).ok()?;
    let mut pending = vec![sessions.to_path_buf()];
    let mut inspected = 0usize;
    let mut best: Option<(PathBuf, String)> = None;
    while let Some(dir) = pending.pop() {
        let Ok(entries) = fs::read_dir(dir) else {
            continue;
        };
        for entry in entries.flatten() {
            inspected += 1;
            if inspected > CODEX_FILE_LIMIT {
                return None;
            }
            let path = entry.path();
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_symlink() {
                continue;
            }
            let Ok(meta) = entry.metadata() else { continue };
            if meta.is_dir() {
                pending.push(path);
                continue;
            }
            if !meta.is_file() {
                continue;
            }
            let Some(id) = rollout_session_id(path.to_string_lossy().as_ref()) else {
                continue;
            };
            if !id.eq_ignore_ascii_case(explicit_id) {
                continue;
            }
            let Some(record) = first_codex_record(&path) else {
                continue;
            };
            if record.kind != "session_meta"
                || record
                    .payload
                    .id
                    .as_deref()
                    .is_some_and(|value| !is_session_id(value) || !value.eq_ignore_ascii_case(&id))
                || dunce::canonicalize(&record.payload.cwd).ok().as_deref()
                    != Some(expected_cwd.as_path())
            {
                continue;
            }
            if best.is_some() {
                return None;
            }
            best = Some((path, id));
        }
    }
    best
}

fn first_codex_record(path: &Path) -> Option<CodexRecord> {
    let file = fs::File::open(path).ok()?;
    let mut line = String::new();
    BufReader::new(file)
        .take(SESSION_FILE_LIMIT)
        .read_line(&mut line)
        .ok()?;
    serde_json::from_str(&line).ok()
}

fn read_small(path: &Path) -> Option<std::sync::Arc<str>> {
    super::small_file::read(path, SESSION_FILE_LIMIT)
}

/// Conversa que o proprio Codex anunciou ao sair, com perfil, pasta e opcoes
/// lidos do processo que rodava no terminal. O daemon compartilhado do Codex
/// nao deixa prova de qual conversa e de qual aba enquanto ela roda; o
/// anuncio impresso no proprio terminal e essa prova.
pub(crate) fn announced_codex_session(
    command: &CommandLine,
    cwd: Option<String>,
    session_id: &str,
    home: &Path,
) -> Option<AgentSession> {
    if !is_session_id(session_id) {
        return None;
    }
    let profile = procs::agent_profile(command, CODEX, home)?;
    Some(AgentSession {
        agent: CODEX.to_string(),
        session_id: session_id.to_ascii_lowercase(),
        cwd: cwd.filter(|cwd| valid_value(cwd)),
        config_dir: profile.explicit.then_some(profile.config_dir),
        profile_name: profile.name,
        args: keep_flags(program_args(&command.argv), &CODEX_FLAGS),
        search_path: search_path_of(command),
    })
}

/// Codex interativo, que segura uma conversa no terminal: sem subcomando, com
/// um prompt inicial, `resume` ou `fork`. Subcomandos de uma vez so, o daemon
/// e o navegador de sessoes ficam de fora.
pub(crate) fn is_codex_conversation_tui(command: &CommandLine) -> bool {
    const ONE_SHOT: &[&str] = &[
        "exec",
        "e",
        "review",
        "login",
        "logout",
        "mcp",
        "mcp-server",
        "plugin",
        "app-server",
        "remote-control",
        "app",
        "completion",
        "update",
        "doctor",
        "sandbox",
        "debug",
        "apply",
        "a",
        "cloud",
        "exec-server",
        "features",
        "help",
        "queue",
        "archive",
        "delete",
        "unarchive",
        "migrate-rollouts",
        "migrate-nfs-db",
        "agents",
    ];
    if procs::agent_of(command) != Some(CODEX) || is_codex_app_server(command) {
        return false;
    }
    let args = program_args(&command.argv);
    let mut index = 0;
    while index < args.len() {
        let arg = args[index].as_str();
        if !arg.starts_with('-') {
            return !ONE_SHOT.contains(&arg);
        }
        // Opcao com valor separado: o valor nao e subcomando.
        let takes_value = CODEX_FLAGS
            .values
            .iter()
            .any(|(alias, _)| *alias == arg && !arg.contains('='));
        index += if takes_value { 2 } else { 1 };
    }
    true
}

/// Id que o Codex imprime ao sair, `codex resume <uuid>`, no meio de cores e
/// outras sequencias do terminal. Vale o ultimo anuncio da saida.
pub(crate) fn announced_codex_id(output: &[u8]) -> Option<String> {
    let text = printable_text(output);
    let mut found = None;
    let mut from = 0;
    while let Some(offset) = text[from..].find("resume ") {
        let at = from + offset;
        from = at + "resume ".len();
        let before = &text[at.saturating_sub(64)..at];
        let Some(candidate) = text.get(from..from + 36) else {
            continue;
        };
        let ends = text[from + 36..]
            .chars()
            .next()
            .is_none_or(|next| !next.is_ascii_alphanumeric() && next != '-');
        if before.contains("codex") && ends && is_session_id(candidate) {
            found = Some(candidate.to_ascii_lowercase());
        }
    }
    found
}

/// Texto visivel de uma saida de terminal: tira CSI, OSC e os demais escapes
/// e troca os controles por espaco.
fn printable_text(output: &[u8]) -> String {
    let mut plain = Vec::with_capacity(output.len());
    let mut index = 0;
    while index < output.len() {
        let byte = output[index];
        if byte != 0x1b {
            plain.push(if byte < 0x20 || byte == 0x7f {
                b' '
            } else {
                byte
            });
            index += 1;
            continue;
        }
        match output.get(index + 1) {
            Some(b'[') => {
                index += 2;
                while index < output.len() && !(0x40..=0x7e).contains(&output[index]) {
                    index += 1;
                }
                index += 1;
            }
            Some(b']') | Some(b'P') | Some(b'_') | Some(b'^') => {
                index += 2;
                while index < output.len() {
                    if output[index] == 0x07 {
                        index += 1;
                        break;
                    }
                    if output[index] == 0x1b && output.get(index + 1) == Some(&b'\\') {
                        index += 2;
                        break;
                    }
                    index += 1;
                }
            }
            Some(_) => index += 2,
            None => index += 1,
        }
    }
    String::from_utf8_lossy(&plain).into_owned()
}

/// Id da conversa no nome `rollout-<data>-<uuid>.jsonl` do Codex.
fn rollout_session_id(path: &str) -> Option<String> {
    let name = Path::new(path).file_name()?.to_str()?;
    let stem = name.strip_prefix("rollout-")?.strip_suffix(".jsonl")?;
    let id = stem.get(stem.len().checked_sub(36)?..)?;
    is_session_id(id).then(|| id.to_ascii_lowercase())
}

/// UUID no formato 8-4-4-4-12, o unico aceito como id de conversa.
pub fn is_session_id(value: &str) -> bool {
    value.len() == 36
        && value.bytes().enumerate().all(|(index, byte)| match index {
            8 | 13 | 18 | 23 => byte == b'-',
            _ => byte.is_ascii_hexdigit(),
        })
}

fn valid_value(value: &str) -> bool {
    !value.is_empty() && value.len() <= VALUE_LIMIT && !value.chars().any(char::is_control)
}

/// PATH do processo do agente, quando legivel e de tamanho sensato. Serve so
/// para achar o executavel; nunca entra no comando digitado.
pub(crate) fn search_path_of(command: &CommandLine) -> Option<String> {
    command
        .env
        .get("PATH")
        .filter(|value| {
            !value.is_empty()
                && value.len() <= SEARCH_PATH_LIMIT
                && !value.chars().any(char::is_control)
        })
        .cloned()
}

/// Argumentos depois do programa: pula o executavel e, quando ele e um
/// interpretador como o node do `cli-wrapper.cjs`, tambem o script.
/// O daemon `codex app-server`, que desde o Codex 0.163 atende todas as abas
/// do mesmo perfil. Ele nasce filho do Codex da primeira aba e fica na arvore
/// dela, mas a conversa que ele grava pode ser de qualquer uma.
pub(crate) fn is_codex_app_server(command: &CommandLine) -> bool {
    let program = command
        .argv
        .first()
        .map(|value| procs::basename(value).to_ascii_lowercase())
        .unwrap_or_default();
    let program = program.strip_suffix(".exe").unwrap_or(&program);
    (program == "codex" || procs::agent_of(command) == Some(CODEX))
        && program_args(&command.argv)
            .first()
            .is_some_and(|arg| arg == "app-server")
}

fn program_args(argv: &[String]) -> &[String] {
    let first = argv
        .first()
        .map(|value| procs::basename(value))
        .unwrap_or_default()
        .to_ascii_lowercase();
    let first = first
        .strip_suffix(".exe")
        .or_else(|| first.strip_suffix(".cmd"))
        .unwrap_or(&first);
    let skip = if matches!(first, "node" | "bun" | "deno" | "python" | "python3") {
        2
    } else {
        1
    };
    argv.get(skip..).unwrap_or(&[])
}

fn keep_flags(args: &[String], spec: &FlagSpec) -> Vec<String> {
    let lookup = |table: &[(&str, &'static str)], name: &str| {
        table
            .iter()
            .find(|(alias, _)| *alias == name)
            .map(|(_, long)| *long)
    };
    let mut kept: Vec<String> = Vec::new();
    let mut index = 0;
    while index < args.len() {
        let raw = args[index].as_str();
        index += 1;
        if !raw.starts_with('-') {
            continue;
        }
        let (name, inline) = match raw.split_once('=') {
            Some((name, value)) if name.starts_with("--") => (name, Some(value)),
            _ => (raw, None),
        };
        if let Some(long) = lookup(spec.switches, name) {
            if inline.is_none() && !kept.iter().any(|value| value == long) {
                kept.push(long.to_string());
            }
        } else if let Some(long) = lookup(spec.values, name) {
            let value = match inline {
                Some(value) => Some(value.to_string()),
                None => {
                    let next = args
                        .get(index)
                        .filter(|next| !next.starts_with('-'))
                        .cloned();
                    if next.is_some() {
                        index += 1;
                    }
                    next
                }
            };
            if let Some(value) = value.filter(|value| valid_value(value)) {
                kept.push(long.to_string());
                kept.push(value);
            }
        } else if let Some(long) = lookup(spec.lists, name) {
            let mut values: Vec<String> = inline
                .map(|value| vec![value.to_string()])
                .unwrap_or_default();
            if inline.is_none() {
                while let Some(next) = args.get(index).filter(|next| !next.starts_with('-')) {
                    values.push(next.clone());
                    index += 1;
                }
            }
            for value in values.into_iter().filter(|value| valid_value(value)) {
                kept.push(long.to_string());
                kept.push(value);
            }
        }
    }
    kept
}

/// Comando que devolve a conversa num shell novo aberto em `shell_cwd`, ou
/// `None` quando o registro nao passa na validacao. O shell interpreta o
/// comando, entao a funcao `claude` do usuario continua valendo.
pub fn resume_command(
    session: &AgentSession,
    shell_cwd: &str,
    flavor: ShellFlavor,
) -> Option<String> {
    resume_command_for(session, shell_cwd, flavor, None)
}

pub(super) fn resume_command_for(
    session: &AgentSession,
    shell_cwd: &str,
    flavor: ShellFlavor,
    executable: Option<&str>,
) -> Option<String> {
    if !is_session_id(&session.session_id) {
        return None;
    }
    let (spec, program, dir_key, name_key): (&FlagSpec, &[&str], &str, &str) =
        match session.agent.as_str() {
            CLAUDE => (
                &CLAUDE_FLAGS,
                &["claude", "--resume"],
                "CLAUDE_CONFIG_DIR",
                "CLAUDE_PROFILE",
            ),
            CODEX => (
                &CODEX_FLAGS,
                &["codex", "resume"],
                "CODEX_HOME",
                "CODEX_PROFILE",
            ),
            _ => return None,
        };
    let cwd = session.cwd.as_deref().filter(|cwd| {
        valid_value(cwd) && (executable.is_some() || (*cwd != shell_cwd && Path::new(cwd).is_dir()))
    });
    let mut environment = Vec::new();
    if let Some(dir) = session.config_dir.as_deref() {
        if !valid_value(dir) || !Path::new(dir).is_absolute() {
            return None;
        }
        environment.push((dir_key, dir));
    }
    if let Some(name) = session
        .profile_name
        .as_deref()
        .filter(|name| valid_value(name))
    {
        environment.push((name_key, name));
    }
    let mut command = program
        .iter()
        .map(|word| word.to_string())
        .collect::<Vec<_>>();
    if let Some(executable) = executable {
        command[0] = shell_quote_always(executable, flavor);
        if flavor == ShellFlavor::Powershell {
            command[0] = format!("& {}", command[0]);
        }
    }
    command.push(session.session_id.to_ascii_lowercase());
    command.extend(keep_flags(&session.args, spec).iter().map(|value| {
        if value.starts_with("--") {
            value.clone()
        } else {
            shell_quote(value, flavor)
        }
    }));
    let command = command.join(" ");

    // Com o caminho do CLI, a linha nao herda a conta ativa do shell: a
    // variavel que a conversa nao define sai do ambiente do agente.
    let mut unset = Vec::new();
    if executable.is_some() {
        if session.config_dir.is_none() {
            unset.push(dir_key);
        }
        if session.profile_name.is_none() {
            unset.push(name_key);
        }
    }
    let mut parts = Vec::new();
    match flavor {
        ShellFlavor::Posix => {
            if let Some(cwd) = cwd {
                parts.push(format!("cd {} &&", shell_quote(cwd, flavor)));
            }
            if !unset.is_empty() {
                let flags: Vec<String> = unset.iter().map(|key| format!("-u {key}")).collect();
                parts.push(format!("env {}", flags.join(" ")));
            }
            parts.extend(
                environment
                    .iter()
                    .map(|(key, value)| format!("{key}={}", shell_quote(value, flavor))),
            );
        }
        ShellFlavor::Powershell => {
            if let Some(cwd) = cwd {
                parts.push(format!(
                    "Set-Location -LiteralPath {}{};",
                    shell_quote_always(cwd, flavor),
                    if executable.is_some() {
                        " -ErrorAction Stop"
                    } else {
                        ""
                    }
                ));
            }
            parts.extend(unset.iter().map(|key| format!("$env:{key}=$null;")));
            parts.extend(
                environment.iter().map(|(key, value)| {
                    format!("$env:{key}={};", shell_quote_always(value, flavor))
                }),
            );
        }
        ShellFlavor::Cmd => {
            if let Some(cwd) = cwd {
                parts.push(format!("cd /d {} &&", shell_quote_always(cwd, flavor)));
            }
            parts.extend(unset.iter().map(|key| format!("set \"{key}=\" &&")));
            parts.extend(environment.iter().map(|(key, value)| {
                // `set` altera o ambiente deste cmd; isso e intencional e a
                // variavel permanece no shell depois que o agente encerra.
                format!("set \"{key}={}\" &&", cmd_inner(value))
            }));
        }
    }
    parts.push(command);
    Some(parts.join(" "))
}

/// Linha que abre um agente numa conta escolhida, sem retomar conversa
/// nenhuma. E a mesma montagem de [`resume_command`], com a mesma citacao por
/// sabor de shell, mas sem `--resume` e sem opcoes herdadas: um terminal ja
/// aberto nao muda de ambiente, entao a troca de conta nele acontece abrindo o
/// agente com as variaveis na propria linha.
pub fn launch_command(
    agent: &str,
    config_dir: Option<&str>,
    profile_name: Option<&str>,
    flavor: ShellFlavor,
) -> Option<String> {
    let (program, dir_key, name_key) = match agent {
        CLAUDE => ("claude", "CLAUDE_CONFIG_DIR", "CLAUDE_PROFILE"),
        CODEX => ("codex", "CODEX_HOME", "CODEX_PROFILE"),
        _ => return None,
    };
    let mut environment = Vec::new();
    if let Some(dir) = config_dir {
        if !valid_value(dir) || !Path::new(dir).is_absolute() {
            return None;
        }
        environment.push((dir_key, dir));
    }
    if let Some(name) = profile_name.filter(|name| valid_value(name)) {
        environment.push((name_key, name));
    }
    let mut parts = Vec::new();
    match flavor {
        ShellFlavor::Posix => parts.extend(
            environment
                .iter()
                .map(|(key, value)| format!("{key}={}", shell_quote(value, flavor))),
        ),
        ShellFlavor::Powershell => parts.extend(
            environment
                .iter()
                .map(|(key, value)| format!("$env:{key}={};", shell_quote_always(value, flavor))),
        ),
        ShellFlavor::Cmd => parts.extend(
            environment
                .iter()
                .map(|(key, value)| format!("set \"{key}={}\" &&", cmd_inner(value))),
        ),
    }
    parts.push(program.to_string());
    Some(parts.join(" "))
}

/// Limites da linha pedida de fora pelo comando `cialai sessao`, os mesmos
/// que o sidecar confere antes de entregar o pedido.
const COMMAND_WORDS_LIMIT: usize = 256;
const COMMAND_WORD_LIMIT: usize = 8 * 1024;
const COMMAND_LINE_LIMIT: usize = 64 * 1024;

/// Linha digitada para uma lista de palavras pedida de fora, pelo comando
/// `cialai sessao` (decisao 082). Cada palavra e citada no sabor do shell e
/// nenhuma e interpretada: no PowerShell um programa citado leva o operador
/// `&`. Programa vazio, caractere de controle, como uma quebra de linha que
/// rodaria uma segunda linha, ou tamanho fora dos limites recusam a lista.
pub fn command_line(argv: &[String], flavor: ShellFlavor) -> Option<String> {
    let (program, rest) = argv.split_first()?;
    if program.trim().is_empty()
        || argv.len() > COMMAND_WORDS_LIMIT
        || argv
            .iter()
            .any(|word| word.len() > COMMAND_WORD_LIMIT || word.chars().any(char::is_control))
    {
        return None;
    }
    let mut first = shell_quote(program, flavor);
    if flavor == ShellFlavor::Powershell && first.starts_with('\'') {
        first = format!("& {first}");
    }
    let mut parts = vec![first];
    parts.extend(rest.iter().map(|word| shell_quote(word, flavor)));
    let line = parts.join(" ");
    (line.len() <= COMMAND_LINE_LIMIT).then_some(line)
}

/// Cita um argumento para o sabor do shell. `=` no inicio viraria expansao
/// de comando no zsh; PowerShell dobra apostrofos em literais; cmd usa aspas
/// duplas e dobra as aspas internas, o mesmo contrato do frontend.
pub fn shell_quote(value: &str, flavor: ShellFlavor) -> String {
    let punctuation: &[u8] = match flavor {
        ShellFlavor::Cmd => b"_./\\~+@%:,=-",
        ShellFlavor::Posix | ShellFlavor::Powershell => b"_./~+@%:,=-",
    };
    let starts_special = value
        .as_bytes()
        .first()
        .is_some_and(|byte| matches!(byte, b'=' | b'~' | b'-'));
    let plain = !value.is_empty()
        && !starts_special
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || punctuation.contains(&byte));
    if plain {
        value.to_string()
    } else {
        shell_quote_always(value, flavor)
    }
}

pub(crate) fn shell_quote_always(value: &str, flavor: ShellFlavor) -> String {
    match flavor {
        ShellFlavor::Posix => format!("'{}'", value.replace('\'', "'\\''")),
        ShellFlavor::Powershell => format!("'{}'", value.replace('\'', "''")),
        ShellFlavor::Cmd => format!("\"{}\"", cmd_inner(value)),
    }
}

pub(crate) fn cmd_inner(value: &str) -> String {
    value.replace('"', "\"\"")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    const ID: &str = "ef374958-11c4-4e44-8fce-798df3af068e";

    #[test]
    fn requested_command_is_quoted_word_by_word_for_each_shell() {
        let argv = strings(&[
            "wr-claude",
            "--permission-mode",
            "plan",
            "--settings",
            r#"{"permissions": {"ask": ["Bash(x *)"]}}"#,
            "Card DEV-2236 do Pipeline. Comece pelo `ver`; não pare.",
            "",
        ]);
        assert_eq!(
            command_line(&argv, ShellFlavor::Posix).unwrap(),
            r#"wr-claude '--permission-mode' plan '--settings' '{"permissions": {"ask": ["Bash(x *)"]}}' 'Card DEV-2236 do Pipeline. Comece pelo `ver`; não pare.' ''"#
        );
        let quoted = strings(&["/opt/my tools/wr-claude", "it's"]);
        assert_eq!(
            command_line(&quoted, ShellFlavor::Posix).unwrap(),
            r#"'/opt/my tools/wr-claude' 'it'\''s'"#
        );
        assert_eq!(
            command_line(&quoted, ShellFlavor::Powershell).unwrap(),
            "& '/opt/my tools/wr-claude' 'it''s'"
        );
        assert_eq!(
            command_line(&strings(&["wr-claude", "a\"b"]), ShellFlavor::Cmd).unwrap(),
            r#"wr-claude "a""b""#
        );
    }

    #[test]
    fn requested_command_refuses_what_could_run_a_second_line() {
        for argv in [
            strings(&[]),
            strings(&[" ", "x"]),
            strings(&["echo", "a\nrm -rf ~"]),
            strings(&["echo", "a\rb"]),
            strings(&["echo", "\u{1b}[2J"]),
            vec!["x".repeat(COMMAND_WORD_LIMIT + 1)],
            vec!["echo".to_string(); COMMAND_WORDS_LIMIT + 1],
        ] {
            assert!(
                command_line(&argv, ShellFlavor::Posix).is_none(),
                "{argv:?}"
            );
        }
    }

    fn strings(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| value.to_string()).collect()
    }

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("oc-resume-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir.canonicalize().unwrap()
    }

    #[test]
    fn session_ids_are_strict_uuids() {
        assert!(is_session_id(ID));
        assert!(is_session_id("01A08CAD-1DFF-75C1-9219-394E47EEF8D1"));
        for bad in [
            "",
            "ef374958",
            "ef374958-11c4-4e44-8fce-798df3af068",
            "ef374958-11c4-4e44-8fce-798df3af068g",
            "ef374958_11c4-4e44-8fce-798df3af068e",
            "ef374958-11c4-4e44-8fce-798df3af068e; rm",
        ] {
            assert!(!is_session_id(bad), "{bad}");
        }
    }

    #[test]
    fn rollout_names_give_the_codex_conversation() {
        assert_eq!(
            rollout_session_id("/h/.codex/sessions/2026/09/10/rollout-2026-09-10T15-55-50-01a08cad-1dff-75c1-9219-394e47eef8d1.jsonl").as_deref(),
            Some("01a08cad-1dff-75c1-9219-394e47eef8d1")
        );
        assert!(rollout_session_id("/h/.codex/sessions/rollout-2026.jsonl").is_none());
        assert!(rollout_session_id("/h/.codex/history.jsonl").is_none());
        assert!(
            rollout_session_id("/h/rollout-x-01a08cad-1dff-75c1-9219-394e47eef8d1.json").is_none()
        );
    }

    #[test]
    fn claude_keeps_permissions_model_and_dirs_only() {
        let argv = strings(&[
            "/x/claude",
            "--dangerously-skip-permissions",
            "-r",
            "--model=opus",
            "--add-dir",
            "/a",
            "/b",
            "--print",
            "oi",
            "--dangerously-skip-permissions",
            "--output-format",
            "json",
        ]);
        assert_eq!(
            keep_flags(program_args(&argv), &CLAUDE_FLAGS),
            strings(&[
                "--dangerously-skip-permissions",
                "--model",
                "opus",
                "--add-dir",
                "/a",
                "--add-dir",
                "/b"
            ])
        );
        let wrapper = strings(&[
            "node",
            "/x/cli-wrapper.cjs",
            "--verbose",
            "continue o trabalho",
        ]);
        assert_eq!(
            keep_flags(program_args(&wrapper), &CLAUDE_FLAGS),
            strings(&["--verbose"])
        );
        let windows_wrapper = strings(&[
            "node.exe",
            r"C:\\tools\\claude.cmd",
            "--verbose",
            "continue o trabalho",
        ]);
        assert_eq!(
            keep_flags(program_args(&windows_wrapper), &CLAUDE_FLAGS),
            strings(&["--verbose"])
        );
        let windows_command = strings(&["claude.cmd", "--model", "opus"]);
        assert_eq!(
            keep_flags(program_args(&windows_command), &CLAUDE_FLAGS),
            strings(&["--model", "opus"])
        );
    }

    #[test]
    fn codex_normalises_yolo_and_short_options() {
        let argv = strings(&[
            "codex",
            "--yolo",
            "-m",
            "gpt-5",
            "resume",
            ID,
            "-c",
            "model_reasoning_effort=high",
            "--last",
        ]);
        assert_eq!(
            keep_flags(program_args(&argv), &CODEX_FLAGS),
            strings(&[
                "--dangerously-bypass-approvals-and-sandbox",
                "--model",
                "gpt-5",
                "--config",
                "model_reasoning_effort=high"
            ])
        );
    }

    /// Abrir o agente numa conta escolhida usa a mesma citacao da retomada,
    /// nos tres sabores de shell. Um nome de perfil com espaco ou com tentativa
    /// de injecao sai citado, nunca executado.
    #[test]
    fn launch_command_quotes_the_profile_in_every_shell_flavor() {
        let home = scratch("launch");
        let dir = home.join("codex conta");
        fs::create_dir_all(&dir).unwrap();
        let dir_text = dir.to_string_lossy().to_string();

        assert_eq!(
            launch_command(CODEX, Some(&dir_text), Some("work"), ShellFlavor::Posix).unwrap(),
            format!(
                "CODEX_HOME={} CODEX_PROFILE=work codex",
                shell_quote(&dir_text, ShellFlavor::Posix)
            )
        );
        assert_eq!(
            launch_command(
                CLAUDE,
                Some(&dir_text),
                Some("work"),
                ShellFlavor::Powershell
            )
            .unwrap(),
            format!(
                "$env:CLAUDE_CONFIG_DIR={}; $env:CLAUDE_PROFILE='work'; claude",
                shell_quote_always(&dir_text, ShellFlavor::Powershell)
            )
        );
        assert_eq!(
            launch_command(CLAUDE, Some(&dir_text), Some("work"), ShellFlavor::Cmd).unwrap(),
            format!(
                "set \"CLAUDE_CONFIG_DIR={}\" && set \"CLAUDE_PROFILE=work\" && claude",
                cmd_inner(&dir_text)
            )
        );

        // Perfil padrao abre o agente sem variavel nenhuma.
        assert_eq!(
            launch_command(CODEX, None, None, ShellFlavor::Posix).unwrap(),
            "codex"
        );

        // Tentativa de injecao sai citada.
        let nasty = launch_command(
            CODEX,
            Some(&dir_text),
            Some("work; rm -rf ~"),
            ShellFlavor::Posix,
        )
        .unwrap();
        assert!(nasty.contains("CODEX_PROFILE='work; rm -rf ~'"), "{nasty}");
        assert!(!nasty.contains("&& rm"), "{nasty}");

        // Agente desconhecido e caminho relativo nao montam linha nenhuma.
        assert!(launch_command("outro", None, None, ShellFlavor::Posix).is_none());
        assert!(launch_command(CODEX, Some("relativo"), None, ShellFlavor::Posix).is_none());

        let _ = fs::remove_dir_all(home);
    }

    #[test]
    fn resume_command_quotes_values_and_restores_the_profile() {
        let cwd = scratch("command");
        let cwd_text = cwd.to_string_lossy().to_string();
        let profile = cwd.join("claude profile");
        fs::create_dir_all(&profile).unwrap();
        let profile_text = profile.to_string_lossy().to_string();
        let session = AgentSession {
            agent: CLAUDE.into(),
            session_id: ID.into(),
            cwd: Some(cwd_text.clone()),
            config_dir: Some(profile_text.clone()),
            profile_name: Some("Work".into()),
            args: strings(&[
                "--dangerously-skip-permissions",
                "--model",
                "opus; rm -rf ~",
                "--print",
                "$(touch /tmp/x)",
            ]),
            search_path: None,
        };
        assert_eq!(
            resume_command(&session, "/", ShellFlavor::Posix).unwrap(),
            format!(
                "cd {} && CLAUDE_CONFIG_DIR={} CLAUDE_PROFILE=Work claude --resume {ID} --dangerously-skip-permissions --model 'opus; rm -rf ~'",
                shell_quote(&cwd_text, ShellFlavor::Posix),
                shell_quote(&profile_text, ShellFlavor::Posix),
            )
        );
        assert!(
            resume_command(&session, &cwd_text, ShellFlavor::Posix)
                .unwrap()
                .starts_with("CLAUDE_CONFIG_DIR=")
        );
        let _ = fs::remove_dir_all(cwd);
    }

    #[test]
    fn resume_command_uses_powershell_and_cmd_syntax() {
        let cwd = scratch("command-flavors");
        let cwd_text = cwd.to_string_lossy().to_string();
        let profile = cwd.join("perfil d'agua");
        fs::create_dir_all(&profile).unwrap();
        let profile_text = profile.to_string_lossy().to_string();
        let session = AgentSession {
            agent: CLAUDE.into(),
            session_id: ID.into(),
            cwd: Some(cwd_text.clone()),
            config_dir: Some(profile_text.clone()),
            profile_name: Some("Web Rota".into()),
            args: strings(&["--model", "opus max"]),
            search_path: None,
        };
        assert_eq!(
            resume_command(&session, "", ShellFlavor::Powershell).unwrap(),
            format!(
                "Set-Location -LiteralPath {}; $env:CLAUDE_CONFIG_DIR={}; $env:CLAUDE_PROFILE='Web Rota'; claude --resume {ID} --model 'opus max'",
                shell_quote_always(&cwd_text, ShellFlavor::Powershell),
                shell_quote_always(&profile_text, ShellFlavor::Powershell),
            )
        );
        assert_eq!(
            resume_command(&session, "", ShellFlavor::Cmd).unwrap(),
            format!(
                "cd /d {} && set \"CLAUDE_CONFIG_DIR={}\" && set \"CLAUDE_PROFILE=Web Rota\" && claude --resume {ID} --model \"opus max\"",
                shell_quote_always(&cwd_text, ShellFlavor::Cmd),
                cmd_inner(&profile_text),
            )
        );
        let _ = fs::remove_dir_all(cwd);
    }

    #[test]
    fn resume_command_rejects_tampered_records() {
        let base = AgentSession {
            agent: CODEX.into(),
            session_id: ID.into(),
            cwd: None,
            config_dir: None,
            profile_name: None,
            args: Vec::new(),
            search_path: None,
        };
        assert_eq!(
            resume_command(&base, "/", ShellFlavor::Posix),
            Some(format!("codex resume {ID}"))
        );
        assert!(
            resume_command(
                &AgentSession {
                    session_id: format!("{ID}; rm -rf ~"),
                    ..base.clone()
                },
                "/",
                ShellFlavor::Posix
            )
            .is_none()
        );
        assert!(
            resume_command(
                &AgentSession {
                    agent: "Aider".into(),
                    ..base.clone()
                },
                "/",
                ShellFlavor::Posix
            )
            .is_none()
        );
        assert!(
            resume_command(
                &AgentSession {
                    config_dir: Some("relativo".into()),
                    ..base.clone()
                },
                "/",
                ShellFlavor::Posix
            )
            .is_none()
        );
        let missing_dir = AgentSession {
            cwd: Some("/definitivamente/nao/existe".into()),
            ..base.clone()
        };
        assert_eq!(
            resume_command(&missing_dir, "/", ShellFlavor::Posix),
            Some(format!("codex resume {ID}"))
        );
        assert_eq!(shell_quote("it's", ShellFlavor::Posix), "'it'\\''s'");
        assert_eq!(shell_quote("=cmd", ShellFlavor::Posix), "'=cmd'");
        assert_eq!(shell_quote("", ShellFlavor::Posix), "''");
    }

    #[test]
    fn claude_session_file_maps_the_process_to_its_conversation() {
        let home = scratch("claude");
        let sessions = home.join(".claude/sessions");
        fs::create_dir_all(&sessions).unwrap();
        let pid = 424_242;
        let started = 1_789_067_171_690u64;
        let start_sec = started / 1000;
        let command = CommandLine {
            exe: "/x/claude".into(),
            argv: strings(&["/x/claude", "--dangerously-skip-permissions", "-r"]),
            env: HashMap::new(),
        };
        let write = |body: serde_json::Value| {
            fs::write(sessions.join(format!("{pid}.json")), body.to_string()).unwrap()
        };
        write(
            serde_json::json!({"pid": pid, "sessionId": ID, "cwd": "/projeto", "startedAt": started, "kind": "interactive"}),
        );
        assert_eq!(
            claude_session(&command, pid, start_sec, &home),
            Some(Detected {
                session: AgentSession {
                    agent: CLAUDE.into(),
                    session_id: ID.into(),
                    cwd: Some("/projeto".into()),
                    config_dir: None,
                    profile_name: None,
                    args: strings(&["--dangerously-skip-permissions"]),
                    search_path: None,
                },
                // O caminho do registro acompanha a conversa: e dele que o
                // estudio le o estado do turno a cada amostra de metricas.
                evidence: AgentEvidence::ClaudeRecord(PathBuf::from(crate::platform::to_portable(
                    sessions.join(format!("{pid}.json"))
                ),)),
            })
        );
        assert!(claude_session(&command, pid, start_sec + 3600, &home).is_none());
        write(serde_json::json!({"pid": pid + 1, "sessionId": ID, "startedAt": started}));
        assert!(claude_session(&command, pid, start_sec, &home).is_none());
        write(
            serde_json::json!({"pid": pid, "sessionId": ID, "startedAt": started, "kind": "print"}),
        );
        assert!(claude_session(&command, pid, start_sec, &home).is_none());
        let _ = fs::remove_dir_all(home);
    }

    // O Windows não lista os arquivos abertos do processo; a reserva por cwd tem teste próprio.
    #[cfg(unix)]
    #[test]
    fn codex_session_comes_from_the_rollout_the_process_keeps_open() {
        let home = scratch("codex");
        let codex_home = home.join(".codex-perfil");
        let day = codex_home.join("sessions/2026/09/10");
        fs::create_dir_all(&day).unwrap();
        let open_rollout =
            fs::File::create(day.join(format!("rollout-2026-09-10T15-55-50-{ID}.jsonl"))).unwrap();
        let mut env = HashMap::new();
        env.insert(
            "CODEX_HOME".to_string(),
            codex_home.to_string_lossy().to_string(),
        );
        env.insert("CODEX_PROFILE".to_string(), "Work".to_string());
        let command = CommandLine {
            exe: "/x/codex".into(),
            argv: strings(&["codex", "--yolo"]),
            env,
        };
        let found = codex_session(&command, std::process::id(), 0, &home)
            .expect("rollout aberto pelo proprio teste");
        assert_eq!(found.session.session_id, ID);
        assert_eq!(
            found.session.config_dir.as_deref(),
            Some(codex_home.to_string_lossy().as_ref())
        );
        assert_eq!(found.session.profile_name.as_deref(), Some("Work"));
        assert_eq!(
            found.session.args,
            strings(&["--dangerously-bypass-approvals-and-sandbox"])
        );
        // O caminho completo do rollout, e nao so o id, para o estudio ler o
        // turno dessa conversa e nao o da mais recente do perfil.
        assert_eq!(
            found.evidence,
            AgentEvidence::CodexRollout(
                day.join(format!("rollout-2026-09-10T15-55-50-{ID}.jsonl"))
            )
        );
        drop(open_rollout);
        let _ = fs::remove_dir_all(home);
    }

    #[test]
    fn codex_exact_uuid_lookup_checks_cwd_and_metadata() {
        let home = scratch("codex-fallback");
        let project = home.join("projeto");
        let other = home.join("outro");
        let day = home.join("sessions/2026/09/12");
        fs::create_dir_all(&project).unwrap();
        fs::create_dir_all(&other).unwrap();
        fs::create_dir_all(&day).unwrap();
        let rollout = day.join(format!("rollout-2026-09-12T10-00-00-{ID}.jsonl"));
        fs::write(
            &rollout,
            format!(
                "{}\n{{\"type\":\"response_item\"}}\n",
                serde_json::json!({
                    "type": "session_meta",
                    "payload": {"id": ID, "cwd": project.to_string_lossy()}
                })
            ),
        )
        .unwrap();
        assert_eq!(
            find_codex_rollout(
                &home.join("sessions"),
                project.to_string_lossy().as_ref(),
                ID
            ),
            Some((rollout.clone(), ID.to_string()))
        );
        assert!(
            find_codex_rollout(&home.join("sessions"), other.to_string_lossy().as_ref(), ID)
                .is_none()
        );
        assert!(
            find_codex_rollout(
                &home.join("sessions"),
                project.to_string_lossy().as_ref(),
                "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
            )
            .is_none()
        );
        let _ = fs::remove_dir_all(home);
    }

    #[test]
    fn codex_single_recent_rollout_is_not_proof_of_process_ownership() {
        let home = tempfile::tempdir().unwrap();
        let home = home.path().canonicalize().unwrap();
        let sessions = home.join("sessions");
        fs::create_dir_all(&sessions).unwrap();
        fs::write(
            sessions.join(format!("rollout-2026-10-16-{ID}.jsonl")),
            serde_json::json!({"type":"session_meta","payload":{"id":ID,"cwd":home}}).to_string(),
        )
        .unwrap();
        let source = procs::FakeProcs::default();
        let command = CommandLine {
            exe: "codex".into(),
            argv: strings(&["codex"]),
            env: [("CODEX_HOME".into(), home.to_string_lossy().into_owned())].into(),
        };
        for pid in [41, 42, 43] {
            source.set_cwd(pid, home.to_string_lossy());
            assert!(
                codex_session_from(&source, &command, pid, 0, &home).is_none(),
                "card {pid} cannot claim the only recent conversation merely by cwd"
            );
        }
    }

    #[test]
    fn three_cards_in_one_directory_keep_their_own_codex_and_claude_ids() {
        let root = tempfile::tempdir().unwrap();
        let home = root.path().canonicalize().unwrap();
        let ids = [
            ID,
            "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
            "11111111-2222-3333-4444-555555555555",
        ];
        let source = procs::FakeProcs::default();
        let store = super::super::journal::JournalStore::new(home.join("journal"));
        for agent in [CODEX, CLAUDE] {
            let config = home.join(if agent == CODEX { ".codex" } else { ".claude" });
            fs::create_dir_all(config.join("sessions")).unwrap();
            for (i, id) in ids.iter().enumerate() {
                let pid = 100 + i as u32;
                source.set_cwd(pid, home.to_string_lossy());
                let mut command = CommandLine {
                    exe: if agent == CODEX { "codex" } else { "claude" }.into(),
                    argv: strings(&[if agent == CODEX { "codex" } else { "claude" }]),
                    env: HashMap::new(),
                };
                if agent == CODEX {
                    let path = config.join(format!("sessions/rollout-2026-10-16-{id}.jsonl"));
                    fs::write(
                        &path,
                        serde_json::json!({"type":"session_meta","payload":{"id":id,"cwd":home}})
                            .to_string(),
                    )
                    .unwrap();
                    source.set_open_files(pid, vec![path.to_string_lossy().into_owned()]);
                    command.argv.extend(strings(&["resume", id]));
                } else {
                    fs::write(config.join(format!("sessions/{pid}.json")),
                        serde_json::json!({"pid":pid,"sessionId":id,"cwd":home,"kind":"interactive"}).to_string()).unwrap();
                }
                let found = if agent == CODEX {
                    // No open handles is the Windows path; an explicit UUID
                    // must still work even when the rollout predates the CLI.
                    source.set_open_files(pid, vec![]);
                    codex_session_from(&source, &command, pid, u64::MAX, &home)
                } else {
                    claude_session_from(&source, &command, pid, 0, &home)
                }
                .unwrap();
                assert_eq!(&found.session.session_id, id);
                store.write_meta(
                    &super::super::journal::SavedMeta::sample(
                        &format!(
                            "card_{}_{}",
                            if agent == CODEX { "codex" } else { "claude" },
                            i
                        ),
                        home.to_str().unwrap(),
                        80,
                        24,
                        Some(found.session),
                    ),
                    || true,
                );
            }
        }
        // Recreate the store, just as after closing and reopening the app.
        let reopened = super::super::journal::JournalStore::new(home.join("journal"));
        for agent in ["codex", "claude"] {
            for (i, id) in ids.iter().enumerate() {
                let plan = reopened
                    .saved(&format!("card_{agent}_{i}"), ShellFlavor::Posix)
                    .unwrap()
                    .resume
                    .unwrap();
                assert_eq!(&plan.session_id, id);
                assert!(plan.command.contains(id));
            }
        }
    }

    #[test]
    fn codex_ambiguous_rollouts_never_choose_another_conversation() {
        let home = scratch("codex-ambiguous");
        let day = home.join("sessions");
        fs::create_dir_all(&day).unwrap();
        let other = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
        let mut files = Vec::new();
        for id in [ID, other] {
            let file = day.join(format!("rollout-2026-10-15-{id}.jsonl"));
            fs::write(
                &file,
                serde_json::json!({"type":"session_meta","payload":{"id":id,"cwd":home}})
                    .to_string(),
            )
            .unwrap();
            files.push(file.to_string_lossy().into_owned());
        }
        let source = procs::FakeProcs::default();
        source.set_cwd(42, home.to_string_lossy());
        source.set_open_files(42, files);
        let mut command = CommandLine {
            exe: "codex".into(),
            argv: strings(&["codex"]),
            env: [("CODEX_HOME".into(), home.to_string_lossy().into_owned())].into(),
        };
        assert!(
            codex_session_from(&source, &command, 42, 0, &home).is_none(),
            "two open rollouts are ambiguous"
        );
        command.argv = strings(&["codex", "resume", ID]);
        assert_eq!(
            codex_session_from(&source, &command, 42, 0, &home)
                .unwrap()
                .session
                .session_id,
            ID,
            "an explicit resume UUID disambiguates the process's open rollouts"
        );
        // Windows does not enumerate another process's open handles. The
        // explicit UUID must still disambiguate two conversations in one cwd.
        source.set_open_files(42, Vec::new());
        assert_eq!(
            codex_session_from(&source, &command, 42, 0, &home)
                .map(|found| found.session.session_id),
            Some(ID.to_string()),
            "an explicit UUID must also disambiguate the file-search fallback"
        );
        assert_eq!(
            codex_session_from(&source, &command, 42, u64::MAX, &home)
                .map(|found| found.session.session_id),
            Some(ID.to_string()),
            "a resumed conversation may predate the current CLI process"
        );
        let _ = fs::remove_dir_all(home);
    }

    #[test]
    fn the_agent_closest_to_the_shell_wins() {
        let parents: HashMap<u32, u32> = [(10, 1), (11, 10), (12, 11), (20, 99)]
            .into_iter()
            .collect();
        assert_eq!(depth_below(1, 1, &parents), 0);
        assert_eq!(depth_below(11, 1, &parents), 2);
        assert_eq!(depth_below(12, 1, &parents), 3);
        assert_eq!(depth_below(20, 1, &parents), DETACHED_DEPTH);
    }

    #[test]
    fn detected_conversation_keeps_the_path_the_agent_ran_with() {
        let mut env = HashMap::new();
        env.insert(
            "PATH".to_string(),
            "/Users/x/.npm-global/bin:/usr/bin".to_string(),
        );
        let command = CommandLine {
            exe: "/x/claude".into(),
            argv: strings(&["/x/claude"]),
            env,
        };
        assert_eq!(
            search_path_of(&command).as_deref(),
            Some("/Users/x/.npm-global/bin:/usr/bin")
        );
        let mut broken = command.clone();
        broken.env.insert("PATH".into(), "/a\n/b".into());
        assert_eq!(search_path_of(&broken), None);
        broken.env.clear();
        assert_eq!(search_path_of(&broken), None);
    }

    #[test]
    fn codex_announces_its_conversation_when_it_exits() {
        let announced = format!(
            "\x1b[?1049l\x1b[0mTo continue this session, run \x1b[1;36mcodex resume {}\x1b[0m\r\n",
            ID.to_uppercase()
        );
        assert_eq!(
            announced_codex_id(announced.as_bytes()).as_deref(),
            Some(ID)
        );
        // Vale o ultimo anuncio, e so o do Codex.
        let other = "01a1df55-0398-7b72-92fe-aea2f20da639";
        let both = format!("codex resume {ID}\r\n$ \x1b]0;t\x07codex resume {other}\r\n");
        assert_eq!(announced_codex_id(both.as_bytes()).as_deref(), Some(other));
        for wrong in [
            format!("claude --resume {ID}"),
            format!("git resume {ID}"),
            format!("codex resume {}", &ID[..35]),
            format!("codex resume {ID}0"),
            "codex resume --last".to_string(),
        ] {
            assert_eq!(announced_codex_id(wrong.as_bytes()), None, "{wrong}");
        }
    }

    #[test]
    fn only_interactive_codex_holds_a_conversation_in_the_terminal() {
        let codex = |args: &[&str]| CommandLine {
            exe: "/x/codex".into(),
            argv: std::iter::once("/x/codex")
                .chain(args.iter().copied())
                .map(String::from)
                .collect(),
            env: HashMap::new(),
        };
        for interactive in [
            &[][..],
            &["resume", ID],
            &["fork", "--last"],
            &["--yolo", "-m", "gpt-5", "conserta o teste"],
            &["-c", "model=\"o3\""],
        ] {
            assert!(
                is_codex_conversation_tui(&codex(interactive)),
                "{interactive:?}"
            );
        }
        for one_shot in [
            &["exec", "oi"][..],
            &["-m", "gpt-5", "exec", "oi"],
            &["app-server"],
            &["login"],
            &["agents"],
        ] {
            assert!(!is_codex_conversation_tui(&codex(one_shot)), "{one_shot:?}");
        }
        let node = CommandLine {
            exe: "/usr/bin/node".into(),
            argv: strings(&[
                "node",
                "/x/node_modules/@openai/codex/bin/codex.js",
                "--yolo",
            ]),
            env: HashMap::new(),
        };
        assert!(is_codex_conversation_tui(&node));
        let claude = CommandLine {
            exe: "/x/claude".into(),
            argv: strings(&["/x/claude"]),
            env: HashMap::new(),
        };
        assert!(!is_codex_conversation_tui(&claude));
    }

    #[test]
    fn announced_codex_conversation_carries_profile_flags_and_path() {
        let home = scratch("announced");
        let profile = home.join("perfis/trabalho");
        fs::create_dir_all(&profile).unwrap();
        let mut env = HashMap::new();
        env.insert(
            "CODEX_HOME".to_string(),
            profile.to_string_lossy().into_owned(),
        );
        env.insert("CODEX_PROFILE".to_string(), "trabalho".to_string());
        env.insert("PATH".to_string(), "/opt/codex/bin:/usr/bin".to_string());
        let command = CommandLine {
            exe: "/opt/codex/bin/codex".into(),
            argv: strings(&[
                "/opt/codex/bin/codex",
                "resume",
                "outro-id",
                "--yolo",
                "-m",
                "gpt-5",
            ]),
            env,
        };
        let session =
            announced_codex_session(&command, Some("/projeto".into()), &ID.to_uppercase(), &home)
                .unwrap();
        assert_eq!(session.agent, CODEX);
        assert_eq!(session.session_id, ID);
        assert_eq!(session.cwd.as_deref(), Some("/projeto"));
        assert!(
            session
                .config_dir
                .as_deref()
                .is_some_and(|dir| dir.ends_with("perfis/trabalho"))
        );
        assert_eq!(session.profile_name.as_deref(), Some("trabalho"));
        assert_eq!(
            session.args,
            strings(&[
                "--dangerously-bypass-approvals-and-sandbox",
                "--model",
                "gpt-5"
            ])
        );
        assert_eq!(
            session.search_path.as_deref(),
            Some("/opt/codex/bin:/usr/bin")
        );
        assert!(announced_codex_session(&command, None, "nao-e-uuid", &home).is_none());
        let _ = fs::remove_dir_all(home);
    }

    #[test]
    fn resuming_with_the_cli_path_drops_the_variables_the_conversation_does_not_set() {
        let session = AgentSession {
            agent: CLAUDE.into(),
            session_id: ID.into(),
            cwd: None,
            config_dir: None,
            profile_name: None,
            args: vec![],
            search_path: None,
        };
        let posix =
            resume_command_for(&session, "/", ShellFlavor::Posix, Some("/x/claude")).unwrap();
        assert_eq!(
            posix,
            format!("env -u CLAUDE_CONFIG_DIR -u CLAUDE_PROFILE '/x/claude' --resume {ID}")
        );
        let ps = resume_command_for(
            &session,
            "C:/",
            ShellFlavor::Powershell,
            Some("C:/x/claude.exe"),
        )
        .unwrap();
        assert_eq!(
            ps,
            format!(
                "$env:CLAUDE_CONFIG_DIR=$null; $env:CLAUDE_PROFILE=$null; & 'C:/x/claude.exe' --resume {ID}"
            )
        );
        let cmd =
            resume_command_for(&session, "C:/", ShellFlavor::Cmd, Some("C:/x/claude.cmd")).unwrap();
        assert_eq!(
            cmd,
            format!(
                "set \"CLAUDE_CONFIG_DIR=\" && set \"CLAUDE_PROFILE=\" && \"C:/x/claude.cmd\" --resume {ID}"
            )
        );
        // Conta nomeada: as duas variaveis vao na linha, nada e removido.
        let profile = if cfg!(windows) {
            "C:/perfis/a"
        } else {
            "/perfis/a"
        };
        let named = AgentSession {
            config_dir: Some(profile.into()),
            profile_name: Some("a".into()),
            ..session.clone()
        };
        let line = resume_command_for(&named, "/", ShellFlavor::Posix, Some("/x/claude")).unwrap();
        assert!(!line.contains("env -u"));
        assert!(line.contains(&format!(
            "CLAUDE_CONFIG_DIR={profile} CLAUDE_PROFILE=a '/x/claude' --resume"
        )));
        // Sem o caminho do CLI, a linha mostrada continua a mesma de antes.
        assert_eq!(
            resume_command(&session, "/", ShellFlavor::Posix).unwrap(),
            format!("claude --resume {ID}")
        );
    }
}
