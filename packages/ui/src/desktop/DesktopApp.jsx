// SPDX-License-Identifier: Apache-2.0
// Cialai desktop shell. The terminal runtime owns its hydration lifecycle and
// is independent from the removed Control business services.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider } from '@mui/material/styles';
import { ToastProvider } from '../components/ui.jsx';
import ContentArea from '../components/ContentArea.jsx';
import { closeCurrentWindow, invoke, isTauri, listen, watchFullscreen } from '../lib/native.js';
import { platform } from '../lib/platform.js';
import { AppearanceContext, useAppearance } from './appearance.js';
import { startAgentMenuPublisher } from './agent-menu.js';
import AgentProfilesDialog from './AgentProfilesDialog.jsx';
import CommandPalette from './CommandPalette.jsx';
import { installDomShortcuts, installNativeMenu } from './menu.js';
import NotchBar from '../notch/NotchBar.jsx';
import { ensureSubscribed as ensureNotchSubscribed, notchActions, onFocusSession, onOpenSettings } from './notch-runtime.js';
import Preferences from './Preferences.jsx';
import BrotoApprovals from './BrotoApprovals.jsx';
import Onboarding, { shouldShowOnboarding } from './Onboarding.jsx';
import PairingDialog from './PairingDialog.jsx';
import Sidebar from './Sidebar.jsx';
import { installShellBridge } from './shell-bridge.js';
import Splash from './Splash.jsx';
import { buildMacTheme } from './theme.macos.js';
import Toolbar from './Toolbar.jsx';
import WindowResizeHandles from './WindowResizeHandles.jsx';
import { TunnelProvider, useTunnel } from './TunnelContext.jsx';
import { useI18n } from './i18n.js';
import { DESKTOP_VIEW_COMPONENTS, desktopViews, getDesktopView, useDesktopViewRoute } from './views.js';
import { windowChrome } from './window-chrome.js';

const BOOT_RUNTIME_LIMIT_MS = 1500;
const BOOT_GROW_TIMEOUT_MS = 1600;
const SPLASH_FADE_MS = 420;
const SIDEBAR_KEY = 'cialai_sidebar';

function readStored(key, fallback = '') {
  try { return localStorage.getItem(key) ?? fallback; } catch (_error) { return fallback; }
}

function writeStored(key, value) {
  try { localStorage.setItem(key, value); } catch (_error) { /* storage unavailable */ }
}

function useEscapeGuard() {
  useEffect(() => {
    if (!windowChrome(platform().os).escapeGuard) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);
}

// Consulta da URL que abre um dialogo ja montado, pelo mesmo mecanismo do
// `?boot=splash`. A medicao de geometria precisa de um jeito estavel de abrir
// a folha sem clicar num rotulo traduzido.
function queryFlag(name) {
  try {
    return new URLSearchParams(window.location.search).get(name);
  } catch (_error) {
    return null;
  }
}

function useBoot() {
  const [boot, setBoot] = useState('splash');
  const [runtimeStatus, setRuntimeStatus] = useState('loading');
  const [splashMounted, setSplashMounted] = useState(true);
  const holdSplash = useRef(new URLSearchParams(window.location.search).get('boot') === 'splash');

  useEffect(() => {
    const readyTimer = setTimeout(() => { invoke('splash_ready').catch(() => {}); }, 40);
    if (holdSplash.current) return () => clearTimeout(readyTimer);
    let cancelled = false;
    const limit = new Promise((resolve) => setTimeout(resolve, BOOT_RUNTIME_LIMIT_MS));
    import('../terminals/runtime.js')
      .then((runtime) => Promise.race([runtime.hydrate(), limit]))
      .then(() => { if (!cancelled) { setRuntimeStatus('ready'); setBoot('grow'); } })
      .catch(() => { if (!cancelled) { setRuntimeStatus('error'); setBoot('grow'); } });
    return () => { cancelled = true; clearTimeout(readyTimer); };
  }, []);

  useEffect(() => {
    if (boot !== 'grow') return undefined;
    let cancelled = false;
    const timeout = new Promise((resolve) => setTimeout(resolve, BOOT_GROW_TIMEOUT_MS));
    Promise.race([invoke('window_grow').catch(() => false), timeout]).then(() => {
      if (!cancelled) setBoot('ready');
    });
    return () => { cancelled = true; };
  }, [boot]);

  useEffect(() => {
    if (boot !== 'ready') return undefined;
    const timer = setTimeout(() => setSplashMounted(false), SPLASH_FADE_MS);
    return () => clearTimeout(timer);
  }, [boot]);

  return { boot, runtimeStatus, splashMounted };
}

function DesktopShell() {
  const { locale } = useI18n();
  const views = useMemo(desktopViews, [locale]);
  const appearance = useAppearance();
  const tunnel = useTunnel();
  const theme = useMemo(() => buildMacTheme(appearance.resolved, { solid: true }), [appearance.resolved]);
  const { view, navigate } = useDesktopViewRoute();
  const viewRef = useRef(view);
  viewRef.current = view;
  const [sidebarHidden, setSidebarHidden] = useState(() => readStored(SIDEBAR_KEY) === 'true');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(() => Boolean(queryFlag('prefs')));
  const [prefsSection, setPrefsSection] = useState(() => {
    const section = queryFlag('prefs');
    return section && section !== '1' ? section : null;
  });
  const [pairOpen, setPairOpen] = useState(() => queryFlag('pair') === '1');
  // Perfis de agentes: `agent` escolhe a ferramenta que o formulário abre
  // marcada, quando quem abre já sabe, como o botão de perfil novo do Codex.
  const [agentsOpen, setAgentsOpen] = useState(() => Boolean(queryFlag('agents')));
  const [agentsAgent, setAgentsAgent] = useState(() => queryFlag('agents'));
  const [onboardingOpen, setOnboardingOpen] = useState(shouldShowOnboarding);
  const { boot, runtimeStatus, splashMounted } = useBoot();
  useEscapeGuard();

  // O terminal selecionado pode montar durante a abertura, com o conteúdo
  // ainda escondido, e aí o foco que ele pede se perde. Quando o conteúdo
  // aparece, ele recebe o teclado, desde que nada mais tenha o foco e a
  // apresentação inicial não esteja na frente.
  const booting = boot === 'splash';
  useEffect(() => {
    if (booting || onboardingOpen) return;
    const focused = document.activeElement;
    if (focused && focused !== document.body) return;
    import('../terminals/runtime.js').then((runtime) => runtime.focusSelected()).catch(() => {});
  }, [booting, onboardingOpen]);

  const toggleSidebar = useCallback(() => {
    setSidebarHidden((hidden) => {
      writeStored(SIDEBAR_KEY, String(!hidden));
      return !hidden;
    });
  }, []);
  const setSidebarHiddenTransient = useCallback((hidden) => setSidebarHidden(Boolean(hidden)), []);
  const reloadData = useCallback(() => {
    if (viewRef.current !== 'terminais') return;
    import('../terminals/browser/runtime.js').then((browser) => browser.reloadActive()).catch(() => {});
  }, []);
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  // `section` só chega de quem pede uma seção, como a barra de IA; o clique
  // da toolbar passa o evento e cai no início.
  const openPreferences = useCallback((section) => {
    setPrefsSection(typeof section === 'string' ? section : null);
    setPrefsOpen(true);
  }, []);
  const openPair = useCallback(() => setPairOpen(true), []);
  const openAgentProfiles = useCallback((agent) => {
    setAgentsAgent(typeof agent === 'string' ? agent : null);
    setAgentsOpen(true);
  }, []);
  const newTerminal = useCallback(() => {
    navigate('terminais');
    import('../terminals/runtime.js').then((runtime) => runtime.requestNewTerminal()).catch(() => {});
  }, [navigate]);
  const newFile = useCallback(() => {
    navigate('terminais');
    import('../terminals/runtime.js').then((runtime) => runtime.requestNewFile()).catch(() => {});
  }, [navigate]);
  const closeWindow = useCallback(() => { closeCurrentWindow().catch(() => {}); }, []);
  const quitApp = useCallback(() => { invoke('app_request_quit').catch(() => {}); }, []);
  const closeActiveTerminalOrWindow = useCallback(() => {
    if (viewRef.current !== 'terminais') { closeWindow(); return; }
    import('../terminals/runtime.js')
      .then((runtime) => { if (!runtime.closeActive()) closeWindow(); })
      .catch(closeWindow);
  }, [closeWindow]);
  // Barra de IA: a barra vive na própria janela, então aqui ficam só os
  // comandos do menu, da paleta e dos atalhos.
  const showNotch = useCallback(() => { notchActions.setVisibility('open').catch(() => {}); }, []);
  const hideNotch = useCallback(() => { notchActions.setVisibility('hidden').catch(() => {}); }, []);
  const toggleNotch = useCallback(() => { notchActions.toggle().catch(() => {}); }, []);
  const completeOnboarding = useCallback((root, options = {}) => {
    setOnboardingOpen(false);
    navigate('terminais');
    import('../terminals/runtime.js').then((runtime) => runtime.openSession(root)).catch(() => {});
    if (options.openPair) setPairOpen(true);
  }, [navigate]);

  const actions = useMemo(() => ({
    navigate, toggleSidebar, reloadData, openPalette, openPreferences, openPair, openAgentProfiles,
    setAppearance: appearance.setMode, newTerminal, newFile,
    closeActiveTerminalOrWindow, closeWindow, quitApp,
    showNotch, hideNotch, toggleNotch,
  }), [navigate, toggleSidebar, reloadData, openPalette, openPreferences, openPair, openAgentProfiles, appearance.setMode, newTerminal, newFile, closeActiveTerminalOrWindow, closeWindow, quitApp, showNotch, hideNotch, toggleNotch]);
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  // Menu, diálogos e mensagens do núcleo seguem o idioma da interface.
  useEffect(() => {
    if (isTauri()) invoke('app_set_locale', { locale }).catch((error) => console.error('[locale]', error));
  }, [locale]);
  useEffect(() => {
    installNativeMenu(actionsRef, views, locale).catch((error) => console.error('[menu]', error));
    return installDomShortcuts(actionsRef, views);
  }, [locale, views]);
  useEffect(() => {
    installShellBridge({ setSidebarHidden: setSidebarHiddenTransient, openPalette, navigate }, { sidebarHidden });
  }, [setSidebarHiddenTransient, openPalette, navigate, sidebarHidden]);
  // Contas do menu que o shell das sessões mostra ao digitar codex ou claude.
  useEffect(() => startAgentMenuPublisher(), []);
  useEffect(() => {
    let disposed = false;
    let off = null;
    watchFullscreen((value) => {
      if (!disposed) document.documentElement.setAttribute('data-fullscreen', value ? 'true' : 'false');
    }).then((release) => { if (disposed) release(); else off = release; }).catch(() => {});
    return () => { disposed = true; off?.(); };
  }, []);

  // A barra de IA pede duas coisas a esta janela: abrir a sessão do estúdio
  // onde um agente roda, pela tag do PTY, e abrir as Preferências na seção
  // dela.
  useEffect(() => { ensureNotchSubscribed(); }, []);
  useEffect(() => {
    const offs = [];
    onFocusSession((tag) => {
      navigate('terminais');
      import('../terminals/runtime.js').then((runtime) => runtime.selectSession?.(tag)).catch(() => {});
    }).then((off) => offs.push(off)).catch(() => {});
    onOpenSettings(() => openPreferences('notch')).then((off) => offs.push(off)).catch(() => {});
    return () => offs.forEach((off) => off && off());
  }, [navigate, openPreferences]);

  // Um programa local pede uma sessao pelo comando `cialai sessao abrir`: a
  // casca leva a tela de Terminais e o runtime abre ou foca a sessao da chave.
  // Pelo `cialai sessao escrever`, manda uma linha ao programa da sessao.
  useEffect(() => {
    if (!isTauri()) return undefined;
    let off = null;
    let disposed = false;
    listen('tunnel://studio', (payload) => {
      // Escrever numa sessao nao muda a tela: a linha vai para o programa da
      // sessao, aberta ou nao, sem tirar a pessoa do que esta fazendo.
      if (payload?.event === 'studio.session.write') {
        import('../terminals/runtime.js').then((runtime) => runtime.writeRequestedSession(payload.data)).catch(() => {});
        return;
      }
      if (payload?.event !== 'studio.session.open') return;
      navigate('terminais');
      import('../terminals/runtime.js').then((runtime) => runtime.openRequestedSession(payload.data)).catch(() => {});
    }).then((release) => { if (disposed) release(); else off = release; }).catch(() => {});
    return () => { disposed = true; off?.(); };
  }, [navigate]);

  const { setAdvancedOpen } = tunnel;
  useEffect(() => {
    const pair = () => setPairOpen(true);
    // Preferências e o painel de acesso levam ao diagnóstico avançado em Dispositivos.
    const diagnostics = () => { setPrefsOpen(false); navigate('dispositivos'); setAdvancedOpen(true); };
    // Os botões de perfil novo das telas de contas abrem o modal Perfis de agentes.
    const agents = (event) => { setPrefsOpen(false); openAgentProfiles(event?.detail?.agent); };
    // Abrir terminal num Broto leva à tela de Terminais com a sessão dele selecionada.
    const brotoSession = (event) => {
      const tag = event?.detail?.tag;
      if (typeof tag !== 'string') return;
      navigate('terminais');
      import('../terminals/runtime.js').then((runtime) => runtime.revealSession(tag)).catch(() => {});
    };
    window.addEventListener('cialai:pair-device', pair);
    window.addEventListener('cialai:network-diagnostics', diagnostics);
    window.addEventListener('cialai:agent-profiles', agents);
    window.addEventListener('cialai:open-broto-session', brotoSession);
    return () => {
      window.removeEventListener('cialai:pair-device', pair);
      window.removeEventListener('cialai:network-diagnostics', diagnostics);
      window.removeEventListener('cialai:agent-profiles', agents);
      window.removeEventListener('cialai:open-broto-session', brotoSession);
    };
  }, [navigate, setAdvancedOpen, openAgentProfiles]);

  const active = getDesktopView(view, views);
  const ViewComponent = DESKTOP_VIEW_COMPONENTS[active.id];
  return (
    <AppearanceContext.Provider value={appearance}>
      <ThemeProvider theme={theme}>
        <CssBaseline enableColorScheme />
        <ToastProvider>
          <div className={`mac-window${sidebarHidden ? ' mac-window--sidebar-hidden' : ''}${boot === 'ready' ? ' is-booted' : ''}${boot === 'splash' ? ' is-booting' : ''}`}>
            <WindowResizeHandles />
            <Sidebar views={views} active={active.id} onNavigate={navigate} hidden={sidebarHidden} tunnelStatus={tunnel.status} onOpenPair={openPair} onOpenPreferences={openPreferences} />
            <div className="mac-main">
              <Toolbar view={active} sidebarHidden={sidebarHidden} onToggleSidebar={toggleSidebar} onOpenPalette={openPalette} onReload={reloadData} appearance={appearance} onOpenPreferences={openPreferences} tunnelStatus={tunnel.status} onOpenPair={openPair} menuActions={actions} views={views} />
              <BrotoApprovals />
              <div className="mac-body">
                <main className="mac-content" id="content"><ContentArea ViewComponent={ViewComponent} viewId={active.id} /></main>
                <NotchBar />
              </div>
            </div>
            <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} views={views} actions={actions} appearance={appearance} />
            <Preferences open={prefsOpen} section={prefsSection} onClose={() => setPrefsOpen(false)} appearance={appearance} />
            <AgentProfilesDialog open={agentsOpen} agent={agentsAgent} onClose={() => setAgentsOpen(false)} onOpenTerminals={() => navigate('terminais')} />
            <PairingDialog open={pairOpen} onClose={() => setPairOpen(false)} onDevices={() => navigate('dispositivos')} />
            {onboardingOpen && boot === 'ready' ? <Onboarding onComplete={completeOnboarding} /> : null}
            {splashMounted ? <Splash status={runtimeStatus} leaving={boot !== 'splash'} /> : null}
          </div>
        </ToastProvider>
      </ThemeProvider>
    </AppearanceContext.Provider>
  );
}

export default function DesktopApp() {
  return <TunnelProvider><DesktopShell /></TunnelProvider>;
}
