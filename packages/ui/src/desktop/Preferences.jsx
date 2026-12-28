import CialaiSkill from './CialaiSkill.jsx';
// SPDX-License-Identifier: Apache-2.0
// Focused preference areas backed by the complete Rust snapshot.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppWindow, FolderOpen, FolderPlus, Moon, Play, RotateCcw, Square, Sun, SunMoon, Trash2 } from 'lucide-react';
import { AppModal, useToast } from '../components/ui.jsx';
import { chooseDirectory, chooseFile, invoke, isTauri } from '../lib/native.js';
import { platform } from '../lib/platform.js';
import { shortPath } from '../terminals/files.js';
import { setLayout, useLayout } from '../terminals/layout.js';
import { alertSoundEnabled, previewAlertSound, setAlertFiles, setAlertPreferences, stopAlertSound, subscribeAlertPreferences } from '../terminals/alert-sound.js';
import { normalizeAlertFiles } from '../terminals/alert-decision.js';
import { setTerminalTheme, useTerminalTheme } from '../terminals/terminal-theme.js';
import {
  addUniquePath,
  DEFAULT_PREFERENCES,
  nextPreferenceTab,
  normalizePreferenceDraft,
  platformPreferenceHints,
  PREFERENCE_TABS,
  preferenceTabFor,
  removePath,
  sanitizePreferences,
} from './preferences-model.js';
import AccessPanel from './AccessPanel.jsx';
import NotchPreferences from './NotchPreferences.jsx';
import { demoScenario, demoState } from '../notch/fixtures.js';
import AgentProfiles from '../terminals/ui/AgentProfiles.jsx';
import { notchActions } from './notch-runtime.js';
import { useTunnel } from './TunnelContext.jsx';
import { DESKTOP_NAME_MAX } from './tunnel-model.js';
import Updater from './Updater.jsx';
import { getLocale, preloadLocales, setLocale, translate } from './i18n.js';

const APPEARANCE_OPTIONS = () => [
  { value: 'system', label: translate('desktop.appearance.systemShort') },
  { value: 'light', label: translate('desktop.appearance.lightShort') },
  { value: 'dark', label: translate('desktop.appearance.darkShort') },
];
const TERMINAL_THEME_OPTIONS = () => [
  { value: 'app', label: translate('desktop.appearance.followWindowShort') },
  { value: 'light', label: translate('desktop.appearance.lightShort') },
  { value: 'dark', label: translate('desktop.appearance.darkShort') },
];
export const LANGUAGE_OPTIONS = () => [
  { value: 'pt-BR', label: translate('language.portuguese') },
  { value: 'en', label: translate('language.english') },
  { value: 'es', label: translate('language.spanish') },
];

// Aparencia em tres blocos com icone, como nos Ajustes do celular. Continua
// sendo um grupo de radios para o teclado e o leitor de tela.
const THEME_ICONS = { system: SunMoon, app: AppWindow, light: Sun, dark: Moon };
function ThemeTiles({ value, options, onChange, ariaLabel }) {
  return <div className="mac-theme-tiles" role="radiogroup" aria-label={ariaLabel}>
    {options.map((option) => {
      const Icon = THEME_ICONS[option.value] || SunMoon;
      return <button key={option.value} type="button" role="radio" aria-checked={value === option.value} className={`mac-theme-tile${value === option.value ? ' is-selected' : ''}`} onClick={() => onChange(option.value)}><Icon aria-hidden="true" strokeWidth={1.8} />{option.label}</button>;
    })}
  </div>;
}

// Som de aviso dos terminais, na ordem do protótipo aprovado. Cada linha tem
// o próprio interruptor e um botão para ouvir o som.
// Sete acontecimentos em dois grupos, pela ABA-14 da 0.8.1.
const ALERT_GROUPS = Object.freeze([
  { title: 'desktop.preferences.alertGroupAgents', rows: [
    { kind: 'approval', title: 'desktop.preferences.alertApproval', description: 'desktop.preferences.alertApprovalDescription' },
    { kind: 'delivered', title: 'desktop.preferences.alertDelivered', description: 'desktop.preferences.alertDeliveredDescription' },
    { kind: 'working', title: 'desktop.preferences.alertWorking', description: 'desktop.preferences.alertWorkingDescription' },
  ] },
  { title: 'desktop.preferences.alertGroupTerminal', rows: [
    { kind: 'error', title: 'desktop.preferences.alertError', description: 'desktop.preferences.alertErrorDescription' },
    { kind: 'disconnected', title: 'desktop.preferences.alertDisconnected', description: 'desktop.preferences.alertDisconnectedDescription' },
    { kind: 'bell', title: 'desktop.preferences.alertBell', description: 'desktop.preferences.alertBellDescription' },
    { kind: 'notify', title: 'desktop.preferences.alertNotify', description: 'desktop.preferences.alertNotifyDescription' },
  ] },
]);

function Segmented({ value, options, onChange, ariaLabel }) {
  return <div className="mac-segmented" role="radiogroup" aria-label={ariaLabel}>
    {options.map((option) => <button key={option.value} type="button" role="radio" aria-checked={value === option.value} className={`mac-segmented__option${value === option.value ? ' is-selected' : ''}`} onClick={() => onChange(option.value)}>{option.label}</button>)}
  </div>;
}

const commandInstalled = (command) => command?.state === 'installed' || command?.state === 'unchanged';

// O caminho e a linha de PATH viajam como dado vindo do Rust, nunca como
// chave de dicionario: assim o texto do check de separadores nao precisa
// conhecer caminho de arquivo nenhum.
function commandDescription(command) {
  const parts = [translate('desktop.preferences.terminalCommandDescription')];
  if (commandInstalled(command)) {
    parts.push(`${translate('desktop.preferences.terminalCommandAt')} ${command.path}`);
    if (command.needsNewTerminal) parts.push(translate('desktop.preferences.terminalCommandNewTerminal'));
    if (command.onPath === false && command.pathHint) parts.push(`${translate('desktop.preferences.terminalCommandOffPath')} ${command.pathHint}`);
  } else if (command?.state === 'kept') {
    parts.push(translate('desktop.preferences.terminalCommandKept'));
  } else if (command?.state === 'disabled') {
    parts.push(translate('desktop.preferences.terminalCommandDisabled'));
  } else {
    parts.push(translate('desktop.preferences.terminalCommandMissing'));
  }
  return parts.join(' ');
}

function Row({ title, description, wide = false, children }) {
  return <div className={`mac-prefs__row${wide ? ' mac-prefs__row--wide' : ''}`}>
    <div className="mac-prefs__row-text"><div className="mac-prefs__row-title">{title}</div>{description ? <div className="mac-prefs__row-desc">{description}</div> : null}</div>
    <div className="mac-prefs__row-control">{children}</div>
  </div>;
}

// Recusas do som proprio, pelo codigo que o Rust devolve, ABA-15.
const ALERT_FILE_REFUSALS = Object.freeze(['format', 'too-big', 'too-long', 'silent', 'unreadable']);
function alertFileRefusal(error) {
  const code = String(error?.message || error || '');
  return ALERT_FILE_REFUSALS.includes(code) ? translate(`desktop.preferences.alertFileRefused.${code}`) : translate('desktop.preferences.alertFileRefused.unreadable');
}

// Linha de um acontecimento em Avisos: ouvir ou parar, interruptor e, no
// computador, de onde vem o som. O nome do arquivo vai sempre como texto.
function AlertRow({ row, enabled, disabled, file, missing, native, playing, busy, onListen, onToggle, onChoose, onReset }) {
  const title = translate(row.title);
  const seconds = file ? (file.durationMs / 1000).toLocaleString(getLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '';
  return <div className="mac-prefs__row mac-prefs__row--alert">
    <div className="mac-prefs__row-text">
      <div className="mac-prefs__row-title">{title}</div>
      <div className="mac-prefs__row-desc">{translate(row.description)}</div>
      {native ? <div className="mac-prefs__sound-source">
        <span className={`mac-prefs__sound-chip${file ? ' is-file' : ''}${missing ? ' is-missing' : ''}`} title={file?.name}>
          {file ? (missing ? translate('desktop.preferences.alertFileMissing') : file.name) : translate('desktop.preferences.alertCialaiSound')}
        </span>
        {file && !missing ? <span className="mac-prefs__sound-length">{translate('desktop.preferences.alertFileSeconds', { seconds })}</span> : null}
        <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={onChoose} aria-label={translate('desktop.preferences.alertFileChooseNamed', { name: title })}>{translate(file ? 'desktop.preferences.alertFileChange' : 'desktop.preferences.alertFileChoose')}</button>
        {file ? <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={onReset} aria-label={translate('desktop.preferences.alertFileResetNamed', { name: title })}>{translate('desktop.preferences.alertFileReset')}</button> : null}
      </div> : null}
    </div>
    <div className="mac-prefs__row-control">
      <div className="mac-prefs__alert-control">
        <button type="button" className="btn btn-quiet btn-sm" onClick={onListen} aria-pressed={playing} aria-label={translate(playing ? 'desktop.preferences.alertStopNamed' : 'desktop.preferences.alertListenNamed', { name: title })}>{playing ? <Square aria-hidden="true" /> : <Play aria-hidden="true" />}{translate(playing ? 'desktop.preferences.alertStop' : 'desktop.preferences.alertListen')}</button>
        <input type="checkbox" className="mac-switch" checked={enabled} disabled={disabled} onChange={(event) => onToggle(event.target.checked)} aria-label={title} />
      </div>
    </div>
  </div>;
}

const splitLines = (value) => String(value || '').split('\n');
const snapshotKey = (value) => JSON.stringify(sanitizePreferences(value));

export default function Preferences({ open, onClose, appearance, section = null }) {
  const notify = useToast();
  const layout = useLayout();
  const terminalTheme = useTerminalTheme();
  const tunnel = useTunnel();
  const native = isTauri();
  // Os idiomas que não estão em uso chegam quando a folha abre, e a troca de
  // idioma fica imediata.
  useEffect(() => { if (open) preloadLocales(); }, [open]);
  const [draft, setDraft] = useState(null);
  const [savedKey, setSavedKey] = useState('');
  const [effectiveShell, setEffectiveShell] = useState(null);
  const [appPaths, setAppPaths] = useState(null);
  const [notchProfiles, setNotchProfiles] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [installingHook, setInstallingHook] = useState(false);
  const [command, setCommand] = useState(null);
  const [workingCommand, setWorkingCommand] = useState(false);
  const [error, setError] = useState('');

  // Conta nova de um agente: o modal Perfis de agentes cria a pasta e abre o
  // login numa sessao nova. O Cialai nunca toca em credencial.
  const createProfile = (agent) => {
    window.dispatchEvent(new CustomEvent('cialai:agent-profiles', { detail: { agent } }));
  };

  // Linha de estado do Claude Code: copia o hook para ~/.cialai e aponta o
  // statusLine de cada perfil para ele. O card das sessoes passa a ler o uso.
  const installClaudeHook = async () => {
    setInstallingHook(true);
    try {
      const result = await invoke('ai_install_claude_hook');
      const count = Number(result?.installed) || 0;
      notify(count > 0 ? translate('desktop.preferences.claudeHookDone', { count: count.toLocaleString(getLocale()) }) : translate('desktop.preferences.claudeHookNone'), count > 0 ? 'success' : 'warning');
    } catch (hookError) {
      notify(translate('desktop.preferences.claudeHookFailed', { error: hookError?.message || hookError }), 'warning');
    } finally { setInstallingHook(false); }
  };

  // Comando `cialai` no terminal. O app ja instala sozinho na primeira
  // abertura; estes botoes existem para quem removeu, para quem tinha um
  // arquivo com esse nome, e para ver onde o comando ficou.
  const installCommand = async () => {
    setWorkingCommand(true);
    try {
      const result = await invoke('cli_install');
      setCommand(result);
      if (result?.state === 'installed') notify(translate('desktop.preferences.terminalCommandAt') + ' ' + result.path, 'success');
    } catch (commandError) {
      notify(translate('desktop.preferences.terminalCommandFailed', { error: commandError?.message || commandError }), 'warning');
    } finally { setWorkingCommand(false); }
  };

  const removeCommand = async () => {
    setWorkingCommand(true);
    try {
      setCommand(await invoke('cli_uninstall'));
      notify(translate('desktop.preferences.terminalCommandRemoved'), 'success');
    } catch (commandError) {
      notify(commandError?.message || String(commandError), 'warning');
    } finally { setWorkingCommand(false); }
  };

  const copyCommandHint = async () => {
    if (!command?.pathHint) return;
    try {
      await navigator.clipboard.writeText(command.pathHint);
      notify(translate('desktop.preferences.terminalCommandCopied'), 'success');
    } catch (copyError) {
      notify(copyError?.message || String(copyError), 'warning');
    }
  };

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setLoading(true);
    setError('');
    // A barra de IA responde por `notch_state`: as preferências dela vencem o
    // bloco `notch` do arquivo, e a lista de perfis da máquina vem junto.
    const load = native
      ? Promise.all([invoke('get_preferences'), invoke('app_shell'), invoke('app_paths').catch(() => null), notchActions.state().catch(() => null), invoke('cli_status').catch(() => null)])
      // Fora do app nao ha o que ler, entao a lista de perfis so aparece pelo
      // cenario de demonstracao. Sem ele a secao nascia vazia, e foi por isso
      // que a tela cheia de contas nunca foi medida.
      : Promise.resolve([{ ...DEFAULT_PREFERENCES, network: tunnel.preferences, alerts: { ...DEFAULT_PREFERENCES.alerts, sound: alertSoundEnabled() } }, null, null, demoScenario() ? demoState(translate, demoScenario()) : null, null]);
    load.then(([value, shell, paths, notch, cli]) => {
      if (cancelled) return;
      const next = normalizePreferenceDraft({ ...(value || {}), appearance: appearance.mode, notch: notch?.prefs || value?.notch });
      // O som proprio fica fora do rascunho: so muda pelos comandos dele,
      // que gravam na hora, ABA-15.
      setAlertFileMap(setAlertFiles(value?.alerts?.files));
      if (native) invoke('alert_sound_missing').then((keys) => { if (!cancelled) setMissingFiles(Array.isArray(keys) ? keys : []); }).catch(() => {});
      setDraft(next);
      setSavedKey(snapshotKey(next));
      setEffectiveShell(shell?.path ? shell : null);
      setAppPaths(paths);
      setNotchProfiles(Array.isArray(notch?.allProfiles) ? notch.allProfiles : []);
      setCommand(cli);
    }).catch((loadError) => {
      if (!cancelled) setError(translate('desktop.preferences.loadError', { error: loadError?.message || loadError }));
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [open, native]);

  const hints = platformPreferenceHints(platform().os, effectiveShell?.flavor || platform().defaultShellFlavor);
  const shownPaths = appPaths
    ? [[translate('desktop.preferences.filePreferences'), appPaths.preferences], [translate('desktop.preferences.fileData'), appPaths.data], [translate('desktop.preferences.fileLogs'), appPaths.logs]].map(([label, path]) => [label, path, shortPath(path)])
    : [[translate('desktop.preferences.filePreferences'), hints.paths.preferences], [translate('desktop.preferences.fileData'), hints.paths.data], [translate('desktop.preferences.fileLogs'), hints.paths.logs]].map(([label, path]) => [label, null, path]);

  const currentKey = useMemo(() => draft ? snapshotKey(draft) : '', [draft]);
  const dirty = Boolean(draft && currentKey !== savedKey);
  const updateTerminal = (value) => setDraft((current) => ({ ...current, terminal: { ...current.terminal, ...value } }));
  const updateNetwork = (value) => setDraft((current) => ({ ...current, network: { ...current.network, ...value } }));
  const updateAlerts = (value) => setDraft((current) => ({ ...current, alerts: { ...current.alerts, ...value } }));

  // O som de aviso vale na hora, como a aparência: cada troca chega aos
  // terminais sem reiniciar, e fechar sem salvar devolve o que estava salvo.
  useEffect(() => {
    if (open && draft?.alerts) setAlertPreferences(draft.alerts);
  }, [open, draft?.alerts]);
  // O botão de mudo da barra do topo grava na hora. Aqui a troca entra no
  // rascunho e no que conta como salvo, sem mexer no resto do rascunho.
  useEffect(() => {
    if (!open) return undefined;
    return subscribeAlertPreferences(({ stored } = {}) => {
      if (!stored) return;
      const sound = alertSoundEnabled();
      setDraft((current) => (current ? { ...current, alerts: { ...current.alerts, sound } } : current));
      setSavedKey((key) => {
        if (!key) return key;
        const saved = JSON.parse(key);
        return JSON.stringify({ ...saved, alerts: { ...saved.alerts, sound } });
      });
    });
  }, [open]);
  const alertPercent = draft ? (draft.alerts.volume / 100).toLocaleString(getLocale(), { style: 'percent' }) : '';

  // Som proprio por acontecimento, ABA-15. Escolher e voltar ao som do
  // Cialai valem na hora, como o tema do terminal: Cancelar nao desfaz.
  const [alertFileMap, setAlertFileMap] = useState({});
  const [missingFiles, setMissingFiles] = useState([]);
  const [playingKind, setPlayingKind] = useState(null);
  const [soundBusy, setSoundBusy] = useState(null);
  useEffect(() => { if (!open) { stopAlertSound(); setPlayingKind(null); } }, [open]);
  const listenAlert = (kind) => {
    if (playingKind === kind) {
      stopAlertSound();
      setPlayingKind(null);
      return;
    }
    setPlayingKind(kind);
    Promise.resolve(previewAlertSound(kind, draft.alerts.volume, { onEnd: () => setPlayingKind((current) => (current === kind ? null : current)) }))
      .then((played) => { if (!played) setPlayingKind((current) => (current === kind ? null : current)); })
      .catch(() => setPlayingKind(null));
  };
  const applyAlertFiles = (files) => {
    setAlertFileMap(setAlertFiles(normalizeAlertFiles(files)));
  };
  const chooseAlertFile = async (kind) => {
    setSoundBusy(kind);
    try {
      const files = await invoke('alert_sound_choose', { key: kind, title: translate('desktop.preferences.alertFileDialog'), filter: translate('desktop.preferences.alertFileFilter') });
      if (files) {
        applyAlertFiles(files);
        setMissingFiles((current) => current.filter((key) => key !== kind));
      }
    } catch (chooseError) {
      notify(alertFileRefusal(chooseError), 'warning');
    } finally { setSoundBusy(null); }
  };
  const resetAlertFile = async (kind) => {
    setSoundBusy(kind);
    try {
      applyAlertFiles(await invoke('alert_sound_reset', { key: kind }));
      setMissingFiles((current) => current.filter((key) => key !== kind));
    } catch (resetError) {
      notify(translate('desktop.preferences.saveError', { error: resetError?.message || resetError }), 'warning');
    } finally { setSoundBusy(null); }
  };

  const changeAppearance = (mode) => {
    appearance.setMode(mode);
    setDraft((current) => current ? { ...current, appearance: mode } : current);
  };

  // A visibilidade da barra de IA vale na hora, como a aparência; fechar sem
  // salvar devolve a anterior.
  const changeNotchVisibility = (visibility) => {
    if (native) notchActions.setVisibility(visibility).catch(() => { /* a barra mostra o estado real */ });
    setDraft((current) => current ? { ...current, notch: { ...current.notch, visibility } } : current);
  };

  const close = () => {
    if (draft && dirty) {
      const saved = savedKey ? JSON.parse(savedKey) : null;
      if (saved?.appearance) appearance.setMode(saved.appearance);
      if (saved?.alerts) setAlertPreferences(saved.alerts);
      if (native && saved?.notch?.visibility && saved.notch.visibility !== draft.notch?.visibility) {
        notchActions.setVisibility(saved.notch.visibility).catch(() => { /* a barra mostra o estado real */ });
      }
    }
    onClose();
  };

  // Abre na primeira aba ou, pedida uma secao, na aba dela, e rola ate ela.
  const ready = Boolean(draft) && !loading;
  const [tab, setTab] = useState(PREFERENCE_TABS[0]);
  const bodyRef = useRef(null);
  const tabRefs = useRef({});
  useEffect(() => { if (open) setTab(preferenceTabFor(section)); }, [open, section]);
  useEffect(() => {
    if (!open || !ready || !section) return;
    document.getElementById(`prefs-${section}`)?.scrollIntoView?.({ block: 'start' });
  }, [open, ready, section]);
  const chooseTab = (next, focus = false) => {
    setTab(next);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
    if (focus) tabRefs.current[next]?.focus();
  };
  const onTabKey = (event) => {
    const next = nextPreferenceTab(tab, event.key);
    if (!next) return;
    event.preventDefault();
    chooseTab(next, true);
  };
  const panel = (key) => ({ role: 'tabpanel', id: `prefs-panel-${key}`, 'aria-labelledby': `prefs-tab-${key}`, hidden: tab !== key, className: 'mac-prefs__panel' });

  const addProjectRoot = async () => {
    const picked = await chooseDirectory({ title: translate('desktop.preferences.addProjectFolder'), defaultPath: draft?.projectRoots?.[0] || undefined });
    if (picked) setDraft((current) => ({ ...current, projectRoots: addUniquePath(current.projectRoots, picked) }));
  };

  const pickChromium = async () => {
    const picked = await chooseFile({ title: translate('desktop.preferences.chooseChromium'), defaultPath: draft?.devBrowser?.chromiumPath || undefined, filters: hints.chromiumFilters });
    if (picked) setDraft((current) => ({ ...current, devBrowser: { ...current.devBrowser, chromiumPath: picked } }));
  };

  const reveal = async (path) => {
    try {
      await invoke('fs_reveal', { path });
    } catch (revealError) {
      notify(translate('desktop.preferences.openError', { error: revealError?.message || revealError }), 'warning');
    }
  };

  const save = async () => {
    const next = sanitizePreferences(draft);
    if (next.projectRoots.length === 0) {
      setError(translate('desktop.preferences.projectRequired'));
      return;
    }
    setSaving(true);
    setError('');
    try {
      const saved = native ? await invoke('set_preferences', { next }) : next;
      const normalized = normalizePreferenceDraft(saved || next);
      setDraft(normalized);
      setSavedKey(snapshotKey(normalized));
      appearance.setMode(normalized.appearance);
      // Nome e aprovação valem na hora: `net.start` é idempotente.
      const previousNetwork = savedKey ? JSON.parse(savedKey).network : null;
      if (JSON.stringify(sanitizePreferences(normalized).network) !== JSON.stringify(previousNetwork)) {
        tunnel.applyNetworkPreferences(normalized.network).catch(() => { /* o painel mostra o erro da rede */ });
      }
      // A barra de IA relê os perfis pelo próprio comando.
      const previousNotch = savedKey ? JSON.parse(savedKey).notch : null;
      if (native && JSON.stringify(sanitizePreferences(normalized).notch) !== JSON.stringify(previousNotch)) {
        notchActions.setPrefs(normalized.notch).catch((notchError) => notify(translate('desktop.preferences.saveError', { error: notchError?.message || notchError }), 'warning'));
      }
      notify(native ? translate('desktop.preferences.saved') : translate('desktop.preferences.previewUpdated'), 'success');
    } catch (saveError) {
      setError(translate('desktop.preferences.saveError', { error: saveError?.message || saveError }));
    } finally { setSaving(false); }
  };

  const footer = draft ? <><button type="button" className="btn btn-quiet" disabled={saving} onClick={close}>{translate('desktop.action.cancel')}</button><button type="button" className="btn btn-primary" disabled={!dirty || saving} onClick={save}>{saving ? translate('desktop.preferences.saving') : translate('desktop.preferences.saveChanges')}</button></> : null;

  return <AppModal open={open} title={translate('desktop.preferences.title')} onClose={close} maxWidth="lg" fixedHeight footer={footer}><div className="mac-prefs mac-prefs--tabs">
    {loading ? <p className="mac-prefs__note mac-prefs__loading" role="status">{translate('desktop.preferences.loading')}</p> : null}
    {draft ? <>
      <div className="mac-prefs__tabs" role="tablist" aria-label={translate('desktop.preferences.title')} aria-orientation="vertical" onKeyDown={onTabKey}>
        {PREFERENCE_TABS.map((key) => <button key={key} type="button" role="tab" id={`prefs-tab-${key}`} ref={(node) => { tabRefs.current[key] = node; }} className="mac-prefs__tab" aria-selected={tab === key} aria-controls={`prefs-panel-${key}`} tabIndex={tab === key ? 0 : -1} onClick={() => chooseTab(key)}>{translate(`desktop.preferences.tab.${key}`)}</button>)}
      </div>
      <div className="mac-prefs__body" ref={bodyRef}>
        {!native ? <p className="mac-prefs__note mac-prefs__preview">{translate('desktop.preferences.previewNote')}</p> : null}
        {/* Os paineis ficam montados e so se escondem: o texto da skill, os
            perfis e o painel de acesso guardam estado proprio, que trocar de
            aba nao pode perder. */}
        <div {...panel('general')}>
          <section className="mac-prefs__section"><h3 className="mac-prefs__heading">{translate('desktop.preferences.appearance')}</h3>
            <Row title={translate('desktop.preferences.windowTheme')} description={translate('desktop.preferences.windowThemeDescription')} wide><ThemeTiles value={draft.appearance} options={APPEARANCE_OPTIONS()} onChange={changeAppearance} ariaLabel={translate('desktop.preferences.windowTheme')} /></Row>
            {/* Como o idioma, vale na hora e fica neste aparelho, fora do arquivo de
                preferencias: Cancelar nao desfaz. */}
            <Row title={translate('desktop.preferences.terminalTheme')} description={translate('desktop.preferences.terminalThemeDescription')} wide><ThemeTiles value={terminalTheme} options={TERMINAL_THEME_OPTIONS()} onChange={setTerminalTheme} ariaLabel={translate('desktop.preferences.terminalTheme')} /></Row>
            <Row title={translate('language.label')} description={translate('desktop.preferences.languageDescription')}><Segmented value={getLocale()} options={LANGUAGE_OPTIONS()} onChange={setLocale} ariaLabel={translate('language.label')} /></Row>
          </section>
          {hints.windowSection ? <section className="mac-prefs__section"><h3 className="mac-prefs__heading">{translate('desktop.preferences.window')}</h3>
            <Row title="Material Mica" description={translate('desktop.preferences.micaDescription')}><input type="checkbox" className="mac-switch" checked={draft.window.backdrop === 'auto'} onChange={(event) => setDraft((current) => ({ ...current, window: { ...current.window, backdrop: event.target.checked ? 'auto' : 'solid' } }))} aria-label="Material Mica" /></Row>
          </section> : null}
          <section className="mac-prefs__section"><h3 className="mac-prefs__heading">{translate('desktop.preferences.updates')}</h3>
            <Updater />
          </section>
        </div>
        <div {...panel('terminal')}>
          <section className="mac-prefs__section"><h3 className="mac-prefs__heading">{translate('desktop.preferences.terminal')}</h3>
            <Row title="Shell" description={effectiveShell ? translate('desktop.preferences.detected', { path: effectiveShell.path }) : hints.shellDescription}><input className="field__control mac-prefs__input" value={draft.terminal.shell || ''} placeholder={effectiveShell?.path || hints.shellPlaceholder} spellCheck="false" onChange={(event) => updateTerminal({ shell: event.target.value || null })} aria-label={translate('desktop.preferences.shellPath')} /></Row>
            <Row title={translate('desktop.preferences.arguments')} description={hints.argsDescription} wide><textarea className="field__control field__control--area mac-prefs__textarea" rows="2" value={draft.terminal.args.join('\n')} placeholder={hints.argsPlaceholder} spellCheck="false" onChange={(event) => updateTerminal({ args: splitLines(event.target.value) })} aria-label={translate('desktop.preferences.shellArguments')} /></Row>
            {hints.showLang ? <Row title={translate('language.label')} description={hints.langDescription}><input className="field__control mac-prefs__input" value={draft.terminal.lang || ''} placeholder={hints.langPlaceholder} spellCheck="false" onChange={(event) => updateTerminal({ lang: event.target.value || null })} aria-label={translate('desktop.preferences.terminalLanguage')} /></Row> : null}
            <Row title={translate('desktop.preferences.pathPrefixes')} description={hints.pathPrefixDescription} wide><textarea className="field__control field__control--area mac-prefs__textarea" rows="2" value={draft.terminal.pathPrefix.join('\n')} placeholder={hints.pathPrefixPlaceholder} spellCheck="false" onChange={(event) => updateTerminal({ pathPrefix: splitLines(event.target.value) })} aria-label={translate('desktop.preferences.pathPrefixes')} /></Row>
            {/* Como o idioma, vale na hora e fica neste aparelho, fora do arquivo
                de preferencias: e o jeito de mostrar a lista, nao do terminal. */}
            <Row title={translate('desktop.preferences.compactCards')} description={translate('desktop.preferences.compactCardsDescription')}><input type="checkbox" className="mac-switch" checked={layout.cardsCompact} onChange={(event) => setLayout({ cardsCompact: event.target.checked })} aria-label={translate('desktop.preferences.compactCards')} /></Row>
            {native && command ? <Row title={translate('desktop.preferences.terminalCommand')} description={commandDescription(command)} wide>
              <div className="mac-prefs__actions">
                {command.pathHint ? <button type="button" className="btn btn-quiet btn-sm" onClick={copyCommandHint}>{translate('desktop.preferences.terminalCommandCopy')}</button> : null}
                {commandInstalled(command)
                  ? <button type="button" className="btn btn-quiet btn-sm" disabled={workingCommand} onClick={removeCommand}>{translate('desktop.preferences.terminalCommandRemove')}</button>
                  : <button type="button" className="btn btn-secondary btn-sm" disabled={workingCommand} onClick={installCommand}>{translate(workingCommand ? 'desktop.preferences.terminalCommandInstalling' : 'desktop.preferences.terminalCommandInstall')}</button>}
              </div>
            </Row> : null}
          </section>
          <section className="mac-prefs__section"><h3 className="mac-prefs__heading">{translate('desktop.preferences.projects')}</h3>
            <p className="mac-prefs__note">{translate('desktop.preferences.projectsDescription')}</p>
            <div className="mac-prefs__roots" aria-label={translate('desktop.preferences.projectFolders')}>{draft.projectRoots.map((path) => <div className="mac-prefs__root" key={path}><code>{path}</code><button type="button" className="btn btn-quiet btn-sm" disabled={draft.projectRoots.length === 1} onClick={() => setDraft((current) => ({ ...current, projectRoots: removePath(current.projectRoots, path) }))} aria-label={translate('desktop.preferences.removePath', { path })}><Trash2 aria-hidden="true" />{translate('desktop.action.remove')}</button></div>)}</div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={addProjectRoot}><FolderPlus aria-hidden="true" />{translate('desktop.preferences.addFolder')}</button>
          </section>
        </div>
        <div {...panel('alerts')}>
          {/* Som de aviso dos terminais, decisão 084. A Barra de IA continua
              muda, pela regra Nenhum barulho do documento 15. */}
          <section className="mac-prefs__section" id="prefs-alerts"><h3 className="mac-prefs__heading">{translate('desktop.preferences.alerts')}</h3>
            <Row title={translate('desktop.preferences.alertSound')} description={translate('desktop.preferences.alertSoundDescription')}><input type="checkbox" className="mac-switch" checked={draft.alerts.sound} onChange={(event) => updateAlerts({ sound: event.target.checked })} aria-label={translate('desktop.preferences.alertSound')} /></Row>
            {ALERT_GROUPS.map((group) => <div key={group.title} className="mac-prefs__group" role="group" aria-label={translate(group.title)}>
              <h4 className="mac-prefs__subheading">{translate(group.title)}</h4>
              {group.rows.map((row) => <AlertRow key={row.kind} row={row} native={native}
                enabled={draft.alerts[row.kind]} disabled={!draft.alerts.sound}
                file={alertFileMap[row.kind] || null} missing={missingFiles.includes(row.kind)}
                playing={playingKind === row.kind} busy={soundBusy != null}
                onListen={() => listenAlert(row.kind)}
                onToggle={(checked) => updateAlerts({ [row.kind]: checked })}
                onChoose={() => chooseAlertFile(row.kind)}
                onReset={() => resetAlertFile(row.kind)} />)}
            </div>)}
            <Row title={translate('desktop.preferences.alertVolume')} description={translate('desktop.preferences.alertVolumeDescription')}>
              <div className="mac-prefs__alert-control">
                <input type="range" className="mac-prefs__range" min="0" max="100" step="5" value={draft.alerts.volume} disabled={!draft.alerts.sound} onChange={(event) => updateAlerts({ volume: Number(event.target.value) })} aria-label={translate('desktop.preferences.alertVolume')} aria-valuetext={alertPercent} />
                <output className="mac-prefs__range-value" aria-hidden="true">{alertPercent}</output>
              </div>
            </Row>
          </section>
        </div>
        <div {...panel('agents')}>
          <section className="mac-prefs__section" id="prefs-agents"><h3 className="mac-prefs__heading">{translate('terminal.profiles.title')}</h3>
            <AgentProfiles onCreate={(agent) => createProfile(agent)} />
          </section>
          <section className="mac-prefs__section" id="prefs-notch"><h3 className="mac-prefs__heading">{translate('desktop.notch.title')}</h3>
            <NotchPreferences value={draft.notch} profiles={notchProfiles} onChange={(notch) => setDraft((current) => ({ ...current, notch }))} onVisibility={changeNotchVisibility} disabled={saving} />
          </section>
          {native ? <section className="mac-prefs__section"><h3 className="mac-prefs__heading">Claude Code</h3>
            <Row title={translate('desktop.preferences.claudeHook')} description={translate('desktop.preferences.claudeHookDescription')}><button type="button" className="btn btn-secondary btn-sm" disabled={installingHook} onClick={installClaudeHook}>{translate(installingHook ? 'desktop.preferences.claudeHookInstalling' : 'desktop.preferences.claudeHookInstall')}</button></Row>
          </section> : null}
          <CialaiSkill />
        </div>
        <div {...panel('network')}>
          <section className="mac-prefs__section"><h3 className="mac-prefs__heading">{translate('desktop.preferences.network')}</h3>
            <p className="mac-prefs__note">{translate('desktop.preferences.networkDescription')}</p>
            <AccessPanel heading={false} onPair={() => { close(); window.dispatchEvent(new CustomEvent('cialai:pair-device')); }} onDiagnostics={() => { close(); window.dispatchEvent(new CustomEvent('cialai:network-diagnostics')); }} />
            <Row title={translate('desktop.preferences.computerName')} description={translate('desktop.preferences.computerNameDescription')}><input className="field__control mac-prefs__input" value={draft.network.desktopName || ''} placeholder={tunnel.desktopName || translate('desktop.preferences.computerNamePlaceholder')} maxLength={DESKTOP_NAME_MAX} spellCheck="false" onChange={(event) => updateNetwork({ desktopName: event.target.value || null })} aria-label={translate('desktop.preferences.computerName')} /></Row>
            <Row title={translate('desktop.preferences.confirmPhone')} description={translate('desktop.preferences.confirmPhoneDescription')}><input type="checkbox" className="mac-switch" checked={Boolean(draft.network.requireApproval)} onChange={(event) => updateNetwork({ requireApproval: event.target.checked })} aria-label={translate('desktop.preferences.confirmPhone')} /></Row>
            <Row title={translate('desktop.preferences.keepAwake')} description={translate('desktop.preferences.keepAwakeDescription')}><input type="checkbox" className="mac-switch" checked={Boolean(draft.network.keepAwakeWhilePaired)} onChange={(event) => updateNetwork({ keepAwakeWhilePaired: event.target.checked })} aria-label={translate('desktop.preferences.keepAwake')} /></Row>
            <Row title={translate('desktop.preferences.keepAwakeAgent')} description={translate('desktop.preferences.keepAwakeAgentDescription')}><input type="checkbox" className="mac-switch" checked={Boolean(draft.network.keepAwakeWhileAgentWorks)} onChange={(event) => updateNetwork({ keepAwakeWhileAgentWorks: event.target.checked })} aria-label={translate('desktop.preferences.keepAwakeAgent')} /></Row>
          </section>
        </div>
        <div {...panel('advanced')}>
          <section className="mac-prefs__section"><h3 className="mac-prefs__heading">Dev Browser</h3>
            <Row title={translate('desktop.preferences.chromiumExecutable')} description={translate('desktop.preferences.chromiumDescription')} wide><input className="field__control mac-prefs__browser-path" value={draft.devBrowser.chromiumPath || ''} placeholder={hints.chromiumPlaceholder} spellCheck="false" onChange={(event) => setDraft((current) => ({ ...current, devBrowser: { ...current.devBrowser, chromiumPath: event.target.value || null } }))} aria-label={translate('desktop.preferences.chromiumExecutable')} /></Row>
            <div className="mac-prefs__actions">{draft.devBrowser.chromiumPath ? <button type="button" className="btn btn-quiet btn-sm" onClick={() => setDraft((current) => ({ ...current, devBrowser: { ...current.devBrowser, chromiumPath: null } }))}><RotateCcw aria-hidden="true" />{translate('desktop.preferences.detectAutomatically')}</button> : null}<button type="button" className="btn btn-secondary btn-sm" onClick={pickChromium}>{translate('desktop.preferences.chooseExecutable')}</button></div>
          </section>
          <section className="mac-prefs__section"><h3 className="mac-prefs__heading">{translate('desktop.preferences.appFiles')}</h3>
            <p className="mac-prefs__note">{native ? translate('desktop.preferences.appFilesNative') : translate('desktop.preferences.appFilesPreview')}</p>
            <div className="mac-prefs__roots" aria-label={translate('desktop.preferences.appFiles')}>{shownPaths.map(([label, path, shown]) => <div className="mac-prefs__root" key={label}><span className="mac-prefs__root-label">{label}</span><code title={shown}>{shown}</code>{path ? <button type="button" className="btn btn-quiet btn-sm" onClick={() => reveal(path)} aria-label={`${hints.revealLabel}: ${label}`}><FolderOpen aria-hidden="true" />{hints.revealLabel}</button> : null}</div>)}</div>
          </section>
        </div>
        {error ? <p className="mac-prefs__error" role="alert">{error}</p> : null}
      </div>
    </> : null}
    {!draft && error ? <p className="mac-prefs__error" role="alert">{error}</p> : null}
  </div></AppModal>;
}
