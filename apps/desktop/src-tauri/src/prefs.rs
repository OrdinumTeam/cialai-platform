// SPDX-License-Identifier: Apache-2.0
//! Preferencias do Cialai, gravadas no diretorio de configuracao do app.

use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Preferences {
    pub appearance: String,
    pub terminal: TerminalPreferences,
    pub project_roots: Vec<String>,
    pub dev_browser: DevBrowserPreferences,
    pub window: WindowPreferences,
    pub network: NetworkPreferences,
    /// Versao do bloco de rede. Arquivo sem o campo e de antes de a aprovacao
    /// por codigo virar o padrao; `upgrade_network` liga a aprovacao uma vez.
    /// Fica fora do bloco `network`, que a interface monta do zero, e so o
    /// Rust o muda: `set_preferences` preserva o valor conhecido.
    #[serde(default = "legacy_network_revision")]
    pub network_revision: u32,
    /// Som dos terminais quando terminam fora da vista, pela decisao 084.
    pub alerts: AlertsPreferences,
    /// Barra de IA: visibilidade, perfis, limiares e avisos. Gravado pelos
    /// comandos `notch_*`; `set_preferences` preserva o bloco.
    pub notch: crate::notch::prefs::NotchPreferences,
    /// Perfil ativo de cada agente. Gravado pelos comandos `agent_profile_*`;
    /// `set_preferences` preserva o bloco, como faz com o da Barra de IA.
    pub agents: AgentPreferences,
}

/// Conta que os terminais novos vao usar, por agente. Valor vazio significa
/// nao interferir: o shell nasce sem as variaveis e o agente escolhe sozinho,
/// como sempre fez.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AgentPreferences {
    pub active_profile: ActiveProfiles,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ActiveProfiles {
    /// Id do perfil do Claude Code, como `claude` ou `claude-webrota`.
    pub claude: String,
    /// Id do perfil do Codex, como `codex` ou `codex-amorim`.
    pub codex: String,
}

impl ActiveProfiles {
    /// Perfil ativo do agente, ou `None` quando nao ha escolha.
    pub fn get(&self, agent: &str) -> Option<&str> {
        let value = match agent {
            "claude" => self.claude.as_str(),
            "codex" => self.codex.as_str(),
            _ => return None,
        };
        (!value.is_empty()).then_some(value)
    }

    pub fn set(&mut self, agent: &str, id: &str) -> bool {
        match agent {
            "claude" => self.claude = id.to_string(),
            "codex" => self.codex = id.to_string(),
            _ => return false,
        }
        true
    }
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            appearance: "system".into(),
            terminal: TerminalPreferences::default(),
            project_roots: vec!["~/Projects".into()],
            dev_browser: DevBrowserPreferences::default(),
            window: WindowPreferences::default(),
            network: NetworkPreferences::default(),
            network_revision: NETWORK_REVISION,
            alerts: AlertsPreferences::default(),
            notch: crate::notch::prefs::NotchPreferences::default(),
            agents: AgentPreferences::default(),
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TerminalPreferences {
    pub shell: Option<String>,
    pub args: Vec<String>,
    pub lang: Option<String>,
    pub path_prefix: Vec<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DevBrowserPreferences {
    pub chromium_path: Option<String>,
}

/// Fundo automatico: Mica quando o Windows permite.
pub const BACKDROP_AUTO: &str = "auto";
/// Fundo solido pintado pela pagina, sem material do sistema.
pub const BACKDROP_SOLID: &str = "solid";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct WindowPreferences {
    pub backdrop: String,
}

impl Default for WindowPreferences {
    fn default() -> Self {
        Self {
            backdrop: BACKDROP_AUTO.into(),
        }
    }
}

impl WindowPreferences {
    /// Fundo valido da janela; valores desconhecidos voltam ao automatico.
    pub fn backdrop(&self) -> &str {
        if self.backdrop == BACKDROP_SOLID {
            BACKDROP_SOLID
        } else {
            BACKDROP_AUTO
        }
    }
}

/// Limite do nome do computador aceito por `net.start`, em caracteres.
pub const DESKTOP_NAME_MAX_CHARS: usize = 48;
/// Nome usado quando o sistema nao informa o nome do computador.
const FALLBACK_DESKTOP_NAME: &str = "Cialai";

/// Rede do computador. A conexao sobe sozinha ao abrir o Cialai; so ficam o
/// nome mostrado no celular, a aprovacao por codigo e a vigilia. Os campos do
/// Headscale de versoes anteriores sao ignorados na leitura e somem ao salvar.
/// A aprovacao por codigo vale so para o pareamento do celular: o do Broto tem
/// fluxo proprio e nao a consulta.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", from = "StoredNetworkPreferences")]
pub struct NetworkPreferences {
    pub desktop_name: String,
    pub require_approval: bool,
    pub keep_awake_while_paired: bool,
    /// Vigília com agente trabalhando num terminal local, decisão 085.
    pub keep_awake_while_agent_works: bool,
}

impl Default for NetworkPreferences {
    fn default() -> Self {
        StoredNetworkPreferences::default().into()
    }
}

/// Versao atual do bloco de rede: aprovacao por codigo ligada por padrao, pela
/// decisao 083, porque o QR em link facilita o payload cair fora do app.
pub const NETWORK_REVISION: u32 = 1;

fn legacy_network_revision() -> u32 {
    0
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct StoredNetworkPreferences {
    desktop_name: Option<String>,
    require_approval: bool,
    keep_awake_while_paired: bool,
    keep_awake_while_agent_works: bool,
}

impl Default for StoredNetworkPreferences {
    fn default() -> Self {
        Self {
            desktop_name: None,
            require_approval: true,
            keep_awake_while_paired: false,
            // Ligada: so vale com um agente de fato trabalhando, e a tela e a
            // tampa seguem com a politica do sistema. Decisao 085.
            keep_awake_while_agent_works: true,
        }
    }
}

impl From<StoredNetworkPreferences> for NetworkPreferences {
    fn from(stored: StoredNetworkPreferences) -> Self {
        Self {
            desktop_name: clean_desktop_name(stored.desktop_name.as_deref())
                .unwrap_or_else(computer_name),
            require_approval: stored.require_approval,
            keep_awake_while_paired: stored.keep_awake_while_paired,
            keep_awake_while_agent_works: stored.keep_awake_while_agent_works,
        }
    }
}

/// Maior volume do aviso sonoro.
pub const ALERT_VOLUME_MAX: u8 = 100;
const DEFAULT_ALERT_VOLUME: u8 = 70;

/// Aviso sonoro dos terminais. A pagina decide quando tocar e gera o som; o
/// Rust so guarda a escolha. `sound` e o interruptor geral e os sete seguintes
/// ligam cada tipo. Os tres da 0.8.0 nascem ligados e os quatro da 0.8.1,
/// pela ABA-14, nascem desligados. Volume 70.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", from = "StoredAlertsPreferences")]
pub struct AlertsPreferences {
    pub sound: bool,
    /// Terminal pede aprovacao.
    pub approval: bool,
    /// Resposta entregue ou trabalho comum terminado.
    pub delivered: bool,
    /// Erro ou saida com codigo diferente de zero.
    pub error: bool,
    /// Agente que sai da espera ou da entrega e volta a trabalhar.
    pub working: bool,
    /// Sino do terminal.
    pub bell: bool,
    /// Aviso que o programa manda pelo OSC.
    pub notify: bool,
    /// Terminal em uso que cai e nao volta em 5 s.
    pub disconnected: bool,
    /// De 0 a [`ALERT_VOLUME_MAX`], por cima do volume do sistema.
    pub volume: u8,
    /// Som proprio por acontecimento, ABA-15. Chave presente toca o arquivo
    /// guardado; ausente toca o som do Cialai. So muda pelos comandos
    /// `alert_sound_*`.
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub files: std::collections::BTreeMap<String, crate::alert_sounds::AlertSoundFile>,
}

impl Default for AlertsPreferences {
    fn default() -> Self {
        StoredAlertsPreferences::default().into()
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct StoredAlertsPreferences {
    sound: bool,
    approval: bool,
    delivered: bool,
    error: bool,
    working: bool,
    bell: bool,
    notify: bool,
    disconnected: bool,
    volume: f64,
    files: Option<serde_json::Value>,
}

impl Default for StoredAlertsPreferences {
    fn default() -> Self {
        Self {
            sound: true,
            approval: true,
            delivered: true,
            error: true,
            working: false,
            bell: false,
            notify: false,
            disconnected: false,
            volume: f64::from(DEFAULT_ALERT_VOLUME),
            files: None,
        }
    }
}

impl From<StoredAlertsPreferences> for AlertsPreferences {
    fn from(stored: StoredAlertsPreferences) -> Self {
        Self {
            sound: stored.sound,
            approval: stored.approval,
            delivered: stored.delivered,
            error: stored.error,
            working: stored.working,
            bell: stored.bell,
            notify: stored.notify,
            disconnected: stored.disconnected,
            volume: clean_alert_volume(stored.volume),
            files: crate::alert_sounds::clean_files(stored.files.as_ref()),
        }
    }
}

/// Volume inteiro de 0 a 100. Fora da faixa vai para a ponta mais proxima,
/// como o nome do computador e os limiares da Barra de IA sao corrigidos em
/// vez de recusados.
pub fn clean_alert_volume(value: f64) -> u8 {
    if !value.is_finite() {
        return DEFAULT_ALERT_VOLUME;
    }
    value.round().clamp(0.0, f64::from(ALERT_VOLUME_MAX)) as u8
}

/// Nome sem espacos nas pontas, sem caracteres de controle e com no maximo
/// 48 caracteres; vazio vira `None`.
pub fn clean_desktop_name(value: Option<&str>) -> Option<String> {
    let cleaned: String = value?
        .chars()
        .map(|character| {
            if character.is_control() {
                ' '
            } else {
                character
            }
        })
        .collect();
    let trimmed: String = cleaned
        .trim()
        .chars()
        .take(DESKTOP_NAME_MAX_CHARS)
        .collect();
    let trimmed = trimmed.trim_end();
    (!trimmed.is_empty()).then(|| trimmed.to_string())
}

/// Nome deste computador, lido uma vez do sistema.
pub fn computer_name() -> String {
    static NAME: OnceLock<String> = OnceLock::new();
    NAME.get_or_init(|| {
        clean_desktop_name(detect_computer_name().as_deref())
            .unwrap_or_else(|| FALLBACK_DESKTOP_NAME.into())
    })
    .clone()
}

// No macOS o nome do computador de Compartilhamento e o que a pessoa
// reconhece; o nome de host fica de reserva.
#[cfg(target_os = "macos")]
fn detect_computer_name() -> Option<String> {
    // sem CREATE_NO_WINDOW: so no macOS, onde um filho nao abre console.
    let output = std::process::Command::new("/usr/sbin/scutil")
        .args(["--get", "ComputerName"])
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .output()
        .ok();
    output
        .filter(|output| output.status.success())
        .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_string())
        .filter(|name| !name.is_empty())
        .or_else(host_name)
}

#[cfg(target_os = "windows")]
fn detect_computer_name() -> Option<String> {
    std::env::var("COMPUTERNAME").ok()
}

#[cfg(all(unix, not(target_os = "macos")))]
fn detect_computer_name() -> Option<String> {
    host_name()
}

#[cfg(unix)]
fn host_name() -> Option<String> {
    let mut buffer = [0u8; 256];
    // SAFETY: o buffer tem o tamanho informado e o resultado termina em NUL
    // ou ocupa o buffer inteiro, tratado abaixo.
    let status = unsafe { libc::gethostname(buffer.as_mut_ptr().cast(), buffer.len()) };
    if status != 0 {
        return None;
    }
    let end = buffer
        .iter()
        .position(|byte| *byte == 0)
        .unwrap_or(buffer.len());
    let name = String::from_utf8_lossy(&buffer[..end]).into_owned();
    let name = name.strip_suffix(".local").unwrap_or(&name).to_string();
    (!name.is_empty()).then_some(name)
}

fn prefs_path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join("preferences.json"))
}

impl Preferences {
    pub fn load(app: &AppHandle) -> Self {
        let Some(path) = prefs_path(app) else {
            return Self::default();
        };
        match fs::read_to_string(path) {
            Ok(raw) => Self::parse(&raw),
            Err(_) => Self::default(),
        }
    }

    /// Le o arquivo gravado; conteudo invalido volta ao padrao. Faixas da
    /// Barra de IA e o bloco de rede gravados antes do padrao atual sobem de
    /// versao aqui.
    pub fn parse(raw: &str) -> Self {
        let mut prefs: Self = serde_json::from_str(raw).unwrap_or_default();
        prefs.notch.upgrade_limits();
        prefs.upgrade_network();
        prefs
    }

    /// Arquivo de antes da aprovacao por codigo virar o padrao: o falso
    /// gravado ali era o padrao, nao uma escolha, entao a aprovacao liga uma
    /// vez. A versao fica marcada, e quem desligar depois continua desligado.
    pub fn upgrade_network(&mut self) {
        if self.network_revision >= NETWORK_REVISION {
            return;
        }
        self.network.require_approval = true;
        self.network_revision = NETWORK_REVISION;
    }

    pub fn save(&self, app: &AppHandle) -> Result<(), String> {
        let path = prefs_path(app).ok_or_else(|| "sem diretorio de configuracao".to_string())?;
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir).map_err(|error| error.to_string())?;
        }
        let raw = serde_json::to_string_pretty(self).map_err(|error| error.to_string())?;
        fs::write(path, raw).map_err(|error| error.to_string())
    }
}

#[derive(Clone)]
pub struct PrefsState(Arc<Mutex<Preferences>>);

impl PrefsState {
    pub fn new(preferences: Preferences) -> Self {
        Self(Arc::new(Mutex::new(preferences)))
    }

    pub fn get(&self) -> Preferences {
        self.0.lock().map(|guard| guard.clone()).unwrap_or_default()
    }

    pub fn set(&self, preferences: Preferences) {
        if let Ok(mut guard) = self.0.lock() {
            *guard = preferences;
        }
    }

    /// Le, muda e grava com a trava segura do comeco ao fim, para dois
    /// comandos que gravam ao mesmo tempo nao apagarem um ao outro. Nada
    /// dentro de `change` pode chamar `get` ou `set`: a trava nao e
    /// reentrante.
    pub fn update<R>(
        &self,
        change: impl FnOnce(&mut Preferences) -> Result<R, String>,
    ) -> Result<R, String> {
        let mut guard = self
            .0
            .lock()
            .map_err(|_| "preferencias indisponiveis".to_string())?;
        let mut next = guard.clone();
        let result = change(&mut next)?;
        *guard = next;
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    /// Dois comandos gravando ao mesmo tempo: cada `update` parte do que o
    /// outro deixou, e um erro no meio nao muda nada, ABA-15.
    #[test]
    fn update_keeps_concurrent_changes_and_rolls_back_on_error() {
        let state = PrefsState::new(Preferences::default());
        let threads: Vec<_> = crate::alert_sounds::ALERT_KEYS
            .iter()
            .map(|key| {
                let state = state.clone();
                let key = key.to_string();
                std::thread::spawn(move || {
                    state
                        .update(|next| {
                            next.alerts.files.insert(
                                key,
                                crate::alert_sounds::AlertSoundFile {
                                    name: "som.wav".into(),
                                    duration_ms: 500,
                                },
                            );
                            Ok(())
                        })
                        .unwrap();
                })
            })
            .collect();
        for thread in threads {
            thread.join().unwrap();
        }
        assert_eq!(
            state.get().alerts.files.len(),
            7,
            "nenhuma escolha se perdeu"
        );
        let failed: Result<(), String> = state.update(|next| {
            next.alerts.files.clear();
            Err("disco cheio".into())
        });
        assert!(failed.is_err());
        assert_eq!(
            state.get().alerts.files.len(),
            7,
            "o erro nao muda o estado"
        );
    }

    /// O bloco de contas nasce vazio, que e nao interferir, e sobrevive a um
    /// arquivo antigo que nao o tinha.
    #[test]
    fn the_active_profile_block_defaults_to_no_choice_and_survives_an_old_file() {
        let prefs = Preferences::default();
        assert_eq!(prefs.agents, AgentPreferences::default());
        assert_eq!(prefs.agents.active_profile.get("claude"), None);
        assert_eq!(prefs.agents.active_profile.get("codex"), None);

        let old: Preferences = serde_json::from_value(json!({"appearance": "dark"})).unwrap();
        assert_eq!(old.agents, AgentPreferences::default());

        let mut active = ActiveProfiles::default();
        assert!(active.set("codex", "codex-work"));
        assert_eq!(active.get("codex"), Some("codex-work"));
        assert_eq!(active.get("claude"), None);
        assert!(
            !active.set("outro", "x"),
            "agente desconhecido nao grava nada"
        );
        // Voltar ao vazio e voltar a nao interferir.
        assert!(active.set("codex", ""));
        assert_eq!(active.get("codex"), None);

        let round: Preferences =
            serde_json::from_value(serde_json::to_value(Preferences::default()).unwrap()).unwrap();
        assert_eq!(round.agents, AgentPreferences::default());
        let wire = serde_json::to_value(Preferences::default()).unwrap();
        assert!(
            wire["agents"]["activeProfile"].is_object(),
            "camelCase no fio"
        );
    }

    #[test]
    fn defaults_match_the_documented_schema() {
        let prefs = Preferences::default();
        assert_eq!(prefs.appearance, "system");
        assert_eq!(prefs.project_roots, ["~/Projects"]);
        assert_eq!(prefs.window.backdrop, "auto");
        assert_eq!(prefs.terminal, TerminalPreferences::default());
        assert_eq!(prefs.network, NetworkPreferences::default());
        assert_eq!(
            prefs.notch,
            crate::notch::prefs::NotchPreferences::default()
        );
    }

    #[test]
    fn serialization_uses_camel_case_and_excludes_removed_products() {
        let value = serde_json::to_value(Preferences::default()).unwrap();
        assert_eq!(value["projectRoots"], json!(["~/Projects"]));
        assert_eq!(value["devBrowser"]["chromiumPath"], Value::Null);
        assert_eq!(value["network"]["requireApproval"], true);
        assert_eq!(value["networkRevision"], NETWORK_REVISION);
        assert!(
            value["network"].get("networkRevision").is_none(),
            "a versao fica fora do bloco que a interface monta"
        );
        assert_eq!(value["notch"]["visibility"], "open");
        assert_eq!(value["notch"]["hideDefaultWhenDuplicate"], true);
        assert_eq!(value["notch"]["alerts"]["threshold"], false);
        for removed in ["repoDir", "stopStackOnQuit", "meetings"] {
            assert!(
                value.get(removed).is_none(),
                "campo removido persistido: {removed}"
            );
        }
    }

    #[test]
    fn an_old_file_with_the_former_default_limits_moves_to_the_current_ones() {
        let prefs = Preferences::parse(r#"{"notch":{"watchLimit":0.5,"criticalLimit":0.7}}"#);
        assert_eq!(
            (prefs.notch.watch_limit, prefs.notch.critical_limit),
            (0.6, 0.8)
        );
        let kept = Preferences::parse(r#"{"notch":{"watchLimit":0.3,"criticalLimit":0.9}}"#);
        assert_eq!(
            (kept.notch.watch_limit, kept.notch.critical_limit),
            (0.3, 0.9)
        );
    }

    /// Aprovacao por codigo virou o padrao. Quem tinha o falso antigo, que era
    /// so o padrao, passa a ter a aprovacao uma vez; quem desligar depois da
    /// troca fica desligado.
    #[test]
    fn approval_turns_on_once_for_files_from_before_it_was_the_default() {
        let fresh = Preferences::default();
        assert!(
            fresh.network.require_approval,
            "instalacao nova nasce com aprovacao"
        );
        assert_eq!(fresh.network_revision, NETWORK_REVISION);
        assert!(Preferences::parse("{").network.require_approval);

        // Arquivo antigo com falso: liga uma vez e marca a versao.
        let old = Preferences::parse(
            r#"{"appearance":"dark","network":{"desktopName":"Mac","requireApproval":false,"keepAwakeWhilePaired":true}}"#,
        );
        assert!(old.network.require_approval);
        assert_eq!(old.network_revision, NETWORK_REVISION);
        assert_eq!(old.network.desktop_name, "Mac");
        assert!(old.network.keep_awake_while_paired, "o resto do bloco fica");
        assert_eq!(old.appearance, "dark");

        // Arquivo ja migrado com falso: a pessoa desligou, e fica desligado.
        let chosen = Preferences::parse(
            r#"{"networkRevision":1,"network":{"desktopName":"Mac","requireApproval":false,"keepAwakeWhilePaired":false}}"#,
        );
        assert!(!chosen.network.require_approval);
        assert_eq!(chosen.network_revision, NETWORK_REVISION);
        // E continua desligado depois de gravar e abrir de novo.
        let reopened = Preferences::parse(&serde_json::to_string(&chosen).unwrap());
        assert!(!reopened.network.require_approval);

        // Arquivo com verdadeiro, antigo ou ja migrado: continua verdadeiro.
        for raw in [
            r#"{"network":{"requireApproval":true}}"#,
            r#"{"networkRevision":1,"network":{"requireApproval":true}}"#,
        ] {
            let kept = Preferences::parse(raw);
            assert!(kept.network.require_approval, "{raw}");
            assert_eq!(kept.network_revision, NETWORK_REVISION, "{raw}");
        }

        // Arquivo sem bloco de rede tambem e antigo e sai com a aprovacao.
        let without_block = Preferences::parse(r#"{"appearance":"light"}"#);
        assert!(without_block.network.require_approval);
        assert_eq!(without_block.network_revision, NETWORK_REVISION);
    }

    /// A interface monta o bloco de rede do zero e nao conhece a versao. O
    /// rascunho dela chega sem o campo, e por isso `set_preferences` leva a
    /// versao do estado atual: sem isso, desligar a aprovacao gravaria um
    /// arquivo que a proxima abertura religaria.
    #[test]
    fn turning_approval_off_survives_the_interface_round_trip() {
        let previous = Preferences::parse(r#"{"network":{"requireApproval":false}}"#);
        assert!(previous.network.require_approval);
        let mut draft: Preferences = serde_json::from_value(json!({
            "appearance": "system",
            "network": {"desktopName": "Mac", "requireApproval": false, "keepAwakeWhilePaired": false}
        }))
        .unwrap();
        assert_eq!(
            draft.network_revision, 0,
            "o rascunho da interface nao traz a versao"
        );
        assert!(
            Preferences::parse(&serde_json::to_string(&draft).unwrap())
                .network
                .require_approval,
            "gravado sem a versao, a proxima abertura religaria"
        );
        // O que `set_preferences` faz antes de gravar.
        draft.network_revision = previous.network_revision;
        let saved = Preferences::parse(&serde_json::to_string(&draft).unwrap());
        assert!(!saved.network.require_approval);
    }

    #[test]
    fn sound_alerts_default_on_at_seventy_and_match_the_contract() {
        let alerts = Preferences::default().alerts;
        assert_eq!(
            alerts,
            AlertsPreferences {
                sound: true,
                approval: true,
                delivered: true,
                error: true,
                working: false,
                bell: false,
                notify: false,
                disconnected: false,
                volume: 70,
                files: Default::default(),
            }
        );
        assert_eq!(
            serde_json::to_value(Preferences::default()).unwrap()["alerts"],
            json!({"sound": true, "approval": true, "delivered": true, "error": true, "working": false, "bell": false, "notify": false, "disconnected": false, "volume": 70})
        );
        // Arquivo da 0.8.0, sem os quatro novos: ficam desligados, ABA-14.
        let old: Preferences = serde_json::from_value(
            json!({"alerts": {"sound": true, "approval": true, "delivered": true, "error": true, "volume": 40}}),
        )
        .unwrap();
        assert!(
            !old.alerts.working
                && !old.alerts.bell
                && !old.alerts.notify
                && !old.alerts.disconnected
        );
        assert_eq!(old.alerts.volume, 40);
        let on: Preferences =
            serde_json::from_value(json!({"alerts": {"working": true, "disconnected": true}}))
                .unwrap();
        assert!(on.alerts.working && on.alerts.disconnected && !on.alerts.bell);
        // Arquivo antigo, sem o bloco, abre com o padrao.
        assert_eq!(
            Preferences::parse(r#"{"appearance":"dark"}"#).alerts,
            AlertsPreferences::default()
        );
        // Campo ausente recebe o padrao dele; os presentes ficam.
        let partial: Preferences =
            serde_json::from_value(json!({"alerts": {"sound": false, "error": false}})).unwrap();
        assert!(!partial.alerts.sound);
        assert!(!partial.alerts.error);
        assert!(partial.alerts.approval && partial.alerts.delivered);
        assert_eq!(partial.alerts.volume, 70);
        // Ida e volta sem perda.
        let round = Preferences::parse(&serde_json::to_string(&partial).unwrap());
        assert_eq!(round.alerts, partial.alerts);
    }

    #[test]
    fn sound_volume_out_of_range_is_corrected_and_wrong_types_are_refused() {
        for (volume, expected) in [
            (json!(0), 0),
            (json!(100), 100),
            (json!(55), 55),
            (json!(33.6), 34),
            (json!(150), 100),
            (json!(-5), 0),
            (json!(1e9), 100),
        ] {
            let prefs: Preferences =
                serde_json::from_value(json!({"alerts": {"volume": volume}})).unwrap();
            assert_eq!(prefs.alerts.volume, expected, "{volume}");
        }
        assert_eq!(clean_alert_volume(f64::NAN), 70);
        assert_eq!(clean_alert_volume(f64::INFINITY), 70);
        // Tipo errado nao vira padrao em silencio: o `set_preferences` recusa.
        for alerts in [
            json!({"volume": "alto"}),
            json!({"sound": "sim"}),
            json!({"approval": 1}),
            json!("ligado"),
        ] {
            assert!(
                serde_json::from_value::<Preferences>(json!({ "alerts": alerts })).is_err(),
                "{alerts}"
            );
        }
    }

    #[test]
    fn missing_fields_receive_defaults() {
        let prefs: Preferences = serde_json::from_value(json!({
            "appearance": "dark",
            "terminal": {"shell": "/bin/fish"}
        }))
        .unwrap();
        assert_eq!(prefs.appearance, "dark");
        assert_eq!(prefs.terminal.shell.as_deref(), Some("/bin/fish"));
        assert!(prefs.terminal.args.is_empty());
        assert_eq!(prefs.project_roots, ["~/Projects"]);
    }

    #[test]
    fn old_preferences_file_drops_headscale_fields() {
        let prefs = Preferences::parse(
            r#"{
              "appearance": "dark",
              "projectRoots": ["~/src"],
              "network": {
                "controlUrl": "https://headscale.exemplo.com",
                "userId": "42",
                "userName": "alice",
                "desktopName": "  Mac do Estúdio  ",
                "requireApproval": true,
                "keepAwakeWhilePaired": true
              }
            }"#,
        );
        assert_eq!(prefs.appearance, "dark");
        assert_eq!(prefs.project_roots, ["~/src"]);
        assert_eq!(
            prefs.network,
            NetworkPreferences {
                desktop_name: "Mac do Estúdio".into(),
                require_approval: true,
                keep_awake_while_paired: true,
                keep_awake_while_agent_works: true,
            }
        );
        let saved = serde_json::to_value(&prefs).unwrap();
        for removed in ["controlUrl", "userId", "userName"] {
            assert!(
                saved["network"].get(removed).is_none(),
                "campo do Headscale persistido: {removed}"
            );
        }
        assert_eq!(
            saved["network"],
            json!({"desktopName": "Mac do Estúdio", "requireApproval": true, "keepAwakeWhilePaired": true, "keepAwakeWhileAgentWorks": true})
        );
        assert_eq!(Preferences::parse(&saved.to_string()), prefs);
    }

    #[test]
    fn desktop_name_defaults_to_the_computer_name() {
        let name = computer_name();
        assert!(!name.trim().is_empty());
        assert!(name.chars().count() <= DESKTOP_NAME_MAX_CHARS);
        assert_eq!(NetworkPreferences::default().desktop_name, name);
        for network in [
            json!({}),
            json!({"desktopName": null}),
            json!({"desktopName": "   "}),
        ] {
            let prefs: Preferences = serde_json::from_value(json!({ "network": network })).unwrap();
            assert_eq!(prefs.network.desktop_name, name);
            assert!(prefs.network.require_approval);
            assert!(!prefs.network.keep_awake_while_paired);
            assert!(
                prefs.network.keep_awake_while_agent_works,
                "a vigilia com agente nasce ligada, decisao 085"
            );
        }
        let off: Preferences =
            serde_json::from_value(json!({"network": {"keepAwakeWhileAgentWorks": false}}))
                .unwrap();
        assert!(!off.network.keep_awake_while_agent_works);
        assert_eq!(Preferences::parse("{").network.desktop_name, name);
    }

    #[test]
    fn desktop_name_is_trimmed_to_the_sidecar_limit() {
        let long = "Estúdio ".repeat(10);
        let cleaned = clean_desktop_name(Some(&long)).unwrap();
        assert_eq!(cleaned.chars().count(), 47);
        assert!(!cleaned.ends_with(' '));
        assert_eq!(
            clean_desktop_name(Some("Mac\tdo\nEstúdio")).as_deref(),
            Some("Mac do Estúdio")
        );
        assert_eq!(clean_desktop_name(Some(" \u{7} ")), None);
        assert_eq!(clean_desktop_name(None), None);
    }

    #[test]
    fn window_backdrop_accepts_only_auto_and_solid() {
        let mut window = WindowPreferences::default();
        assert_eq!(window.backdrop(), BACKDROP_AUTO);
        window.backdrop = BACKDROP_SOLID.into();
        assert_eq!(window.backdrop(), BACKDROP_SOLID);
        window.backdrop = "acrylic".into();
        assert_eq!(window.backdrop(), BACKDROP_AUTO);
    }

    #[test]
    fn state_replaces_the_complete_snapshot() {
        let state = PrefsState::new(Preferences::default());
        let shared = state.clone();
        let mut next = state.get();
        next.appearance = "light".into();
        next.project_roots = vec!["~/src".into()];
        state.set(next.clone());
        assert_eq!(state.get(), next);
        assert_eq!(shared.get(), next);
    }
}
