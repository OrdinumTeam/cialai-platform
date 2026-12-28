// SPDX-License-Identifier: Apache-2.0
//! Inspecao portavel da arvore de processos das sessoes.
//!
//! Os backends entregam os mesmos campos e deixam a politica de medicao no
//! [`TerminalManager`](crate::workspace::terminal::TerminalManager). A trait
//! existe nessa unica costura para que os calculos de CPU, memoria e agente
//! sejam testados sem depender da tabela de processos do host.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "windows")]
mod windows;

#[cfg(target_os = "linux")]
use linux as backend;
#[cfg(target_os = "macos")]
use macos as backend;
#[cfg(target_os = "windows")]
use windows as backend;

/// Limites compartilhados pelos tres backends.
pub(super) const MAX_TREE: usize = 512;
pub(super) const MAX_DEPTH: usize = 16;
pub(super) const MAX_ENV_ENTRIES: usize = 4096;
pub(super) const ENV_OF_INTEREST: &[&str] = &[
    "CLAUDE_CONFIG_DIR",
    "CLAUDE_PROFILE",
    "CODEX_HOME",
    "CODEX_PROFILE",
    // O PATH com que o agente nasceu: o shell do usuario ja o montou, e e
    // nele que a retomada acha o mesmo `claude` ou `codex`, mesmo quando o
    // app foi aberto pelo Dock com o PATH minimo do sistema.
    "PATH",
];

/// Chave da lista fechada que corresponde a `name`. No Windows o sistema
/// compara nomes de variavel sem distinguir maiusculas e costuma gravar
/// `Path`; a chave volta na grafia da lista para o resto do codigo.
pub(super) fn env_key_of_interest(name: &str, fold_case: bool) -> Option<&'static str> {
    ENV_OF_INTEREST.iter().copied().find(|key| {
        if fold_case {
            key.eq_ignore_ascii_case(name)
        } else {
            *key == name
        }
    })
}

/// Tempo de CPU acumulado em nanossegundos e memoria atribuida em bytes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Usage {
    pub cpu_nanos: u64,
    pub footprint: u64,
}

/// Estado portavel necessario para descrever o processo em primeiro plano.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ProcState {
    Running,
    Sleeping,
    Stopped,
    Zombie,
    #[default]
    Other,
}

/// Informacao basica comum aos backends de processo.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ProcInfo {
    pub pid: u32,
    pub ppid: u32,
    pub pgid: u32,
    pub state: ProcState,
    pub comm: String,
    pub name: String,
    pub start_sec: u64,
}

/// Linha de comando e apenas as variaveis que identificam perfis de agente.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct CommandLine {
    pub exe: String,
    pub argv: Vec<String>,
    pub env: HashMap<String, String>,
}

/// Fonte unica consumida pelas metricas. Implementacoes devem devolver
/// ausencia quando o sistema negar acesso, sem fabricar valores.
pub trait ProcSource: Send + Sync {
    fn refresh(&self) {}

    fn children(&self, pid: u32) -> Vec<u32>;
    fn usage(&self, pid: u32) -> Option<Usage>;
    fn info(&self, pid: u32) -> Option<ProcInfo>;
    fn name(&self, pid: u32) -> Option<String>;
    fn exe_path(&self, pid: u32) -> Option<String>;
    fn cwd(&self, pid: u32) -> Option<String>;
    fn open_files(&self, pid: u32) -> Vec<String>;
    fn command_line(&self, pid: u32) -> Option<CommandLine>;

    fn foreground_pid(&self, _shell_pid: u32) -> Option<u32> {
        None
    }

    /// O processo segura uma porta TCP a espera de conexao, o sinal de um
    /// servidor. Falso quando o sistema nega a leitura.
    fn listens(&self, _pid: u32) -> bool {
        false
    }

    fn descendants(&self, pid: u32) -> Vec<u32> {
        bounded_descendants(pid, |current| self.children(current))
    }
}

/// Backend real selecionado em compilacao.
#[derive(Debug, Default)]
pub struct SystemProcs {
    backend: backend::Backend,
}

impl ProcSource for SystemProcs {
    fn refresh(&self) {
        self.backend.refresh();
    }

    fn children(&self, pid: u32) -> Vec<u32> {
        self.backend.children(pid)
    }

    fn descendants(&self, pid: u32) -> Vec<u32> {
        self.backend.descendants(pid)
    }

    fn usage(&self, pid: u32) -> Option<Usage> {
        self.backend.usage(pid)
    }

    fn info(&self, pid: u32) -> Option<ProcInfo> {
        self.backend.info(pid)
    }

    fn name(&self, pid: u32) -> Option<String> {
        self.backend.name(pid)
    }

    fn exe_path(&self, pid: u32) -> Option<String> {
        self.backend.exe_path(pid)
    }

    fn cwd(&self, pid: u32) -> Option<String> {
        self.backend.cwd(pid)
    }

    fn open_files(&self, pid: u32) -> Vec<String> {
        self.backend.open_files(pid)
    }

    fn command_line(&self, pid: u32) -> Option<CommandLine> {
        self.backend.command_line(pid)
    }

    fn listens(&self, pid: u32) -> bool {
        self.backend.listens(pid)
    }

    fn foreground_pid(&self, shell_pid: u32) -> Option<u32> {
        self.backend.foreground_pid(shell_pid)
    }
}

pub fn system() -> &'static SystemProcs {
    static SYSTEM: std::sync::OnceLock<SystemProcs> = std::sync::OnceLock::new();
    SYSTEM.get_or_init(SystemProcs::default)
}

pub fn children(pid: u32) -> Vec<u32> {
    let source = system();
    source.refresh();
    source.children(pid)
}

pub fn descendants(pid: u32) -> Vec<u32> {
    let source = system();
    source.refresh();
    source.descendants(pid)
}

pub fn usage(pid: u32) -> Option<Usage> {
    let source = system();
    source.refresh();
    source.usage(pid)
}

pub fn info(pid: u32) -> Option<ProcInfo> {
    let source = system();
    source.refresh();
    source.info(pid)
}

pub fn name(pid: u32) -> Option<String> {
    let source = system();
    source.refresh();
    source.name(pid)
}

pub fn exe_path(pid: u32) -> Option<String> {
    let source = system();
    source.refresh();
    source.exe_path(pid)
}

pub fn cwd(pid: u32) -> Option<String> {
    let source = system();
    source.refresh();
    source.cwd(pid)
}

pub fn open_files(pid: u32) -> Vec<String> {
    let source = system();
    source.refresh();
    source.open_files(pid)
}

pub fn command_line(pid: u32) -> Option<CommandLine> {
    let source = system();
    source.refresh();
    source.command_line(pid)
}

pub(super) fn bounded_descendants(pid: u32, mut children: impl FnMut(u32) -> Vec<u32>) -> Vec<u32> {
    let mut result = Vec::new();
    let mut frontier = vec![(pid, 0usize)];
    while let Some((current, depth)) = frontier.pop() {
        if depth >= MAX_DEPTH {
            continue;
        }
        for child in children(current) {
            if result.len() >= MAX_TREE {
                return result;
            }
            if child == pid || result.contains(&child) {
                continue;
            }
            result.push(child);
            frontier.push((child, depth + 1));
        }
    }
    result
}

/// Slug do perfil a partir da pasta de configuracao.
pub fn profile_slug(dir: &Path) -> String {
    let name = dir
        .file_name()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_default();
    let slug: String = name
        .trim_start_matches('.')
        .to_ascii_lowercase()
        .chars()
        .filter(|value| value.is_ascii_alphanumeric() || matches!(value, '.' | '_' | '-'))
        .collect();
    if slug.is_empty() {
        "perfil".to_string()
    } else {
        slug
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AgentProfile {
    pub config_dir: String,
    pub slug: String,
    pub name: Option<String>,
    pub explicit: bool,
}

pub fn agent_profile(command: &CommandLine, agent: &str, home: &Path) -> Option<AgentProfile> {
    let (dir_key, name_key, default) = match agent {
        "Claude Code" => ("CLAUDE_CONFIG_DIR", "CLAUDE_PROFILE", ".claude"),
        "Codex" => ("CODEX_HOME", "CODEX_PROFILE", ".codex"),
        _ => return None,
    };
    let configured = command
        .env
        .get(dir_key)
        .map(|value| value.trim())
        .filter(|value| !value.is_empty())
        .map(PathBuf::from);
    let explicit = configured.is_some();
    let dir = configured.unwrap_or_else(|| home.join(default));
    let resolved = canonical_profile_dir(dir);
    Some(AgentProfile {
        // No Windows o canonicalize devolve \\?\C:\...; o caminho portátil serve ao shell e à interface.
        config_dir: crate::platform::to_portable(&resolved),
        slug: profile_slug(&resolved),
        name: command
            .env
            .get(name_key)
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty()),
        explicit,
    })
}

/// Quanto tempo vale um caminho de perfil ja resolvido. Cada amostra de
/// metricas pergunta o mesmo diretorio varias vezes por sessao, e o
/// `canonicalize` percorre o caminho inteiro no disco a cada vez. Um link
/// trocado ou um perfil criado aparece no maximo depois deste prazo.
const PROFILE_DIR_TTL: std::time::Duration = std::time::Duration::from_secs(30);

fn canonical_profile_dir(dir: PathBuf) -> PathBuf {
    use std::sync::{Mutex, OnceLock};
    use std::time::Instant;
    type Resolved = HashMap<PathBuf, (PathBuf, Instant)>;
    static CACHE: OnceLock<Mutex<Resolved>> = OnceLock::new();
    let cache = CACHE.get_or_init(Default::default);
    let now = Instant::now();
    if let Some((resolved, _)) = cache
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get(&dir)
        .filter(|(_, at)| now.duration_since(*at) < PROFILE_DIR_TTL)
    {
        return resolved.clone();
    }
    let resolved = dir.canonicalize().unwrap_or_else(|_| dir.clone());
    let mut cache = cache
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    cache.retain(|_, (_, at)| now.duration_since(*at) < PROFILE_DIR_TTL);
    cache.insert(dir, (resolved.clone(), now));
    resolved
}

const AGENTS: &[(&str, &[&str])] = &[
    ("Claude Code", &["claude", "claude-code"]),
    ("Codex", &["codex", "codex-cli"]),
    ("Gemini CLI", &["gemini", "gemini-cli"]),
    ("Aider", &["aider", "aider-chat"]),
    ("OpenCode", &["opencode", "opencode-ai"]),
    ("Cursor Agent", &["cursor-agent"]),
    ("Copilot CLI", &["copilot", "github-copilot-cli"]),
    ("Goose", &["goose"]),
    ("Amp", &["amp", "amp-cli"]),
    ("Crush", &["crush"]),
    ("Kiro", &["kiro", "kiro-cli"]),
    ("Droid", &["droid"]),
    ("Cline", &["cline"]),
    ("Qwen Code", &["qwen", "qwen-code"]),
    ("Ollama", &["ollama"]),
];

const RUNTIMES: &[&str] = &[
    "node", "bun", "deno", "python", "python3", "npx", "uv", "uvx", "tsx", "ts-node",
];

fn segment_key(segment: &str) -> String {
    let lower = segment.to_ascii_lowercase();
    lower
        .rsplit_once('.')
        .filter(|(_, ext)| {
            matches!(
                *ext,
                "js" | "mjs" | "cjs" | "py" | "ts" | "sh" | "exe" | "cmd" | "bat"
            )
        })
        .map(|(stem, _)| stem.to_string())
        .unwrap_or(lower)
}

fn agent_for_segment(segment: &str) -> Option<&'static str> {
    let key = segment_key(segment);
    AGENTS
        .iter()
        .find(|(_, names)| names.iter().any(|name| *name == key))
        .map(|(label, _)| *label)
}

/// Agente reconhecido pelo proprio executavel ou pelo `argv[0]`. Um
/// interpretador ou lancador, como `python3 wrai.py claude`, fica de fora:
/// ele cita o agente num argumento, mas o CLI de verdade e o filho que ele
/// abre, com o perfil no ambiente.
pub fn direct_agent_of(command: &CommandLine) -> Option<&'static str> {
    let first = command
        .argv
        .first()
        .map(|value| basename(value))
        .unwrap_or_default();
    agent_for_segment(&basename(&command.exe)).or_else(|| agent_for_segment(&first))
}

pub fn agent_of(command: &CommandLine) -> Option<&'static str> {
    if let Some(agent) = direct_agent_of(command) {
        return Some(agent);
    }
    let first = command
        .argv
        .first()
        .map(|value| basename(value))
        .unwrap_or_default();
    let runtime = RUNTIMES.contains(&segment_key(&first).as_str())
        || RUNTIMES.contains(&segment_key(&basename(&command.exe)).as_str());
    if !runtime {
        return None;
    }
    for argument in command.argv.iter().skip(1).take(4) {
        if argument.starts_with('-') && !argument.starts_with("--") {
            continue;
        }
        for segment in argument
            .split(['/', '\\'])
            .filter(|segment| !segment.is_empty())
        {
            if let Some(agent) = agent_for_segment(segment) {
                return Some(agent);
            }
        }
    }
    None
}

pub fn basename(path: &str) -> String {
    path.rsplit(['/', '\\'])
        .next()
        .filter(|value| !value.is_empty())
        .unwrap_or(path)
        .to_string()
}

/// Linha de comando por processo, lida uma vez. A chave e o pid, a hora de
/// inicio e o executavel: um `exec`, como o de um script que vira o agente,
/// mantem o pid e a hora e so muda o executavel, e a leitura de antes dele
/// ficaria valendo para sempre.
#[derive(Default)]
pub struct CommandCache {
    entries: HashMap<u32, (u64, Option<String>, Option<CommandLine>)>,
}

impl CommandCache {
    pub fn get(&mut self, pid: u32, start_sec: u64) -> Option<CommandLine> {
        self.get_from(system(), pid, start_sec)
    }

    pub fn get_from(
        &mut self,
        source: &dyn ProcSource,
        pid: u32,
        start_sec: u64,
    ) -> Option<CommandLine> {
        let exe = source.exe_path(pid);
        if let Some((known_start, known_exe, command)) = self.entries.get(&pid) {
            if *known_start == start_sec && *known_exe == exe {
                return command.clone();
            }
        }
        let command = source.command_line(pid);
        self.entries.insert(pid, (start_sec, exe, command.clone()));
        command
    }

    pub fn retain(&mut self, alive: &[u32]) {
        self.entries.retain(|pid, _| alive.contains(pid));
    }
}

#[cfg(test)]
#[derive(Default)]
pub struct FakeProcs {
    refreshes: std::sync::atomic::AtomicUsize,
    children: std::sync::Mutex<HashMap<u32, Vec<u32>>>,
    usages: std::sync::Mutex<HashMap<u32, std::collections::VecDeque<Usage>>>,
    infos: std::sync::Mutex<HashMap<u32, ProcInfo>>,
    names: std::sync::Mutex<HashMap<u32, String>>,
    executables: std::sync::Mutex<HashMap<u32, String>>,
    directories: std::sync::Mutex<HashMap<u32, String>>,
    files: std::sync::Mutex<HashMap<u32, Vec<String>>>,
    commands: std::sync::Mutex<HashMap<u32, CommandLine>>,
    listeners: std::sync::Mutex<Vec<u32>>,
}

#[cfg(test)]
impl FakeProcs {
    pub fn set_listeners(&self, pids: Vec<u32>) {
        *self.listeners.lock().unwrap() = pids;
    }

    pub fn refresh_count(&self) -> usize {
        self.refreshes.load(std::sync::atomic::Ordering::Relaxed)
    }
    pub fn set_children(&self, pid: u32, children: Vec<u32>) {
        self.children.lock().unwrap().insert(pid, children);
    }

    pub fn set_usages(&self, pid: u32, usages: impl IntoIterator<Item = Usage>) {
        self.usages
            .lock()
            .unwrap()
            .insert(pid, usages.into_iter().collect());
    }

    pub fn set_info(&self, info: ProcInfo) {
        self.infos.lock().unwrap().insert(info.pid, info);
    }

    pub fn set_name(&self, pid: u32, name: impl Into<String>) {
        self.names.lock().unwrap().insert(pid, name.into());
    }

    pub fn set_cwd(&self, pid: u32, cwd: impl Into<String>) {
        self.directories.lock().unwrap().insert(pid, cwd.into());
    }

    pub fn set_command(&self, pid: u32, command: CommandLine) {
        self.commands.lock().unwrap().insert(pid, command);
    }

    pub fn set_open_files(&self, pid: u32, files: Vec<String>) {
        self.files.lock().unwrap().insert(pid, files);
    }

    pub fn set_exe_path(&self, pid: u32, executable: impl Into<String>) {
        self.executables
            .lock()
            .unwrap()
            .insert(pid, executable.into());
    }
}

#[cfg(test)]
impl ProcSource for FakeProcs {
    fn refresh(&self) {
        self.refreshes
            .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    }
    fn children(&self, pid: u32) -> Vec<u32> {
        self.children
            .lock()
            .unwrap()
            .get(&pid)
            .cloned()
            .unwrap_or_default()
    }

    fn usage(&self, pid: u32) -> Option<Usage> {
        let mut usages = self.usages.lock().unwrap();
        let values = usages.get_mut(&pid)?;
        if values.len() > 1 {
            values.pop_front()
        } else {
            values.front().copied()
        }
    }

    fn info(&self, pid: u32) -> Option<ProcInfo> {
        self.infos.lock().unwrap().get(&pid).cloned()
    }

    fn name(&self, pid: u32) -> Option<String> {
        self.names.lock().unwrap().get(&pid).cloned()
    }

    fn exe_path(&self, pid: u32) -> Option<String> {
        self.executables.lock().unwrap().get(&pid).cloned()
    }

    fn cwd(&self, pid: u32) -> Option<String> {
        self.directories.lock().unwrap().get(&pid).cloned()
    }

    fn open_files(&self, pid: u32) -> Vec<String> {
        self.files
            .lock()
            .unwrap()
            .get(&pid)
            .cloned()
            .unwrap_or_default()
    }

    fn command_line(&self, pid: u32) -> Option<CommandLine> {
        self.commands.lock().unwrap().get(&pid).cloned()
    }

    fn listens(&self, pid: u32) -> bool {
        self.listeners.lock().unwrap().contains(&pid)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_process_with_an_open_port_listens() {
        let source = system();
        let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        source.refresh();
        assert!(source.listens(std::process::id()));
        // Um filho sem porta: a conexao aberta do pai nao conta para ele.
        let client = std::net::TcpStream::connect(port.local_addr().unwrap()).unwrap();
        let mut child = if cfg!(windows) {
            std::process::Command::new("ping")
                .args(["-n", "30", "127.0.0.1"])
                .stdout(std::process::Stdio::null())
                .spawn()
                .unwrap()
        } else {
            std::process::Command::new("sleep")
                .arg("30")
                .spawn()
                .unwrap()
        };
        source.refresh();
        let quiet = !source.listens(child.id());
        let _ = child.kill();
        let _ = child.wait();
        drop(client);
        assert!(quiet);
    }

    #[test]
    fn an_exec_in_the_same_pid_reads_the_command_line_again() {
        let line = |exe: &str, argv: &[&str]| CommandLine {
            exe: exe.into(),
            argv: argv.iter().map(|arg| arg.to_string()).collect(),
            env: HashMap::new(),
        };
        let source = FakeProcs::default();
        source.set_command(7, line("/bin/bash", &["bash", "codex"]));
        source.set_exe_path(7, "/bin/bash");
        let mut cache = CommandCache::default();
        assert_eq!(cache.get_from(&source, 7, 100).unwrap().argv[0], "bash");
        // O script fez exec no agente: mesmo pid e mesma hora, outro executavel.
        source.set_command(7, line("/bin/sleep", &["codex", "30"]));
        source.set_exe_path(7, "/bin/sleep");
        assert_eq!(cache.get_from(&source, 7, 100).unwrap().argv[0], "codex");
        // Sem exec, a leitura continua vindo do cache.
        source.set_command(7, line("/bin/sleep", &["outro"]));
        assert_eq!(cache.get_from(&source, 7, 100).unwrap().argv[0], "codex");
        // Um pid reaproveitado, com outra hora de inicio, le de novo.
        assert_eq!(cache.get_from(&source, 7, 200).unwrap().argv[0], "outro");
    }

    struct TestChild(std::process::Child);

    impl TestChild {
        fn sleeping() -> Self {
            let child = std::process::Command::new(std::env::current_exe().unwrap())
                .args([
                    "--exact",
                    "workspace::procs::tests::test_child_waits_until_parent_finishes",
                    "--nocapture",
                ])
                .env("CIALAI_TEST_CHILD", "wait")
                .env("CLAUDE_PROFILE", "Teste nativo")
                .env("SEGREDO_QUALQUER", "nao-deve-aparecer")
                .current_dir(std::env::temp_dir())
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .spawn()
                .unwrap();
            Self(child)
        }

        fn id(&self) -> u32 {
            self.0.id()
        }
    }

    impl Drop for TestChild {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }

    #[test]
    fn test_child_waits_until_parent_finishes() {
        if std::env::var("CIALAI_TEST_CHILD").as_deref() == Ok("wait") {
            std::thread::sleep(std::time::Duration::from_secs(30));
        }
    }

    #[test]
    fn system_source_reads_a_native_test_child() {
        let child = TestChild::sleeping();
        let source = SystemProcs::default();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        let command = loop {
            source.refresh();
            if let Some(command) = source.command_line(child.id()) {
                break command;
            }
            assert!(
                std::time::Instant::now() < deadline,
                "o processo filho não apareceu no backend"
            );
            std::thread::sleep(std::time::Duration::from_millis(50));
        };
        assert!(source.children(std::process::id()).contains(&child.id()));
        assert!(source.descendants(std::process::id()).contains(&child.id()));
        assert_eq!(source.info(child.id()).unwrap().ppid, std::process::id());
        assert!(source.usage(child.id()).is_some());
        assert!(source.cwd(child.id()).is_some());
        assert_eq!(
            command.env.get("CLAUDE_PROFILE").map(String::as_str),
            Some("Teste nativo")
        );
        assert!(!command.env.contains_key("SEGREDO_QUALQUER"));
    }

    #[test]
    fn fake_source_obeys_tree_limits_and_breaks_cycles() {
        let fake = FakeProcs::default();
        fake.set_children(1, vec![2]);
        fake.set_children(2, vec![1, 3]);
        assert_eq!(fake.descendants(1), vec![2, 3]);
    }

    #[test]
    fn agent_profile_defaults_to_home_dirs() {
        let plain = CommandLine {
            exe: "/opt/bin/claude".into(),
            argv: vec!["claude".into()],
            env: HashMap::new(),
        };
        let claude = agent_profile(&plain, "Claude Code", Path::new("/Users/x")).unwrap();
        assert_eq!(claude.slug, "claude");
        assert_eq!(claude.config_dir, "/Users/x/.claude");
        assert!(!claude.explicit);
        assert_eq!(
            agent_profile(&plain, "Gemini CLI", Path::new("/Users/x")),
            None
        );
    }

    #[test]
    fn profile_slug_rules() {
        assert_eq!(profile_slug(Path::new("/Users/x/.claude")), "claude");
        assert_eq!(
            profile_slug(Path::new("/Users/x/.codex-work")),
            "codex-work"
        );
        assert_eq!(profile_slug(Path::new("/")), "perfil");
    }

    #[test]
    fn detects_agents_on_posix_and_windows_command_lines() {
        let direct = CommandLine {
            exe: r"C:\\Users\\x\\AppData\\Roaming\\npm\\claude.cmd".into(),
            argv: vec!["claude.cmd".into(), "--resume".into()],
            ..Default::default()
        };
        assert_eq!(agent_of(&direct), Some("Claude Code"));
        let python = CommandLine {
            exe: "/usr/bin/python3".into(),
            argv: vec!["python3".into(), "-m".into(), "aider".into()],
            ..Default::default()
        };
        assert_eq!(agent_of(&python), Some("Aider"));
        assert_eq!(direct_agent_of(&python), None);
        let launcher = CommandLine {
            exe: "/usr/bin/python3.12".into(),
            argv: vec![
                "python3".into(),
                "/home/x/.local/lib/webrota-ai/wrai.py".into(),
                "claude".into(),
            ],
            ..Default::default()
        };
        assert_eq!(agent_of(&launcher), Some("Claude Code"));
        assert_eq!(direct_agent_of(&launcher), None);
        // O Claude Code nativo no Linux roda de `versions/<versao>`; o argv[0] e que diz.
        let native = CommandLine {
            exe: "/home/x/.local/share/claude/versions/2.1.9".into(),
            argv: vec!["/home/x/.local/bin/claude".into()],
            ..Default::default()
        };
        assert_eq!(direct_agent_of(&native), Some("Claude Code"));
    }
}
