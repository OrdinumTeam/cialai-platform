import {
  isTerminalTag, type AgentId, type DashboardMessage, type DashboardSession, type SessionAttention, type SessionTone, type SessionTurn
} from '../bridge/messages';
import { baseName, percentOf, sessionEnded, sessionLive } from '../dashboard/model';
import { plainText } from '../desktops/format';

// Quais avisos locais o usuário ligou nos ajustes. Todos começam desligados:
// o sistema só pede permissão quando o usuário liga o primeiro. `sound` não é
// um aviso: liga o som do sistema nos avisos de aprovação, resposta entregue e
// erro, e também nasce desligado.
export type NotificationPrefs = { sessions: boolean; usage: boolean; attention: boolean; sound: boolean };
export const NOTIFICATION_KINDS: readonly (keyof NotificationPrefs)[] = ['attention', 'sessions', 'usage'];
export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = Object.freeze({ sessions: false, usage: false, attention: false, sound: false });
export const NOTIFICATION_STORAGE_KEY = 'cialai.notifications';

export function parseNotificationPrefs(raw: string | null | undefined): NotificationPrefs {
  if (!raw) return { ...DEFAULT_NOTIFICATION_PREFS };
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return { ...DEFAULT_NOTIFICATION_PREFS };
    const record = value as Record<string, unknown>;
    return { sessions: record.sessions === true, usage: record.usage === true, attention: record.attention === true, sound: record.sound === true };
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFS };
  }
}

// `channel` separa o que pede a pessoa agora, a atenção, do resto. `color`
// pinta o aviso no Android; `target` abre a sessão no toque, e a aba quando
// a sessão tem várias; `identifier` faz o aviso novo de uma sessão, ou de uma
// aba, substituir o anterior em vez de empilhar. `image` é o ícone da sessão
// em branco sobre a cor dela, em PNG base64, que a página desenhou: ícone
// grande no Android e miniatura no iPhone. `alert` marca os acontecimentos que
// tocam som no computador, pela decisão 084: só eles podem tocar no celular.
export type NoticeChannel = 'activity' | 'attention';
export type NoticeAlert = 'approval' | 'delivered' | 'error';
export type NoticeTarget = { desktopId: string; sessionId: string; terminalId?: string };
export type LocalNotice = {
  key: string; title: string; body: string;
  subtitle?: string; color?: string; channel?: NoticeChannel; identifier?: string; target?: NoticeTarget;
  image?: string; alert?: NoticeAlert;
};
type Translate = (key: string, values?: Record<string, string | number>) => string;

const LIVE = new Set(['running', 'starting']);
const ENDED = new Set(['exited', 'error']);
// O primeiro é o começo do vermelho no Início e na Barra de IA; o segundo é
// o limite esgotado. O âmbar, de 60%, não vira aviso.
const THRESHOLDS = [0.8, 1] as const;
const AGENT_KEYS = { codex: 'mobile.home.agent.codex', claude: 'mobile.home.agent.claude' } as const;
const ATTENTION_KEYS = {
  bell: 'mobile.notify.attention.bell',
  notify: 'mobile.notify.attention.notify',
  finished: 'mobile.notify.attention.finished'
} as const;

// A cor da sessão no título, porque o iOS não pinta o aviso: a bolinha de cor
// mais perto do tom. Sessão sem cor fica sem bolinha, no rosa do app.
const DOTS = [
  { until: 18, dot: '🔴' }, { until: 45, dot: '🟠' }, { until: 70, dot: '🟡' }, { until: 176, dot: '🟢' },
  { until: 245, dot: '🔵' }, { until: 315, dot: '🟣' }, { until: 360, dot: '🔴' }
] as const;

export function colorDot(hex: string): string {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) return '';
  const [r, g, b] = match.slice(1).map(part => parseInt(part, 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const lightness = (max + min) / 2;
  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1));
  if (saturation < 0.15) return '⚪';
  const hue = max === r ? 60 * (((g - b) / delta) % 6) : max === g ? 60 * ((b - r) / delta + 2) : 60 * ((r - g) / delta + 4);
  const degrees = (hue + 360) % 360;
  return DOTS.find(entry => degrees < entry.until)?.dot ?? '';
}

// Título com a bolinha da cor, quando a sessão tem uma, e o nome dela.
function sessionTitle(session: DashboardSession): string {
  const name = session.name || baseName(session.cwd);
  const dot = session.color && session.tone ? colorDot(session.tone.dark.base) : '';
  return dot ? `${dot} ${name}` : name;
}

// Cor do aviso no Android: a base clara do tom, que é a mais saturada. Sem
// tom, de página antiga, fica a cor do app.
const noticeColor = (tone: SessionTone | null) => tone?.light.base;

// Imagem da sessão no retrato novo, quando a página mandou.
const noticeImage = (snapshot: DashboardMessage, session: DashboardSession): { image?: string } => {
  const image = session.badge ? snapshot.badges?.[session.badge] : undefined;
  return image ? { image } : {};
};

// Uma aba para comparar entre retratos. Sem `terminals`, a sessão é a aba e
// fica sem tag: chave, identificador e texto do aviso ficam como antes das abas.
// `failed` é o erro como o computador o conta: com abas, o estado `error`
// também cobre a saída com código diferente de zero; sem abas, só o status.
type Tab = {
  tag: string | null; title: string; agent: AgentId | null; status: string; failed: boolean;
  attention: SessionAttention | null; turn: SessionTurn | null; viewed: boolean;
};
// Título da aba no aviso, como texto simples: sem controle nem marca de
// direção, e curto. Sem título, a posição da aba.
const TAB_TITLE_MAX = 40;

function tabsOf(session: DashboardSession): Tab[] {
  if (!session.terminals) {
    return [{
      tag: null, title: '', agent: session.agent, status: session.status, failed: session.status === 'error',
      attention: session.attention, turn: session.turn, viewed: session.viewed
    }];
  }
  return session.terminals.map((terminal, index) => ({
    tag: terminal.id, title: plainText(terminal.title, TAB_TITLE_MAX) || String(index + 1), agent: terminal.agent, status: terminal.status,
    failed: terminal.status === 'error' || terminal.state === 'error', attention: terminal.attention, turn: terminal.turn, viewed: terminal.viewed
  }));
}

// A mesma aba no retrato anterior: entre dois retratos com abas, pela tag.
// Quando só um dos dois tem abas, a sessão de um terminal corresponde à aba
// de tag igual ao id da sessão, que é a primeira; outra aba é nova e ainda
// não avisa, como a sessão que acabou de aparecer.
function previousTab(was: DashboardSession, session: DashboardSession, tab: Tab): Tab | undefined {
  const before = tabsOf(was);
  if (tab.tag === null) return was.terminals ? before.find(item => item.tag === session.id) : before[0];
  if (!was.terminals) return tab.tag === session.id ? before[0] : undefined;
  return before.find(item => item.tag === tab.tag);
}

// O toque abre a sessão e, com abas, a aba do aviso, se a tag estiver no formato.
const tabTarget = (desktopId: string, session: DashboardSession, tab: Tab): NoticeTarget =>
  ({ desktopId, sessionId: session.id, ...(isTerminalTag(tab.tag) ? { terminalId: tab.tag } : {}) });

// Chave, identificador e alvo de um aviso de aba. A chave leva a tag, e duas
// abas nunca viram um aviso só. A primeira aba fica com o identificador da
// sessão, para substituir o aviso de quando a sessão tinha um terminal.
function tabNotice(desktopId: string, session: DashboardSession, tab: Tab, event: string) {
  const sessionKey = `${desktopId}:${session.id}`;
  return {
    key: tab.tag === null ? `${sessionKey}:${event}` : `${sessionKey}:${tab.tag}:${event}`,
    identifier: tab.tag === null || tab.tag === session.id ? sessionKey : `${sessionKey}:${tab.tag}`,
    target: tabTarget(desktopId, session, tab)
  };
}

type TabEvent = { body: string; event: string; alert?: NoticeAlert };

// O que mudou numa aba: o sino, o aviso do terminal, o processo que terminou
// fora da tela, o agente que passou a aguardar ou pedir permissão e a
// resposta que ficou pronta. Um acontecimento por aba de cada vez.
function tabEvent(tab: Tab, was: Tab, previousAt: number, t: Translate): TabEvent | null {
  const agent = tab.agent ? t(AGENT_KEYS[tab.agent]) : t('mobile.notify.attention.agent');
  const attention = tab.attention;
  if (attention && attention.at !== was.attention?.at) {
    return {
      body: attention.message || t(ATTENTION_KEYS[attention.kind]),
      event: `attention:${attention.at}`,
      ...(attention.kind === 'finished' ? { alert: 'delivered' as const } : {})
    };
  }
  if (!tab.turn || tab.turn.state === was.turn?.state) return null;
  const event = `turn:${tab.turn.state}:${previousAt}`;
  if (tab.turn.state === 'waiting') {
    return { body: t(tab.turn.waitingFor === 'permission' ? 'mobile.notify.attention.permission' : 'mobile.notify.attention.waiting', { agent }), event, alert: 'approval' };
  }
  if (tab.turn.state === 'done' && was.turn?.state === 'busy') return { body: t('mobile.notify.attention.done', { agent }), event, alert: 'delivered' };
  return null;
}

// O texto diz qual aba quando a sessão tem várias. O ponto final da mensagem
// sai para a frase continuar, como na página.
const inTab = (body: string, tab: Tab, t: Translate) =>
  tab.tag === null ? body : t('mobile.notify.inTab', { message: body.replace(/[.。]+$/u, ''), tab: tab.title });

// O que muda e pede a pessoa numa sessão, entre dois retratos, aba por aba.
// A aba que a pessoa está olhando no celular não avisa.
function attentionNotices(previous: DashboardMessage, next: DashboardMessage, desktopId: string,
  desktopName: string, t: Translate): LocalNotice[] {
  const before = new Map(previous.sessions.map(session => [session.id, session]));
  const notices: LocalNotice[] = [];
  for (const session of next.sessions) {
    const was = before.get(session.id);
    if (!was) continue;
    for (const tab of tabsOf(session)) {
      const wasTab = tab.viewed ? undefined : previousTab(was, session, tab);
      const change = wasTab ? tabEvent(tab, wasTab, previous.at, t) : null;
      if (!change) continue;
      notices.push({
        ...tabNotice(desktopId, session, tab, change.event),
        title: sessionTitle(session),
        body: inTab(change.body, tab, t),
        subtitle: desktopName,
        color: noticeColor(session.tone),
        channel: 'attention',
        ...(change.alert ? { alert: change.alert } : {}),
        ...noticeImage(next, session)
      });
    }
  }
  return notices;
}

// Sessão que parou: com abas, só quando todas pararam. Uma aba que parou numa
// sessão que segue aberta avisa como aba, com a tag na chave.
function endedNotices(previous: DashboardMessage, next: DashboardMessage, desktopId: string,
  desktopName: string, t: Translate): LocalNotice[] {
  const before = new Map(previous.sessions.map(session => [session.id, session]));
  const notices: LocalNotice[] = [];
  for (const session of next.sessions) {
    const was = before.get(session.id);
    if (!was || !sessionLive(was)) continue;
    const name = session.name || baseName(session.cwd);
    const common = { body: t('mobile.notify.session.detail', { computer: desktopName }), color: noticeColor(session.tone), ...noticeImage(next, session) };
    if (sessionEnded(session)) {
      const failed = tabsOf(session).some(tab => tab.failed);
      // A sessão reaberta mantém o id; o instante do retrato separa um
      // encerramento do seguinte.
      notices.push({
        key: `${desktopId}:session:${session.id}:${failed ? 'error' : 'exited'}:${previous.at}`,
        title: t(failed ? 'mobile.notify.session.failed' : 'mobile.notify.session.ended', { name }),
        target: { desktopId, sessionId: session.id },
        ...(failed ? { alert: 'error' as const } : {}),
        ...common
      });
      continue;
    }
    if (!session.terminals) continue;
    for (const tab of tabsOf(session)) {
      const wasTab = previousTab(was, session, tab);
      if (!wasTab || !LIVE.has(wasTab.status) || !ENDED.has(tab.status)) continue;
      const failed = tab.failed;
      notices.push({
        key: `${desktopId}:session:${session.id}:${tab.tag}:${failed ? 'error' : 'exited'}:${previous.at}`,
        title: t(failed ? 'mobile.notify.tab.failed' : 'mobile.notify.tab.ended', { name, tab: tab.title }),
        target: tabTarget(desktopId, session, tab),
        ...(failed ? { alert: 'error' as const } : {}),
        ...common
      });
    }
  }
  return notices;
}

// Com a página aberta chega um retrato por minuto. Um intervalo maior quer
// dizer que o app ficou sem ouvir o computador, como o retrato guardado em
// disco desde a última abertura: o que mudou nesse meio não é novidade.
export const CONTINUOUS_SNAPSHOT_MS = 3 * 60_000;

// Compara o retrato anterior com o novo e devolve só as mudanças que valem
// aviso. Sem retrato anterior recente não há aviso: a primeira leitura não é
// mudança. Sessão que sumiu do retrato foi fechada por alguém e não vira aviso.
export function noticesFor(previous: DashboardMessage | null, next: DashboardMessage, desktopId: string,
  desktopName: string, prefs: NotificationPrefs, t: Translate): LocalNotice[] {
  if (!previous || next.at < previous.at || next.at - previous.at > CONTINUOUS_SNAPSHOT_MS) return [];
  const notices: LocalNotice[] = prefs.attention ? attentionNotices(previous, next, desktopId, desktopName, t) : [];
  if (prefs.sessions) notices.push(...endedNotices(previous, next, desktopId, desktopName, t));
  if (prefs.usage) {
    const before = new Map(previous.accounts.flatMap(account =>
      account.windows.map(window => [`${account.id}\u0000${window.id}`, window.usedFraction] as const)));
    for (const account of next.accounts) {
      for (const window of account.windows) {
        const was = before.get(`${account.id}\u0000${window.id}`);
        if (typeof was !== 'number') continue;
        const crossed = [...THRESHOLDS].reverse().find(limit => was < limit && window.usedFraction >= limit);
        if (crossed === undefined) continue;
        const agent = t(AGENT_KEYS[account.agent]);
        notices.push({
          key: `${desktopId}:usage:${account.id}:${window.id}:${crossed}:${window.resetsAtMs ?? ''}`,
          title: t(crossed >= 1 ? 'mobile.notify.usage.exhausted' : 'mobile.notify.usage.near', { agent }),
          body: t('mobile.notify.usage.detail', { window: window.label, account: account.label, percent: percentOf(window.usedFraction) })
        });
      }
    }
  }
  return notices;
}
