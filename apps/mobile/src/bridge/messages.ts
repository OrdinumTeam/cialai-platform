import type { AuthLevel } from '../auth/biometrics';
import { isSafeDownloadUrl, isSafeExternalUrl } from '../config/url';

const MAX_AUTH_REASON_LENGTH = 160;
const MAX_BRIDGE_MESSAGE_LENGTH = 11_200_000;

export type AuthRequest = { type: 'auth'; id: number; level: AuthLevel; reason: string };
type DownloadBase = { type: 'download'; name: string };
export type DataDownloadRequest = DownloadBase & { mime: string; dataUrl: string; url?: never };
export type RemoteDownloadRequest = DownloadBase & { mime?: string; url: string; dataUrl?: never };
export type DownloadRequest = DataDownloadRequest | RemoteDownloadRequest;
export type OpenExternalRequest = { type: 'open-external'; url: string };
export type NavigateBackMessage = { type: 'navigate-back' };
export type AgentId = 'codex' | 'claude';
export type ReadingState = 'ok' | 'stale' | 'needsLogin' | 'error' | 'unmetered' | 'unavailable' | 'reading';
export type UsageWindow = {
  id: string; label: string; usedFraction: number; resetsAtMs: number | null; durationMs: number | null; headline: boolean; weekly: boolean;
};
// Semanal da conta nos três estados da Barra de IA: com número, conta sem
// limite semanal e sem leitura. Falta de dado nunca vira 0%.
export type WeeklyState = 'available' | 'none' | 'unknown';
export type AgentAccount = {
  id: string; agent: AgentId; label: string; plan: string | null; active: boolean; state: ReadingState;
  fetchedAtMs: number | null; windows: UsageWindow[]; weeklyState: WeeklyState;
};
export type DashboardProject = { name: string; path: string; root: string };
// Tom da sessão já resolvido pela página: `base` pinta barra e destaque,
// `text` é a versão legível sobre a superfície do tema. Sem cor, o rosa.
export type ToneShade = { base: string; text: string };
export type SessionTone = { light: ToneShade; dark: ToneShade };
// O que pede atenção: o sino do terminal, o aviso que o programa mandou e o
// processo que terminou fora da tela.
export type AttentionKind = 'bell' | 'notify' | 'finished';
export type SessionAttention = { kind: AttentionKind; at: number; message: string };
export type TurnState = 'busy' | 'waiting' | 'done' | 'idle';
export type SessionTurn = { state: TurnState; waitingFor: string | null };
// Os campos depois de `agent` vieram com os avisos de atenção. Página antiga
// não manda e eles ficam nulos; fora do formato também, sem recusar o retrato.
// `badge` é a chave da imagem da sessão em `DashboardMessage.badges`, que a
// página desenha para os avisos; sem imagem, nulo.
//
// Sessão com mais de um terminal leva também `terminals`, uma aba por item na
// ordem da fileira, e `terminalId`, a tag da aba cujo estado os campos da
// sessão levam: a mais urgente. Desktop 0.7.x não manda os dois, e a sessão
// é um terminal só, como antes.
export type DashboardSession = {
  id: string; name: string; cwd: string; status: string; agent: AgentId | null;
  color: string | null; tone: SessionTone | null; icon: string | null;
  attention: SessionAttention | null; turn: SessionTurn | null; viewed: boolean;
  badge: string | null;
  terminalId?: string; terminals?: DashboardTerminal[];
};
// Estado de uma aba na ordem de urgência do computador.
export type TerminalState = 'approval' | 'error' | 'working' | 'running' | 'fresh' | 'idle';
// Uma aba. `attention.message` vem sem o nome da aba, que está em `title`;
// `viewed` é o desta aba, e olhar outra aba da sessão não conta.
export type DashboardTerminal = {
  id: string; title: string; status: string; agent: AgentId | null; state: TerminalState;
  attention: SessionAttention | null; turn: SessionTurn | null; viewed: boolean; active: boolean;
};
// Retrato que a página manda para o Início: o formato sai de
// packages/ui/src/mobile/dashboard-snapshot.js.
// `recent` são as últimas pastas em que o telefone abriu sessão; páginas
// antigas não mandam e o campo fica vazio. `badges` leva cada imagem de sessão
// uma vez, em PNG base64, pela chave `icone:#cor`; página antiga não manda.
export type DashboardMessage = {
  type: 'dashboard'; at: number; accounts: AgentAccount[]; projects: DashboardProject[]; sessions: DashboardSession[]; recent: string[];
  badges: Record<string, string>;
};
// Pasta escolhida no navegador da página para virar atalho em Projetos.
export type ProjectPickedMessage = { type: 'project-picked'; path: string; name: string };
// Painel que a página está mostrando; a casca esconde a barra fora da lista
// para a sessão ter um cabeçalho só. A prévia conta como arquivos na página.
export type ViewPane = 'list' | 'terminal' | 'files';
export type ViewMessage = { type: 'view'; pane: ViewPane };
export type PageMessage = AuthRequest | DownloadRequest | OpenExternalRequest | NavigateBackMessage | DashboardMessage | ProjectPickedMessage | ViewMessage;
export type ShellMessage = {
  type: 'shell';
  platform: 'ios' | 'android';
  version: string;
  desktopId: string;
  unlocked: boolean;
  // Aparência escolhida nos ajustes; a página segue a mesma.
  theme?: 'system' | 'light' | 'dark';
};
// Pedido do Início ao abrir o terminal; a página o atende uma vez por id.
// `terminalId` leva a aba do aviso tocado; a página confere a tag e, sem
// ela ou com uma desconhecida, abre a sessão na aba em que estava.
export type ShellIntent =
  | { id: string; kind: 'session'; sessionId: string; terminalId?: string }
  | { id: string; kind: 'new-session'; cwd?: string }
  | { id: string; kind: 'profiles' }
  | { id: string; kind: 'pick-project' }
  // QR lido em Ligar um Broto: a página manda o texto ao computador escolhido.
  | { id: string; kind: 'broto-qr'; payload: string };
export type AuthResponse = { type: 'auth'; id: number; ok: boolean };
// O mesmo pedido, entregue com a página já aberta: o bootstrap só leva o de
// quando ela carregou, e o toque num aviso chega depois.
export type IntentMessage = { type: 'intent'; intent: ShellIntent };

// Texto do QR que a janela do Broto mostra em Ligar pelo celular: o prefixo,
// base64url e no máximo 1200 caracteres. A página e o computador conferem de novo.
export const BROTO_QR_PREFIX = 'CIALAIQ1.';
export const BROTO_QR_MAX_LENGTH = 1200;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
export function isBrotoQrPayload(value: unknown): value is string {
  return typeof value === 'string'
    && value.length <= BROTO_QR_MAX_LENGTH
    && value.startsWith(BROTO_QR_PREFIX)
    && BASE64URL.test(value.slice(BROTO_QR_PREFIX.length));
}

// Tag de terminal: a regra de `valid_tag` do journal.rs e de `validTag` em
// packages/ui/src/terminals/session-store.js.
const TERMINAL_TAG = /^[A-Za-z0-9_-]{1,80}$/;
export function isTerminalTag(value: unknown): value is string {
  return typeof value === 'string' && TERMINAL_TAG.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const DASHBOARD_LIMITS = { accounts: 20, windows: 8, projects: 400, sessions: 100, recent: 10, text: 512, terminals: 16 } as const;
const READING_STATES: readonly ReadingState[] = ['ok', 'stale', 'needsLogin', 'error', 'unmetered', 'unavailable', 'reading'];
const WEEKLY_STATES: readonly WeeklyState[] = ['available', 'none', 'unknown'];
const ATTENTION_KINDS: readonly AttentionKind[] = ['bell', 'notify', 'finished'];
const TURN_STATES: readonly TurnState[] = ['busy', 'waiting', 'done', 'idle'];
const TERMINAL_STATES: readonly TerminalState[] = ['approval', 'error', 'working', 'running', 'fresh', 'idle'];
const ATTENTION_TEXT_MAX = 160;
const HEX = /^#[0-9a-fA-F]{6}$/;
const SLUG = /^[a-z0-9-]{1,32}$/;
const VIEW_PANES: readonly ViewPane[] = ['list', 'terminal', 'files'];

const text = (value: unknown, required = false): string | null => {
  if (typeof value !== 'string' || value.length > DASHBOARD_LIMITS.text) return null;
  return required && !value ? null : value;
};
const time = (value: unknown): number | null | undefined => {
  if (value === null || value === undefined) return null;
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
};
const agentOf = (value: unknown): AgentId | null => (value === 'codex' || value === 'claude' ? value : null);

function list<T>(value: unknown, max: number, item: (entry: unknown) => T | null): T[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  const out: T[] = [];
  for (const entry of value) {
    const parsed = item(entry);
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out;
}

function parseWindow(value: unknown): UsageWindow | null {
  if (!isRecord(value)) return null;
  const id = text(value.id);
  const label = text(value.label);
  const resetsAtMs = time(value.resetsAtMs);
  const durationMs = time(value.durationMs);
  const used = value.usedFraction;
  if (id === null || label === null || resetsAtMs === undefined || durationMs === undefined ||
      typeof used !== 'number' || !Number.isFinite(used)) return null;
  return { id, label, usedFraction: Math.min(1, Math.max(0, used)), resetsAtMs, durationMs,
    headline: value.headline === true, weekly: value.weekly === true };
}

function parseAccount(value: unknown): AgentAccount | null {
  if (!isRecord(value)) return null;
  const id = text(value.id, true);
  const agent = agentOf(value.agent);
  const label = text(value.label);
  const plan = value.plan === null || value.plan === undefined ? null : text(value.plan);
  const fetchedAtMs = time(value.fetchedAtMs);
  const windows = list(value.windows, DASHBOARD_LIMITS.windows, parseWindow);
  if (id === null || !agent || label === null || (value.plan != null && plan === null) || fetchedAtMs === undefined ||
      !windows || !READING_STATES.includes(value.state as ReadingState)) return null;
  // Página antiga não manda o estado semanal: a janela marcada vale como
  // semanal, e sem ela não dá para saber.
  const weeklyState = WEEKLY_STATES.includes(value.weeklyState as WeeklyState) ? value.weeklyState as WeeklyState
    : windows.some(window => window.weekly) ? 'available' : 'unknown';
  return { id, agent, label, plan, active: value.active === true, state: value.state as ReadingState, fetchedAtMs, windows, weeklyState };
}

const slug = (value: unknown): string | null => (typeof value === 'string' && SLUG.test(value) ? value : null);

function shadeOf(value: unknown): ToneShade | null {
  if (!isRecord(value) || typeof value.base !== 'string' || typeof value.text !== 'string') return null;
  return HEX.test(value.base) && HEX.test(value.text) ? { base: value.base, text: value.text } : null;
}

function toneOf(value: unknown): SessionTone | null {
  if (!isRecord(value)) return null;
  const light = shadeOf(value.light);
  const dark = shadeOf(value.dark);
  return light && dark ? { light, dark } : null;
}

function attentionOf(value: unknown): SessionAttention | null {
  if (!isRecord(value) || !ATTENTION_KINDS.includes(value.kind as AttentionKind)) return null;
  const at = time(value.at);
  if (!at) return null;
  const message = typeof value.message === 'string' ? value.message.slice(0, ATTENTION_TEXT_MAX) : '';
  return { kind: value.kind as AttentionKind, at, message };
}

function turnOf(value: unknown): SessionTurn | null {
  if (!isRecord(value) || !TURN_STATES.includes(value.state as TurnState)) return null;
  const waitingFor = typeof value.waitingFor === 'string' && value.waitingFor.length <= 40 ? value.waitingFor : null;
  return { state: value.state as TurnState, waitingFor };
}

// Imagens das sessões para os avisos. Fora do formato, a imagem some e o
// retrato continua valendo: o aviso sai sem ela.
export const BADGE_KEY = /^[a-z0-9-]{1,40}:#[0-9a-f]{6}$/;
export const MAX_BADGES = 24;
export const MAX_BADGE_LENGTH = 96_000;
const PNG_BASE64 = /^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/;

function badgesOf(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, image] of Object.entries(value).slice(0, MAX_BADGES)) {
    if (BADGE_KEY.test(key) && typeof image === 'string' && image.length <= MAX_BADGE_LENGTH && PNG_BASE64.test(image)) out[key] = image;
  }
  return out;
}

function parseProject(value: unknown): DashboardProject | null {
  if (!isRecord(value)) return null;
  const name = text(value.name);
  const path = text(value.path, true);
  const root = text(value.root);
  return name === null || path === null || root === null ? null : { name, path, root };
}

// Os campos de uma aba conferidos à risca: nulo ou no formato, sem meio-termo.
function strictAttention(value: unknown): SessionAttention | null | undefined {
  if (value === null) return null;
  const attention = attentionOf(value);
  return attention && isRecord(value) && typeof value.message === 'string' && value.message.length <= ATTENTION_TEXT_MAX
    ? attention : undefined;
}

function strictTurn(value: unknown): SessionTurn | null | undefined {
  if (value === null) return null;
  const turn = turnOf(value);
  if (!turn || !isRecord(value)) return undefined;
  return value.waitingFor === null || (typeof value.waitingFor === 'string' && value.waitingFor.length <= 40) ? turn : undefined;
}

function parseTerminal(value: unknown): DashboardTerminal | null {
  if (!isRecord(value)) return null;
  const id = text(value.id, true);
  const title = text(value.title);
  const status = text(value.status);
  const attention = strictAttention(value.attention);
  const turn = strictTurn(value.turn);
  if (id === null || title === null || status === null || attention === undefined || turn === undefined ||
      (value.agent !== null && !agentOf(value.agent)) || !TERMINAL_STATES.includes(value.state as TerminalState) ||
      typeof value.viewed !== 'boolean' || typeof value.active !== 'boolean') return null;
  return { id, title, status, agent: agentOf(value.agent), state: value.state as TerminalState, attention, turn,
    viewed: value.viewed, active: value.active };
}

// As abas chegam juntas com a tag da aba resumida, de 2 a 16, sem tag
// repetida e com no máximo uma ativa. A aba resumida pode estar além das 16
// que a página manda. Fora disso só os dois campos caem: a sessão continua no
// retrato como um terminal, com o resumo que já veio.
function terminalsOf(value: Record<string, unknown>): Pick<DashboardSession, 'terminalId' | 'terminals'> {
  if (value.terminals === undefined && value.terminalId === undefined) return {};
  const terminals = Array.isArray(value.terminals) && value.terminals.length >= 2
    ? list(value.terminals, DASHBOARD_LIMITS.terminals, parseTerminal) : null;
  const terminalId = text(value.terminalId, true);
  if (!terminals || terminalId === null) return {};
  const ids = new Set(terminals.map(terminal => terminal.id));
  if (ids.size !== terminals.length || terminals.filter(terminal => terminal.active).length > 1) return {};
  return { terminalId, terminals };
}

function parseSession(value: unknown): DashboardSession | null {
  if (!isRecord(value)) return null;
  const id = text(value.id, true);
  const name = text(value.name);
  const cwd = text(value.cwd);
  const status = text(value.status);
  if (id === null || name === null || cwd === null || status === null || (value.agent !== null && !agentOf(value.agent))) return null;
  return {
    id, name, cwd, status, agent: agentOf(value.agent),
    color: slug(value.color), tone: toneOf(value.tone), icon: slug(value.icon),
    attention: attentionOf(value.attention), turn: turnOf(value.turn), viewed: value.viewed === true,
    badge: typeof value.badge === 'string' && BADGE_KEY.test(value.badge) ? value.badge : null,
    ...terminalsOf(value)
  };
}

// O retrato inteiro é recusado se qualquer parte vier fora do formato.
export function parseDashboard(value: Record<string, unknown>): DashboardMessage | null {
  const at = time(value.at);
  const accounts = list(value.accounts, DASHBOARD_LIMITS.accounts, parseAccount);
  const projects = list(value.projects, DASHBOARD_LIMITS.projects, parseProject);
  const sessions = list(value.sessions, DASHBOARD_LIMITS.sessions, parseSession);
  const recent = value.recent === undefined ? [] : list(value.recent, DASHBOARD_LIMITS.recent, entry => text(entry, true));
  if (!at || !accounts || !projects || !sessions || !recent) return null;
  const badges = badgesOf(value.badges);
  // Sessão que aponta uma imagem que não veio fica sem imagem.
  const linked = sessions.map(session => (session.badge && !badges[session.badge] ? { ...session, badge: null } : session));
  return { type: 'dashboard', at, accounts, projects, sessions: linked, recent, badges };
}

export function parsePageMessage(raw: string, allowDevelopmentLoopback = false): PageMessage | null {
  if (!raw || raw.length > MAX_BRIDGE_MESSAGE_LENGTH) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value) || typeof value.type !== 'string') return null;
  if (value.type === 'auth') {
    const reason = typeof value.reason === 'string' ? value.reason.trim() : '';
    if (!Number.isSafeInteger(value.id) || (value.id as number) < 1 ||
        (value.level !== 'session' && value.level !== 'action') || !reason ||
        reason.length > MAX_AUTH_REASON_LENGTH) return null;
    return { type: 'auth', id: value.id as number, level: value.level, reason };
  }
  if (value.type === 'download') {
    if (typeof value.name !== 'string') return null;
    const hasDataUrl = typeof value.dataUrl === 'string';
    const hasUrl = typeof value.url === 'string';
    if (hasDataUrl === hasUrl) return null;
    if (hasDataUrl) {
      if (typeof value.mime !== 'string') return null;
      return { type: 'download', name: value.name, mime: value.mime, dataUrl: value.dataUrl as string };
    }
    if (!isSafeDownloadUrl(value.url as string, allowDevelopmentLoopback)) return null;
    if (value.mime !== undefined && typeof value.mime !== 'string') return null;
    return { type: 'download', name: value.name,
      ...(typeof value.mime === 'string' ? { mime: value.mime } : {}), url: value.url as string };
  }
  if (value.type === 'open-external') {
    if (typeof value.url !== 'string' || !isSafeExternalUrl(value.url)) return null;
    return { type: 'open-external', url: value.url };
  }
  if (value.type === 'navigate-back' && Object.keys(value).length === 1) {
    return { type: 'navigate-back' };
  }
  if (value.type === 'dashboard') return parseDashboard(value);
  if (value.type === 'project-picked') {
    const path = text(value.path, true);
    const name = text(value.name);
    return path === null || name === null ? null : { type: 'project-picked', path, name };
  }
  // Só o painel, sem campo a mais: a mensagem muda o que a casca mostra.
  if (value.type === 'view' && Object.keys(value).length === 2 && VIEW_PANES.includes(value.pane as ViewPane)) {
    return { type: 'view', pane: value.pane as ViewPane };
  }
  return null;
}

export function pageMessageScript(message: ShellMessage | AuthResponse | NavigateBackMessage | IntentMessage): string {
  const serialized = JSON.stringify(message).replace(/</g, '\\u003c');
  return `window.__cialaiShellReceive?.(${serialized}); true;`;
}

export function shellMessageScript(message: ShellMessage): string {
  return pageMessageScript(message);
}
