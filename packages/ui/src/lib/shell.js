// SPDX-License-Identifier: Apache-2.0
// Message contract shared with the Expo shell. Authorization stays in the shell.
import { translate } from '../shared/i18n.js';
import { validTag } from '../terminals/session-store.js';

let nextId = 1;
const pending = new Map();
const lockListeners = new Set();
const navigateBackListeners = new Set();
const themeListeners = new Set();
const intentListeners = new Set();
const THEME_MODES = ['system', 'light', 'dark'];
export const isMobileShell = () => typeof window !== 'undefined' && Boolean(window.ReactNativeWebView || window.__CIALAI_SHELL__);
export const isPhone = () => typeof document !== 'undefined' && document.documentElement.dataset.formFactor === 'phone';

// Aparencia escolhida nos ajustes do aplicativo: chega no bootstrap da pagina
// e, depois, em cada mensagem `shell`. Vazio quando a casca nao mandou nada.
export const shellTheme = () => {
  const value = typeof window !== 'undefined' ? window.__CIALAI_SHELL__?.theme : null;
  return THEME_MODES.includes(value) ? value : null;
};

export function onShellLock(listener) { lockListeners.add(listener); return () => lockListeners.delete(listener); }
export function onNavigateBack(listener) { navigateBackListeners.add(listener); return () => navigateBackListeners.delete(listener); }
export function onShellTheme(listener) { themeListeners.add(listener); return () => themeListeners.delete(listener); }
export function onShellIntent(listener) { intentListeners.add(listener); return () => intentListeners.delete(listener); }

export function receiveShellMessage(message) {
  if (!message || typeof message !== 'object') return;
  if (message.type === 'navigate-back') {
    navigateBackListeners.forEach((listener) => listener());
    return;
  }
  // Pedido feito com a pagina ja aberta, como o toque num aviso da sessao: o
  // bootstrap so leva o pedido de quando a pagina carregou.
  if (message.type === 'intent') {
    if (validIntent(message.intent) && typeof window !== 'undefined') {
      window.__CIALAI_SHELL__ = { ...(window.__CIALAI_SHELL__ || {}), intent: message.intent };
      intentListeners.forEach((listener) => listener());
    }
    return;
  }
  if (message.type === 'shell' && THEME_MODES.includes(message.theme)) themeListeners.forEach((listener) => listener(message.theme));
  if (message.type === 'shell' && message.unlocked === false) lockListeners.forEach((listener) => listener());
  if (message.type !== 'auth' || !pending.has(message.id)) return;
  const request = pending.get(message.id);
  pending.delete(message.id);
  clearTimeout(request.timer);
  request.resolve(message.ok === true);
}

if (typeof window !== 'undefined') window.__cialaiShellReceive = receiveShellMessage;

function post(message) {
  if (!window.ReactNativeWebView?.postMessage) throw new Error(translate('shared.shell.unavailable'));
  window.ReactNativeWebView.postMessage(JSON.stringify(message));
}

export async function confirmSensitive(level, reason) {
  if (typeof window !== 'undefined' && window.__TAURI_INTERNALS__) return true;
  if (!['session', 'action'].includes(level)) throw new Error(translate('shared.shell.invalidLevel'));
  if (!isMobileShell()) return typeof window !== 'undefined' && window.confirm(reason);
  const id = nextId++;
  return new Promise((resolve) => {
    const timer = setTimeout(() => { pending.delete(id); resolve(false); }, 120000);
    pending.set(id, { resolve, timer });
    try { post({ type: 'auth', id, level, reason }); }
    catch (_) { clearTimeout(timer); pending.delete(id); resolve(false); }
  });
}

// O protocolo manda o motivo como código; motivos livres seguem como vieram.
const SENSITIVE_REASON_KEYS = Object.freeze({
  terminal_input: 'shared.sensitive.terminalInput',
  terminal_close: 'shared.sensitive.terminalClose',
  computer_change: 'shared.sensitive.computerChange',
});

export async function requireSensitive(level, reason) {
  const key = SENSITIVE_REASON_KEYS[reason];
  if (!await confirmSensitive(level, key ? translate(key) : reason)) throw new Error(translate('shared.shell.actionCanceled'));
}

export async function requestDownload(blob, name) {
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error(translate('shared.shell.filePrepareFailed')));
    reader.readAsDataURL(blob);
  });
  post({ type: 'download', name, mime: blob.type || 'application/octet-stream', dataUrl });
  return true;
}

export function openExternal(url) { post({ type: 'open-external', url: String(url) }); }
export function requestNavigateBack() { post({ type: 'navigate-back' }); }
// Painel que a pagina esta mostrando, para a casca esconder a barra dela
// enquanto a sessao ocupa a tela. Nunca lanca: fora da casca ou com painel
// desconhecido, nada sai.
export const VIEW_PANES = ['list', 'terminal', 'files'];
export function postView(pane) {
  if (!isMobileShell() || !VIEW_PANES.includes(pane)) return;
  try { post({ type: 'view', pane }); }
  catch (_error) { /* sem casca para receber */ }
}
// Retrato do computador para o Inicio nativo; o formato esta em mobile/dashboard-snapshot.js.
export function postDashboard(snapshot) { post(snapshot); }
// Pasta escolhida no navegador para virar atalho em Projetos, na casca.
export function postProjectPicked(path, name) { post({ type: 'project-picked', path: String(path), name: String(name || '') }); }
// Nome do computador como a casca o mostra, para o resumo da sessao nova.
export const shellDesktopName = () => {
  const value = typeof window !== 'undefined' ? window.__CIALAI_SHELL__?.desktopName : null;
  return typeof value === 'string' ? value : '';
};

// Pedido da casca ao abrir o terminal: retomar uma sessao, abrir uma nova numa
// pasta, mostrar as contas, escolher uma pasta para virar atalho ou ligar um
// Broto pelo QR que a camera leu. Vale uma vez por id, mesmo se a pagina
// recarregar. O pedido de sessao que vem do toque num aviso pode levar
// `terminalId`, a aba do aviso.
const INTENT_KINDS = ['session', 'new-session', 'profiles', 'pick-project', 'broto-qr'];
const INTENTS_USED_KEY = 'cialai_shell_intents';
// Texto do QR do Broto: prefixo, base64url e no maximo 1200 caracteres, como a
// casca confere ao ler. A ponte confere de novo no computador.
const BROTO_QR_PREFIX = 'CIALAIQ1.';
const BROTO_QR_MAX_LENGTH = 1200;
export function isBrotoQrPayload(value) {
  return typeof value === 'string'
    && value.length <= BROTO_QR_MAX_LENGTH
    && value.startsWith(BROTO_QR_PREFIX)
    && /^[A-Za-z0-9_-]+$/.test(value.slice(BROTO_QR_PREFIX.length));
}
function validIntent(intent) {
  if (!intent || typeof intent !== 'object' || typeof intent.id !== 'string' || !INTENT_KINDS.includes(intent.kind)) return false;
  return intent.kind !== 'broto-qr' || isBrotoQrPayload(intent.payload);
}
// A aba do pedido so segue com a tag no formato de `validTag`, o mesmo da
// casca e do journal.rs. Fora dele, o pedido continua valendo para a sessao.
function withValidTab(intent) {
  if (intent.kind !== 'session' || intent.terminalId === undefined || validTag(intent.terminalId)) return intent;
  const { terminalId: _ignored, ...session } = intent;
  return session;
}
export function takeShellIntent(storage = typeof window !== 'undefined' ? window.localStorage : null) {
  const intent = typeof window !== 'undefined' ? window.__CIALAI_SHELL__?.intent : null;
  if (!validIntent(intent)) return null;
  let used = [];
  try { used = JSON.parse(storage?.getItem(INTENTS_USED_KEY) || '[]'); } catch (_error) { used = []; }
  if (!Array.isArray(used)) used = [];
  if (used.includes(intent.id)) return null;
  try { storage?.setItem(INTENTS_USED_KEY, JSON.stringify([...used, intent.id].slice(-20))); } catch (_error) { /* sem storage */ }
  return withValidTab(intent);
}

// Aba que o pedido de sessao traz, quando ela esta entre `terminals`, as abas
// da sessao pedida. Tag desconhecida, de outra sessao ou fora do formato
// devolve null, e a sessao abre na aba em que estava.
export function intentTerminal(intent, terminals) {
  if (intent?.kind !== 'session' || !validTag(intent.terminalId) || !Array.isArray(terminals)) return null;
  return terminals.some((terminal) => terminal?.id === intent.terminalId) ? intent.terminalId : null;
}

export function requestUrlDownload(url, name) {
  const target = new URL(url, typeof location !== 'undefined' ? location.href : undefined);
  post({ type: 'download', name, url: target.href });
  return true;
}
