import {
  addListener as addTunnelListener, canPresentNotices, presentNotice, takeOpenedNotice, type NativeNotice
} from 'cialai-tunnel';
import { Directory, File, Paths } from 'expo-file-system';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { isTerminalTag } from '../bridge/messages';
import { t } from '../i18n';
import type { LocalNotice, NoticeChannel, NoticeTarget } from './watch';

// Avisos locais, disparados pelo próprio app quando um retrato novo do
// computador chega. Não há push remoto: com o app fechado, ou suspenso pelo
// sistema, nenhum retrato chega e nenhum aviso sai. No Android a conexão fica
// viva em segundo plano pelo serviço do módulo nativo, que também desenha o
// aviso com a imagem da sessão como ícone grande; no iPhone a imagem vai
// anexada, como miniatura.
export type NotificationPermission = 'granted' | 'denied' | 'undetermined';

// No Android, a atenção tem canal próprio, com importância alta para aparecer
// por cima da tela; atividade e uso seguem discretos. Os dois existem desde
// antes do som e ficam como a pessoa os deixou: o Android não deixa o app
// mudar o som nem a importância de um canal criado. O aviso com som vai por um
// canal à parte, `alert`, criado só quando a pessoa liga o som nos ajustes do
// app, com o som padrão de aviso do aparelho.
type SystemChannel = NoticeChannel | 'alert';
const CHANNELS: Record<SystemChannel, { key: string; importance: Notifications.AndroidImportance }> = {
  activity: { key: 'mobile.notify.channel', importance: Notifications.AndroidImportance.DEFAULT },
  attention: { key: 'mobile.notify.channel.attention', importance: Notifications.AndroidImportance.HIGH },
  alert: { key: 'mobile.notify.channel.alert', importance: Notifications.AndroidImportance.HIGH }
};
const BASE_CHANNELS: readonly NoticeChannel[] = ['activity', 'attention'];
const MAX_REMEMBERED = 200;
const shown = new Set<string>();
let configured = false;
let alertChannel = false;

const createChannel = (id: SystemChannel) =>
  Notifications.setNotificationChannelAsync(id, { name: t(CHANNELS[id].key), importance: CHANNELS[id].importance }).catch(() => undefined);

// Com o app na frente o aviso nativo sai sem som: a página toca o dela, pela
// preferência que tem, e a aba à vista não avisa.
function configure(sound = false) {
  if (!configured) {
    configured = true;
    Notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false })
    });
    if (Platform.OS === 'android') BASE_CHANNELS.forEach(createChannel);
  }
  if (sound && !alertChannel && Platform.OS === 'android') {
    alertChannel = true;
    void createChannel('alert');
  }
}

function stateOf(response: { granted: boolean; canAskAgain: boolean }): NotificationPermission {
  if (response.granted) return 'granted';
  return response.canAskAgain ? 'undetermined' : 'denied';
}

export async function notificationPermission(): Promise<NotificationPermission> {
  try {
    return stateOf(await Notifications.getPermissionsAsync());
  } catch {
    return 'denied';
  }
}

// Pede a permissão uma vez; se o usuário já negou, o sistema não pergunta de
// novo e o caminho é o ajuste do aparelho. Sem `sound`, o pedido é o de
// sempre, sem som. Com `sound`, no iPhone o pedido vai também com o aviso já
// autorizado, porque é o único jeito de pedir o som a quem autorizou sem ele.
// A Apple não mostra pergunta depois da primeira resposta; se o som entra ou
// não, o app lê depois em `noticeSound`.
export async function requestNotificationPermission(sound = false): Promise<NotificationPermission> {
  try {
    configure(sound);
    const current = await Notifications.getPermissionsAsync();
    if (!current.granted && !current.canAskAgain) return 'denied';
    if (current.granted && !(sound && Platform.OS === 'ios')) return 'granted';
    const answer = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: false, allowSound: sound } });
    return answer.granted ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

// Se o aviso pode tocar, como os ajustes do aparelho estão agora. No iPhone é
// o interruptor Sons das notificações do app. No Android o som é do canal e
// a pessoa o muda nos ajustes do canal; aqui conta como ligado.
export type NoticeSound = 'on' | 'off';
export async function noticeSound(): Promise<NoticeSound> {
  if (Platform.OS !== 'ios') return 'on';
  try {
    return (await Notifications.getPermissionsAsync()).ios?.allowsSound === true ? 'on' : 'off';
  } catch {
    return 'off';
  }
}

// Mostra cada aviso uma vez por chave, mesmo que o retrato vá e volte. Com
// `sound`, a preferência Som nos avisos, só os avisos marcados com `alert`
// tocam: aprovação, resposta entregue e erro.
export async function presentNotices(notices: readonly LocalNotice[], sound = false): Promise<void> {
  const fresh = notices.filter(notice => !shown.has(notice.key));
  if (!fresh.length) return;
  configure(sound);
  if ((await notificationPermission()) !== 'granted') return;
  for (const notice of fresh) {
    shown.add(notice.key);
    if (shown.size > MAX_REMEMBERED) shown.delete(shown.values().next().value!);
    const loud = sound && !!notice.alert;
    if (Platform.OS === 'android' && canPresentNotices()) {
      // O nativo desenha o aviso com a imagem; se ele falhar, sai pelo expo, sem ela.
      if (await presentNotice(nativeNotice(notice, loud)).catch(() => false)) continue;
    }
    const attachment = Platform.OS === 'ios' ? noticeAttachment(notice) : null;
    await Notifications.scheduleNotificationAsync(noticeRequest(notice, attachment, loud)).catch(() => undefined);
  }
}

const channelOf = (notice: LocalNotice, loud: boolean): SystemChannel => (loud ? 'alert' : notice.channel ?? 'activity');

// O aviso como o módulo Android desenha: a etiqueta faz o aviso novo de uma
// sessão substituir o anterior, como o identificador do expo.
export function nativeNotice(notice: LocalNotice, loud = false): NativeNotice {
  const channel = channelOf(notice, loud);
  return {
    tag: notice.identifier ?? notice.key,
    channel,
    channelName: t(CHANNELS[channel].key),
    title: notice.title,
    body: notice.body,
    ...(notice.subtitle ? { subtitle: notice.subtitle } : {}),
    ...(notice.color ? { color: notice.color } : {}),
    ...(notice.image ? { image: notice.image } : {}),
    ...(notice.target ? { desktopId: notice.target.desktopId, sessionId: notice.target.sessionId } : {}),
    ...(notice.target?.terminalId ? { terminalId: notice.target.terminalId } : {})
  };
}

const PNG_BASE64 = /^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/;
let attachmentSeq = 0;

// A imagem da sessão num arquivo para o iOS anexar. O sistema move o arquivo
// para o próprio depósito, então cada aviso grava o seu.
export function noticeAttachment(notice: LocalNotice): Notifications.NotificationContentAttachmentIos | null {
  if (!notice.image || !PNG_BASE64.test(notice.image)) return null;
  try {
    const directory = new Directory(Paths.cache, 'notice-badges');
    if (!directory.exists) directory.create({ intermediates: true });
    const file = new File(directory, `badge-${Date.now()}-${attachmentSeq++}.png`);
    const binary = globalThis.atob(notice.image);
    file.write(Uint8Array.from(binary, character => character.charCodeAt(0)));
    return { identifier: 'session', url: file.uri, type: null, typeHint: 'public.png', hideThumbnail: false };
  } catch {
    return null;
  }
}

// Pedido ao sistema para um aviso: título, corpo, o computador como subtítulo
// no iOS, a cor da sessão no Android, a imagem da sessão anexada no iOS e a
// sessão que o toque abre. No iPhone o som vai sempre explícito: sem ele, o
// expo põe o som padrão em todo aviso, e o aviso só ficava mudo porque a
// permissão foi pedida sem som. No Android o som é o do canal.
export function noticeRequest(notice: LocalNotice,
  attachment: Notifications.NotificationContentAttachmentIos | null = null, loud = false): Notifications.NotificationRequestInput {
  const channelId = channelOf(notice, loud);
  return {
    ...(notice.identifier ? { identifier: notice.identifier } : {}),
    content: {
      title: notice.title,
      body: notice.body,
      ...(notice.subtitle ? { subtitle: notice.subtitle } : {}),
      ...(notice.color ? { color: notice.color } : {}),
      ...(notice.target ? { data: { target: notice.target } } : {}),
      ...(attachment ? { attachments: [attachment] } : {}),
      ...(Platform.OS === 'ios' ? { sound: loud } : {})
    },
    trigger: Platform.OS === 'android' ? { channelId } : null
  };
}

// Alvo do toque como o aviso guardou. A aba só segue com a tag no formato;
// fora dele, o toque abre a sessão.
function noticeTarget(value: unknown): NoticeTarget | null {
  if (typeof value !== 'object' || value === null) return null;
  const target = value as Partial<Record<keyof NoticeTarget, unknown>>;
  if (typeof target.desktopId !== 'string' || typeof target.sessionId !== 'string') return null;
  return { desktopId: target.desktopId, sessionId: target.sessionId, ...(isTerminalTag(target.terminalId) ? { terminalId: target.terminalId } : {}) };
}

const targetOf = (response: Notifications.NotificationResponse | null) => noticeTarget(response?.notification.request.content.data?.target);

// Toque num aviso de sessão: com o app aberto, e também quando o toque é que
// abriu o app. A resposta guardada pelo sistema é apagada depois de atendida,
// para a mesma sessão não reabrir na próxima montagem.
export function onNoticeOpened(listener: (target: NoticeTarget) => void): () => void {
  const deliver = (response: Notifications.NotificationResponse | null) => {
    const target = targetOf(response);
    if (!target) return;
    try { Notifications.clearLastNotificationResponse(); } catch { /* sem resposta guardada */ }
    listener(target);
  };
  const subscription = Notifications.addNotificationResponseReceivedListener(deliver);
  try { deliver(Notifications.getLastNotificationResponse()); } catch { /* módulo sem resposta guardada */ }
  // Avisos desenhados pelo Android: o toque chega pelo módulo, que guarda a
  // sessão até ser buscada, também quando o toque é que abriu o app.
  const deliverNative = () => {
    const opened = noticeTarget(takeOpenedNotice());
    if (opened) listener(opened);
  };
  const native = Platform.OS === 'android'
    ? addTunnelListener(event => { if (event.kind === 'notice') deliverNative(); })
    : null;
  if (native) deliverNative();
  return () => {
    subscription.remove();
    native?.remove();
  };
}
