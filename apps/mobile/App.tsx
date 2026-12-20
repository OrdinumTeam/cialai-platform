import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, Platform, StyleSheet, useColorScheme, View } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import { StatusBar } from 'expo-status-bar';

import {
  addListener as addTunnelListener,
  closeDesktop,
  connect,
  forgetDesktop as forgetTunnelDesktop,
  notifyForeground,
  setKeepAliveText,
  notifyHealthy,
  notifyNetworkChange,
  openDesktop as openTunnelDesktop,
  setLogLevel as setNativeLogLevel,
  status,
  version as coreVersion,
  type LogLevel,
  type PairResult,
  type PathKind,
  type TorProgress,
  type Transport,
  type TunnelStatus
} from 'cialai-tunnel';

import { authenticateWithDevice, BIOMETRIC_STORAGE_KEY, BiometricSession, normalizeBiometricPolicy, type BiometricPolicy } from './src/auth/biometrics';
import { getAppVersion } from './src/config/env';
import { validateControlUrl } from './src/config/url';
import {
  deleteDeviceToken,
  emptyDesktopStore,
  findDesktop,
  loadDesktopStore,
  markDesktopUsed,
  readDeviceToken,
  recordPair,
  recordTransport,
  removeDesktop,
  renameDesktop,
  saveDesktopStore,
  saveDeviceToken,
  type DesktopEntry,
  type DesktopStore
} from './src/desktops/store';
import { hydrateLocale, useI18n } from './src/i18n';
import { watchPairLinks } from './src/links/incoming';
import type { PairLink } from './src/links/pair-link';
import { checkControlHealth, HEALTH_RECHECK_TIMEOUT_MS } from './src/network/health';
import { RequestGate } from './src/network/request-gate';
import type { DashboardMessage, ShellIntent } from './src/bridge/messages';
import { addFavorite, dashboardFor, forgetDashboard, recordSnapshot } from './src/dashboard/store';
import {
  noticeSound, notificationPermission, onNoticeOpened, presentNotices, requestNotificationPermission, type NoticeSound, type NotificationPermission
} from './src/notifications/notify';
import { NOTIFICATION_STORAGE_KEY, noticesFor, parseNotificationPrefs, type NoticeTarget, type NotificationPrefs } from './src/notifications/watch';
import { Agents } from './src/screens/Agents';
import { BrotoLink } from './src/screens/BrotoLink';
import { activeDesktopId, Desktops } from './src/screens/Desktops';
import { Home, type IntentRequest, type StoreState } from './src/screens/Home';
import { Offline } from './src/screens/Offline';
import { Pair } from './src/screens/Pair';
import { Projects } from './src/screens/Projects';
import { normalizeProjectsView, PROJECTS_VIEW_STORAGE_KEY, type ProjectsView } from './src/screens/projects/view';
import { Settings } from './src/screens/Settings';
import { Shell, type ShellDesktop } from './src/screens/Shell';
import { openConnection, outcomeForCode, type ConnectionOutcome, type ConnectionPorts } from './src/state/connection';
import { LOG_LEVEL_STORAGE_KEY, logApp, logCore, normalizeLogLevel } from './src/state/diagnostics';
import { createNetworkForwarder, handleAppStateTransition, type ForegroundAction, type NativeBackground } from './src/state/lifecycle';
import { describeDesktop, guardAction, screenRequiresDesktop, transition, type AppAction, type AppScreen, type OfflineReason } from './src/state/machine';
import { lockedTabs, tabForScreen } from './src/state/tabs';
import { interpretTunnelEvent, parseTorProgress, reservePercent, type TunnelSignal } from './src/state/tunnel-events';
import { normalizeThemeMode, resolveScheme, THEME_STORAGE_KEY, ThemeModeContext, type ThemeMode } from './src/theme';
import { BottomNavigation, BottomNavigationContext, type TabId } from './src/ui';
import { darkColors, lightColors } from './src/ui/tokens';

type Translator = (key: string, values?: Record<string, string | number>) => string;

// Prazo para o nativo Android reabrir o proxy depois da parada em segundo plano,
// coberto o orçamento de 20 s da reserva; passado ele, o app reconecta sozinho.
const NATIVE_REOPEN_WAIT_MS = 30_000;

// Tempo que a página fica montada com a faixa de reconexão enquanto o caminho
// volta. Antes disso a tela só vira sem conexão quando o núcleo confirma que não
// há caminho; depois, a próxima falha ou o próprio prazo levam à tela sem conexão.
export const SHELL_RECONNECT_DEADLINE_MS = 45_000;

// Tempo que o proxy fica aberto depois de ir ao início. Voltar ao terminal dentro
// dele reaproveita a mesma URL; sem volta, o proxy fecha sozinho.
export const HOME_PROXY_GRACE_MS = 90_000;

// Marca gravada quando a última conexão falhou: a próxima abertura do app começa
// no início em vez de tentar o último computador de novo.
/// Marca de uma versão anterior, quando a abertura escolhia entre o início e o
/// terminal. O app abre sempre no início, então ela deixou de ter função e é
/// apagada do Secure Store uma vez.
const LEGACY_LAST_CONNECTION_FAILED_KEY = 'cialai.lastConnectionFailed';

// Link de pareamento que espera a lista de computadores ou o app voltar à
// frente. Passado este prazo ele é esquecido: o código do QR gira a cada 90 s.
export const LINK_PENDING_MAX_MS = 120_000;
// A folha de Ligar um Broto da página segue enquanto o QR do Broto vale, dez
// minutos mais a folga de dois do núcleo. Nesse prazo, um link novo é ignorado.
export const BROTO_QR_LIFETIME_MS = 12 * 60_000;

const connectionPorts: ConnectionPorts = {
  readToken: desktopId => readDeviceToken(desktopId),
  connect,
  openDesktop: (desktopId, token, preferredPort) => openTunnelDesktop(desktopId, token, preferredPort),
  validateUrl: url => validateControlUrl(url)
};

function deviceIdentity(version: string, translate: Translator) {
  const constants = Platform.constants as Record<string, unknown>;
  const model = String(constants.Model ?? constants.model ?? constants.Brand ?? Platform.OS);
  return {
    name: translate(Platform.OS === 'ios' ? 'mobile.device.iosName' : 'mobile.device.androidName'),
    model,
    platform: Platform.OS === 'android' ? 'android' as const : 'ios' as const,
    app: version
  };
}

type ShellReconnect = { desktopId: string; since: number; timer: ReturnType<typeof setTimeout> };
type KeptShell = { desktopId: string; timer: ReturnType<typeof setTimeout> };

function AppContent() {
  const { t } = useI18n();
  const [screen, dispatchScreen] = useReducer(transition, { kind: 'loading' } as AppScreen);
  const [store, setStore] = useState<DesktopStore>(emptyDesktopStore);
  const [storeState, setStoreState] = useState<StoreState>('loading');
  // Aviso mostrado no primeiro acesso e levado à tela de vínculo.
  const [pairNotice, setPairNotice] = useState<string | null>(null);
  const [tunnelStatus, setTunnelStatus] = useState<TunnelStatus | null>(null);
  const [tor, setTor] = useState<TorProgress | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [failures, setFailures] = useState<ReadonlyMap<string, OfflineReason>>(() => new Map());
  const [lockSignal, setLockSignal] = useState(0);
  const [logLevel, setLogLevel] = useState<LogLevel>('info');
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPrefs>(() => parseNotificationPrefs(null));
  const [notificationAccess, setNotificationAccess] = useState<NotificationPermission>('undetermined');
  const [notificationSound, setNotificationSound] = useState<NoticeSound>('on');
  const notificationPrefsRef = useRef(notificationPrefs);
  const [themeMode, setThemeMode] = useState<ThemeMode>('system');
  const [projectsView, setProjectsView] = useState<ProjectsView>('grid');
  // Pedido do Início para a próxima abertura do terminal; some ao sair dele.
  const [shellIntent, setShellIntent] = useState<ShellIntent | null>(null);
  const shellIntentRef = useRef<ShellIntent | null>(null);
  // Quando a página recebeu o último QR de Broto, para saber se a folha dela ainda corre.
  const brotoIntentAt = useRef<{ id: string; at: number } | null>(null);
  // Link de pareamento entregue pelo sistema. Fica só em memória: o texto nunca
  // vai para log, armazenamento, área de transferência nem WebView.
  const [brotoLink, setBrotoLink] = useState<string | null>(null);
  const linkPending = useRef<{ link: PairLink; at: number } | null>(null);
  // Biometria pedida ou confirmação do Broto aberta para um link.
  const linkBusy = useRef(false);
  const brotoScanning = useRef(false);
  const storeStateRef = useRef<StoreState>('loading');
  const [biometricPolicy, setBiometricPolicy] = useState<BiometricPolicy>('always');
  const [biometricSession] = useState(() => new BiometricSession(authenticateWithDevice));
  const [openGate] = useState(() => new RequestGate());
  const screenRef = useRef(screen);
  const storeRef = useRef(store);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const statusRefresh = useRef<{ running: boolean; again: boolean }>({ running: false, again: false });
  const inflight = useRef<{ desktopId: string; promise: Promise<boolean> } | null>(null);
  const nativeReopen = useRef<{ desktopId: string; until: number } | null>(null);
  const shellReconnect = useRef<ShellReconnect | null>(null);
  const keptShell = useRef<KeptShell | null>(null);
  const [keptDesktopId, setKeptDesktopId] = useState<string | null>(null);
  const backgroundedAt = useRef<number | null>(null);
  // O que o nativo Android contou do segundo plano em curso; zera a cada ida.
  const nativeBackground = useRef<NativeBackground>({ keptAlive: false, stopped: false });
  const appVersion = getAppVersion();
  const device = deviceIdentity(appVersion, t);
  const nativeCoreVersion = useMemo(() => coreVersion(), []);

  // A referência acompanha cada ação no mesmo instante, para eventos nativos que
  // chegam antes da próxima renderização decidirem com a tela certa. Toda
  // navegação passa pela guarda: sem computador vinculado, as telas que dependem
  // dele viram o início, venha o pedido da barra, de um atalho ou do núcleo.
  const dispatch = useCallback((requested: AppAction) => {
    const action = guardAction(requested, storeRef.current.desktops.length > 0);
    screenRef.current = transition(screenRef.current, action);
    dispatchScreen(action);
  }, []);

  // Toda escrita passa pela referência e por uma fila, para eventos concorrentes
  // não gravarem uma loja antiga por cima de uma mais nova.
  const updateStore = useCallback((update: (current: DesktopStore) => DesktopStore): Promise<void> => {
    const next = update(storeRef.current);
    if (next === storeRef.current) return saveQueue.current;
    storeRef.current = next;
    setStore(next);
    saveQueue.current = saveQueue.current.then(() => saveDesktopStore(next)).catch(() => undefined);
    return saveQueue.current;
  }, []);

  const refreshStatus = useCallback(async () => {
    const refresh = statusRefresh.current;
    if (refresh.running) {
      refresh.again = true;
      return;
    }
    refresh.running = true;
    try {
      do {
        refresh.again = false;
        try {
          const next = await status();
          setTunnelStatus(next);
          const nextTor = parseTorProgress(next.tor);
          if (nextTor) setTor(nextTor);
        } catch {
          setTunnelStatus(null);
        }
      } while (refresh.again);
    } finally {
      refresh.running = false;
    }
  }, []);

  const setFailure = useCallback((desktopId: string, reason: OfflineReason | null) => {
    setFailures(current => {
      if ((current.get(desktopId) ?? null) === reason) return current;
      const next = new Map(current);
      if (reason) next.set(desktopId, reason);
      else next.delete(desktopId);
      return next;
    });
  }, []);

  const showingShell = useCallback((desktopId: string) => {
    const current = screenRef.current;
    return current.kind === 'shell' && current.desktopId === desktopId;
  }, []);

  const endShellReconnect = useCallback(() => {
    const episode = shellReconnect.current;
    if (!episode) return;
    clearTimeout(episode.timer);
    shellReconnect.current = null;
  }, []);

  // Solta o proxy guardado ao sair do terminal sem fechá-lo e devolve o computador
  // dele, para quem chama decidir se ele continua como página aberta ou fecha.
  const releaseKeptShell = useCallback((): string | null => {
    const kept = keptShell.current;
    if (!kept) return null;
    clearTimeout(kept.timer);
    keptShell.current = null;
    setKeptDesktopId(null);
    return kept.desktopId;
  }, []);

  // Esquece o proxy guardado desse computador quando ele já vai fechar por outro motivo.
  const dropKeptShell = useCallback((desktopId: string) => {
    if (keptShell.current?.desktopId === desktopId) releaseKeptShell();
  }, [releaseKeptShell]);

  // Ir ao início não derruba a conexão: o proxy fica aberto por HOME_PROXY_GRACE_MS
  // para a volta ao terminal reaproveitar a mesma URL. Sem volta, ele fecha sozinho.
  const keepShell = useCallback((desktopId: string) => {
    const previous = releaseKeptShell();
    if (previous && previous !== desktopId) void closeDesktop(previous).catch(() => undefined);
    const timer = setTimeout(() => {
      if (keptShell.current?.desktopId !== desktopId) return;
      keptShell.current = null;
      setKeptDesktopId(null);
      logApp('info', `proxy closed ${HOME_PROXY_GRACE_MS} ms after leaving the terminal`);
      void closeDesktop(desktopId).catch(() => undefined).then(() => refreshStatus());
    }, HOME_PROXY_GRACE_MS);
    keptShell.current = { desktopId, timer };
    setKeptDesktopId(desktopId);
    logApp('info', `proxy kept for ${HOME_PROXY_GRACE_MS} ms while on the home`);
  }, [refreshStatus, releaseKeptShell]);

  // Tela sem conexão com o motivo registrado no anel, para a causa ser lida no aparelho.
  const goOffline = useCallback((desktopId: string, reason: OfflineReason, cause: string) => {
    logApp('info', `offline ${reason}: ${cause}`);
    endShellReconnect();
    dispatch({ type: 'desktop-offline', desktopId, reason });
  }, [dispatch, endShellReconnect]);

  // Marca a faixa de reconexão sem desmontar a página. O prazo garante que a
  // faixa não fica para sempre: vencido, a tela vira sem conexão e a escada de
  // tentativas da tela assume.
  const beginShellReconnect = useCallback((desktopId: string, cause: string) => {
    const current = screenRef.current;
    if (current.kind !== 'shell' || current.desktopId !== desktopId) return;
    if (shellReconnect.current?.desktopId !== desktopId) {
      endShellReconnect();
      const timer = setTimeout(() => {
        shellReconnect.current = null;
        const late = screenRef.current;
        if (late.kind !== 'shell' || late.desktopId !== desktopId || !late.reconnecting) return;
        goOffline(desktopId, 'reconnecting', `reconnect deadline of ${SHELL_RECONNECT_DEADLINE_MS} ms passed`);
      }, SHELL_RECONNECT_DEADLINE_MS);
      shellReconnect.current = { desktopId, since: Date.now(), timer };
    }
    if (!current.reconnecting) logApp('info', `shell reconnecting: ${cause}`);
    dispatch({ type: 'shell-reconnecting', desktopId });
  }, [dispatch, endShellReconnect, goOffline]);

  // Enquanto a faixa está ativa e dentro do prazo, uma falha ao reabrir não troca
  // de tela: a página fica e a próxima sondagem tenta de novo.
  const keepsShell = useCallback((desktopId: string) => {
    const current = screenRef.current;
    return shellReconnect.current?.desktopId === desktopId && current.kind === 'shell' &&
      current.desktopId === desktopId && current.reconnecting;
  }, []);

  // Revogação: sem nova tentativa, token apagado e proxy fechado.
  const revoke = useCallback(async (desktopId: string, navigate = true) => {
    setFailure(desktopId, 'removed');
    dropKeptShell(desktopId);
    if (navigate) goOffline(desktopId, 'removed', 'the computer revoked this phone');
    await closeDesktop(desktopId).catch(() => undefined);
    await deleteDeviceToken(desktopId).catch(() => undefined);
  }, [dropKeptShell, goOffline, setFailure]);

  const applyOutcome = useCallback(async (outcome: ConnectionOutcome, navigate = true): Promise<boolean> => {
    const { desktopId } = outcome;
    switch (outcome.kind) {
      case 'opened': {
        setFailure(desktopId, null);
        endShellReconnect();
        // O mesmo computador retoma o proxy guardado; outro computador o fecha.
        const kept = releaseKeptShell();
        if (kept && kept !== desktopId) void closeDesktop(kept).catch(() => undefined);
        logApp('info', outcome.reused ? `proxy reused over ${outcome.path}; page kept` : `proxy opened over ${outcome.path}`);
        void updateStore(current => markDesktopUsed(current, desktopId, outcome.transport));
        if (navigate) {
          dispatch({ type: 'desktop-opened', desktopId, url: outcome.url, transport: outcome.transport, path: outcome.path });
        }
        void refreshStatus();
        return true;
      }
      case 'offline':
        setFailure(desktopId, outcome.reason);
        if (!navigate) return false;
        if (keepsShell(desktopId)) {
          logApp('info', `open failed with ${outcome.reason}; page kept within the reconnect deadline`);
          return false;
        }
        goOffline(desktopId, outcome.reason, 'connect or open failed');
        return false;
      case 'revoked':
        await revoke(desktopId, navigate);
        return false;
      case 'unpaired': {
        // Sem token ou desconhecido pelo núcleo: o registro local não serve mais.
        const name = findDesktop(storeRef.current, desktopId)?.name ?? t('desktop.fallback');
        dropKeptShell(desktopId);
        await closeDesktop(desktopId).catch(() => undefined);
        await deleteDeviceToken(desktopId).catch(() => undefined);
        forgetDashboard(desktopId);
        await updateStore(current => removeDesktop(current, desktopId));
        setFailure(desktopId, null);
        endShellReconnect();
        if (navigate) dispatch({ type: 'needs-pairing', notice: t('mobile.pair.notice.pairAgain', { name }) });
        return false;
      }
    }
  }, [dispatch, dropKeptShell, endShellReconnect, goOffline, keepsShell, refreshStatus, releaseKeptShell, revoke, setFailure, t, updateStore]);

  // Uma tentativa por computador de cada vez; a troca de tela invalida resultados atrasados.
  // Com a página desse computador aberta, pede o mesmo proxy para ela não recarregar.
  const openSelected = useCallback((desktopId: string): Promise<boolean> => {
    const running = inflight.current;
    if (running?.desktopId === desktopId) return running.promise;
    const waiting = nativeReopen.current;
    if (waiting?.desktopId === desktopId && waiting.until > Date.now()) return Promise.resolve(false);
    const epoch = openGate.begin();
    const current = screenRef.current;
    const currentUrl = current.kind === 'shell' && current.desktopId === desktopId ? current.url : null;
    const attempt = { desktopId, promise: Promise.resolve(false) };
    setConnectingId(desktopId);
    attempt.promise = (async () => {
      try {
        const outcome = await openConnection(desktopId, connectionPorts, currentUrl);
        // Resultado de uma tentativa abandonada não navega nem apaga token de um novo pareamento.
        if (!openGate.isCurrent(epoch)) return outcome.kind === 'opened';
        return await applyOutcome(outcome);
      } finally {
        if (inflight.current === attempt) inflight.current = null;
        setConnectingId(current => current === desktopId ? null : current);
      }
    })();
    inflight.current = attempt;
    return attempt.promise;
  }, [applyOutcome, openGate]);

  // Perda de saúde com a página aberta: a faixa entra e a página fica. Confere com
  // o núcleo: sem caminho confirmado, tela sem conexão; caminho ativo e o computador
  // respondendo a uma sondagem mais longa, a conexão só estava lenta pela reserva;
  // senão, reabre o proxy, que volta igual quando segue aberto.
  const reconnectShell = useCallback(async (cause: string) => {
    const current = screenRef.current;
    if (current.kind !== 'shell') return;
    const { desktopId, url } = current;
    beginShellReconnect(desktopId, cause);
    let core: TunnelStatus | null = null;
    try {
      core = await status();
    } catch {
      core = null;
    }
    if (!showingShell(desktopId)) return;
    if (core?.state === 'offline') {
      goOffline(desktopId, 'reconnecting', 'the core reports no path');
      void openSelected(desktopId);
      return;
    }
    if (core?.state === 'connected' && core.active?.desktopId === desktopId) {
      if (await checkControlHealth(url, fetch, HEALTH_RECHECK_TIMEOUT_MS)) {
        endShellReconnect();
        logApp('info', 'shell recovered: the longer probe answered');
        dispatch({ type: 'shell-recovered', desktopId });
        return;
      }
      if (!showingShell(desktopId)) return;
    }
    void openSelected(desktopId);
  }, [beginShellReconnect, dispatch, endShellReconnect, goOffline, openSelected, showingShell]);

  const verifyShell = useCallback(async (desktopId: string, url: string, waitForNative: boolean) => {
    if (await checkControlHealth(url)) {
      // O proxy sobreviveu à suspensão: o nativo não precisa recomeçar do zero na próxima conexão.
      notifyHealthy();
      if (showingShell(desktopId)) {
        endShellReconnect();
        dispatch({ type: 'shell-recovered', desktopId });
      }
      return;
    }
    if (!showingShell(desktopId)) return;
    if (waitForNative) {
      nativeReopen.current = { desktopId, until: Date.now() + NATIVE_REOPEN_WAIT_MS };
      beginShellReconnect(desktopId, 'proxy silent after the Android background stop');
      return;
    }
    await reconnectShell('proxy silent after returning to the foreground');
  }, [beginShellReconnect, dispatch, endShellReconnect, reconnectShell, showingShell]);

  const runForegroundAction = useCallback(async (action: ForegroundAction) => {
    if (action.kind === 'verify') await verifyShell(action.desktopId, action.url, false);
    if (action.kind === 'await-native-reopen') await verifyShell(action.desktopId, action.url, true);
    if (action.kind === 'reconnect') await openSelected(action.desktopId);
  }, [openSelected, verifyShell]);

  useEffect(() => () => {
    endShellReconnect();
    if (keptShell.current) clearTimeout(keptShell.current.timer);
  }, [endShellReconnect]);

  // Lê os computadores guardados. Uma falha de leitura não é primeiro acesso:
  // o início mostra o erro com nova tentativa, e nada é gravado por cima.
  const loadStore = useCallback(async (cancelled: () => boolean = () => false) => {
    setStoreState('loading');
    let loaded;
    try {
      loaded = await loadDesktopStore();
    } catch {
      if (cancelled()) return;
      logApp('error', 'the saved computers could not be read');
      setStoreState('error');
      dispatch({ type: 'show-home' });
      return;
    }
    if (cancelled()) return;
    storeRef.current = loaded.store;
    setStore(loaded.store);
    if (loaded.legacyDiscarded && !loaded.store.desktops.length) setPairNotice(t('mobile.pair.notice.legacy'));
    setStoreState('ready');
    void refreshStatus();
    dispatch({ type: 'show-home' });
  }, [dispatch, refreshStatus, t]);

  useEffect(() => {
    let cancelled = false;
    const bootstrap = async () => {
      await hydrateLocale();
      // Limpeza única da marca que a abertura antiga usava.
      SecureStore.deleteItemAsync(LEGACY_LAST_CONNECTION_FAILED_KEY).catch(() => undefined);
      try {
        const storedTheme = await SecureStore.getItemAsync(THEME_STORAGE_KEY);
        if (!cancelled && storedTheme) setThemeMode(normalizeThemeMode(storedTheme));
      } catch {
        // Sem a escolha guardada, a aparência segue o sistema.
      }
      try {
        const storedView = await SecureStore.getItemAsync(PROJECTS_VIEW_STORAGE_KEY);
        if (!cancelled && storedView) setProjectsView(normalizeProjectsView(storedView));
      } catch {
        // Sem a escolha guardada, Projetos abre em grade.
      }
      try {
        const storedPolicy = await SecureStore.getItemAsync(BIOMETRIC_STORAGE_KEY);
        if (!cancelled && storedPolicy) {
          const policy = normalizeBiometricPolicy(storedPolicy);
          biometricSession.setPolicy(policy);
          setBiometricPolicy(policy);
        }
      } catch {
        // Sem a escolha guardada, a biometria é pedida sempre.
      }
      try {
        const storedLevel = await SecureStore.getItemAsync(LOG_LEVEL_STORAGE_KEY);
        if (!cancelled && storedLevel) {
          const level = normalizeLogLevel(storedLevel);
          setLogLevel(level);
          setNativeLogLevel(level);
        }
      } catch {
        // Sem a escolha guardada, o núcleo fica no nível informativo.
      }
      try {
        const storedNotifications = await SecureStore.getItemAsync(NOTIFICATION_STORAGE_KEY);
        if (!cancelled && storedNotifications) {
          const prefs = parseNotificationPrefs(storedNotifications);
          notificationPrefsRef.current = prefs;
          setNotificationPrefs(prefs);
        }
      } catch {
        // Sem a escolha guardada, nenhum aviso sai.
      }
      if (cancelled) return;
      // O app abre sempre no início, mesmo com o último computador respondendo
      // ou sem nenhum vinculado. O início é o hub: de lá o card Continuar leva
      // ao terminal num toque, e o primeiro acesso convida a vincular.
      await loadStore(() => cancelled);
    };
    void bootstrap();
    return () => { cancelled = true; };
  }, [biometricSession, dispatch, loadStore]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', nextState => {
      if (biometricSession.handleAppState(nextState)) setLockSignal(value => value + 1);
      if (nextState === 'background' && backgroundedAt.current === null) nativeBackground.current = { keptAlive: false, stopped: false };
      const result = handleAppStateTransition({
        nextState,
        backgroundedAt: backgroundedAt.current,
        now: Date.now(),
        platform: Platform.OS === 'android' ? 'android' : 'ios',
        screen: screenRef.current,
        notifyForeground,
        native: nativeBackground.current
      });
      backgroundedAt.current = result.backgroundedAt;
      void runForegroundAction(result.action);
    });
    return () => subscription.remove();
  }, [biometricSession, runForegroundAction]);

  useEffect(() => {
    const forward = createNetworkForwarder(notifyNetworkChange);
    const unsubscribe = NetInfo.addEventListener(network => {
      const change = forward(network);
      const current = screenRef.current;
      if (change.changed && change.reachable && current.kind === 'offline' && current.reason !== 'removed') {
        void openSelected(current.desktopId);
      }
    });
    return () => {
      forward.cancel();
      unsubscribe();
    };
  }, [openSelected]);

  const handleSignal = useCallback((signal: TunnelSignal) => {
    // Eventos de um computador só trocam a tela quando ele é o que está aberto ou em reconexão.
    const showing = (desktopId: string) => {
      const current = screenRef.current;
      return (current.kind === 'shell' || current.kind === 'offline') && current.desktopId === desktopId;
    };
    // Na tela sem conexão, o que o núcleo anuncia vale mais que o próximo intervalo da escada.
    const retryOffline = (desktopId: string | null, when: (reason: OfflineReason) => boolean) => {
      const current = screenRef.current;
      if (current.kind !== 'offline' || current.reason === 'removed') return;
      if (desktopId && current.desktopId !== desktopId) return;
      if (when(current.reason)) void openSelected(current.desktopId);
    };
    switch (signal.type) {
      case 'path': {
        const { desktopId, transport, path } = signal;
        dispatch({ type: 'path-changed', desktopId, transport, path });
        if (transport) void updateStore(current => recordTransport(current, desktopId, transport));
        if (transport) retryOffline(desktopId, () => true);
        return;
      }
      case 'status-changed':
        void refreshStatus();
        return;
      case 'tor':
        setTor(signal.tor);
        if (signal.tor.state === 'ready') retryOffline(null, reason => reason === 'reserve-preparing');
        return;
      case 'token-rotated':
        void saveDeviceToken(signal.desktopId, signal.deviceToken).catch(() => undefined);
        return;
      case 'revoked':
        void revoke(signal.desktopId, showing(signal.desktopId));
        return;
      case 'core-offline':
        void reconnectShell('the core reported offline');
        return;
      case 'native-reopening': {
        const { desktopId } = signal;
        if (!showing(desktopId)) return;
        nativeReopen.current = { desktopId, until: Date.now() + NATIVE_REOPEN_WAIT_MS };
        if (showingShell(desktopId)) beginShellReconnect(desktopId, 'the Android core stopped in the background and is reopening');
        else dispatch({ type: 'desktop-offline', desktopId, reason: 'reconnecting' });
        return;
      }
      case 'native-reopened': {
        nativeReopen.current = null;
        const { desktopId } = signal;
        if (!showing(desktopId)) return;
        let url: string;
        try {
          url = validateControlUrl(signal.url);
        } catch {
          goOffline(desktopId, 'tunnel', 'the Android core reopened on an address outside the loopback policy');
          return;
        }
        void (async () => {
          let transport: Transport | null = null;
          let path: PathKind | null = null;
          try {
            const next = await status();
            setTunnelStatus(next);
            if (next.active?.desktopId === desktopId) ({ transport, path } = next.active);
          } catch {
            // O ponto fica neutro até o próximo evento de caminho.
          }
          setFailure(desktopId, null);
          endShellReconnect();
          if (showing(desktopId)) dispatch({ type: 'desktop-opened', desktopId, url, transport, path });
        })();
        return;
      }
      case 'native-kept-alive':
        nativeBackground.current = { ...nativeBackground.current, keptAlive: true };
        return;
      case 'native-background-stopped':
        nativeBackground.current = { ...nativeBackground.current, stopped: true };
        return;
      case 'native-reopen-failed': {
        const waiting = nativeReopen.current;
        nativeReopen.current = null;
        const current = screenRef.current;
        const desktopId = signal.desktopId ?? waiting?.desktopId ??
          (current.kind === 'offline' || current.kind === 'shell' ? current.desktopId : null);
        // O nativo desistiu: a tela sem conexão assume sem esperar o prazo da faixa.
        endShellReconnect();
        if (desktopId) void applyOutcome(outcomeForCode(desktopId, signal.code), showing(desktopId));
        return;
      }
      case 'legacy-discarded':
        if (storeRef.current.desktops.length) return;
        setPairNotice(t('mobile.pair.notice.legacy'));
        if (screenRef.current.kind === 'pair') dispatch({ type: 'needs-pairing', notice: t('mobile.pair.notice.legacy') });
        return;
      case 'log':
        logCore(signal.level, signal.message);
        return;
      case 'pair-stage':
        return;
    }
  }, [applyOutcome, beginShellReconnect, dispatch, endShellReconnect, goOffline, openSelected, reconnectShell, refreshStatus, revoke, setFailure, showingShell, t, updateStore]);

  useEffect(() => {
    const subscription = addTunnelListener(event => {
      for (const signal of interpretTunnelEvent(event)) handleSignal(signal);
    });
    return () => subscription.remove();
  }, [handleSignal]);

  const paired = useCallback(async (result: PairResult) => {
    // Valida o resultado antes de gravar o token; a gravação usa a loja mais recente.
    recordPair(storeRef.current, result);
    openGate.invalidate();
    inflight.current = null;
    await saveDeviceToken(result.desktopId, result.token);
    await updateStore(current => recordPair(current, result));
    setPairNotice(null);
    setFailure(result.desktopId, null);
    await openSelected(result.desktopId);
  }, [openGate, openSelected, setFailure, updateStore]);

  // Sai da página do computador para uma tela da casca. A página some, o proxy
  // fica guardado por um prazo e um resultado atrasado de conexão não navega.
  const leaveTo = useCallback((action: AppAction) => {
    setShellIntent(null);
    biometricSession.lock();
    setLockSignal(value => value + 1);
    openGate.invalidate();
    inflight.current = null;
    endShellReconnect();
    const current = screenRef.current;
    if (current.kind === 'shell') keepShell(current.desktopId);
    dispatch(action);
    void refreshStatus();
  }, [biometricSession, dispatch, endShellReconnect, keepShell, openGate, refreshStatus]);
  const showHome = useCallback(() => leaveTo({ type: 'show-home' }), [leaveTo]);

  // Desconectar de propósito fecha o proxy guardado em vez de esperar o prazo.
  const disconnect = useCallback(() => {
    const kept = releaseKeptShell();
    if (!kept) return;
    logApp('info', 'proxy closed from the home');
    void closeDesktop(kept).catch(() => undefined).then(() => refreshStatus());
  }, [refreshStatus, releaseKeptShell]);

  // A aba Terminais volta ao último lugar dela: a lista de computadores, se a
  // pessoa foi por último a Gerenciar computadores, ou a página do computador.
  const terminalsList = useRef(false);
  useEffect(() => {
    if (screen.kind === 'desktops') terminalsList.current = true;
    else if (screen.kind === 'shell') terminalsList.current = false;
  }, [screen.kind]);

  // O card Terminal volta ao último computador; sem um, a lista escolhe.
  const openTerminal = useCallback(() => {
    const last = findDesktop(storeRef.current, storeRef.current.lastDesktopId);
    setShellIntent(null);
    if (last) void openSelected(last.id);
    else dispatch({ type: 'show-desktops' });
  }, [dispatch, openSelected]);

  // Terminais segue o mesmo caminho do card Terminal do início, menos quando a
  // lista de computadores foi o último lugar da aba.
  const selectTab = useCallback((tab: TabId) => {
    if (tab === 'terminals') {
      if (terminalsList.current) dispatch({ type: 'show-desktops' });
      else openTerminal();
    }
    else if (tab === 'home') dispatch({ type: 'show-home' });
    else if (tab === 'projects') dispatch({ type: 'show-projects' });
    else if (tab === 'agents') dispatch({ type: 'show-agents' });
    else dispatch({ type: 'show-settings' });
  }, [dispatch, openTerminal]);

  const retry = useCallback(async () => {
    const current = screenRef.current;
    if (current.kind !== 'offline' || current.reason === 'removed') return false;
    return openSelected(current.desktopId);
  }, [openSelected]);

  const forgetDesktop = useCallback((desktop: DesktopEntry) => {
    Alert.alert(t('mobile.alert.forgetDesktop.title'), t('mobile.alert.forgetDesktop.detail', { name: desktop.name }), [
      { text: t('mobile.common.cancel'), style: 'cancel' },
      { text: t('mobile.common.forget'), style: 'destructive', onPress: () => void (async () => {
        dropKeptShell(desktop.id);
        await closeDesktop(desktop.id).catch(() => undefined);
        await forgetTunnelDesktop(desktop.id).catch(() => undefined);
        forgetDashboard(desktop.id);
        await deleteDeviceToken(desktop.id).catch(() => undefined);
        await updateStore(current => removeDesktop(current, desktop.id));
        setFailure(desktop.id, null);
      })() }
    ]);
  }, [dropKeptShell, setFailure, t, updateStore]);

  // O último vínculo saiu: a tela que dependia dele volta ao início, que
  // passa a mostrar o primeiro acesso. Computador só desconectado não conta.
  useEffect(() => {
    if (storeState === 'ready' && !store.desktops.length && screenRequiresDesktop(screenRef.current)) dispatch({ type: 'show-home' });
  }, [dispatch, store, storeState]);

  // No Android, o voltar do sistema na tela de vínculo leva ao início em vez de fechar o app.
  useEffect(() => {
    if (screen.kind !== 'pair') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      dispatch({ type: 'show-home' });
      return true;
    });
    return () => subscription.remove();
  }, [dispatch, screen.kind]);

  const describe = useCallback((desktopId: string) => describeDesktop(desktopId, { tunnelStatus, connectingId, failures }),
    [connectingId, failures, tunnelStatus]);
  const openFromList = useCallback((desktop: DesktopEntry) => { setShellIntent(null); void openSelected(desktop.id); }, [openSelected]);
  // Abre o terminal com um pedido do Início: retomar uma sessão, abrir uma nova
  // numa pasta ou mostrar as contas. A página atende uma vez por id.
  const openWithIntent = useCallback((desktop: DesktopEntry, request: IntentRequest) => {
    const intent = { ...request, id: `${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 10)}` } as ShellIntent;
    brotoIntentAt.current = intent.kind === 'broto-qr' ? { id: intent.id, at: Date.now() } : null;
    setShellIntent(intent);
    void openSelected(desktop.id);
  }, [openSelected]);
  useEffect(() => { shellIntentRef.current = shellIntent; }, [shellIntent]);
  // Toque num aviso de sessão abre aquela sessão no terminal. Com o app
  // abrindo a frio pelo toque, o pedido espera os computadores carregarem.
  const pendingNotice = useRef<NoticeTarget | null>(null);
  const openNotice = useCallback((target: NoticeTarget) => {
    const desktop = storeState === 'ready' ? findDesktop(storeRef.current, target.desktopId) : undefined;
    if (!desktop) {
      if (storeState !== 'ready') pendingNotice.current = target;
      return;
    }
    pendingNotice.current = null;
    // Com a aba do aviso, a página abre nela; a tag já veio conferida.
    openWithIntent(desktop, { kind: 'session', sessionId: target.sessionId, ...(target.terminalId ? { terminalId: target.terminalId } : {}) });
  }, [openWithIntent, storeState]);
  useEffect(() => onNoticeOpened(openNotice), [openNotice]);
  // Textos do aviso fixo do Android que segura a conexão em segundo plano, no
  // idioma escolhido no app.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    setKeepAliveText({
      title: t('mobile.keepAlive.title', { computer: '{computer}' }),
      body: t('mobile.keepAlive.body'),
      action: t('mobile.keepAlive.disconnect'),
      channel: t('mobile.keepAlive.channel')
    });
  }, [t]);
  useEffect(() => {
    if (storeState === 'ready' && pendingNotice.current) openNotice(pendingNotice.current);
  }, [openNotice, storeState]);

  // QR de pareamento lido pela câmera do aparelho, que abre o app pelo link da
  // decisão 083. Um link nunca pareia sozinho: o do celular para na tela
  // Vincular a este computador e o do Broto na confirmação de Ligar um Broto,
  // as duas com o aviso do link. Com o app bloqueado, a biometria vem antes.
  //
  // Pareamento em andamento na tela: a de vínculo, a câmera de Ligar um Broto
  // ou a folha do Broto que a página abriu há pouco.
  const pairingOnScreen = useCallback(() => {
    const current = screenRef.current;
    if (current.kind === 'pair' || brotoScanning.current) return true;
    const intent = shellIntentRef.current;
    const broto = brotoIntentAt.current;
    return current.kind === 'shell' && intent?.kind === 'broto-qr' && broto?.id === intent.id &&
      Date.now() - broto.at < BROTO_QR_LIFETIME_MS;
  }, []);
  const serveLink = useCallback(async () => {
    const pending = linkPending.current;
    if (!pending || linkBusy.current) return;
    if (Date.now() - pending.at > LINK_PENDING_MAX_MS) {
      linkPending.current = null;
      return;
    }
    // Espera a lista de computadores e o app na frente, para a biometria aparecer.
    const away = AppState.currentState === 'background' || AppState.currentState === 'inactive';
    if (storeStateRef.current !== 'ready' || away) return;
    linkPending.current = null;
    if (pairingOnScreen()) {
      logApp('info', 'pairing link ignored: a pairing is already in progress');
      return;
    }
    linkBusy.current = true;
    const outcome = await biometricSession.check('session', t('mobile.link.unlockReason')).catch(() => 'denied' as const);
    if (outcome === 'denied') {
      linkBusy.current = false;
      logApp('info', 'pairing link dropped: the device check was not confirmed');
      Alert.alert(t('mobile.link.dropped.title'), t('mobile.link.dropped.detail'));
      return;
    }
    // Sem bloqueio de tela o aparelho não verifica ninguém, e o leitor interno
    // vai à confirmação sem biometria. O link segue igual, ainda parando na
    // confirmação; o Broto ainda passa pela verificação da página.
    if (outcome === 'no-lock') logApp('info', 'pairing link on a device without a screen lock');
    if (pairingOnScreen()) {
      linkBusy.current = false;
      logApp('info', 'pairing link ignored: a pairing is already in progress');
      return;
    }
    if (pending.link.kind === 'desktop') {
      leaveTo({ type: 'needs-pairing', link: pending.link.payload });
      linkBusy.current = false;
      return;
    }
    // O Broto continua ocupado até a confirmação fechar.
    setBrotoLink(pending.link.payload);
  }, [biometricSession, leaveTo, pairingOnScreen, t]);
  const receiveLink = useCallback((link: PairLink) => {
    if (linkBusy.current || linkPending.current || pairingOnScreen()) {
      logApp('info', 'pairing link ignored: a pairing is already in progress');
      return;
    }
    linkPending.current = { link, at: Date.now() };
    void serveLink();
  }, [pairingOnScreen, serveLink]);
  const linkReceiver = useRef(receiveLink);
  useEffect(() => { linkReceiver.current = receiveLink; }, [receiveLink]);
  // Uma inscrição só, pela vida do app: o link da abertura é lido uma vez.
  useEffect(() => watchPairLinks(link => linkReceiver.current(link)), []);
  useEffect(() => {
    storeStateRef.current = storeState;
    if (storeState === 'ready') void serveLink();
  }, [serveLink, storeState]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', next => {
      if (next === 'active') void serveLink();
    });
    return () => subscription.remove();
  }, [serveLink]);
  const closeBrotoLink = useCallback(() => {
    setBrotoLink(null);
    linkBusy.current = false;
  }, []);
  // Continuar entrega o texto à mesma intenção do leitor interno; a página do
  // computador segue com as confirmações de sempre.
  const confirmBrotoLink = useCallback((desktop: DesktopEntry, payload: string) => {
    setBrotoLink(null);
    linkBusy.current = false;
    if (findDesktop(storeRef.current, desktop.id)) openWithIntent(desktop, { kind: 'broto-qr', payload });
  }, [openWithIntent]);
  const trackBrotoScan = useCallback((scanning: boolean) => { brotoScanning.current = scanning; }, []);
  // Troca de computador pela barra da página: o proxy atual fica guardado pelo
  // prazo de sempre e fecha assim que o outro computador abrir; se ele falhar,
  // a volta ao anterior ainda reaproveita a página.
  const switchDesktop = useCallback((desktopId: string) => {
    const current = screenRef.current;
    if (current.kind === 'shell' && current.desktopId === desktopId) return;
    if (!findDesktop(storeRef.current, desktopId)) return;
    setShellIntent(null);
    biometricSession.lock();
    setLockSignal(value => value + 1);
    endShellReconnect();
    if (current.kind === 'shell') keepShell(current.desktopId);
    void openSelected(desktopId);
  }, [biometricSession, endShellReconnect, keepShell, openSelected]);
  // Antes de guardar o retrato novo, compara com o anterior: uma sessão que
  // pediu atenção ou terminou, ou um limite que passou do aviso, vira
  // notificação local, se o usuário ligou esse aviso nos ajustes.
  const saveDashboard = useCallback((desktopId: string, snapshot: DashboardMessage) => {
    const prefs = notificationPrefsRef.current;
    if (prefs.attention || prefs.sessions || prefs.usage) {
      const name = findDesktop(storeRef.current, desktopId)?.name ?? t('desktop.fallback');
      const notices = noticesFor(dashboardFor(desktopId).snapshot, snapshot, desktopId, name, prefs, t);
      if (notices.length) void presentNotices(notices, prefs.sound);
    }
    recordSnapshot(desktopId, snapshot);
  }, [t]);
  // Pasta escolhida na página vira atalho deste computador e a tela Projetos
  // volta a aparecer com ele no topo.
  const projectPicked = useCallback((desktopId: string, path: string) => {
    addFavorite(desktopId, path);
    leaveTo({ type: 'show-projects' });
  }, [leaveTo]);
  const rename = useCallback((desktopId: string, name: string) => {
    void updateStore(current => renameDesktop(current, desktopId, name));
  }, [updateStore]);
  const changeThemeMode = useCallback((mode: ThemeMode) => {
    const next = normalizeThemeMode(mode);
    setThemeMode(next);
    SecureStore.setItemAsync(THEME_STORAGE_KEY, next).catch(() => undefined);
  }, []);
  const changeProjectsView = useCallback((view: ProjectsView) => {
    const next = normalizeProjectsView(view);
    setProjectsView(next);
    SecureStore.setItemAsync(PROJECTS_VIEW_STORAGE_KEY, next).catch(() => undefined);
  }, []);
  const changeLogLevel = useCallback((level: LogLevel) => {
    const next = normalizeLogLevel(level);
    setLogLevel(next);
    setNativeLogLevel(next);
    SecureStore.setItemAsync(LOG_LEVEL_STORAGE_KEY, next).catch(() => undefined);
  }, []);
  // Ligar um aviso pede a permissão do sistema antes; negada, o aviso fica
  // desligado. O som pede a permissão com som e lê o que o aparelho deixou:
  // no iPhone, quem autorizou avisos sem som pode precisar ligar Sons nos
  // ajustes, e a tela explica. Sem o som ligado, o pedido é o de sempre.
  const changeNotification = useCallback(async (kind: keyof NotificationPrefs, enabled: boolean) => {
    if (enabled) {
      const sound = kind === 'sound' || notificationPrefsRef.current.sound;
      const access = await requestNotificationPermission(sound);
      setNotificationAccess(access);
      if (sound) setNotificationSound(await noticeSound());
      if (access !== 'granted') return;
    }
    const next = { ...notificationPrefsRef.current, [kind]: enabled };
    notificationPrefsRef.current = next;
    setNotificationPrefs(next);
    SecureStore.setItemAsync(NOTIFICATION_STORAGE_KEY, JSON.stringify(next)).catch(() => undefined);
  }, []);
  // A permissão pode mudar nos ajustes do aparelho; os ajustes do app releem ao abrir.
  useEffect(() => {
    if (screen.kind !== 'settings') return;
    let cancelled = false;
    void notificationPermission().then(access => { if (!cancelled) setNotificationAccess(access); });
    void noticeSound().then(sound => { if (!cancelled) setNotificationSound(sound); });
    return () => { cancelled = true; };
  }, [screen.kind]);
  const changeBiometricPolicy = useCallback((policy: BiometricPolicy) => {
    const next = normalizeBiometricPolicy(policy);
    biometricSession.setPolicy(next);
    setBiometricPolicy(next);
    SecureStore.setItemAsync(BIOMETRIC_STORAGE_KEY, next).catch(() => undefined);
  }, [biometricSession]);
  const systemScheme = useColorScheme();
  const scheme = resolveScheme(themeMode, systemScheme);
  // Este componente é quem fornece o tema às telas, então as cores dele vêm da
  // escolha já resolvida, não do contexto que ele mesmo ainda vai criar.
  const colors = scheme === 'dark' ? darkColors : lightColors;
  const connectionLost = useCallback(() => { void reconnectShell('two health probes in a row failed'); }, [reconnectShell]);
  // Uma sondagem boa com a faixa ativa devolve a página ao normal sem mexer no WebView.
  const connectionRestored = useCallback(() => {
    const current = screenRef.current;
    if (current.kind !== 'shell' || !current.reconnecting) return;
    endShellReconnect();
    logApp('info', 'shell recovered: the health probe answered');
    dispatch({ type: 'shell-recovered', desktopId: current.desktopId });
  }, [dispatch, endShellReconnect]);
  const diagnosticsStatus = tunnelStatus && tor ? { ...tunnelStatus, tor } : tunnelStatus;
  const selected = screen.kind === 'shell' || screen.kind === 'offline' ? findDesktop(store, screen.desktopId) : null;
  const desktopList = <Desktops store={store} describe={describe} keptDesktopId={keptDesktopId} onDisconnect={disconnect}
    onForgetDesktop={forgetDesktop} onHome={() => dispatch({ type: 'show-home' })} onIntent={openWithIntent}
    onOpen={openFromList} onPair={() => dispatch({ type: 'needs-pairing' })} onRename={rename} onBrotoScan={trackBrotoScan} />;
  // Computadores do seletor na barra da página, com o mesmo estado da lista.
  const shellDesktops: ShellDesktop[] = store.desktops.map(desktop => {
    const connection = describe(desktop.id);
    return { id: desktop.id, name: desktop.name, state: connection.state,
      transport: connection.state === 'connected' ? connection.transport : desktop.lastTransport === '' ? null : desktop.lastTransport };
  });

  let content;
  if (screen.kind === 'pair') {
    content = <Pair device={device} initialError={screen.error} notice={screen.notice} onPaired={paired}
      onCancel={() => dispatch({ type: 'show-home' })} link={screen.link} />;
  } else if (screen.kind === 'home' || screen.kind === 'loading') {
    // O carregamento já é o início, com o esqueleto até a loja ser lida.
    content = <Home store={store} storeState={screen.kind === 'loading' ? 'loading' : storeState} onRetryStore={() => void loadStore()}
      notice={pairNotice ?? undefined} describe={describe} keptDesktopId={keptDesktopId} onContinue={openFromList}
      onDesktops={() => dispatch({ type: 'show-desktops' })} onDisconnect={disconnect} onIntent={openWithIntent}
      onPair={() => dispatch({ type: 'needs-pairing', ...(pairNotice ? { notice: pairNotice } : {}) })}
      onProjects={() => dispatch({ type: 'show-projects' })} onTerminal={openTerminal} />;
  } else if (screen.kind === 'settings') {
    content = <Settings appVersion={appVersion} coreVersion={nativeCoreVersion} desktopCount={store.desktops.length}
      biometricPolicy={biometricPolicy} logLevel={logLevel} onBack={() => dispatch({ type: 'show-home' })} onBiometricPolicy={changeBiometricPolicy}
      notificationAccess={notificationAccess} notificationPrefs={notificationPrefs} notificationSound={notificationSound}
      onLogLevel={changeLogLevel} onNotification={changeNotification}
      onRefreshStatus={() => void refreshStatus()} onThemeMode={changeThemeMode} themeMode={themeMode} tunnelStatus={diagnosticsStatus} />;
  } else if (screen.kind === 'desktops') {
    content = desktopList;
  } else if (screen.kind === 'projects') {
    content = <Projects desktops={store.desktops} onBack={() => dispatch({ type: 'show-home' })}
      onIntent={openWithIntent} onTerminal={openTerminal} onView={changeProjectsView} view={projectsView} />;
  } else if (screen.kind === 'agents') {
    content = <Agents describe={describe} onBack={() => dispatch({ type: 'show-home' })} onIntent={openWithIntent}
      onPair={() => dispatch({ type: 'needs-pairing' })} store={store} />;
  } else if (screen.kind === 'offline') {
    content = <Offline desktopId={screen.desktopId} onDesktops={() => leaveTo({ type: 'show-desktops' })} onHome={showHome}
      onPair={() => leaveTo({ type: 'needs-pairing' })} onPairAgain={() => dispatch({ type: 'needs-pairing' })} onRetry={retry}
      onSettings={() => leaveTo({ type: 'show-settings' })} reason={screen.reason} reserveProgress={reservePercent(tor)} />;
  } else {
    content = selected ? <Shell key={screen.desktopId} biometricSession={biometricSession} desktopId={screen.desktopId}
      desktops={shellDesktops} onDesktops={() => leaveTo({ type: 'show-desktops' })} onSwitchDesktop={switchDesktop}
      desktopName={selected.name} lockSignal={lockSignal} onConnectionLost={connectionLost} onConnectionRestored={connectionRestored}
      intent={shellIntent} onDashboard={snapshot => saveDashboard(screen.desktopId, snapshot)}
      onProjectPicked={path => projectPicked(screen.desktopId, path)}
      onHome={showHome} reconnecting={screen.reconnecting} transport={screen.transport} url={screen.url} version={appVersion} />
      : desktopList;
  }

  // A barra inferior só aparece nas telas nativas de topo; a página do
  // computador tem cabeçalho próprio e usa a tela inteira para o terminal.
  const activeTab = tabForScreen(screen);
  if (activeTab) {
    content = (
      <View style={[styles.tabbed, { backgroundColor: colors.background }]} testID="tabbed">
        <BottomNavigationContext.Provider value>{content}</BottomNavigationContext.Provider>
        <BottomNavigation active={activeTab} disabled={lockedTabs(storeState === 'ready' && store.desktops.length > 0)} onSelect={selectTab} />
      </View>
    );
  }

  return (
    <ThemeModeContext.Provider value={themeMode}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      {content}
      <BrotoLink desktops={store.desktops} onCancel={closeBrotoLink} onConfirm={confirmBrotoLink} payload={brotoLink}
        suggestedId={activeDesktopId(store, keptDesktopId, describe)} />
    </ThemeModeContext.Provider>
  );
}

export default function App() {
  return <SafeAreaProvider><AppContent /></SafeAreaProvider>;
}

const styles = StyleSheet.create({
  tabbed: { flex: 1 }
});
