// SPDX-License-Identifier: Apache-2.0
import React, { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ArrowDown, ChevronLeft, FolderOpen, MoreHorizontal, Plus, RotateCcw, Settings, UserRound } from 'lucide-react';
import { AppModal, useToast } from '../../components/ui.jsx';
import { hasBridge, invoke } from '../../lib/native.js';
import { intentTerminal, onNavigateBack, onShellIntent, postProjectPicked, postView, requestNavigateBack, takeShellIntent } from '../../lib/shell.js';
import { baseName } from '../files.js';
import { activateTerminal, applicationCursorKeys, blurTerminal, bracketedPaste, changeDirectory, closeSession, closeTerminal, describe, fitAndResize, focusTerminal, getSession, getState, hostTerminal, hydrate, isDemo, launchAgentWhenReady, moveSessionBy, onTerminalFocus, openSession, orderedSessions, pasteText, releaseTerminal, renameSession, renameTerminal, reopen, requestTerminalControl, restart, runningLabel, scrollToBottom, selectSession, sendKey, setInputTransform, setSessionColor, setSessionIcon, setSessionSubtitle, submitText, subscribe, supportsPhoneTerminal, terminalAttaching, terminalHasFocus, togglePinned, viewMounted, watchTail } from '../runtime.js';
import { revealTerminal } from '../runtime.js';
import { phoneRoute, phoneRouteStorage, readPhoneRoute, writePhoneRoute } from '../phone-navigation.js';
import { useRuntimeEvents } from '../hooks.js';
import { sessionAccentStyle } from '../session-accent.js';
import { activeTerminal, sessionSummary, sessionTerminals } from '../session-terminals.js';
import { stepTab, tabState } from '../terminal-tabs.js';
import { TERMINAL_SWIPE_EVENT } from '../touch-scroll.js';
import ActivityIndicator from './ActivityIndicator.jsx';
import SessionIcon from './SessionIcon.jsx';
import PhoneComposer from './PhoneComposer.jsx';
import PhoneKeyboardSheet from './PhoneKeyboardSheet.jsx';
import PhoneKeybar from './PhoneKeybar.jsx';
import PhoneQuickCommands from './PhoneQuickCommands.jsx';
import { keyboardPrefsStorage, readKeyboardPrefs, writeKeyboardPrefs } from '../keyboard-prefs.js';
import { MODIFIERS } from '../key-encoder.js';
import { bindSessionKeys, sessionKeyController } from '../special-keys.js';
import PhoneSessionMenu from './PhoneSessionMenu.jsx';
import AgentProfiles from './AgentProfiles.jsx';
import { NameDialog, Sheet } from './dialogs.jsx';
import DirectoryBrowser from './DirectoryBrowser.jsx';
import NewSessionFlow from './NewSessionFlow.jsx';
import PhoneSessionCard, { PhoneSessionSkeleton } from './PhoneSessionCard.jsx';
import { SearchInput, SegmentedControl } from '../../mobile/ui.jsx';
import { countSessions, filterSessions, sessionPhase } from '../phone-session-list.js';
import PhoneFiles from './PhoneFiles.jsx';
import PhoneBrotoPairing from './PhoneBrotoPairing.jsx';
import PhoneTabs from './PhoneTabs.jsx';
import { PhoneNewTabSheet, PhoneSettingsSheet, PhoneTabActionsSheet } from './PhoneTabSheets.jsx';
import { terminalLook } from './TerminalChips.jsx';
import { getLocale, translate, useI18n } from '../../shared/i18n.js';

// Vibração curta nas teclas, onde o WebView oferece: Android sim, iOS não.
const canVibrate = () => typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
const modifierLabels = { ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', meta: 'Meta' };
const ATTACH_WAIT_MS = 10000;

// Estados em que fechar a aba interrompe trabalho: pede confirmação.
const BUSY_TAB_STATES = new Set(['approval', 'working', 'running']);

// O terminal ativo da sessao aberta, pela tag. O deslizar para os lados chega
// do tratador de toque do runtime como evento de DOM e troca de aba.
function PhoneTerminal({ terminal, visible, onTakeControl, onPress, onSwipe }) {
  const host = useRef(null);
  const scroll = useRef(null);
  const swipe = useRef(onSwipe);
  swipe.current = onSwipe;
  useEffect(() => {
    const element = scroll.current;
    if (!element) return undefined;
    const handle = (event) => swipe.current?.(event.detail?.direction);
    element.addEventListener(TERMINAL_SWIPE_EVENT, handle);
    return () => element.removeEventListener(TERMINAL_SWIPE_EVENT, handle);
  }, []);
  const [tail, setTail] = useState({ detached: false, fresh: false });
  useEffect(() => watchTail(terminal.id, setTail), [terminal.id]);
  useEffect(() => {
    hostTerminal(terminal.id, host.current);
    const observer = new ResizeObserver(() => fitAndResize(terminal.id));
    observer.observe(host.current);
    const resize = () => fitAndResize(terminal.id);
    window.visualViewport?.addEventListener('resize', resize);
    return () => { observer.disconnect(); window.visualViewport?.removeEventListener('resize', resize); releaseTerminal(terminal.id); };
  }, [terminal.id]);
  useEffect(() => { if (visible) fitAndResize(terminal.id); }, [terminal.id, terminal.status, visible]);
  // Carregamento por cima do terminal até ele ficar acessível. Um computador
  // que não responde a medida não prende a tela: o aviso de outro aparelho
  // volta depois do prazo.
  const attaching = terminalAttaching(terminal.id);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    setWaited(false);
    if (!attaching) return undefined;
    const timer = setTimeout(() => setWaited(true), ATTACH_WAIT_MS);
    return () => clearTimeout(timer);
  }, [terminal.id, attaching]);
  const loading = attaching && !waited;
  return <div className="phone-terminal__scroll" ref={scroll}>
    <div className="phone-terminal__host" aria-hidden={!visible} inert={visible ? undefined : ''} ref={host} />
    {visible && tail.detached && <button type="button" className={`phone-terminal__tail${tail.fresh ? ' is-fresh' : ''}`} onPointerDown={onPress} onClick={() => { scrollToBottom(terminal.id); onPress(null, true); }}><ArrowDown size={15} aria-hidden="true" />{translate(tail.fresh ? 'terminal.phone.newOutput' : 'terminal.phone.backToEnd')}</button>}
    {loading && <div className="phone-terminal__loading" role="status">
      <span className="phone-terminal__spinner" aria-hidden="true" />
      <p>{translate('terminal.phone.opening')}</p>
    </div>}
    {!loading && !visible && terminal.status === 'running' && <div className="phone-terminal__ownership" role="status">
      <h2>{translate('terminal.phone.otherDeviceTitle')}</h2>
      <p>{translate('terminal.phone.otherDeviceDescription')}</p>
      <button type="button" className="phone-terminal__take-control" onClick={onTakeControl}>{translate('terminal.phone.takeControl')}</button>
    </div>}
  </div>;
}

export default function PhoneWorkbench() {
  useI18n();
  const notify = useToast();
  // Sessão nova em tela cheia; `path` vem preenchido quando o pedido do
  // aplicativo já trouxe a pasta, e o fluxo começa na etapa do agente.
  const [picker, setPicker] = useState(null);
  // Pasta pedida pela tela Projetos do aplicativo para virar atalho.
  const [pickProject, setPickProject] = useState(false);
  // Sessões à espera de confirmação para encerrar ou reiniciar. A confirmação
  // aparece na própria lista, sem abrir o terminal antes.
  const [closeFor, setCloseFor] = useState(null);
  const [restartFor, setRestartFor] = useState(null);
  const [composing, setComposing] = useState(false);
  // Teclado especial e comandos rapidos: um painel de cada vez, e nunca o
  // teclado especial junto com o do aparelho.
  const [keysOpen, setKeysOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [keyboardPrefs, setKeyboardPrefs] = useState(() => readKeyboardPrefs(keyboardPrefsStorage()));
  const [keyState, setKeyState] = useState({ armed: {}, mode: 'oneShot', any: false });
  // Sessão cujo menu de ações está aberto, o pedido de nome em curso e a
  // sessão que está trocando de pasta pelo navegador de pastas.
  const [menuFor, setMenuFor] = useState(null);
  const [nameRequest, setNameRequest] = useState(null);
  const [folderFor, setFolderFor] = useState(null);
  const [profiles, setProfiles] = useState(false);
  // Sessão que vai receber o agente numa conta escolhida.
  const [launchFor, setLaunchFor] = useState(null);
  // QR de Broto que a câmera da casca leu, com o id do pedido dela.
  const [brotoQr, setBrotoQr] = useState(null);
  // Abas: a sessão que vai ganhar uma aba nova, a aba cujas ações o toque
  // longo abriu, a aba à espera de confirmação para fechar e as preferências.
  const [tabMenuFor, setTabMenuFor] = useState(null);
  const [tabActionsFor, setTabActionsFor] = useState(null);
  const [closeTabFor, setCloseTabFor] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  // A entrada dos cards anima só quando a lista chega; depois disso, filtro e
  // busca trocam os cards sem animação.
  const [settled, setSettled] = useState(false);
  const [route, navigate] = useReducer(phoneRoute, undefined, () => readPhoneRoute(phoneRouteStorage()));
  useRuntimeEvents(['sessions', 'viewport', 'theme', 'terminals']);
  const { hydrated } = getState();
  const sessions = orderedSessions();
  const selected = getSession(route.sessionId);
  // A tela da sessao mostra o terminal ativo dela; teclas, colagem e
  // controle vao para ele, pela tag.
  const selectedTerminal = selected ? activeTerminal(selected) : null;
  const pane = selected ? route.pane : 'list';
  const heading = useRef(null);
  // O teclado do iPhone so abre pelo toque no terminal. Um botao da fileira
  // guarda no toque se o terminal tinha o foco e o devolve depois de enviar,
  // entao o teclado aberto continua aberto e o fechado continua fechado.
  const focused = useRef(false);
  const press = (event, restore = false) => {
    if (event) { focused.current = terminalHasFocus(selectedTerminal?.id); return; }
    if (restore && focused.current && selected) focusTerminal(selectedTerminal.id);
  };
  useEffect(() => { heading.current?.focus(); }, [pane]);
  useEffect(() => { writePhoneRoute(phoneRouteStorage(), route); }, [route]);
  // A casca mostra a barra dela so na lista; a previa conta como arquivos.
  useEffect(() => { postView(pane === 'list' ? 'list' : pane === 'terminal' ? 'terminal' : 'files'); }, [pane]);
  useEffect(() => {
    if (!hydrated || settled) return undefined;
    const timer = setTimeout(() => setSettled(true), 400);
    return () => clearTimeout(timer);
  }, [hydrated, settled]);
  // O voltar do aparelho fecha antes a tela cheia que estiver aberta.
  useEffect(() => onNavigateBack(() => {
    if (brotoQr) setBrotoQr(null);
    else if (settingsOpen) setSettingsOpen(false);
    else if (tabMenuFor) setTabMenuFor(null);
    else if (tabActionsFor) setTabActionsFor(null);
    else if (quickOpen) setQuickOpen(false);
    else if (keysOpen) setKeysOpen(false);
    else if (picker) setPicker(null);
    else if (folderFor) setFolderFor(null);
    else if (pickProject) { setPickProject(false); requestNavigateBack(); }
    else if (pane === 'list') requestNavigateBack();
    else navigate({ type: 'back' });
  }), [pane, picker, folderFor, pickProject, keysOpen, quickOpen, brotoQr, settingsOpen, tabMenuFor, tabActionsFor]);
  // Rota restaurada depois de recarregar: a sessao aparece com a hidratacao.
  useEffect(() => { if (selected) selectSession(selected.id); }, [selected?.id]);
  useEffect(() => {
    // Pedido da casca, consumido uma vez: o do Inicio chega com a pagina, e o
    // do toque num aviso pode chegar com ela ja aberta.
    const applyIntent = () => {
      const intent = takeShellIntent();
      if (!intent) return;
      if (intent.kind === 'profiles') setProfiles(true);
      // O toque num aviso de aba abre a aba; tag desconhecida cai na sessão.
      else if (intent.kind === 'session' && getSession(intent.sessionId)) {
        const tag = intentTerminal(intent, sessionTerminals(getSession(intent.sessionId)));
        if (!tag || !revealTerminal(tag)) selectSession(intent.sessionId);
        navigate({ type: 'select', id: intent.sessionId });
      }
      // A pasta do pedido só preenche o fluxo: a sessão abre no toque final.
      else if (intent.kind === 'new-session') setPicker({ path: typeof intent.cwd === 'string' ? intent.cwd : '' });
      else if (intent.kind === 'pick-project') setPickProject(true);
      else if (intent.kind === 'broto-qr') setBrotoQr({ id: intent.id, payload: intent.payload });
    };
    let hydrated = false;
    hydrate().then(() => { hydrated = true; applyIntent(); }).catch((error) => notify(error.message, 'warning'));
    const offIntent = onShellIntent(() => { if (hydrated) applyIntent(); });
    viewMounted(true);
    const off = subscribe((event) => { if (event.type === 'error') notify(event.message, 'warning'); });
    return () => { off(); offIntent(); viewMounted(false); };
  }, [notify]);
  const available = hasBridge() || isDemo();
  const supported = supportsPhoneTerminal();
  const terminalVisible = isDemo() || Boolean(selectedTerminal?.viewport?.owned) || ['exited', 'error'].includes(selectedTerminal?.status);
  const open = (id) => { selectSession(id); navigate({ type: 'select', id }); };
  const interactive = Boolean(selected) && selectedTerminal.status === 'running' && terminalVisible;
  // Um controlador por sessao aberta: modificadores armados, sequencias e
  // repeticao num lugar so. O que o teclado nativo digita passa por ele no
  // caminho para o PTY.
  const keySessionId = pane === 'terminal' ? selectedTerminal?.id : null;
  const controller = useMemo(() => (keySessionId ? sessionKeyController(keySessionId, {
    sendKey, applicationCursorKeys, vibrate: canVibrate() ? (ms) => navigator.vibrate(ms) : null,
  }) : null), [keySessionId]);
  useEffect(() => (controller ? bindSessionKeys(controller, keySessionId, { setInputTransform, onState: setKeyState }) : undefined),
    [controller, keySessionId]);
  useEffect(() => {
    controller?.setMode(keyboardPrefs.modifierMode);
    controller?.setHaptics(keyboardPrefs.haptics);
  }, [controller, keyboardPrefs.modifierMode, keyboardPrefs.haptics]);
  // Sair do terminal fecha os paineis; trocar de sessao comeca sem
  // modificador armado, porque o controlador e outro.
  useEffect(() => {
    if (keySessionId) return;
    setKeysOpen(false);
    setQuickOpen(false);
  }, [keySessionId]);
  // O teclado do aparelho subiu pelo toque no terminal: o especial fecha. Os
  // modificadores armados continuam e valem para o proximo caractere.
  useEffect(() => (keySessionId ? onTerminalFocus(keySessionId, () => setKeysOpen(false)) : undefined), [keySessionId, selectedTerminal?.status]);
  // Exibicao automatica, uma vez por entrada na sessao, e so com o teclado do
  // aparelho fechado.
  const autoOpened = useRef(null);
  useEffect(() => {
    if (!keySessionId || !interactive || !keyboardPrefs.autoOpen) return;
    if (autoOpened.current === keySessionId) return;
    autoOpened.current = keySessionId;
    if (!terminalHasFocus(keySessionId)) setKeysOpen(true);
  }, [keySessionId, interactive, keyboardPrefs.autoOpen]);
  useEffect(() => { if (!keySessionId) autoOpened.current = null; }, [keySessionId]);
  const openKeys = () => {
    if (keysOpen) { setKeysOpen(false); return; }
    // Com o painel aberto o teclado do aparelho fica fechado: nenhuma tecla
    // do painel devolve o foco ao terminal.
    focused.current = false;
    blurTerminal(selectedTerminal.id);
    setQuickOpen(false);
    setKeysOpen(true);
  };
  const openQuick = () => {
    blurTerminal(selectedTerminal.id);
    setKeysOpen(false);
    setQuickOpen(true);
  };
  const nativeKeyboard = () => {
    setKeysOpen(false);
    focusTerminal(selectedTerminal.id);
  };
  const updateKeyboardPrefs = (next) => setKeyboardPrefs(writeKeyboardPrefs(keyboardPrefsStorage(), next));
  const armedLabel = MODIFIERS.filter((name) => keyState.armed?.[name]).map((name) => modifierLabels[name]).join(' ');
  async function deliverQuick(command, enter) {
    const sent = await submitText(selectedTerminal.id, command, { enter });
    if (!sent) notify(translate('terminal.phone.composer.notSent'), 'warning');
    return sent;
  }
  async function paste() {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) { notify(translate('terminal.phone.clipboardEmpty'), 'warning'); return; }
      pasteText(selectedTerminal.id, text);
      press(null, true);
    } catch (_error) {
      notify(translate('terminal.phone.clipboardDenied'), 'warning');
    }
  }
  const phaseOf = (session) => sessionPhase(describe(sessionSummary(session).terminal));
  const filtered = filterSessions(sessions, { query, filter, phaseOf });
  const activeCount = countSessions(sessions, 'active', phaseOf);
  const countLabel = translate(sessions.length === 1 ? 'terminal.phone.sessionCountOne' : 'terminal.phone.sessionCountMany', { count: sessions.length.toLocaleString(getLocale()) });
  const title = pane === 'list' ? translate('terminal.phone.terminals') : pane === 'files' ? translate('terminal.phone.files') : pane === 'preview' ? route.path.split('/').at(-1) : selected.name;
  const status = pane === 'terminal' ? describe(selectedTerminal) : null;
  const subtitle = pane === 'list' ? null : pane === 'terminal' ? status.label : selected.name;
  const subtitleTone = status?.tone === 'busy' ? ' is-busy' : status?.tone === 'bad' ? ' is-bad' : '';
  // Com uma sessão aberta, o cabeçalho e o painel dela ficam no tom da sessão,
  // como o cabeçalho do computador: botões, barra de teclas e indicador. A
  // lista continua no rosa do Cialai.
  const inSession = pane !== 'list' && Boolean(selected);
  // Cria a pasta do perfil e abre um terminal já nele, para o login ser feito
  // pelo próprio programa. Nenhuma credencial passa pelo Cialai.
  async function createProfile(request, name) {
    try {
      const id = await invoke('agent_profile_create', { agent: request.agent, name });
      request.reload?.();
      const sessionId = openSession(getState().selected?.cwd || sessions[0]?.cwd || '');
      if (!sessionId) return;
      open(sessionId);
      await launchAgentWhenReady(sessionId, request.agent, id);
    } catch (error) {
      notify(error.message, 'warning');
    }
  }

  // Cada ação do menu roda aqui, com o mesmo efeito do menu do computador.
  // Renomear e trocar o subtítulo não tocam no processo da sessão.
  async function runSessionAction(kind, session, value) {
    if (kind === 'rename') { setNameRequest({ kind: 'rename', sessionId: session.id, title: translate('terminal.menu.renameSession'), initial: session.name, required: true, confirmLabel: translate('terminal.common.save') }); return; }
    if (kind === 'subtitle') { setNameRequest({ kind: 'subtitle', sessionId: session.id, title: translate('terminal.menu.subtitleTitle'), description: translate('terminal.menu.subtitleDescription'), initial: session.subtitle, placeholder: translate('terminal.menu.subtitlePlaceholder'), confirmLabel: translate('terminal.common.save') }); return; }
    if (kind === 'color') { setSessionColor(session.id, value); return; }
    if (kind === 'icon') { setSessionIcon(session.id, value); return; }
    if (kind === 'pin') { togglePinned(session.id); return; }
    if (kind === 'up') { moveSessionBy(session.id, -1); return; }
    if (kind === 'down') { moveSessionBy(session.id, 1); return; }
    if (kind === 'tab') { setTabMenuFor(session.id); return; }
    if (kind === 'clone') { const id = openSession(session.cwd); if (id) open(id); return; }
    if (kind === 'directory') { setFolderFor(session); return; }
    if (kind === 'launch') { setLaunchFor(session); return; }
    if (kind === 'copy') {
      try { await navigator.clipboard.writeText(session.cwd); notify(translate('terminal.common.pathCopied'), 'success'); }
      catch (_error) { notify(translate('terminal.common.copyFailed'), 'warning'); }
      return;
    }
    if (kind === 'restart') { setRestartFor(session); return; }
    if (kind === 'close') { setCloseFor(session); }
  }

  async function endSession() {
    const target = closeFor;
    if (!target) return;
    setClosing(true);
    try {
      await closeSession(target.id);
      setCloseFor(null);
      if (route.sessionId === target.id && !getSession(target.id)) navigate({ type: 'reset' });
    } catch (error) { notify(error.message, 'warning'); }
    finally { setClosing(false); }
  }

  async function restartSession() {
    const target = restartFor;
    if (!target) return;
    setClosing(true);
    try { await restart(target.id); setRestartFor(null); }
    catch (error) { notify(error.message, 'warning'); }
    finally { setClosing(false); }
  }

  // Abas da sessão aberta. A troca pelo runtime já devolve na hora a
  // concessão de vista da aba anterior, para o computador recuperar o tamanho
  // dela. A sessão de um Broto continua com um terminal só, sem pílulas.
  const tabs = selected ? sessionTerminals(selected) : [];
  const showTabs = Boolean(selected) && !selected.deviceId;
  const swipeTab = (direction) => {
    const session = getSession(route.sessionId);
    if (!session || session.deviceId) return;
    const next = stepTab(sessionTerminals(session), activeTerminal(session)?.id, direction);
    if (next) activateTerminal(next);
  };
  const tabActionsSession = tabActionsFor ? getSession(tabActionsFor.sessionId) : null;
  const tabActionsTerminal = tabActionsSession ? sessionTerminals(tabActionsSession).find((terminal) => terminal.id === tabActionsFor.terminalId) || null : null;
  function renameTab(terminal) {
    const session = getSession(terminal.sessionId);
    setTabActionsFor(null);
    setNameRequest({
      kind: 'tab',
      terminalId: terminal.id,
      title: translate('terminal.phone.renameTab'),
      description: translate('terminal.phone.renameTabDescription'),
      initial: terminal.customTitle ? terminal.title : '',
      placeholder: terminalLook(terminal, session?.cwd).title,
      confirmLabel: translate('terminal.common.save'),
    });
  }
  // Fechar a última aba fecha a sessão e vale a confirmação dela. Uma aba
  // trabalhando pede confirmação; parada, fecha direto. A biometria do
  // `pty_kill` continua pedindo sempre na casca.
  function requestCloseTab(terminal) {
    setTabActionsFor(null);
    const session = getSession(terminal.sessionId);
    if (!session) return;
    if (sessionTerminals(session).length <= 1) { setCloseFor(session); return; }
    if (BUSY_TAB_STATES.has(tabState(terminal).state)) {
      setCloseTabFor({ id: terminal.id, name: terminalLook(terminal, session.cwd).title, running: runningLabel(terminal)?.text || '' });
      return;
    }
    closeTerminal(terminal.id).catch((error) => notify(error.message, 'warning'));
  }
  async function endTab() {
    const target = closeTabFor;
    if (!target) return;
    setClosing(true);
    try { await closeTerminal(target.id); setCloseTabFor(null); }
    catch (error) { notify(error.message, 'warning'); }
    finally { setClosing(false); }
  }
  return <div className={`view active phone-terminal phone-terminal--${pane}`} id="view-terminais">
    {/* Embrulho sem caixa: os filhos seguem no fluxo da coluna, e as folhas e
        telas cheias de baixo ficam fora do tom da sessão. */}
    <div className={`phone-terminal__body${inSession ? ' session-scope' : ''}`} style={inSession ? sessionAccentStyle(selected) : undefined}>
    <div className="phone-terminal__toolbar">
      {pane !== 'list' && <button type="button" className="mac-tool phone-terminal__back" aria-label={translate(pane === 'terminal' ? 'terminal.phone.backSessions' : pane === 'files' ? 'terminal.phone.backTerminal' : 'terminal.phone.backFiles')} onClick={() => navigate({ type: 'back' })}><ChevronLeft size={26} /></button>}
      <div className="phone-terminal__heading"><div className="phone-terminal__title">{pane === 'terminal' ? <SessionIcon session={selected} size={20} className="phone-terminal__icon" /> : null}<h1 tabIndex={-1} ref={heading}>{title}</h1></div>{subtitle ? <span className={subtitleTone.trim() || undefined}>{status ? <ActivityIndicator tone={status.tone} animated={status.animated} className="phone-terminal__activity" /> : <SessionIcon session={selected} size={14} className="phone-terminal__icon" />}{subtitle}</span> : null}</div>
      {pane === 'list' && <div className="phone-terminal__actions">
        <button type="button" className="mac-tool phone-terminal__settings" aria-label={translate('terminal.phone.settings')} title={translate('terminal.phone.settings')} onClick={() => setSettingsOpen(true)}><Settings size={22} /></button>
        <button type="button" className="mac-tool" disabled={!available} aria-label={translate('terminal.profiles.title')} title={translate('terminal.profiles.title')} onClick={() => setProfiles(true)}><UserRound size={22} /></button>
        <button type="button" className="mac-tool phone-terminal__new-icon" disabled={!available} aria-label={translate('terminal.session.new')} onClick={() => setPicker({ path: '' })}><Plus size={24} /></button>
      </div>}
      {pane === 'terminal' && <div className="phone-terminal__actions">
        <button type="button" className="mac-tool" disabled={!supported || Boolean(selected.deviceId) || selectedTerminal.status !== 'running'} aria-label={translate('terminal.phone.sessionFiles')} onClick={() => navigate({ type: 'files' })}><FolderOpen size={22} /></button>
        <button type="button" className="mac-tool" aria-label={translate('terminal.session.actionsFor', { name: selected.name })} title={translate('terminal.session.actionsFor', { name: selected.name })} onClick={() => setMenuFor(selected)}><MoreHorizontal size={22} /></button>
      </div>}
    </div>
    {!available && <p className="phone-terminal__notice">{translate('terminal.common.desktopOnly')}</p>}
    {pane === 'list' ? <>
      <div className="phone-terminal__filters">
        <SearchInput value={query} onChange={setQuery} placeholder={translate('terminal.session.searchPlaceholder')} label={translate('terminal.phone.searchSessions')} />
        <SegmentedControl
          label={translate('terminal.phone.filterLabel')}
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: translate('terminal.phone.filter.all') },
            { value: 'active', label: translate('terminal.phone.filter.active'), count: hydrated ? activeCount : undefined },
            { value: 'finished', label: translate('terminal.phone.filter.finished') },
          ]}
        />
      </div>
      <div className={`phone-terminal__sessions${settled ? ' is-settled' : ''}`} aria-label={`${translate('terminal.phone.terminalSessions')}, ${countLabel}`} aria-busy={!hydrated || undefined}>
        {hydrated ? filtered.map((session) => <PhoneSessionCard key={session.id} session={session} onSelect={open} onMenu={setMenuFor} onClose={setCloseFor} />) : null}
        {!hydrated && <>
          <span className="sr-only" role="status">{translate('terminal.phone.loadingSessions')}</span>
          <PhoneSessionSkeleton /><PhoneSessionSkeleton /><PhoneSessionSkeleton />
        </>}
        {hydrated && sessions.length > 0 && !filtered.length && <div className="phone-terminal__empty"><p>{translate(query.trim() ? 'terminal.phone.noSessionsFound' : 'terminal.phone.noSessionsInFilter')}</p></div>}
        {hydrated && available && !sessions.length && <div className="phone-terminal__empty"><h2>{translate('terminal.session.noneOpen')}</h2><p>{translate('terminal.phone.emptyDescription')}</p></div>}
      </div>
      {available && <div className="phone-terminal__quick">
        <button type="button" className="phone-terminal__quick-button" onClick={() => setPicker({ path: '' })}><Plus size={20} strokeWidth={2.2} aria-hidden="true" />{translate('terminal.session.new')}</button>
      </div>}
    </> : pane === 'terminal' ? <>
      {!supported && <p className="phone-terminal__notice" role="status">{translate('terminal.phone.updateDesktop')}</p>}
      {supported && showTabs && tabs.length > 1 && <PhoneTabs session={selected} onActivate={activateTerminal} onAdd={() => setTabMenuFor(selected.id)}
        onActions={(terminal) => setTabActionsFor({ sessionId: selected.id, terminalId: terminal.id })} />}
      {supported && <PhoneTerminal key={selectedTerminal.id} terminal={selectedTerminal} visible={terminalVisible} onPress={press} onSwipe={swipeTab} onTakeControl={() => requestTerminalControl(selectedTerminal.id).catch(error => notify(error.message, 'warning'))} />}
      {supported && showTabs && tabs.length > 1 && <p className="phone-tabs__caption" aria-hidden="true">{translate('terminal.phone.tabCaption', { index: (tabs.indexOf(selectedTerminal) + 1).toLocaleString(getLocale()), count: tabs.length.toLocaleString(getLocale()) })}</p>}
      {supported && <PhoneComposer
        open={composing}
        sessionId={selected.id}
        interactive={interactive}
        bracketed={bracketedPaste(selectedTerminal.id)}
        onClose={() => setComposing(false)}
        onSubmit={async (text, options) => {
          const sent = await submitText(selectedTerminal.id, text, options);
          if (!sent) notify(translate('terminal.phone.composer.notSent'), 'warning');
          return sent;
        }}
      />}
      {['exited', 'error', 'disconnected'].includes(selectedTerminal.status) && <p className={`phone-terminal__notice${selectedTerminal.status === 'error' || (selectedTerminal.status === 'exited' && selectedTerminal.exitCode !== 0) ? ' is-bad' : ''}`} role="status">{selectedTerminal.error || describe(selectedTerminal).label}</p>}
      {['exited', 'error'].includes(selectedTerminal.status) && <button type="button" className="btn btn-ghost" onClick={() => reopen(selectedTerminal.id)}><RotateCcw size={16} />{translate('terminal.phone.reopenTerminal')}</button>}
      {supported && controller && <PhoneKeyboardSheet
        open={keysOpen}
        controller={controller}
        state={keyState}
        interactive={interactive}
        prefs={keyboardPrefs}
        onPrefsChange={updateKeyboardPrefs}
        canVibrate={canVibrate()}
        onPaste={paste}
        onNativeKeyboard={nativeKeyboard}
        onClose={() => setKeysOpen(false)}
      />}
      {supported && controller && !keysOpen && <PhoneKeybar
        controller={controller}
        interactive={interactive}
        keysOpen={keysOpen}
        armed={keyState.any}
        armedLabel={armedLabel}
        onPress={press}
        onCompose={() => { setKeysOpen(false); setComposing(true); }}
        onKeys={openKeys}
        onQuick={openQuick}
      />}
      {supported && <PhoneQuickCommands
        open={quickOpen}
        interactive={interactive}
        onClose={() => setQuickOpen(false)}
        onInsert={(command) => deliverQuick(command, false)}
        onRun={(command) => deliverQuick(command, true)}
      />}
    </> : <PhoneFiles key={selected.id} session={selected} path={route.path} preview={pane === 'preview'} onPreview={path => navigate({ type: 'preview', path })} />}
    </div>
    {picker && <NewSessionFlow initialPath={picker.path} onClose={() => setPicker(null)} onNotify={notify}
      onOpen={(id) => { setPicker(null); open(id); }} />}
    {pickProject && <DirectoryBrowser
      title={translate('terminal.browser.addProject')}
      onClose={() => { setPickProject(false); try { requestNavigateBack(); } catch (_error) { /* sem casca */ } }}
      onConfirm={(path) => {
        setPickProject(false);
        try { postProjectPicked(path, baseName(path)); } catch (error) { notify(error.message, 'warning'); }
      }}
    />}
    {folderFor && <DirectoryBrowser
      startPath={folderFor.cwd}
      title={translate('terminal.session.changeFolderTitle')}
      confirmLabel={translate('terminal.menu.changeFolder')}
      onClose={() => setFolderFor(null)}
      onConfirm={(path) => {
        const session = folderFor;
        setFolderFor(null);
        if (!path || path === session.cwd) return;
        // Trocar a pasta encerra o processo da sessão: a confirmação é a
        // própria escolha, feita numa tela à parte e com o caminho à vista.
        changeDirectory(session.id, path).catch(error => notify(error.message, 'warning'));
      }}
    />}
    <Sheet
      open={profiles}
      title={translate('terminal.profiles.title')}
      onClose={() => setProfiles(false)}
      actions={<button type="button" className="btn btn-ghost" onClick={() => setProfiles(false)}>{translate('terminal.phone.composer.close')}</button>}
    >
      <AgentProfiles
        onCreate={(agent, reload) => setNameRequest({ kind: 'profile', agent, reload, title: translate('terminal.profiles.createTitle'), description: translate('terminal.profiles.createDescription'), required: true, confirmLabel: translate('terminal.profiles.create') })}
      />
    </Sheet>
    <Sheet
      open={Boolean(launchFor)}
      title={translate('terminal.profiles.launchHere')}
      onClose={() => setLaunchFor(null)}
      actions={<button type="button" className="btn btn-ghost" onClick={() => setLaunchFor(null)}>{translate('terminal.common.cancel')}</button>}
    >
      <AgentProfiles onSelected={(profile) => {
        const session = launchFor;
        setLaunchFor(null);
        const terminal = session ? activeTerminal(session) : null;
        if (!terminal || terminal.ptyId == null) return;
        invoke('pty_launch_agent', { id: terminal.ptyId, agent: profile.agent, profile: profile.id })
          .catch(error => notify(error.message, 'warning'));
      }} />
    </Sheet>
    <PhoneBrotoPairing request={brotoQr} onClose={() => setBrotoQr(null)} />
    <PhoneNewTabSheet session={tabMenuFor ? getSession(tabMenuFor) : null} onClose={() => setTabMenuFor(null)} />
    <PhoneTabActionsSheet session={tabActionsSession} terminal={tabActionsTerminal} onClose={() => setTabActionsFor(null)} onRename={renameTab} onCloseTab={requestCloseTab} />
    <PhoneSettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    <PhoneSessionMenu
      session={menuFor}
      open={Boolean(menuFor)}
      onClose={() => setMenuFor(null)}
      onAction={runSessionAction}
    />
    <NameDialog
      request={nameRequest}
      onCancel={() => setNameRequest(null)}
      onConfirm={(value) => {
        const request = nameRequest;
        setNameRequest(null);
        if (!request) return;
        if (request.kind === 'rename') renameSession(request.sessionId, value);
        else if (request.kind === 'tab') renameTerminal(request.terminalId, value);
        else if (request.kind === 'profile') createProfile(request, value);
        else setSessionSubtitle(request.sessionId, value);
      }}
    />
    <AppModal open={Boolean(closeFor)} title={translate('terminal.phone.closeNamed', { name: closeFor?.name })} onClose={() => { if (!closing) setCloseFor(null); }} footer={<>
      <button type="button" className="btn btn-ghost" autoFocus disabled={closing} onClick={() => setCloseFor(null)}>{translate('terminal.common.cancel')}</button>
      <button type="button" className="btn btn-danger" disabled={closing} onClick={endSession}>{translate(closing ? 'terminal.phone.closing' : 'terminal.menu.closeSession')}</button>
    </>}><p>{translate('terminal.phone.closeDescription')}</p></AppModal>
    <AppModal open={Boolean(restartFor)} title={translate('terminal.phone.restartNamed', { name: restartFor?.name })} onClose={() => { if (!closing) setRestartFor(null); }} footer={<>
      <button type="button" className="btn btn-ghost" autoFocus disabled={closing} onClick={() => setRestartFor(null)}>{translate('terminal.common.cancel')}</button>
      <button type="button" className="btn btn-danger" disabled={closing} onClick={restartSession}>{translate(closing ? 'terminal.phone.restarting' : 'terminal.menu.restartTerminal')}</button>
    </>}><p>{translate('terminal.phone.restartDescription')}</p></AppModal>
    <AppModal open={Boolean(closeTabFor)} title={translate('terminal.phone.closeTabNamed', { name: closeTabFor?.name })} onClose={() => { if (!closing) setCloseTabFor(null); }} footer={<>
      <button type="button" className="btn btn-ghost" autoFocus disabled={closing} onClick={() => setCloseTabFor(null)}>{translate('terminal.common.cancel')}</button>
      <button type="button" className="btn btn-danger" disabled={closing} onClick={endTab}>{translate(closing ? 'terminal.phone.closingTab' : 'terminal.phone.closeTab')}</button>
    </>}><p>{closeTabFor?.running ? translate('terminal.phone.closeTabBusy', { running: closeTabFor.running }) : translate('terminal.phone.closeDescription')}</p></AppModal>
  </div>;
}
