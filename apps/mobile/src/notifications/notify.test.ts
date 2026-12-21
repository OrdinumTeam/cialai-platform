import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { t } from '../i18n';
import { nativeNotice, noticeAttachment, noticeRequest, onNoticeOpened, presentNotices } from './notify';

const mockNative = {
  listeners: new Set<(event: { kind: string; payload: unknown }) => void>(),
  presentNotice: jest.fn(async (_notice: unknown) => true),
  opened: null as null | { desktopId: string; sessionId: string; terminalId?: string }
};
jest.mock('cialai-tunnel', () => ({
  addListener: (handler: (event: { kind: string; payload: unknown }) => void) => {
    mockNative.listeners.add(handler);
    return { remove: () => mockNative.listeners.delete(handler) };
  },
  canPresentNotices: () => true,
  presentNotice: (notice: unknown) => mockNative.presentNotice(notice),
  takeOpenedNotice: () => { const opened = mockNative.opened; mockNative.opened = null; return opened; }
}));
const mockFiles: { uri: string; bytes: Uint8Array }[] = [];
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'file:///cache' },
  Directory: class { exists = true; uri: string; constructor(...parts: string[]) { this.uri = parts.join('/'); } create() {} },
  File: class {
    uri: string;
    constructor(directory: { uri: string }, name: string) { this.uri = `${directory.uri}/${name}`; }
    write(bytes: Uint8Array) { mockFiles.push({ uri: this.uri, bytes }); }
  }
}));

jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponse: jest.fn(() => null),
  clearLastNotificationResponse: jest.fn(),
  getPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
  scheduleNotificationAsync: jest.fn(async () => 'id'),
  AndroidImportance: { DEFAULT: 3, HIGH: 4 }
}));

const mocked = Notifications as jest.Mocked<typeof Notifications>;
const target = { desktopId: 'd', sessionId: 's1' };
const response = (data: Record<string, unknown>) =>
  ({ notification: { request: { identifier: 'd:s1', content: { data } }, date: 1 } }) as unknown as Notifications.NotificationResponse;

test('an attention notice carries the computer, the session color and the session it opens', () => {
  const request = noticeRequest({
    key: 'k', title: '🟢 site-exemplo', body: 'Pediu atenção', subtitle: 'Mac', color: '#1f9d5b',
    channel: 'attention', identifier: 'd:s1', target
  });
  expect(request.identifier).toBe('d:s1');
  // No iPhone o som vai sempre explícito: desligado fora dos avisos com som.
  expect(request.content).toEqual({ title: '🟢 site-exemplo', body: 'Pediu atenção', subtitle: 'Mac', color: '#1f9d5b', data: { target }, sound: false });
});

test('a plain notice keeps only title and body', () => {
  const request = noticeRequest({ key: 'k', title: 'Codex perto do limite', body: 'Limite de 5 horas em 80%' });
  expect(request.identifier).toBeUndefined();
  expect(request.content).toEqual({ title: 'Codex perto do limite', body: 'Limite de 5 horas em 80%', sound: false });
});

test('tapping a session notice opens it, also when the tap launched the app, and only once', () => {
  const opened: unknown[] = [];
  mocked.getLastNotificationResponse.mockReturnValueOnce(response({ target }));
  const stop = onNoticeOpened(value => opened.push(value));
  expect(opened).toEqual([target]);
  expect(mocked.clearLastNotificationResponse).toHaveBeenCalledTimes(1);
  const listener = mocked.addNotificationResponseReceivedListener.mock.calls[0]![0];
  listener(response({ target: { desktopId: 'd', sessionId: 's2' } }));
  listener(response({ other: true }));
  expect(opened).toEqual([target, { desktopId: 'd', sessionId: 's2' }]);
  stop();
});

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const withImage = { key: 'k2', title: 'site-exemplo', body: 'Pediu atenção', subtitle: 'Mac', color: '#1a4fa0', channel: 'attention' as const,
  identifier: 'd:s1', target, image: PNG };

test('the Android notice carries the session image, its color, the tag that replaces the previous one and the session it opens', () => {
  expect(nativeNotice(withImage)).toEqual({
    tag: 'd:s1', channel: 'attention', channelName: expect.any(String), title: 'site-exemplo', body: 'Pediu atenção',
    subtitle: 'Mac', color: '#1a4fa0', image: PNG, desktopId: 'd', sessionId: 's1'
  });
  // Sem identificador, a chave do aviso vira a etiqueta; sem imagem, nada de imagem.
  expect(nativeNotice({ key: 'k', title: 't', body: 'b' })).toEqual({ tag: 'k', channel: 'activity', channelName: expect.any(String), title: 't', body: 'b' });
});

test('the iPhone notice attaches the session image as a file of its own', () => {
  const attachment = noticeAttachment(withImage);
  expect(attachment).toEqual({ identifier: 'session', url: expect.stringMatching(/^file:\/\/\/cache\/notice-badges\/badge-\d+-\d+\.png$/), type: null, typeHint: 'public.png', hideThumbnail: false });
  expect(Array.from(mockFiles.at(-1)!.bytes.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
  expect(noticeAttachment({ ...withImage, url: undefined, image: 'not a png' } as never)).toBeNull();
  expect(noticeAttachment({ key: 'k', title: 't', body: 'b' })).toBeNull();
  expect(noticeRequest(withImage, attachment).content.attachments).toEqual([attachment]);
});

test('on Android the native module draws the notice; when it fails the expo notice still goes out', async () => {
  const os = Platform.OS;
  Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  try {
    await presentNotices([withImage]);
    expect(mockNative.presentNotice).toHaveBeenCalledWith(expect.objectContaining({ tag: 'd:s1', image: PNG }));
    expect(mocked.scheduleNotificationAsync).not.toHaveBeenCalled();
    mockNative.presentNotice.mockResolvedValueOnce(false);
    await presentNotices([{ ...withImage, key: 'k3' }]);
    expect(mocked.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  } finally {
    Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
  }
});

test('tapping a notice drawn by Android opens its session, also when the tap launched the app', () => {
  const os = Platform.OS;
  Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  try {
    const opened: unknown[] = [];
    mockNative.opened = { desktopId: 'd', sessionId: 's9' };
    const stop = onNoticeOpened(value => opened.push(value));
    expect(opened).toEqual([{ desktopId: 'd', sessionId: 's9' }]);
    mockNative.opened = { desktopId: 'd', sessionId: 's10' };
    mockNative.listeners.forEach(listener => listener({ kind: 'notice', payload: {} }));
    mockNative.listeners.forEach(listener => listener({ kind: 'notice', payload: {} }));
    expect(opened).toEqual([{ desktopId: 'd', sessionId: 's9' }, { desktopId: 'd', sessionId: 's10' }]);
    stop();
    expect(mockNative.listeners.size).toBe(0);
  } finally {
    Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
  }
});

// Som nos avisos, ABA-11. Cada teste carrega o módulo de novo, porque os
// canais e o manipulador são configurados uma vez por processo.
type NotifyModule = typeof import('./notify');
function freshNotify(): NotifyModule {
  let loaded: NotifyModule | null = null;
  jest.isolateModules(() => { loaded = jest.requireActual<NotifyModule>('./notify'); });
  return loaded!;
}
function onPlatform<T>(os: 'ios' | 'android', run: () => T): T {
  const previous = Platform.OS;
  Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
  try { return run(); } finally { Object.defineProperty(Platform, 'OS', { value: previous, configurable: true }); }
}
// O mesmo para uma chamada assíncrona: a plataforma só volta depois dela terminar.
async function onPlatformAsync<T>(os: 'ios' | 'android', run: () => Promise<T>): Promise<T> {
  const previous = Platform.OS;
  Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
  try { return await run(); } finally { Object.defineProperty(Platform, 'OS', { value: previous, configurable: true }); }
}
const channelIds = () => mocked.setNotificationChannelAsync.mock.calls.map(([id]) => id);
const approval = { ...withImage, key: 'loud', alert: 'approval' as const };

describe('sound on notices', () => {
  beforeEach(() => {
    mocked.setNotificationChannelAsync.mockClear();
    mocked.requestPermissionsAsync.mockClear();
    mocked.scheduleNotificationAsync.mockClear();
    mockNative.presentNotice.mockClear();
  });

  test('with the sound preference off nothing asks for sound and no channel changes', async () => {
    const notify = freshNotify();
    await onPlatformAsync('android', async () => {
      mocked.getPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: true } as never);
      await notify.requestNotificationPermission();
      await notify.presentNotices([approval]);
    });
    expect(mocked.requestPermissionsAsync).toHaveBeenCalledWith({ ios: { allowAlert: true, allowBadge: false, allowSound: false } });
    expect(channelIds()).toEqual(['activity', 'attention']);
    expect(mockNative.presentNotice).toHaveBeenCalledWith(expect.objectContaining({ tag: 'd:s1', channel: 'attention' }));
    // No iPhone, um aviso de aprovação segue mudo e quem já autorizou não é perguntado de novo.
    const ios = freshNotify();
    mocked.requestPermissionsAsync.mockClear();
    await onPlatformAsync('ios', () => ios.requestNotificationPermission());
    expect(mocked.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(ios.noticeRequest(approval).content.sound).toBe(false);
  });

  test('on Android the sound goes through a channel of its own, only for approval, delivered and error', async () => {
    const notify = freshNotify();
    await onPlatformAsync('android', () => notify.presentNotices([approval, { ...withImage, key: 'quiet' }], true));
    expect(channelIds()).toEqual(['activity', 'attention', 'alert']);
    // O nome vem do catálogo no idioma da máquina que roda o teste.
    expect(mocked.setNotificationChannelAsync).toHaveBeenCalledWith('alert', { name: t('mobile.notify.channel.alert'), importance: 4 });
    expect(mockNative.presentNotice.mock.calls.map(([notice]) => (notice as { channel: string }).channel)).toEqual(['alert', 'attention']);
    // O canal com som é criado uma vez.
    await onPlatformAsync('android', () => notify.presentNotices([{ ...approval, key: 'loud2' }], true));
    expect(channelIds().filter(id => id === 'alert')).toHaveLength(1);
    // Se o nativo falhar, o aviso do expo vai pelo mesmo canal.
    expect(onPlatform('android', () => notify.noticeRequest(approval, null, true)).trigger).toEqual({ channelId: 'alert' });
  });

  test('on the iPhone the sound is asked again and plays only on the marked notices', async () => {
    const notify = freshNotify();
    await onPlatformAsync('ios', () => notify.requestNotificationPermission(true));
    expect(mocked.requestPermissionsAsync).toHaveBeenCalledWith({ ios: { allowAlert: true, allowBadge: false, allowSound: true } });
    expect(channelIds()).toEqual([]);
    await onPlatformAsync('ios', () => notify.presentNotices([approval, { ...withImage, key: 'quiet-ios' }], true));
    expect(mocked.scheduleNotificationAsync.mock.calls.map(([request]) => request.content.sound)).toEqual([true, false]);
    // Um aviso negado de vez não pergunta de novo.
    mocked.requestPermissionsAsync.mockClear();
    mocked.getPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: false } as never);
    expect(await onPlatformAsync('ios', () => notify.requestNotificationPermission(true))).toBe('denied');
    expect(mocked.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  test('the iPhone sound setting is read from the system', async () => {
    const notify = freshNotify();
    mocked.getPermissionsAsync.mockResolvedValueOnce({ granted: true, canAskAgain: true, ios: { allowsSound: false } } as never);
    expect(await onPlatformAsync('ios', () => notify.noticeSound())).toBe('off');
    mocked.getPermissionsAsync.mockResolvedValueOnce({ granted: true, canAskAgain: true, ios: { allowsSound: true } } as never);
    expect(await onPlatformAsync('ios', () => notify.noticeSound())).toBe('on');
    mocked.getPermissionsAsync.mockResolvedValueOnce({ granted: true, canAskAgain: true, ios: { allowsSound: null } } as never);
    expect(await onPlatformAsync('ios', () => notify.noticeSound())).toBe('off');
    expect(await onPlatformAsync('android', () => notify.noticeSound())).toBe('on');
  });
});

describe('tapping a notice opens the tab', () => {
  const tabTarget = { desktopId: 'd', sessionId: 's1', terminalId: 't_2' };

  test('the tab tag travels with the notice and comes back with the tap', () => {
    expect(noticeRequest({ key: 'k', title: 't', body: 'b', target: tabTarget }).content.data).toEqual({ target: tabTarget });
    expect(nativeNotice({ key: 'k', title: 't', body: 'b', target: tabTarget })).toEqual(expect.objectContaining({ sessionId: 's1', terminalId: 't_2' }));
    const opened: unknown[] = [];
    mocked.getLastNotificationResponse.mockReturnValueOnce(response({ target: tabTarget }));
    const stop = onNoticeOpened(value => opened.push(value));
    const listener = mocked.addNotificationResponseReceivedListener.mock.calls.at(-1)![0];
    listener(response({ target: { ...tabTarget, terminalId: '../t 2' } }));
    listener(response({ target: { ...tabTarget, terminalId: 42 } }));
    expect(opened).toEqual([tabTarget, target, target]);
    stop();
  });

  test('a tab tag drawn by Android comes back only in the tag format', () => {
    onPlatform('android', () => {
      const opened: unknown[] = [];
      mockNative.opened = tabTarget;
      const stop = onNoticeOpened(value => opened.push(value));
      mockNative.opened = { ...tabTarget, terminalId: 'x'.repeat(81) };
      mockNative.listeners.forEach(listener => listener({ kind: 'notice', payload: {} }));
      expect(opened).toEqual([tabTarget, target]);
      stop();
    });
  });
});
