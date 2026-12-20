import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, create } from 'react-test-renderer';
import { Alert, AppState, Linking, Text } from 'react-native';

import App, { HOME_PROXY_GRACE_MS, SHELL_RECONNECT_DEADLINE_MS } from './App';
import { setLocale } from './src/i18n';
import { Pair } from './src/screens/Pair';
import { darkColors, lightColors } from './src/ui/tokens';
import { clearDiagnostics, recentDiagnostics } from './src/state/diagnostics';

const mockTunnel = {
  listeners: new Set(),
  connect: jest.fn(),
  openDesktop: jest.fn(),
  closeDesktop: jest.fn(async () => {}),
  forgetDesktop: jest.fn(async () => {}),
  status: jest.fn(),
  notifyForeground: jest.fn(),
  notifyNetworkChange: jest.fn(),
  notifyHealthy: jest.fn(),
  setKeepAliveText: jest.fn()
};
const mockHealth = jest.fn(async () => true);
const mockAuthenticate = jest.fn(async () => ({ success: true }));
const mockStore = {
  load: jest.fn(),
  save: jest.fn(async () => {}),
  tokens: new Map()
};

jest.mock('cialai-tunnel', () => ({
  addListener: handler => {
    mockTunnel.listeners.add(handler);
    return { remove: () => mockTunnel.listeners.delete(handler) };
  },
  connect: (...args) => mockTunnel.connect(...args),
  openDesktop: (...args) => mockTunnel.openDesktop(...args),
  closeDesktop: (...args) => mockTunnel.closeDesktop(...args),
  forgetDesktop: (...args) => mockTunnel.forgetDesktop(...args),
  status: () => mockTunnel.status(),
  notifyForeground: active => mockTunnel.notifyForeground(active),
  notifyNetworkChange: reachable => mockTunnel.notifyNetworkChange(reachable),
  notifyHealthy: () => mockTunnel.notifyHealthy(),
  setLogLevel: () => {},
  setKeepAliveText: text => mockTunnel.setKeepAliveText(text),
  canPresentNotices: () => false,
  presentNotice: async () => false,
  takeOpenedNotice: () => null,
  version: () => 'core-test',
  inspectPairPayload: jest.fn(),
  pair: jest.fn()
}));
jest.mock('./src/desktops/store', () => {
  const actual = jest.requireActual('./src/desktops/store');
  return {
    ...actual,
    loadDesktopStore: () => mockStore.load(),
    saveDesktopStore: store => mockStore.save(store),
    readDeviceToken: async desktopId => mockStore.tokens.get(desktopId) ?? null,
    saveDeviceToken: async (desktopId, token) => { mockStore.tokens.set(desktopId, token); },
    deleteDeviceToken: async desktopId => { mockStore.tokens.delete(desktopId); }
  };
});
jest.mock('./src/network/health', () => ({ ...jest.requireActual('./src/network/health'), checkControlHealth: (url, ...rest) => mockHealth(url, ...rest) }));
jest.mock('./src/config/env', () => ({ getAppVersion: () => '1.0.0' }));
jest.mock('@react-native-community/netinfo', () => ({ addEventListener: () => () => {} }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('react-native-webview', () => ({ WebView: 'WebView' }));
jest.mock('expo-camera', () => ({ CameraView: 'CameraView', useCameraPermissions: () => [{ granted: false }, jest.fn()] }));
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }));
jest.mock('expo-local-authentication', () => ({ authenticateAsync: options => mockAuthenticate(options) }));
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(async () => ({ granted: false, canAskAgain: true })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: false, canAskAgain: false })),
  scheduleNotificationAsync: jest.fn(async () => 'id'),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponse: jest.fn(() => null),
  clearLastNotificationResponse: jest.fn(),
  AndroidImportance: { DEFAULT: 3, HIGH: 4 }
}));
const mockSecure = new Map();
jest.mock('expo-secure-store', () => ({
  getItemAsync: async key => mockSecure.get(key) ?? null,
  setItemAsync: async (key, value) => { mockSecure.set(key, value); },
  deleteItemAsync: async key => { mockSecure.delete(key); },
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'unlocked'
}));

const desktopId = 'd_AAAAAAAAAAAAAAAAAAAAAA';
const token = `cdt1.dev_AAAAAAAAAAAAAAAAAAAAAA.${'s'.repeat(43)}`;
const rotated = `cdt1.dev_AAAAAAAAAAAAAAAAAAAAAA.${'r'.repeat(43)}`;
const proxyUrl = `http://127.0.0.1:47400/?k=${'N'.repeat(43)}`;
const stored = {
  version: 2,
  lastDesktopId: desktopId,
  desktops: [{ id: desktopId, name: 'Mac de Foco', fingerprint: '0123456789abcdef', deviceId: 'dev_AAAAAAAAAAAAAAAAAAAAAA',
    pairedAt: '2026-09-12T12:00:00.000Z', lastSeenAt: '2026-09-12T12:00:00.000Z', lastTransport: 'direct' }]
};

const text = tree => tree.root.findAllByType(Text).map(node => node.props.children).flat(Infinity).join(' ');
const coded = code => Object.assign(new Error('mensagem do núcleo'), { code });
const labelled = (tree, label) => tree.root.findAll(node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0];
const pressable = (tree, label) => tree.root.findAll(node => typeof node.props.onPress === 'function' &&
  node.findAllByType(Text).some(child => [child.props.children].flat(Infinity).join('') === label))[0];

async function press(tree, label) {
  await act(async () => { labelled(tree, label).props.onPress(); });
  await flush();
}

async function flush() {
  await act(async () => {
    for (let index = 0; index < 20; index += 1) await Promise.resolve();
  });
}

async function advance(ms) {
  await act(async () => { jest.advanceTimersByTime(ms); });
  await flush();
}

async function emit(kind, payload) {
  await act(async () => {
    for (const listener of mockTunnel.listeners) listener({ kind, payload });
  });
  await flush();
}

// Cada montagem do WebView pede um nó falso novo: contar os pedidos diz se ele foi remontado.
const webViewMounts = [];
const createNodeMock = element => {
  if (element.type !== 'WebView') return null;
  const node = { injectJavaScript: jest.fn(), reload: jest.fn() };
  webViewMounts.push(node);
  return node;
};

// O app abre sempre no início. Quem precisa do terminal toca em Abrir terminal,
// que é o único caminho a partir do hub, e é o que a pessoa faz no aparelho.
async function render({ home = false } = {}) {
  let tree;
  await act(async () => { tree = create(<App />, { createNodeMock }); });
  await flush();
  if (!home) await continueToTerminal(tree);
  return tree;
}

async function continueToTerminal(tree) {
  await press(tree, 'Abrir terminal em Mac de Foco');
}

beforeEach(async () => {
  jest.useFakeTimers();
  await setLocale('pt-BR');
  mockTunnel.listeners.clear();
  for (const mock of [mockTunnel.connect, mockTunnel.openDesktop, mockTunnel.closeDesktop, mockTunnel.status, mockStore.load, mockStore.save]) {
    mock.mockClear();
  }
  mockStore.tokens = new Map([[desktopId, token]]);
  mockHealth.mockReset();
  mockHealth.mockResolvedValue(true);
  mockTunnel.notifyForeground.mockClear();
  mockTunnel.notifyHealthy.mockClear();
  webViewMounts.length = 0;
  mockSecure.clear();
  clearDiagnostics();
  mockStore.load.mockResolvedValue({ store: stored, legacyDiscarded: false });
  mockTunnel.status.mockResolvedValue({ state: 'connected', active: null, tor: { state: 'ready', progress: 100 }, desktops: 1 });
  mockTunnel.connect.mockResolvedValue({ desktopId, transport: 'tor', path: 'tor', elapsedMs: 4_000 });
  mockTunnel.openDesktop.mockResolvedValue({ url: proxyUrl, port: 47400, nonce: 'N'.repeat(43) });
});

afterEach(() => {
  jest.useRealTimers();
});

test('opens the last desktop with connect then the stored token and follows path events', async () => {
  const tree = await render();
  expect(mockTunnel.connect).toHaveBeenCalledWith(desktopId);
  expect(mockTunnel.openDesktop).toHaveBeenCalledWith(desktopId, token, 0);
  expect(text(tree)).toMatch(/Mac de Foco/);
  expect(text(tree)).toMatch(/Reserva/);
  expect(mockStore.save).toHaveBeenLastCalledWith(expect.objectContaining({
    desktops: [expect.objectContaining({ id: desktopId, lastTransport: 'tor' })]
  }));

  await emit('path', { desktopId, transport: 'direct', path: 'lan', reason: 'upgrade' });
  expect(text(tree)).toMatch(/Direta/);
  expect(mockStore.save).toHaveBeenLastCalledWith(expect.objectContaining({
    desktops: [expect.objectContaining({ lastTransport: 'direct' })]
  }));

  await emit('proxy', { state: 'token-rotated', desktopId, deviceToken: rotated });
  expect(mockStore.tokens.get(desktopId)).toBe(rotated);
  await act(async () => tree.unmount());
});

test('a revocation removes the token and never retries', async () => {
  const tree = await render();
  await emit('proxy', { state: 'revoked', desktopId });
  expect(text(tree)).toMatch(/Este celular foi removido/);
  expect(mockStore.tokens.has(desktopId)).toBe(false);
  expect(mockTunnel.closeDesktop).toHaveBeenCalledWith(desktopId);
  const calls = mockTunnel.connect.mock.calls.length;
  await advance(120_000);
  expect(mockTunnel.connect).toHaveBeenCalledTimes(calls);
  await act(async () => tree.unmount());
});

test('a revoked connect error shows the removed screen without a new attempt', async () => {
  mockTunnel.connect.mockRejectedValue(coded('revoked'));
  const tree = await render();
  expect(text(tree)).toMatch(/Este celular foi removido/);
  expect(mockStore.tokens.has(desktopId)).toBe(false);
  expect(mockTunnel.openDesktop).not.toHaveBeenCalled();
  await advance(60_000);
  expect(mockTunnel.connect).toHaveBeenCalledTimes(1);
  await act(async () => tree.unmount());
});

test('waits for the reserve with progress and connects when it is ready', async () => {
  mockTunnel.connect.mockRejectedValueOnce(coded('reserve_preparing'));
  const tree = await render();
  expect(text(tree)).toMatch(/Preparando a conexão de reserva/);
  await emit('tor', { state: 'bootstrapping', progress: 55 });
  expect(text(tree)).toMatch(/Preparando 55%/);
  await advance(3_000);
  expect(mockTunnel.connect).toHaveBeenCalledTimes(2);
  expect(text(tree)).toMatch(/Mac de Foco/);
  expect(text(tree)).toMatch(/Reserva/);
  await act(async () => tree.unmount());
});

test('without a path it retries at 2, 4, 8 and 16 seconds', async () => {
  mockTunnel.connect.mockRejectedValue(coded('no_path'));
  const tree = await render();
  expect(text(tree)).toMatch(/O computador está fora de alcance/);
  for (const [delay, calls] of [[2_000, 2], [4_000, 3], [8_000, 4], [16_000, 5], [16_000, 6]]) {
    await advance(delay);
    expect(mockTunnel.connect).toHaveBeenCalledTimes(calls);
  }
  mockTunnel.connect.mockRejectedValue(coded('reserve_unavailable'));
  await advance(16_000);
  expect(text(tree)).toMatch(/Conexão de reserva indisponível/);
  await act(async () => tree.unmount());
});

test('a missing token asks to pair that desktop again', async () => {
  mockStore.tokens = new Map();
  const tree = await render();
  expect(mockTunnel.connect).not.toHaveBeenCalled();
  expect(text(tree)).toMatch(/Vincule Mac de Foco de novo para continuar/);
  expect(mockStore.save).toHaveBeenLastCalledWith({ version: 2, desktops: [], lastDesktopId: null });
  await act(async () => tree.unmount());
});

test('discarded Headscale profiles show a notice on the first access that follows to pairing', async () => {
  mockStore.load.mockResolvedValue({ store: { version: 2, desktops: [], lastDesktopId: null }, legacyDiscarded: true });
  const tree = await render({ home: true });
  expect(text(tree)).toMatch(/Conecte seu primeiro computador/);
  expect(text(tree)).toMatch(/Esta versão do Cialai conecta de um jeito novo/);
  await act(async () => { pressable(tree, 'Vincular computador').props.onPress(); });
  await flush();
  expect(tree.root.findAllByType(Pair)).toHaveLength(1);
  expect(text(tree)).toMatch(/Esta versão do Cialai conecta de um jeito novo/);
  expect(mockTunnel.connect).not.toHaveBeenCalled();
  await act(async () => tree.unmount());
});

const emptyStore = { version: 2, desktops: [], lastDesktopId: null };
const tabNode = (tree, label) => tree.root.findAll(node => node.props.accessibilityRole === 'tab' && node.props.accessibilityLabel === label &&
  typeof node.props.onPress === 'function')[0];
const tabStates = tree => ['Início', 'Terminais', 'Projetos', 'Agentes', 'Ajustes'].map(label => !!tabNode(tree, label).props.disabled);

// Primeira instalação: o app abre no início com o convite, a barra fica à
// vista com só Início e Ajustes livres, e o vínculo libera tudo sem reiniciar.
test('the first install opens on the home with the computer tabs locked until a computer is linked', async () => {
  mockStore.load.mockResolvedValue({ store: emptyStore, legacyDiscarded: false });
  mockStore.tokens = new Map();
  const tree = await render({ home: true });
  expect(text(tree)).toMatch(/Conecte seu primeiro computador/);
  expect(tree.root.findAllByType(Pair)).toHaveLength(0);
  expect(tabStates(tree)).toEqual([false, true, true, true, false]);
  expect(tabNode(tree, 'Início').props.accessibilityState.selected).toBe(true);

  // Ajustes continua acessível e volta ao início.
  await press(tree, 'Ajustes');
  expect(tabNode(tree, 'Ajustes').props.accessibilityState.selected).toBe(true);
  await press(tree, 'Início');
  expect(text(tree)).toMatch(/Conecte seu primeiro computador/);

  // O fluxo de vínculo existente abre por cima e o voltar retorna ao início.
  await act(async () => { pressable(tree, 'Vincular computador').props.onPress(); });
  await flush();
  const pair = () => tree.root.findAllByType(Pair)[0];
  expect(pair()).toBeTruthy();
  await act(async () => { pair().props.onCancel(); });
  await flush();
  expect(text(tree)).toMatch(/Conecte seu primeiro computador/);

  await act(async () => { pressable(tree, 'Vincular computador').props.onPress(); });
  await flush();
  await act(async () => {
    await pair().props.onPaired({ desktopId, deviceId: 'dev_AAAAAAAAAAAAAAAAAAAAAA', token,
      desktop: { id: desktopId, name: 'Mac de Foco', fingerprint: '0123456789ABCDEF' }, transport: 'direct' });
  });
  await flush();
  // O vínculo grava o computador e abre a página dele; de volta, o painel substitui o convite.
  expect(mockStore.tokens.get(desktopId)).toBe(token);
  expect(mockTunnel.connect).toHaveBeenCalledTimes(1);
  expect(tree.root.findAll(node => node.props.source?.uri)[0].props.source.uri).toBe(proxyUrl);
  await press(tree, 'Ir para o início');
  expect(text(tree)).not.toMatch(/Conecte seu primeiro computador/);
  expect(text(tree)).toMatch(/Mac de Foco/);
  expect(text(tree)).toMatch(/Ações rápidas/);
  expect(tabStates(tree)).toEqual([false, false, false, false, false]);
  await press(tree, 'Agentes');
  expect(tabNode(tree, 'Agentes').props.accessibilityState.selected).toBe(true);
  await act(async () => tree.unmount());
});

// Reabrir o app com o vínculo guardado vai direto ao painel, mesmo com o
// computador fora de alcance: desconectado não é desvinculado.
test('reopening with a linked computer that is offline keeps the dashboard and every tab free', async () => {
  mockStore.load.mockResolvedValue({ store: { ...stored, lastDesktopId: null }, legacyDiscarded: false });
  mockTunnel.status.mockResolvedValue({ state: 'offline', active: null, tor: { state: 'ready', progress: 100 }, desktops: 1 });
  mockTunnel.connect.mockRejectedValue(coded('no_path'));
  const tree = await render({ home: true });
  expect(text(tree)).not.toMatch(/Conecte seu primeiro computador/);
  expect(text(tree)).toMatch(/Mac de Foco/);
  expect(tabStates(tree)).toEqual([false, false, false, false, false]);
  await press(tree, 'Projetos');
  expect(tabNode(tree, 'Projetos').props.accessibilityState.selected).toBe(true);
  await act(async () => tree.unmount());
});

// Esquecer o último computador devolve o primeiro acesso e trava as abas de novo.
test('forgetting the last computer returns to the first access and locks the tabs again', async () => {
  mockStore.load.mockResolvedValue({ store: { ...stored, lastDesktopId: null }, legacyDiscarded: false });
  const alert = jest.spyOn(Alert, 'alert').mockImplementation((title, detail, buttons) => {
    buttons.find(button => button.style === 'destructive').onPress();
  });
  const tree = await render({ home: true });
  await press(tree, 'Ver terminais');
  await act(async () => { labelled(tree, 'Opções de Mac de Foco').props.onPress(); });
  await act(async () => { pressable(tree, 'Esquecer').props.onPress(); });
  await flush();
  expect(alert).toHaveBeenCalledTimes(1);
  expect(mockStore.save).toHaveBeenLastCalledWith(emptyStore);
  expect(text(tree)).toMatch(/Conecte seu primeiro computador/);
  expect(tabStates(tree)).toEqual([false, true, true, true, false]);
  alert.mockRestore();
  await act(async () => tree.unmount());
});

// Uma falha ao ler os computadores guardados não é primeiro acesso: o início
// mostra o erro com nova tentativa e não oferece um vínculo por cima.
test('a failure reading the saved computers shows a retry instead of the first access', async () => {
  mockStore.load.mockRejectedValueOnce(new Error('keychain locked'));
  const tree = await render({ home: true });
  expect(text(tree)).toMatch(/Não foi possível abrir os computadores guardados/);
  expect(text(tree)).not.toMatch(/Conecte seu primeiro computador/);
  expect(tree.root.findAllByType(Pair)).toHaveLength(0);
  expect(mockStore.save).not.toHaveBeenCalled();
  await act(async () => { pressable(tree, 'Tentar de novo').props.onPress(); });
  await flush();
  expect(text(tree)).toMatch(/Mac de Foco/);
  expect(tabStates(tree)).toEqual([false, false, false, false, false]);
  await act(async () => tree.unmount());
});

function captureAppState() {
  const handlers = [];
  const original = AppState.addEventListener;
  AppState.addEventListener = (type, handler) => {
    handlers.push(handler);
    return { remove: () => {} };
  };
  return {
    restore: () => { AppState.addEventListener = original; },
    change: async state => {
      await act(async () => { for (const handler of handlers) handler(state); });
      await flush();
    }
  };
}

test('returning from the background reconnects from zero when the proxy stopped answering', async () => {
  const appState = captureAppState();
  const tree = await render();
  expect(mockTunnel.connect).toHaveBeenCalledTimes(1);

  await appState.change('background');
  expect(mockTunnel.notifyForeground).toHaveBeenLastCalledWith(false);
  mockHealth.mockResolvedValue(false);
  mockTunnel.openDesktop.mockResolvedValue({ url: `http://127.0.0.1:47401/?k=${'M'.repeat(43)}`, port: 47401, nonce: 'M'.repeat(43) });
  await appState.change('active');
  expect(mockTunnel.notifyForeground).toHaveBeenLastCalledWith(true);
  expect(mockHealth).toHaveBeenCalledWith(proxyUrl);
  expect(mockTunnel.connect).toHaveBeenCalledTimes(2);
  const webView = tree.root.findAll(node => node.props.source?.uri)[0];
  expect(webView.props.source.uri).toContain('47401');
  await act(async () => tree.unmount());
  appState.restore();
});

test('returning from the background keeps a proxy that still answers', async () => {
  const appState = captureAppState();
  const tree = await render();
  await appState.change('inactive');
  await appState.change('active');
  expect(mockTunnel.notifyForeground).not.toHaveBeenCalled();
  await appState.change('background');
  await appState.change('active');
  expect(mockHealth).toHaveBeenCalledTimes(1);
  expect(mockTunnel.connect).toHaveBeenCalledTimes(1);
  // O proxy sobreviveu: o nativo do iOS não precisa recomeçar do zero na próxima conexão.
  expect(mockTunnel.notifyHealthy).toHaveBeenCalledTimes(1);
  expect(text(tree)).toMatch(/Mac de Foco/);
  await act(async () => tree.unmount());
  appState.restore();
});

test('a single failed probe or a slow backup never reopens a proxy the core still holds', async () => {
  const tree = await render();
  const webView = () => tree.root.findAll(node => node.props.source?.uri)[0];
  expect(mockTunnel.connect).toHaveBeenCalledTimes(1);
  // Primeira sondagem sem resposta: só conta uma falha.
  mockHealth.mockResolvedValueOnce(false);
  await advance(10_000);
  expect(mockTunnel.openDesktop).toHaveBeenCalledTimes(1);
  // Segunda falha seguida: o núcleo diz que o caminho está ativo e a sondagem
  // longa responde, então a página fica como está.
  mockTunnel.status.mockResolvedValue({ state: 'connected', active: { desktopId, transport: 'tor', path: 'tor', since: 1 },
    tor: { state: 'ready', progress: 100 }, desktops: 1 });
  mockHealth.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  await advance(10_000);
  expect(mockHealth).toHaveBeenLastCalledWith(proxyUrl, expect.anything(), 20_000);
  expect(mockTunnel.openDesktop).toHaveBeenCalledTimes(1);
  expect(webView().props.source.uri).toBe(proxyUrl);
  expect(text(tree)).toMatch(/Mac de Foco/);
  // Duas falhas seguidas com a sondagem longa também sem resposta: reconecta
  // pedindo a mesma porta; o proxy voltou em outra e a página recarrega sem remontar.
  mockHealth.mockResolvedValue(false);
  mockTunnel.openDesktop.mockResolvedValue({ url: `http://127.0.0.1:47405/?k=${'P'.repeat(43)}`, port: 47405, nonce: 'P'.repeat(43) });
  await advance(10_000);
  await advance(10_000);
  expect(mockTunnel.openDesktop).toHaveBeenCalledTimes(2);
  expect(mockTunnel.openDesktop).toHaveBeenLastCalledWith(desktopId, token, 47400);
  expect(webView().props.source.uri).toContain('47405');
  expect(webViewMounts).toHaveLength(1);
  await act(async () => tree.unmount());
});

test('a transient health loss keeps the WebView mounted behind the reconnecting banner and reuses the proxy', async () => {
  const tree = await render();
  const webView = () => tree.root.findAll(node => node.props.source?.uri)[0];
  expect(webViewMounts).toHaveLength(1);
  expect(text(tree)).not.toMatch(/Reconectando/);
  // Duas sondagens sem resposta: a faixa entra enquanto o proxy é reaberto, a página fica.
  mockTunnel.status.mockResolvedValue({ state: 'connected', active: null, tor: { state: 'ready', progress: 100 }, desktops: 1 });
  mockHealth.mockResolvedValue(false);
  let finishOpen;
  mockTunnel.openDesktop.mockImplementationOnce(() => new Promise(resolve => { finishOpen = resolve; }));
  await advance(10_000);
  await advance(10_000);
  expect(text(tree)).toMatch(/Reconectando/);
  expect(text(tree)).toMatch(/Mac de Foco/);
  expect(text(tree)).not.toMatch(/Procurando o melhor caminho/);
  expect(webViewMounts).toHaveLength(1);
  expect(mockTunnel.connect).toHaveBeenCalledTimes(2);
  expect(mockTunnel.openDesktop).toHaveBeenLastCalledWith(desktopId, token, 47400);
  // O núcleo devolveu o mesmo proxy: mesma URL, mesmo source, a faixa sai e nada recarrega.
  await act(async () => { finishOpen({ url: proxyUrl, port: 47400, nonce: 'N'.repeat(43) }); });
  await flush();
  expect(text(tree)).not.toMatch(/Reconectando/);
  expect(webView().props.source.uri).toBe(proxyUrl);
  expect(webViewMounts).toHaveLength(1);
  // Nova perda com a reabertura falhando: a página fica atrás da faixa e a
  // próxima sondagem boa a devolve ao normal, ainda sem remontar.
  mockTunnel.status.mockResolvedValue({ state: 'connecting', active: null, tor: { state: 'ready', progress: 100 }, desktops: 1 });
  mockTunnel.connect.mockRejectedValueOnce(coded('no_path'));
  await advance(10_000);
  await advance(10_000);
  expect(text(tree)).toMatch(/Reconectando/);
  expect(tree.root.findAll(node => node.props.source?.uri)).toHaveLength(1);
  mockHealth.mockResolvedValue(true);
  await advance(10_000);
  expect(text(tree)).not.toMatch(/Reconectando/);
  expect(text(tree)).toMatch(/Mac de Foco/);
  expect(webViewMounts).toHaveLength(1);
  expect(recentDiagnostics().map(line => line.message)).toEqual(expect.arrayContaining([
    'app: shell reconnecting: two health probes in a row failed',
    'app: proxy reused over tor; page kept',
    'app: open failed with no-path; page kept within the reconnect deadline',
    'app: shell recovered: the health probe answered'
  ]));
  await act(async () => tree.unmount());
});

test('a health loss confirmed by the core as offline leaves the page for the offline screen', async () => {
  const tree = await render();
  mockTunnel.status.mockResolvedValue({ state: 'offline', active: null, tor: { state: 'ready', progress: 100 }, desktops: 1 });
  mockHealth.mockResolvedValue(false);
  mockTunnel.connect.mockRejectedValue(coded('no_path'));
  await advance(10_000);
  await advance(10_000);
  expect(text(tree)).toMatch(/O computador está fora de alcance/);
  expect(tree.root.findAll(node => node.props.source?.uri)).toHaveLength(0);
  expect(recentDiagnostics().map(line => line.message)).toContain('app: offline reconnecting: the core reports no path');
  await act(async () => tree.unmount());
});

test('a failed reopen keeps the page until the reconnect deadline and then shows the offline screen', async () => {
  const tree = await render();
  const webView = () => tree.root.findAll(node => node.props.source?.uri);
  mockTunnel.status.mockResolvedValue({ state: 'connecting', active: null, tor: { state: 'ready', progress: 100 }, desktops: 1 });
  mockHealth.mockResolvedValue(false);
  mockTunnel.connect.mockRejectedValue(coded('no_path'));
  await advance(10_000);
  await advance(10_000);
  expect(text(tree)).toMatch(/Reconectando/);
  expect(webView()).toHaveLength(1);
  expect(mockTunnel.connect).toHaveBeenCalledTimes(2);
  await advance(SHELL_RECONNECT_DEADLINE_MS);
  expect(text(tree)).not.toMatch(/Reconectando/);
  expect(webView()).toHaveLength(0);
  expect(text(tree)).toMatch(/Procurando o melhor caminho|O computador está fora de alcance/);
  expect(webViewMounts).toHaveLength(1);
  await act(async () => tree.unmount());
});

test('the offline screen retries as soon as the core announces a path', async () => {
  mockTunnel.connect.mockRejectedValue(coded('no_path'));
  const tree = await render();
  expect(text(tree)).toMatch(/O computador está fora de alcance/);
  expect(mockTunnel.connect).toHaveBeenCalledTimes(1);
  mockTunnel.connect.mockResolvedValue({ desktopId, transport: 'direct', path: 'lan', elapsedMs: 300 });
  await emit('path', { desktopId, transport: 'direct', path: 'lan', reason: 'adopt' });
  expect(mockTunnel.connect).toHaveBeenCalledTimes(2);
  expect(text(tree)).toMatch(/Mac de Foco/);
  expect(text(tree)).toMatch(/Direta/);
  await act(async () => tree.unmount());
});

test('the appearance chosen in settings reaches the page and is remembered', async () => {
  const tree = await render();
  const webView = () => tree.root.findAll(node => typeof node.props.injectedJavaScriptBeforeContentLoaded === 'string')[0];
  expect(webView().props.injectedJavaScriptBeforeContentLoaded).toContain('"theme":"system"');
  // Do terminal ao início e do início aos ajustes.
  await press(tree, 'Ir para o início');
  await press(tree, 'Ajustes');
  await press(tree, 'Escuro');
  expect(mockSecure.get('cialai.theme')).toBe('dark');
  // O voltar dos ajustes leva ao início, não à lista.
  await press(tree, 'Ir para o início');
  expect(text(tree)).toMatch(/Abrir terminal/);
  expect(text(tree)).not.toMatch(/Computadores Todos Conectados/);
  await act(async () => tree.unmount());
});

// O fundo das abas segue a escolha dos ajustes, não o sistema: o App é quem
// fornece o tema e não pode ler o próprio contexto.
test('a dark appearance chosen in settings paints the tab background even with a light system', async () => {
  mockSecure.set('cialai.theme', 'dark');
  const tree = await render({ home: true });
  const background = () => [tree.root.findByProps({ testID: 'tabbed' }).props.style].flat(Infinity)
    .reduce((color, style) => style?.backgroundColor ?? color, null);
  expect(background()).toBe(darkColors.background);
  await press(tree, 'Ajustes');
  await press(tree, 'Claro');
  expect(background()).toBe(lightColors.background);
  await act(async () => tree.unmount());
});

test('the biometric policy chosen in settings is remembered', async () => {
  const tree = await render();
  await press(tree, 'Ir para o início');
  await press(tree, 'Ajustes');
  await press(tree, 'Desligada');
  expect(mockSecure.get('cialai.biometrics')).toBe('off');
  expect(text(tree)).toMatch(/Nunca pede confirmação/);
  await act(async () => tree.unmount());
});

// Som nos avisos, ABA-11: nasce desligado, e sem ele o pedido de permissão é
// o de sempre, sem som. Ligado, o pedido vai com som e a tela diz quando o
// iPhone segue mudo nos ajustes.
test('the notice sound starts off, asks for sound only when turned on and points to the settings when the iPhone keeps it muted', async () => {
  const notifications = require('expo-notifications');
  notifications.requestPermissionsAsync.mockClear();
  notifications.requestPermissionsAsync.mockResolvedValue({ granted: true, canAskAgain: true });
  const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
  const switchOf = (tree, label) => tree.root.findAll(node => node.props.accessibilityRole === 'switch' && node.props.accessibilityLabel === label)[0];
  try {
    const tree = await render({ home: true });
    await press(tree, 'Ajustes');
    expect(switchOf(tree, 'Som nos avisos').props.accessibilityState.checked).toBe(false);
    await act(async () => { switchOf(tree, 'Sessões pedindo atenção').props.onPress(); });
    await flush();
    expect(notifications.requestPermissionsAsync).toHaveBeenLastCalledWith({ ios: { allowAlert: true, allowBadge: false, allowSound: false } });
    expect(JSON.parse(mockSecure.get('cialai.notifications'))).toEqual({ sessions: false, usage: false, attention: true, sound: false });
    expect(notifications.setNotificationChannelAsync.mock.calls.map(([id]) => id)).not.toContain('alert');
    // O sistema autorizou sem som: ligar o som pede de novo com som e, mudo, a tela explica.
    notifications.getPermissionsAsync.mockResolvedValue({ granted: true, canAskAgain: true, ios: { allowsSound: false } });
    await act(async () => { switchOf(tree, 'Som nos avisos').props.onPress(); });
    await flush();
    expect(notifications.requestPermissionsAsync).toHaveBeenLastCalledWith({ ios: { allowAlert: true, allowBadge: false, allowSound: true } });
    expect(JSON.parse(mockSecure.get('cialai.notifications')).sound).toBe(true);
    expect(switchOf(tree, 'Som nos avisos').props.accessibilityState.checked).toBe(true);
    expect(text(tree)).toMatch(/desligado nos ajustes do iPhone/);
    await act(async () => { pressable(tree, 'Abrir ajustes do aparelho').props.onPress(); });
    expect(openSettings).toHaveBeenCalled();
    // Com Sons ligado nos ajustes, o aviso some ao voltar à tela.
    notifications.getPermissionsAsync.mockResolvedValue({ granted: true, canAskAgain: true, ios: { allowsSound: true } });
    await press(tree, 'Ir para o início');
    await press(tree, 'Ajustes');
    expect(text(tree)).not.toMatch(/desligado nos ajustes do iPhone/);
    await act(async () => tree.unmount());
  } finally {
    openSettings.mockRestore();
    notifications.getPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
    notifications.requestPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: false });
  }
});

test('opens on the home without a last computer and the terminal card leads to the list', async () => {
  mockStore.load.mockResolvedValue({ store: { ...stored, lastDesktopId: null }, legacyDiscarded: false });
  const tree = await render({ home: true });
  expect(mockTunnel.connect).not.toHaveBeenCalled();
  expect(text(tree)).toMatch(/Início/);
  expect(text(tree)).toMatch(/Ações rápidas/);
  expect(text(tree)).toMatch(/Mac de Foco/);
  await press(tree, 'Ver terminais');
  expect(text(tree)).toMatch(/Computadores Todos Conectados/);
  expect(mockTunnel.connect).not.toHaveBeenCalled();
  // O voltar da lista leva ao início.
  await press(tree, 'Ir para o início');
  expect(text(tree)).toMatch(/Ações rápidas/);
  await act(async () => tree.unmount());
});

// A barra inferior fica nas telas nativas de topo e some na página do computador.
test('the bottom navigation switches tabs and is absent from the terminal page', async () => {
  mockStore.load.mockResolvedValue({ store: { ...stored, lastDesktopId: null }, legacyDiscarded: false });
  const tree = await render({ home: true });
  const tab = label => tree.root.findAll(node => node.props.accessibilityRole === 'tab' && node.props.accessibilityLabel === label)[0];
  expect(tab('Início').props.accessibilityState).toEqual({ selected: true });
  await press(tree, 'Projetos');
  expect(text(tree)).toMatch(/Seus projetos aparecem aqui/);
  expect(tab('Projetos').props.accessibilityState).toEqual({ selected: true });
  await press(tree, 'Agentes');
  expect(text(tree)).toMatch(/Ainda sem leitura das contas/);
  await press(tree, 'Ajustes');
  expect(tab('Ajustes').props.accessibilityState).toEqual({ selected: true });
  // Sem último computador, Terminais leva à lista, que destaca a aba.
  await press(tree, 'Terminais');
  expect(text(tree)).toMatch(/Computadores Todos Conectados/);
  expect(tab('Terminais').props.accessibilityState).toEqual({ selected: true });
  expect(mockTunnel.connect).not.toHaveBeenCalled();
  await press(tree, 'Início');
  expect(text(tree)).toMatch(/Ações rápidas/);
  await act(async () => tree.unmount());

  // Com a página do computador aberta, a barra não aparece.
  mockStore.load.mockResolvedValue({ store: stored, legacyDiscarded: false });
  const shell = await render();
  const tabs = () => shell.root.findAll(node => node.props.accessibilityRole === 'tab' && typeof node.props.onPress === 'function');
  expect(tabs()).toHaveLength(0);
  await press(shell, 'Ir para o início');
  expect(tabs()).toHaveLength(5);
  await act(async () => shell.unmount());
});

// O app abre sempre no início, mesmo com o último computador respondendo:
// nenhuma WebView é montada e nenhuma conexão é aberta antes do toque.
test('opens on the home with a healthy last computer and continues from there', async () => {
  const tree = await render({ home: true });
  expect(mockTunnel.connect).not.toHaveBeenCalled();
  expect(webViewMounts).toHaveLength(0);
  expect(text(tree)).toMatch(/Abrir terminal/);
  expect(text(tree)).toMatch(/Mac de Foco/);
  await press(tree, 'Abrir terminal em Mac de Foco');
  expect(mockTunnel.connect).toHaveBeenCalledTimes(1);
  expect(tree.root.findAll(node => node.props.source?.uri)[0].props.source.uri).toBe(proxyUrl);
  await act(async () => tree.unmount());
});

// A marca que a abertura antiga usava é apagada uma vez, sem voltar.
test('the mark used by the old launch rule is deleted once', async () => {
  mockSecure.set('cialai.lastConnectionFailed', 'true');
  const tree = await render({ home: true });
  expect(mockSecure.has('cialai.lastConnectionFailed')).toBe(false);
  await act(async () => tree.unmount());
});

test('a failed connection shows the offline screen with the home a tap away', async () => {
  mockTunnel.connect.mockRejectedValue(coded('no_path'));
  const tree = await render();
  expect(text(tree)).toMatch(/O computador está fora de alcance/);
  // Da tela sem conexão o início fica a um toque e a escada para.
  await press(tree, 'Ir para o início');
  expect(text(tree)).toMatch(/Fora de alcance/);
  const calls = mockTunnel.connect.mock.calls.length;
  await advance(60_000);
  expect(mockTunnel.connect).toHaveBeenCalledTimes(calls);
  await act(async () => tree.unmount());
});

test('going to the home keeps the proxy open and returning to the terminal reuses the same address', async () => {
  const tree = await render();
  const webView = () => tree.root.findAll(node => node.props.source?.uri);
  expect(webView()).toHaveLength(1);
  await press(tree, 'Ir para o início');
  expect(text(tree)).toMatch(/Abrir terminal/);
  expect(text(tree)).toMatch(/Desconectar/);
  expect(webView()).toHaveLength(0);
  expect(mockTunnel.closeDesktop).not.toHaveBeenCalled();
  await advance(HOME_PROXY_GRACE_MS - 1_000);
  expect(mockTunnel.closeDesktop).not.toHaveBeenCalled();
  await press(tree, 'Ver terminais');
  expect(mockTunnel.closeDesktop).not.toHaveBeenCalled();
  expect(mockTunnel.openDesktop).toHaveBeenCalledTimes(2);
  expect(webView()[0].props.source.uri).toBe(proxyUrl);
  expect(text(tree)).toMatch(/Mac de Foco/);
  // O prazo antigo não fecha o proxy que voltou a ser a página aberta.
  await advance(HOME_PROXY_GRACE_MS);
  expect(mockTunnel.closeDesktop).not.toHaveBeenCalled();
  expect(recentDiagnostics().map(line => line.message)).toContain(`app: proxy kept for ${HOME_PROXY_GRACE_MS} ms while on the home`);
  await act(async () => tree.unmount());
});

test('the bar of the terminal page switches to another computer and closes the previous proxy once it opens', async () => {
  const otherId = 'd_BBBBBBBBBBBBBBBBBBBBBB';
  const otherUrl = `http://127.0.0.1:47401/?k=${'M'.repeat(43)}`;
  mockStore.load.mockResolvedValue({ store: { ...stored, desktops: [...stored.desktops, { ...stored.desktops[0], id: otherId,
    name: 'Estúdio', deviceId: 'dev_BBBBBBBBBBBBBBBBBBBBBB' }] }, legacyDiscarded: false });
  mockStore.tokens.set(otherId, token);
  mockTunnel.connect.mockImplementation(async id => ({ desktopId: id, transport: 'direct', path: 'lan', elapsedMs: 10 }));
  mockTunnel.openDesktop.mockImplementation(async id => id === otherId
    ? { url: otherUrl, port: 47401, nonce: 'M'.repeat(43) } : { url: proxyUrl, port: 47400, nonce: 'N'.repeat(43) });
  const tree = await render();
  const webView = () => tree.root.findAll(node => node.props.source?.uri);
  expect(webView()[0].props.source.uri).toBe(proxyUrl);
  await act(async () => { labelled(tree, 'Trocar de computador, atual Mac de Foco').props.onPress(); });
  await act(async () => { pressable(tree, 'Estúdio').props.onPress(); });
  await flush();
  expect(mockTunnel.openDesktop).toHaveBeenLastCalledWith(otherId, token, expect.anything());
  expect(webView()).toHaveLength(1);
  expect(webView()[0].props.source.uri).toBe(otherUrl);
  expect(mockTunnel.closeDesktop).toHaveBeenCalledWith(desktopId);
  await act(async () => tree.unmount());
});

test('the proxy kept for the home closes after the grace period and on an explicit disconnect', async () => {
  const tree = await render();
  await press(tree, 'Ir para o início');
  await advance(HOME_PROXY_GRACE_MS);
  expect(mockTunnel.closeDesktop).toHaveBeenCalledTimes(1);
  expect(mockTunnel.closeDesktop).toHaveBeenCalledWith(desktopId);
  expect(text(tree)).not.toMatch(/Desconectar/);
  expect(recentDiagnostics().map(line => line.message)).toContain(`app: proxy closed ${HOME_PROXY_GRACE_MS} ms after leaving the terminal`);
  // A volta depois do prazo abre o proxy de novo.
  await press(tree, 'Abrir terminal em Mac de Foco');
  expect(mockTunnel.openDesktop).toHaveBeenCalledTimes(2);
  expect(text(tree)).toMatch(/Mac de Foco/);
  await press(tree, 'Ir para o início');
  await act(async () => { pressable(tree, 'Desconectar').props.onPress(); });
  await flush();
  expect(mockTunnel.closeDesktop).toHaveBeenCalledTimes(2);
  expect(text(tree)).not.toMatch(/Desconectar/);
  await advance(HOME_PROXY_GRACE_MS);
  expect(mockTunnel.closeDesktop).toHaveBeenCalledTimes(2);
  await act(async () => tree.unmount());
});

test('the Android native reopening is awaited behind the banner and then opens the new proxy', async () => {
  const tree = await render();
  await emit('state', { state: 'reconnecting', desktopId });
  expect(text(tree)).toMatch(/Reconectando/);
  expect(text(tree)).toMatch(/Mac de Foco/);
  await advance(20_000);
  expect(mockTunnel.connect).toHaveBeenCalledTimes(1);

  mockTunnel.status.mockResolvedValue({ state: 'connected', active: { desktopId, transport: 'direct', path: 'direct', since: 1 },
    tor: { state: 'ready', progress: 100 }, desktops: 1 });
  await emit('proxy', { state: 'reopened', desktopId, url: `http://127.0.0.1:47402/?k=${'O'.repeat(43)}` });
  expect(text(tree)).toMatch(/Direta/);
  expect(text(tree)).not.toMatch(/Reconectando/);
  expect(tree.root.findAll(node => node.props.source?.uri)[0].props.source.uri).toContain('47402');
  expect(webViewMounts).toHaveLength(1);
  await act(async () => tree.unmount());
});

test('core log events reach the diagnostic ring', async () => {
  const tree = await render();
  await emit('log', { level: 'debug', message: 'pathmgr: adopt direct' });
  expect(recentDiagnostics().at(-1)).toMatchObject({ level: 'debug', message: 'pathmgr: adopt direct' });
  await act(async () => tree.unmount());
});

// Toque num aviso de sessão com o terminal já aberto: o pedido vai por
// mensagem à página carregada, sem remontar o WebView, porque o bootstrap só
// leva o pedido de quando a página carregou.
test('tapping a session notice with the terminal open sends the intent to the loaded page', async () => {
  const tree = await render();
  const webView = tree.root.findAll(node => node.props.source?.uri)[0];
  await act(async () => { webView.props.onLoad(); });
  const node = webViewMounts.at(-1);
  node.injectJavaScript.mockClear();
  const notifications = require('expo-notifications');
  const listener = notifications.addNotificationResponseReceivedListener.mock.calls.at(-1)[0];
  await act(async () => {
    listener({ notification: { request: { identifier: 'aviso', content: { data: { target: { desktopId, sessionId: 's9' } } } }, date: 1 } });
  });
  await flush();
  const scripts = node.injectJavaScript.mock.calls.map(([script]) => script).join('\n');
  expect(scripts).toMatch(/"type":"intent"/);
  expect(scripts).toMatch(/"kind":"session","sessionId":"s9"/);
  expect(webViewMounts.at(-1)).toBe(node);
  await act(async () => tree.unmount());
});

// Toque num aviso de uma aba: o pedido leva a tag, e a página abre aquela aba.
// Tag fora do formato não segue, e o toque abre só a sessão.
test('tapping a tab notice asks the page for that tab, and a malformed tag falls back to the session', async () => {
  const tree = await render();
  const webView = tree.root.findAll(node => node.props.source?.uri)[0];
  await act(async () => { webView.props.onLoad(); });
  const node = webViewMounts.at(-1);
  const notifications = require('expo-notifications');
  const listener = notifications.addNotificationResponseReceivedListener.mock.calls.at(-1)[0];
  const tap = async (target, identifier) => {
    node.injectJavaScript.mockClear();
    await act(async () => { listener({ notification: { request: { identifier, content: { data: { target } } }, date: 1 } }); });
    await flush();
    return node.injectJavaScript.mock.calls.map(([script]) => script).join('\n');
  };
  expect(await tap({ desktopId, sessionId: 's9', terminalId: 't_2' }, 'aba')).toMatch(/"kind":"session","sessionId":"s9","terminalId":"t_2"/);
  const malformed = await tap({ desktopId, sessionId: 's9', terminalId: '../t 2' }, 'aba-ruim');
  expect(malformed).toMatch(/"kind":"session","sessionId":"s9"[,}]/);
  expect(malformed).not.toMatch(/terminalId/);
  await act(async () => tree.unmount());
});

// QR de pareamento como link, decisão 083. O sistema entrega o endereço; o app
// só tira o texto dele e sempre para numa confirmação com o aviso do link.
const LINK_DESKTOP = `CIALAI2.${'eyJ2IjoyfQ'.repeat(8)}_-`;
const LINK_BROTO = `CIALAIQ1.${'eyJ2IjoxfQ'.repeat(8)}-_`;
const PAIR_LINK = `https://cialai.com.br/p#${LINK_DESKTOP}`;
const BROTO_LINK = `https://cialai.com.br/b#${LINK_BROTO}`;
const tunnelModule = () => require('cialai-tunnel');
const linkHandler = () => Linking.addEventListener.mock.calls.filter(([type]) => type === 'url').at(-1)[1];
async function deliverLink(url) {
  await act(async () => { linkHandler()({ url }); });
  await flush();
}
// Alerta mudo e limpo, mesmo se um teste anterior falhou antes de restaurar.
function spyAlert() {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  alert.mockClear();
  return alert;
}
// Nada do texto do link fica em log, armazenamento ou na loja de computadores.
function expectNoTrace(secret) {
  const tail = secret.slice(secret.indexOf('.') + 1);
  expect(JSON.stringify(recentDiagnostics())).not.toContain(tail);
  expect(JSON.stringify([...mockSecure.values()])).not.toContain(tail);
  expect(JSON.stringify(mockStore.save.mock.calls)).not.toContain(tail);
}

beforeEach(() => {
  mockAuthenticate.mockReset();
  mockAuthenticate.mockResolvedValue({ success: true });
  tunnelModule().inspectPairPayload.mockReset();
  tunnelModule().pair.mockReset();
  tunnelModule().inspectPairPayload.mockResolvedValue({ v: 2, desktop: { id: 'd_BBBBBBBBBBBBBBBBBBBBBB', name: 'Estúdio', fingerprint: 'fedcba9876543210' },
    expiresAt: 1_800_000_000, candidates: 2, known: false, approvalCode: '' });
});

test('a phone pairing link asks for the biometrics first and stops at the confirmation with the link warning', async () => {
  const alert = spyAlert();
  Linking.getInitialURL.mockResolvedValueOnce(PAIR_LINK);
  const tree = await render({ home: true });
  expect(mockAuthenticate).toHaveBeenCalledTimes(1);
  expect(mockAuthenticate.mock.calls[0][0].promptMessage).toBe('Confirmar o pedido vindo de um link');
  expect(tunnelModule().inspectPairPayload).toHaveBeenCalledWith(LINK_DESKTOP);
  expect(text(tree)).toMatch(/Vincular a Estúdio\?/);
  expect(text(tree)).toMatch(/Pedido vindo de um link/);
  expect(text(tree)).toMatch(/diante da tela do computador que mostra este QR/);
  expect(tunnelModule().pair).not.toHaveBeenCalled();

  // A segunda entrega do mesmo link, pelo evento, é descartada.
  await deliverLink(PAIR_LINK);
  // Outro link com o vínculo aberto é ignorado: a confirmação continua a do primeiro.
  await deliverLink(`https://cialai.com.br/p#CIALAI2.${'Z'.repeat(80)}`);
  await advance(30_000);
  expect(mockAuthenticate).toHaveBeenCalledTimes(1);
  expect(tunnelModule().inspectPairPayload).toHaveBeenCalledTimes(1);
  expect(tunnelModule().pair).not.toHaveBeenCalled();
  expect(text(tree)).toMatch(/Vincular a Estúdio\?/);
  expect(alert).not.toHaveBeenCalled();
  expectNoTrace(LINK_DESKTOP);
  alert.mockRestore();
  await act(async () => tree.unmount());
});

// Com a biometria configurada, cancelar ou errar descarta o link com um aviso
// curto, sem chegar à confirmação.
test.each([
  ['cancelled', { success: false, error: 'user_cancel' }],
  ['failed', { success: false, error: 'authentication_failed' }],
  ['locked out', { success: false, error: 'lockout' }],
  ['without a reason', { success: false }]
])('a pairing link whose biometrics are %s is discarded with a short message', async (_name, result) => {
  const alert = spyAlert();
  mockAuthenticate.mockResolvedValue(result);
  const tree = await render({ home: true });
  await deliverLink(PAIR_LINK);
  expect(mockAuthenticate).toHaveBeenCalledTimes(1);
  expect(tree.root.findAllByType(Pair)).toHaveLength(0);
  expect(tunnelModule().inspectPairPayload).not.toHaveBeenCalled();
  expect(text(tree)).toMatch(/Mac de Foco/);
  expect(alert).toHaveBeenCalledTimes(1);
  expect(alert.mock.calls[0]).toEqual(['Pedido descartado', 'O desbloqueio não foi confirmado. Para continuar, leia o QR de novo.']);
  expectNoTrace(LINK_DESKTOP);
  // Descartado, o link não volta: um QR lido de novo é atendido do zero.
  mockAuthenticate.mockResolvedValue({ success: true });
  await deliverLink(`https://cialai.com.br/p#CIALAI2.${'Z'.repeat(80)}`);
  expect(text(tree)).toMatch(/Pedido vindo de um link/);
  expect(tunnelModule().pair).not.toHaveBeenCalled();
  alert.mockRestore();
  await act(async () => tree.unmount());
});

// Sem bloqueio de tela o leitor interno vai à confirmação sem biometria; o
// link segue o mesmo caminho, nunca mais frouxo: para na confirmação com o
// aviso do link e espera o toque em Vincular.
test.each([
  ['Android without a screen lock', { success: false, error: 'not_enrolled' }],
  ['iPhone without a passcode', { success: false, error: 'passcode_not_set' }],
  ['biometrics unavailable', { success: false, error: 'not_available' }]
])('on %s a pairing link follows the in app reader to the confirmation', async (_name, result) => {
  const alert = spyAlert();
  mockAuthenticate.mockResolvedValue(result);
  const tree = await render({ home: true });
  await deliverLink(PAIR_LINK);
  expect(mockAuthenticate).toHaveBeenCalledTimes(1);
  expect(tunnelModule().inspectPairPayload).toHaveBeenCalledWith(LINK_DESKTOP);
  expect(text(tree)).toMatch(/Vincular a Estúdio\?/);
  expect(text(tree)).toMatch(/Pedido vindo de um link/);
  expect(alert).not.toHaveBeenCalled();
  await advance(30_000);
  expect(tunnelModule().pair).not.toHaveBeenCalled();
  expectNoTrace(LINK_DESKTOP);
  alert.mockRestore();
  await act(async () => tree.unmount());
});

test('on a device without a screen lock a Broto link still stops at its confirmation', async () => {
  mockAuthenticate.mockResolvedValue({ success: false, error: 'not_enrolled' });
  const tree = await render({ home: true });
  await deliverLink(BROTO_LINK);
  expect(text(tree)).toMatch(/Ligar um Broto\?/);
  expect(text(tree)).toMatch(/Pedido vindo de um link/);
  expect(mockTunnel.connect).not.toHaveBeenCalled();
  expect(tree.root.findAll(node => node.props.intent?.kind === 'broto-qr')).toHaveLength(0);
  await act(async () => tree.unmount());
});

test('with the biometrics turned off a pairing link goes to the confirmation without a prompt, and still waits for Vincular', async () => {
  mockSecure.set('cialai.biometrics', 'off');
  const tree = await render({ home: true });
  await deliverLink(PAIR_LINK);
  expect(mockAuthenticate).not.toHaveBeenCalled();
  expect(text(tree)).toMatch(/Pedido vindo de um link/);
  expect(tunnelModule().pair).not.toHaveBeenCalled();
  // Voltar ao início descarta o texto do link: abrir o vínculo de novo não o reaproveita.
  await act(async () => { tree.root.findAllByType(Pair)[0].props.onCancel(); });
  await flush();
  await press(tree, 'Vincular computador');
  expect(tree.root.findAllByType(Pair)[0].props.link).toBeUndefined();
  expect(tunnelModule().inspectPairPayload).toHaveBeenCalledTimes(1);
  await act(async () => tree.unmount());
});

test('malformed, look alike and scheme links are ignored without a prompt or a crash', async () => {
  const tree = await render({ home: true });
  for (const url of [
    `http://cialai.com.br/p#${LINK_DESKTOP}`,
    `https://cialai.com.br.evil.com/p#${LINK_DESKTOP}`,
    `https://cialai.com.br/b#${LINK_DESKTOP}`,
    `https://cialai.com.br/p?${LINK_DESKTOP}`,
    `cialai://pair#${LINK_DESKTOP}`,
    'https://cialai.com.br/p#',
    `https://cialai.com.br/p#CIALAI2.${'A'.repeat(3_000)}`,
    undefined
  ]) await deliverLink(url);
  expect(mockAuthenticate).not.toHaveBeenCalled();
  expect(tunnelModule().inspectPairPayload).not.toHaveBeenCalled();
  expect(tree.root.findAllByType(Pair)).toHaveLength(0);
  expect(text(tree)).not.toContain(LINK_DESKTOP.slice(8));
  await act(async () => tree.unmount());
});

test('a Broto link waits for the computers, confirms the controlling computer and hands the text to the broto-qr intent', async () => {
  let loaded;
  mockStore.load.mockReturnValue(new Promise(resolve => { loaded = resolve; }));
  Linking.getInitialURL.mockResolvedValueOnce(BROTO_LINK);
  const tree = await render({ home: true });
  // Sem a lista de computadores ainda, nada é pedido.
  expect(mockAuthenticate).not.toHaveBeenCalled();
  await act(async () => { loaded({ store: stored, legacyDiscarded: false }); });
  await flush();
  expect(mockAuthenticate).toHaveBeenCalledTimes(1);
  expect(text(tree)).toMatch(/Ligar um Broto\?/);
  expect(text(tree)).toMatch(/Pedido vindo de um link/);
  expect(text(tree)).toMatch(/O Broto vai ser controlado por Mac de Foco\./);
  expect(text(tree)).not.toContain(LINK_BROTO.slice(9));
  expect(mockTunnel.connect).not.toHaveBeenCalled();

  await act(async () => { pressable(tree, 'Continuar').props.onPress(); });
  await flush();
  expect(mockTunnel.connect).toHaveBeenCalledWith(desktopId);
  const shell = tree.root.findAll(node => node.props.intent?.kind === 'broto-qr')[0];
  expect(shell.props.intent).toMatchObject({ kind: 'broto-qr', payload: LINK_BROTO });
  expect(text(tree)).not.toMatch(/Ligar um Broto\?/);

  // A folha do Broto na página ainda corre: um link novo é ignorado.
  await deliverLink(PAIR_LINK);
  expect(mockAuthenticate).toHaveBeenCalledTimes(1);
  expect(tree.root.findAllByType(Pair)).toHaveLength(0);
  expectNoTrace(LINK_BROTO);
  await act(async () => tree.unmount());
});

test('cancelling the Broto link confirmation sends nothing to any computer', async () => {
  const tree = await render({ home: true });
  await deliverLink(BROTO_LINK);
  expect(text(tree)).toMatch(/Ligar um Broto\?/);
  await act(async () => { pressable(tree, 'Cancelar').props.onPress(); });
  await flush();
  expect(text(tree)).not.toMatch(/Ligar um Broto\?/);
  expect(mockTunnel.connect).not.toHaveBeenCalled();
  expect(tree.root.findAll(node => node.props.intent?.kind === 'broto-qr')).toHaveLength(0);
  await act(async () => tree.unmount());
});

