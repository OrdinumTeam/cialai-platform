// SPDX-License-Identifier: Apache-2.0
// Runtime do estudio de terminais em escopo de modulo. As sessoes, as
// instancias do xterm, as metricas e o estado do editor de cada sessao vivem
// aqui, fora do React, para sobreviver a troca de secao e a troca do card
// selecionado. A view so assina este runtime e adota o elemento do terminal
// selecionado; os demais ficam estacionados num contenedor fora da tela, onde
// o xterm pausa a renderizacao sozinho mas continua consumindo a saida.
//
// A sessao e a pasta: nome, subtitulo, cor, icone, editor, explorador e uma
// lista ordenada de terminais, com um deles ativo. Cada terminal tem a propria
// tag e, por ela, o proprio PTY no Rust, xterm, historico, metricas e
// retomada. O primeiro terminal usa como tag o id da sessao, que e o que
// mantem historico e retomada das sessoes de antes das abas. A leitura de uma
// sessao pela interface passa por `activeTerminal` e `sessionSummary`, em
// session-terminals.js.
//
// O terminal pertence ao gerenciador de processos no Rust. Selecionar outro
// card ou outra aba muda apenas o que esta sendo exibido: o shell, o
// historico, a posicao de rolagem e o comando digitado ficam na instancia do
// xterm de cada terminal.
//
// Eventos, sempre tipados para cada componente redesenhar so o que lhe cabe:
// - `sessions`: lista, ordem, selecao, nome, subtitulo, cor, fixacao e
//   estados que mudam a lista, como desconectada.
// - `activity` com `id` da sessao: metricas, primeiro plano, saida recente e
//   atencao do terminal ativo ou do resumo do card. So o card e o cabecalho
//   dessa sessao redesenham.
// - `terminal` com `id` da tag e `sessionId`: o mesmo, de um terminal so, para
//   a aba e o chip dele.
// - `terminals` com `id` da sessao: abrir, fechar, renomear, reordenar e trocar
//   de aba.
// - `editor` e `explorer` com `id`: abas e arvore de uma sessao.
// - `error`, `notify` e `theme`: mensagens e tema.
// A saida do terminal nunca redesenha a lista inteira: com o shell em prompt
// ela nao emite nada, e com um processo rodando emite no maximo duas vezes
// por segundo para a etiqueta "Recebendo saida" acompanhar.
//
// Estados observaveis, sem adivinhacao:
// - starting: o shell ainda esta abrindo.
// - running: shell vivo. O primeiro plano vem do tty, pelo Rust: quando o
//   grupo em primeiro plano e o proprio shell, a sessao esta pronta para
//   comando; senao ha um processo em execucao, com nome e agente lidos da
//   linha de comando.
// - exited: o shell terminou, com codigo ou sinal.
// - error: nao foi possivel abrir, como pasta inexistente.
// - disconnected: o app reabriu e o backend nao preservou o processo. O
//   historico gravado em disco volta ao xterm, e Reabrir retoma o agente.
//
// Sinais de atencao, todos vindos do proprio terminal ou do kernel: sino,
// notificacao por OSC 9 ou OSC 777, fim de um job que durou mais que alguns
// segundos e fim do shell. Ficam no card ate a sessao ser consultada.

import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebglAddon } from '@xterm/addon-webgl';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { SearchAddon } from '@xterm/addon-search';
import '@xterm/xterm/css/xterm.css';
import { isTauri, hasBridge, NATIVE_ONLY_MESSAGE, invoke, listen, createChannel, chooseDirectory } from '../lib/native.js';
import { openExternal } from '../lib/downloads.js';
import { buildTheme, terminalFont, watchTerminalTheme } from './theme.js';
import { windowsPty } from './pty-compat.js';
import { baseName, fmtElapsed, fs, isInside, shellQuote } from './files.js';
import { nextElapsedChangeMs, shownMetrics } from './shown-metrics.js';
import { isIdle, metricsDelay, recentlyInteracted, SESSIONS_POLL_MS, sessionsPollDue, usageDue } from './cadence.js';
import { createPathLinkProvider } from './path-link-provider.js';
import { portablePath } from '../lib/paths.js';
import { getLayout, subscribeLayout } from './layout.js';
import { lookKey, recallLook, rememberLook } from './directory-looks.js';
import { platform } from '../lib/platform.js';
import { isTerminalFocusReport } from './shortcut-actions.js';
import { windowLabel } from '../notch/copy.js';
import { demoProfiles } from './agent-profiles-demo.js';
import { activityProfile, profileBadge } from './profile-badge.js';
import { translate } from '../shared/i18n.js';

export { NATIVE_ONLY_MESSAGE };
import * as remote from '../lib/remote.js';
import { isMobileShell, isPhone, onShellLock } from '../lib/shell.js';
import { consumeOutput, beginReplay } from './replay.js';
import { reattachDelay, resumeOffset, settledAttempt, shouldReattachOnPoll } from './reattach.js';
import { OUTPUT_WINDOW_MS, deriveActivity } from './activity-state.js';
import { untaggedOwner } from './pty-adoption.js';
import { belowLastDrawn, createResumeCoordinator, historyPieces, restoredNotice, savedSize, waitForPrompt } from './restore.js';
import { installTerminalClipboard } from './clipboard.js';
import { currentOs } from '../lib/keys.js';
import { TerminalViewport } from './viewport.js';
import { createTouchScroll, TERMINAL_SWIPE_EVENT } from './touch-scroll.js';
import { installImeInput } from './ime-input.js';

// Cores que um card pode receber. `null` deixa o card transparente. Cada uma tem um
// tom para o claro e outro para o escuro, como os tokens da camada macOS.
import { ORGANIZATION_COLORS as SESSION_COLORS } from '../lib/organization-colors.js';
import { demoParam } from '../lib/demo.js';
import { validIcon } from './session-icons.js';
import { agentTitleText } from './terminal-tabs.js';
import { resolveSessionAccent } from './session-accent.js';
import { activeTerminal, sessionSummary, sessionTerminals, turnMark } from './session-terminals.js';
import { cleanAgent, cleanTitle, emptyStore, hashText, mirrorText, readStores, storeText, validTag } from './session-store.js';
import { notifyTerminalEvent, stopAlertSoundFor } from './alert-sound.js';
import { ALERT_ATTENTION_DEFER_MS, ALERT_DISCONNECT_GRACE_MS } from './alert-decision.js';
export { SESSION_COLORS };
export { activeTerminal, sessionSummary, sessionTerminals };

// A versão 3 é a fonte da verdade e mora numa chave própria. A chave de antes
// guarda o espelho na versão 2, que a 0.7.x abre se a pessoa voltar de versão.
// Veja session-store.js.
const CURRENT_STORAGE_KEY = isPhone() ? 'cialai_terminals_phone_v3' : 'cialai_terminals_v3';
const STORAGE_KEY = isPhone() ? 'cialai_terminals_phone' : 'cialai_terminals';
const LEGACY_STORAGE_KEY = isPhone() ? 'oc_terminals_phone' : 'oc_terminals';
const RECENT_LIMIT = 10;
// Abas fechadas que ainda podem voltar, por sessão, só na memória.
export const CLOSED_TERMINALS_LIMIT = 10;
// Confirmacao de bytes consumidos: em blocos de 32 KB, ou depois de 100 ms
// para lotes pequenos nao ficarem presos.
const ACK_THRESHOLD = 32 * 1024;
const ACK_DELAY_MS = 100;
const FIT_DEBOUNCE_MS = 50;
// Prazo da rede de seguranca da espera de quem volta a tela, COR-3.
const HOST_HOLD_FALLBACK_MS = 1000;
// Metricas e uso do plano seguem o ritmo de cadence.js: 2 s com a secao
// visivel, 6 s em segundo plano e mais espacado no modo ocioso. O uso do plano
// e lido junto das metricas enquanto ha um agente rodando, para o numero
// acompanhar a sessao.
// As contas custam mais que o uso: no macOS a checagem de credencial consulta
// o chaveiro por um processo `security` para cada perfil. Elas mudam devagar,
// entao uma leitura por minuto basta para o card. A tela de contas pede a
// lista fresca toda vez que abre, e tem botao proprio para reler.
const ACCOUNTS_MS = 60_000;
// Saida recente conta como "recebendo saida" por este tempo.
// Um job que durou menos que isto nao vira "concluido" no card.
const FINISHED_MIN_MS = 4000;
// Teto de redesenhos do card por saida do terminal.
const ACTIVITY_THROTTLE_MS = 500;
const DEFAULT_COLS = 120;
const DEFAULT_ROWS = 32;
// Relato de mouse na codificação X10, único conteúdo que o xterm entrega por
// onBinary: ESC [ M seguido dos bytes de botão e posição.
const MOUSE_REPORT = /^\x1b\[M/;

const state = {
  sessions: new Map(),
  // Terminais vivos de todas as sessoes, pela tag.
  terminals: new Map(),
  // Lapides: tags fechadas de proposito cujo PTY ainda pode aparecer na lista
  // do Rust. Um evento atrasado desse PTY nao ressuscita a aba. A lapide sai
  // quando o PTY some da lista.
  tombstones: new Map(),
  order: [],
  selectedId: null,
  hydrated: false,
  // A lista lida na abertura e inteira. So assim `pty_prune` pode apagar do
  // disco o historico de quem nao esta nela.
  storeTrusted: false,
  connectionEpoch: 0,
  // Epoca da ultima medicao disparada; serve para medir na hora depois de
  // reconectar em vez de esperar o proximo ciclo do laco.
  metricsEpoch: -1,
  hydrating: null,
  listeners: new Set(),
  themeWatcher: null,
  layoutWatcher: null,
  exitListener: null,
  changeListener: null,
  focusWatcher: false,
  parking: null,
  metricsTimer: null,
  aiUsage: new Map(),
  // Contas dos agentes lidas pelo computador, por id de perfil. E a mesma
  // leitura da tela de contas e da Barra de IA, e vale igual para os dois
  // provedores: o card nao depende mais do hook do Claude Code para ter
  // porcentagem.
  agentAccounts: new Map(),
  accountsAt: 0,
  usageAt: 0,
  metricsBusy: false,
  // Ultimo sinal de atividade: tecla, clique, rolagem, saida de terminal ou
  // mudanca de turno. Sem sinal por um minuto, as amostras se espacam.
  lastActivityAt: Date.now(),
  // Última tecla, clique, toque, rolagem ou foco da pessoa, sem a saída dos
  // terminais: é ela que diz se um terminal está à vista, ABA-18.
  lastInteractionAt: Date.now(),
  metricsIdle: false,
  sessionsPolledAt: 0,
  // Forma da lista na ultima varredura que redesenhou, e o relogio do tempo
  // decorrido dos jobs.
  sessionsShape: null,
  elapsedTimer: null,
  viewMounted: false,
  viewVisible: false,
  windowFocused: typeof document !== 'undefined' ? document.hasFocus() : true,
  pendingNewTerminal: false,
  newTerminalHandler: null,
  newFileHandler: null,
  pendingNewFile: false,
  closeHandler: null,
  hostElement: null,
  // Tag do terminal hospedado na area central.
  hostedId: null,
  demo: false,
  // Observadores de arquivos por caminho, com contagem de sessoes.
  watches: new Map(),
  changeListeners: new Set(),
  // Eventos coalescidos por chave ate o proximo giro.
  queue: new Map(),
  flushTimer: null,
};

/* ── assinatura ───────────────────────────────────────────────────── */

export function subscribe(listener) {
  state.listeners.add(listener);
  return () => state.listeners.delete(listener);
}

function dispatch(event) {
  state.listeners.forEach((listener) => {
    try { listener(event); } catch (error) { console.error('[terminais]', error); }
  });
}

// Coalesce eventos iguais no mesmo giro: dez lotes de saida da mesma sessao
// viram um unico `activity`.
function emitSoon(event) {
  const key = `${event.type}:${event.id || ''}`;
  state.queue.set(key, event);
  if (state.flushTimer) return;
  state.flushTimer = setTimeout(() => {
    state.flushTimer = null;
    const pending = [...state.queue.values()];
    state.queue.clear();
    pending.forEach(dispatch);
  }, 0);
}

function emitSessions() { emitSoon({ type: 'sessions' }); }
function emitEditor(session) { emitSoon({ type: 'editor', id: session.id }); }
function emitExplorer(session) { emitSoon({ type: 'explorer', id: session.id }); }
function emitActivity(session) { emitSoon({ type: 'activity', id: session.id }); }
function emitTerminals(session) { emitSoon({ type: 'terminals', id: session.id }); }

// Mudou o que um terminal mostra. A aba e o chip dele recebem `terminal`; a
// sessao recebe `activity` quando o terminal e o ativo, quando e o do resumo
// do card ou quando o resumo mudou. A saida de uma aba fora da vista nao
// redesenha o card vizinho nem as outras abas.
function emitTerminalActivity(terminal) {
  emitSoon({ type: 'terminal', id: terminal.id, sessionId: terminal.sessionId });
  const session = sessionOf(terminal);
  if (!session) return;
  if (session.terminals.length === 1 || session.activeTerminalId === terminal.id) {
    emitActivity(session);
    return;
  }
  if (refreshSummary(session) || session.summaryId === terminal.id) emitActivity(session);
}

// Guarda o que o card mostra da sessao com varias abas: o terminal mais
// urgente, o estado dele e CPU e memoria somadas, como texto. Devolve true
// quando mudou.
function refreshSummary(session) {
  const summary = sessionSummary(session);
  const key = `${summary.terminal?.id || ''}|${summary.state}|${shownMetrics(summary.metrics)}`;
  session.summaryId = summary.terminal?.id || null;
  if (key === session.summaryKey) return false;
  session.summaryKey = key;
  return true;
}
export function emitBrowserEvent(id) { emitSoon({ type: 'browser', id }); }
export function emitDocgraphEvent(id) { emitSoon({ type: 'docgraph', id }); }

// O grafo da documentacao vive em `docgraph/controller.js` e se registra aqui
// para saber quando uma sessao fecha. Assim o runtime nao precisa importar o
// pedaco carregado sob demanda.
const docgraphHooks = { sessionClosed: null };
export function registerDocgraphHooks(hooks) {
  Object.assign(docgraphHooks, hooks);
}

// Um aviso curto para a interface, sem ser erro.
export function announce(message) {
  dispatch({ type: 'notify', message });
}

// O Dev Browser vive em browser/runtime.js e se registra aqui, para o fim
// da sessao, a troca de pasta e a visibilidade chegarem ate ele sem
// importacao circular.
const browserHooks = { sessionClosed: null, directoryChanged: null, visibility: null };
export function registerBrowserHooks(hooks) {
  Object.assign(browserHooks, hooks);
}

export function isDemo() {
  return state.demo;
}

/* ── persistencia ─────────────────────────────────────────────────── */

// Le as duas chaves e devolve a versao 3, ja reconciliada com o espelho
// quando uma 0.7.x mexeu nele. A varredura de 3 s le a cada `persist`: com o
// texto das duas chaves igual ao da leitura anterior, a conta nao se repete.
// Os dados do Control so entram quando nao ha nada do Cialai.
let lastRead = null;
function readStore() {
  try {
    const current = localStorage.getItem(CURRENT_STORAGE_KEY);
    let legacy = localStorage.getItem(STORAGE_KEY);
    if (legacy == null && current == null) {
      legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacy != null) localStorage.setItem(STORAGE_KEY, legacy);
    }
    if (lastRead && lastRead.current === current && lastRead.legacy === legacy) return { ...lastRead.store };
    const store = readStores({ current, legacy });
    lastRead = { current, legacy, store };
    return { ...store };
  } catch (_error) { /* sem storage */ }
  return emptyStore();
}

// Ultimo conteudo gravado em cada chave. A varredura de 3 s pede `persist`
// sempre, como rede de seguranca para qualquer mudanca que nao gravou sozinha,
// e so o que mudou de fato chega ao armazenamento.
const written = { current: null, legacy: null };

// Uma versao que este codigo nao conhece e de um Cialai mais novo: nunca e
// sobrescrita, em nenhuma das duas chaves. O espelho vai antes: se a gravacao
// parar no meio, a versao 3 antiga com um espelho mais novo reconcilia na
// proxima leitura sem perder sessao.
function writeStore(store) {
  if (store.format === 'unknown') return;
  try {
    const legacy = mirrorText(store);
    const current = storeText({ ...store, mirror: hashText(legacy) });
    if (legacy !== written.legacy) {
      localStorage.setItem(STORAGE_KEY, legacy);
      written.legacy = legacy;
    }
    if (current !== written.current) {
      localStorage.setItem(CURRENT_STORAGE_KEY, current);
      written.current = current;
    }
  } catch (_error) { /* sem storage */ }
}

function serializeTerminal(terminal) {
  return {
    id: terminal.id,
    title: terminal.title,
    customTitle: terminal.customTitle,
    agent: terminal.agent,
  };
}

function serializeSession(session) {
  return {
    id: session.id,
    cwd: session.cwd,
    name: session.name,
    customName: session.customName,
    subtitle: session.subtitle,
    color: session.color,
    icon: session.icon,
    pinned: session.pinned,
    // So deste aparelho: o Rust recusa campo desconhecido na apresentacao.
    collapsed: session.collapsed,
    createdAt: session.createdAt,
    editor: {
      tabs: session.editor.tabs.filter((tab) => tab.kind !== 'diff' && tab.path).map((tab) => tab.path),
      activeId: session.editor.activeId,
      ratio: session.editor.ratio,
    },
    explorer: {
      root: session.explorer.root,
      expanded: [...session.explorer.expanded],
      followCwd: session.explorer.followCwd,
    },
    // A aba do browser nao tem caminho: lembra-se que estava aberta e a
    // ultima URL, e ela volta em estado parado, sem lancar nada sozinha.
    browser: {
      open: session.editor.tabs.some((tab) => tab.kind === 'browser') || Boolean(session.browser?.restoreOpen),
      url: session.browser?.url || '',
    },
    // O grafo tambem nao tem caminho: so lembra que estava aberto.
    docgraph: {
      open: session.editor.tabs.some((tab) => tab.kind === 'docgraph') || Boolean(session.docgraph?.restoreOpen),
    },
    // As abas, na ordem da fileira. A pilha de abas fechadas fica so na
    // memoria.
    terminals: session.terminals.map(serializeTerminal),
    activeTerminalId: session.activeTerminalId,
  };
}

// Campos de aba da apresentacao, so quando dizem algo. Ausentes, o Rust
// entende o terminal como a propria sessao, na primeira posicao e sem titulo
// proprio, que e exatamente a sessao de antes das abas: quem nao usa abas
// publica o mesmo de sempre. `session` so vai para a aba cuja tag difere do
// id da sessao, e nunca para um Broto, cuja tag tem dois-pontos.
function tabPresentation(session, terminal, tabOrder) {
  const fields = {};
  if (terminal.id !== session.id && validTag(session.id)) fields.session = session.id;
  if (tabOrder > 0) fields.tabOrder = Math.min(tabOrder, 9999);
  const title = terminal.customTitle ? cleanTitle(terminal.title) : '';
  if (title) fields.title = title;
  return fields;
}

// O PTY e o conteudo de uma apresentacao, sem a epoca da conexao.
function settledPresentationKey(terminal, presentation) {
  return `${terminal.ptyId}:${terminal.pid}|${JSON.stringify(presentation)}`;
}

let persistTimer = null;
export function persist() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    const store = readStore();
    store.sessions = state.order.map((id) => state.sessions.get(id)).filter((session) => session && !session.deviceId).map(serializeSession);
    store.selectedId = state.selectedId;
    writeStore(store);
    // A apresentacao do card tem o Rust como fonte de verdade, e os dois
    // lados publicam. Cada um so manda o que mudou localmente, e a revisao que
    // volta e guardada: quem le adota a apresentacao quando a revisao recebida
    // e maior que a conhecida, entao um `persist` do computador nao desfaz um
    // nome dado pelo celular. Cada terminal publica a apresentacao da sessao
    // dele, com os campos da propria aba.
    if (hasBridge() && !state.demo) publishPresentations();
  }, 120);
}

// Apresentacoes que ainda nao sairam, uma por terminal. A reconexao troca a
// identidade mas nao o PTY: a mesma apresentacao para o mesmo PTY, ja
// publicada, adotada ou recusada, nao sai de novo sozinha.
function pendingPresentations() {
  const pending = [];
  state.order.forEach((id, order) => {
    const session = state.sessions.get(id);
    if (!session) return;
    session.terminals.forEach((terminal, tabOrder) => {
      if (terminal.ptyId == null) return;
      const presentation = { name: session.name, subtitle: session.subtitle, color: session.color, icon: session.icon, pinned: session.pinned, order, ...tabPresentation(session, terminal, tabOrder) };
      const identity = terminalIdentity(terminal);
      const signature = JSON.stringify([identity, presentation]);
      if (terminal.publishedPresentation === signature) return;
      const settled = settledPresentationKey(terminal, presentation);
      if (terminal.settledPresentation === settled) return;
      pending.push({ terminal, presentation, identity, signature, settled });
    });
  });
  return pending;
}

// Pedido de apresentacao do celular que espera resposta. No celular cada
// publicacao pede autorizacao e o app mostra um pedido por vez: sai uma de
// cada vez e nenhuma enquanto outra espera, senao cancelar uma revelaria a
// seguinte, e a varredura mandaria de novo a que esta na tela.
let presentationGate = null;

function publishPresentations() {
  const phone = !isTauri();
  if (phone && presentationGate) return;
  const pending = pendingPresentations();
  (phone ? pending.slice(0, 1) : pending).forEach((entry) => sendPresentation(entry, phone));
}

function sendPresentation({ terminal, presentation, identity, signature, settled }, phone) {
  // A mesma apresentacao do mesmo PTY nunca tem dois pedidos em voo.
  if (terminal.presentationInFlight?.key === settled) return;
  const request = {};
  terminal.presentationRequest = request;
  terminal.presentationInFlight = { key: settled, request };
  if (phone) presentationGate = request;
  invoke('pty_presentation', { id: terminal.ptyId, presentation }).then((revision) => {
    if (terminal.presentationRequest !== request || terminalIdentity(terminal) !== identity) return;
    terminal.publishedPresentation = signature;
    terminal.settledPresentation = settled;
    if (typeof revision === 'number') terminal.presentationRevision = revision;
    // A proxima da fila, como a outra aba da mesma sessao, sai agora.
    if (phone) persist();
  }).catch(() => {
    // No celular, recusada com a conexao de pe, pela pessoa que cancelou a
    // autorizacao ou pelo computador: todas as que esperavam ficam
    // resolvidas, e so um gesto novo pede de novo. A pagina volta ao que o
    // computador tem: a revisao abaixo de zero faz a proxima varredura
    // adotar a apresentacao publicada, mesmo a de revisao zero, COR-4.
    if (phone && remote.state().status === 'connected') {
      const refused = pendingPresentations();
      refused.forEach((entry) => { entry.terminal.settledPresentation = entry.settled; });
      [terminal, ...refused.map((entry) => entry.terminal)].forEach((entry) => { entry.presentationRevision = -1; });
    }
  }).finally(() => {
    if (terminal.presentationInFlight?.request === request) terminal.presentationInFlight = null;
    if (presentationGate === request) presentationGate = null;
  });
}

function rememberRecent(cwd) {
  const store = readStore();
  store.recent = [cwd, ...store.recent.filter((entry) => entry !== cwd)].slice(0, RECENT_LIMIT);
  writeStore(store);
}

export function getRecent() {
  return readStore().recent;
}

/* ── sessoes ──────────────────────────────────────────────────────── */

// `s_` para sessao e `t_` para as abas seguintes, com o mesmo gerador. O
// resultado cabe em `valid_tag` do journal.rs. Uma tag nunca e reaproveitada.
function newId(prefix = 's') {
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}${random}`;
}

// Tag nova de aba. Nunca repete uma em uso, uma de sessao, uma com lapide ou
// uma da pilha de abas fechadas, que ainda pode voltar.
function newTerminalTag() {
  const taken = (tag) => state.terminals.has(tag) || state.sessions.has(tag) || state.tombstones.has(tag)
    || [...state.sessions.values()].some((session) => session.closedTerminals.some((entry) => entry.id === tag));
  let tag = newId('t');
  while (taken(tag)) tag = newId('t');
  return tag;
}

// Sessao dona de um terminal.
function sessionOf(terminal) {
  return terminal ? state.sessions.get(terminal.sessionId) || null : null;
}

// O terminal ainda e o mesmo objeto registrado: fechado ou trocado, nao.
function isLive(terminal) {
  return Boolean(terminal) && state.terminals.get(terminal.id) === terminal;
}

// As funcoes de terminal recebem a tag. A tag vale primeiro: a primeira aba
// tem tag igual ao id da sessao, e e ela que essa tag aponta mesmo com outra
// aba ativa. Um id de sessao que nao e tag de terminal nenhum, como o de uma
// sessao cuja primeira aba fechou, vale o terminal ativo dela. Para o
// terminal a vista, a interface passa `activeTerminal(session).id`; numa
// sessao de um terminal so, isso e o proprio id da sessao.
function resolveTerminal(id) {
  if (!id) return null;
  return state.terminals.get(id) || activeTerminal(state.sessions.get(id)) || null;
}

// O terminal ativo da sessao escolhida.
function selectedTerminal() {
  return activeTerminal(state.sessions.get(state.selectedId)) || null;
}

// A tag dada ou, sem ela, o terminal ativo da sessao escolhida.
function targetTerminal(id) {
  return id ? resolveTerminal(id) : selectedTerminal();
}

export function getTerminal(tag) {
  return state.terminals.get(tag) || null;
}

// A sessao e o terminal de uma tag, ou null.
export function findTerminal(tag) {
  const terminal = state.terminals.get(tag);
  if (!terminal) return null;
  const session = sessionOf(terminal);
  return session ? { session, terminal } : null;
}

function messageOf(error) {
  if (!error) return translate('terminal.common.unknownError');
  if (typeof error === 'string') return error;
  return error.message || String(error);
}

// Contenedor fora da tela onde os terminais nao exibidos ficam abertos. O
// xterm pausa a renderizacao de um elemento que nao intersecta a janela, mas
// continua consumindo a saida, entao trocar de sessao nao perde nada.
function parking() {
  if (state.parking && state.parking.isConnected) return state.parking;
  const element = document.createElement('div');
  element.className = 'terminais-parking';
  element.setAttribute('aria-hidden', 'true');
  document.body.appendChild(element);
  state.parking = element;
  return element;
}

/* ── roda do mouse ────────────────────────────────────────────────── */

// O xterm rola um punhado de linhas por entalhe e nunca ganha velocidade:
// percorrer a saida de um agente com a roda fica lento. Aqui a rolagem
// continua acelera ate seis vezes o passo e a pausa devolve o passo normal.
// Nada e interceptado: so o fator do proprio xterm muda, entao a tela
// alternativa do vim e os programas que leem o mouse seguem recebendo a roda.
const WHEEL_BASE = 2;
const WHEEL_MAX = 8;
const WHEEL_RAMP = 1.28;
const WHEEL_GAP_MS = 180;

function installWheelScroll(terminal) {
  const element = terminal.term.element;
  if (!element) return;
  let speed = WHEEL_BASE;
  let last = 0;
  element.addEventListener('wheel', (event) => {
    if (!event.deltaY) return;
    const now = Date.now();
    speed = now - last < WHEEL_GAP_MS ? Math.min(WHEEL_MAX, speed * WHEEL_RAMP) : WHEEL_BASE;
    last = now;
    if (terminal.term.options.scrollSensitivity !== speed) terminal.term.options.scrollSensitivity = speed;
  }, { capture: true, passive: true });
}

// O xterm 6 nao trata toque: sem isto o celular nao sobe para ler o que
// passou. O arrasto vira scrollLines no buffer normal; no alternativo vira
// roda do mouse quando o programa acompanha o mouse e nada nos outros casos,
// nunca setas, que num agente como o Claude Code recuperam o historico de
// comandos. A conta fica em touch-scroll.js. O preventDefault segura a
// rolagem do contenedor e o efeito elastico do WebKit enquanto o dedo esta
// no terminal.
function installTouchScroll(terminal) {
  const { term } = terminal;
  const element = term.element;
  if (!element) return;
  // Celula sob o ultimo toque, para o relato de roda apontar onde o dedo esta.
  let cell = { col: 1, row: 1 };
  const locate = (touch) => {
    const rect = element.querySelector('.xterm-screen')?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return;
    const cols = Math.max(1, term.cols);
    const rows = Math.max(1, term.rows);
    cell = {
      col: Math.min(cols, Math.max(1, Math.floor((touch.clientX - rect.left) / (rect.width / cols)) + 1)),
      row: Math.min(rows, Math.max(1, Math.floor((touch.clientY - rect.top) / (rect.height / rows)) + 1)),
    };
  };
  const scroll = createTouchScroll({
    rowHeight: () => {
      const screen = element.querySelector('.xterm-screen');
      const height = screen ? screen.getBoundingClientRect().height / Math.max(1, term.rows) : 0;
      return height > 0 ? height : term.options.fontSize * (term.options.lineHeight || 1);
    },
    scrollLines: (rows) => term.scrollLines(rows),
    // Revalidado a cada arrasto, depois do replay: durante o replay a entrada
    // fica calada e o modo de rastreio do mouse só vale quando reflete um
    // programa vivo, não um resquício deixado no histórico por um já encerrado.
    mouseTracking: () => !terminal.replaying && term.modes.mouseTrackingMode !== 'none',
    sendWheel: (direction, count) => {
      if (terminal.status !== 'running' || terminal.ptyId == null) return;
      const button = direction > 0 ? 65 : 64;
      writeTerminal(terminal, `\u001b[<${button};${cell.col};${cell.row}M`.repeat(count));
    },
    hasScrollback: () => term.buffer.active.type === 'normal',
    requestFrame: (callback) => window.requestAnimationFrame(callback),
    cancelFrame: (handle) => window.cancelAnimationFrame(handle),
    // No celular, deslizar para os lados troca de aba. O elemento avisa quem
    // o hospeda por um evento de DOM; no computador o gesto segue so vertical.
    onSwipe: isPhone() ? (direction) => element.dispatchEvent(new CustomEvent(TERMINAL_SWIPE_EVENT, { bubbles: true, detail: { direction } })) : null,
    viewportWidth: () => window.innerWidth,
  });
  const single = (event) => (event.touches.length === 1 ? event.touches[0] : null);
  element.addEventListener('touchstart', (event) => {
    const touch = single(event);
    if (touch) { locate(touch); scroll.start(touch.clientY, performance.now(), touch.clientX); }
    else scroll.cancel();
  }, { passive: true });
  element.addEventListener('touchmove', (event) => {
    const touch = single(event);
    if (!touch) return;
    locate(touch);
    scroll.move(touch.clientY, performance.now(), touch.clientX);
    if (event.cancelable) event.preventDefault();
  }, { passive: false });
  element.addEventListener('touchend', (event) => { if (!event.touches.length) scroll.end(performance.now()); }, { passive: true });
  element.addEventListener('touchcancel', () => scroll.cancel(), { passive: true });
  terminal.disposables.push({ dispose: () => scroll.cancel() });
}

function createTerminal() {
  const layout = getLayout();
  const term = new Terminal({
    cols: DEFAULT_COLS,
    rows: DEFAULT_ROWS,
    fontFamily: terminalFont(),
    fontSize: isPhone() ? 13 : layout.fontSize,
    lineHeight: 1.15,
    fontWeight: '400',
    fontWeightBold: '600',
    scrollback: 8000,
    scrollSensitivity: WHEEL_BASE,
    cursorBlink: true,
    macOptionIsMeta: false,
    allowProposedApi: true,
    theme: buildTheme(),
    windowsPty: windowsPty(platform(), { phone: isPhone() }),
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  const search = new SearchAddon();
  term.loadAddon(search);
  // window.open nao abre o navegador dentro do WKWebView; o opener abre.
  term.loadAddon(new WebLinksAddon((_event, uri) => { openExternal(uri).catch(() => {}); }));
  return { term, fit, search };
}

function validColor(color) {
  return SESSION_COLORS.some((entry) => entry.id === color) ? color : null;
}

// Diretorio vivo e lar do terminal, para resolver o caminho que o link viu na
// tela. Vale o diretorio do processo em primeiro plano, senao o do shell,
// senao a pasta da sessao.
function linkContext(terminal) {
  const activity = terminal.activity;
  const live = (activity && (activity.foreground?.cwd || activity.shellCwd)) || sessionOf(terminal)?.cwd || null;
  const home = platform().home || null;
  return {
    cwd: live ? portablePath(live) : null,
    home: home ? portablePath(home) : null,
  };
}

// Um caminho vira link so quando existe no disco e e um arquivo, nunca uma
// pasta. O `fs.stat` segue o link simbolico e nao lanca em caminho ausente.
function pathIsOpenableFile(path) {
  return fs.stat(path).then((stat) => Boolean(stat && stat.exists && stat.kind === 'file')).catch(() => false);
}

// Liga os caminhos de arquivo da saida ao editor: um clique abre o arquivo na
// sessao. A existencia e conferida no disco ao passar o mouse, entao so o que
// da para abrir fica sublinhado.
function installPathLinks(terminal) {
  terminal.term.registerLinkProvider(createPathLinkProvider({
    terminal: terminal.term,
    context: () => linkContext(terminal),
    exists: pathIsOpenableFile,
    open: (path, location) => dispatch({ type: 'open-file', id: terminal.sessionId, path, line: location?.line ?? null }),
  }));
}

// Tema do xterm da sessao: cursor e selecao no tom dela, o resto igual para
// todas. Reaplicado em cada terminal quando a cor ou a aparencia mudam.
function applyTerminalTheme(terminal) {
  terminal.term.options.theme = buildTheme(resolveSessionAccent(sessionOf(terminal)?.color ?? null));
}

function applySessionTheme(session) {
  session.terminals.forEach(applyTerminalTheme);
}

// Campos do terminal que a sessao ainda responde, sempre pelo terminal ativo.
// Quem le `session.term`, `session.status` ou `session.activity` de uma
// sessao de um terminal so continua lendo o mesmo de antes das abas. Codigo
// novo le pelo terminal: `activeTerminal(session)` ou `sessionSummary(session)`.
const TERMINAL_FIELDS = [
  'term', 'fit', 'search', 'webgl', 'host', 'ptyId', 'pid', 'shellFlavor', 'identityEpoch', 'status', 'exitCode',
  'exitRequested', 'signal', 'early', 'error', 'spawning', 'reattachId', 'reattachAttempt', 'reattachTimer', 'spawnToken',
  'pendingAck', 'outputOffset', 'receivedOffset', 'channelId', 'ackTimer', 'fitTimer', 'lastOutputAt', 'lastWrite',
  'activityTimer', 'idleTimer', 'activity', 'metricsAt', 'presentationRevision', 'agentTurn', 'outputAgeMs',
  'evidenceSince', 'ptyAliveEpoch', 'jobStartedAt', 'jobLabel', 'attention', 'saved', 'restoring', 'replaying',
  'replayRemaining', 'reopening', 'disposables', 'clipboard', 'viewport', 'applyingView', 'inputTransform',
  'pasting', 'outputChannel', 'attachedAt', 'resumeState', 'publishedPresentation', 'presentationRequest',
  'shownMetrics', 'shownElapsed', 'deviceId', 'brotoName', 'turnSeen',
];

const SESSION_PROTO = {};
for (const field of TERMINAL_FIELDS) {
  Object.defineProperty(SESSION_PROTO, field, {
    get() { return activeTerminal(this)?.[field]; },
    set(value) { const terminal = activeTerminal(this); if (terminal) terminal[field] = value; },
    enumerable: false,
    configurable: true,
  });
}

function createSession({ id, cwd: rawCwd, name, customName = false, subtitle = '', color = null, icon = null, pinned = false, collapsed = false, createdAt, editor, explorer, browser, docgraph, shellFlavor, terminals, activeTerminalId } = {}) {
  // Toda pasta guardada na sessao usa a forma portatil. O Rust ja devolve
  // assim; o que vem do armazenamento antigo ou de um caminho digitado pode
  // trazer barra invertida, e duas formas do mesmo caminho viram duas
  // sessoes, dois itens em recentes e uma raiz de explorador que nunca casa.
  const cwd = portablePath(rawCwd);
  const session = Object.assign(Object.create(SESSION_PROTO), {
    id: id || newId(),
    cwd,
    name: name || baseName(cwd) || translate('terminal.session.defaultName'),
    customName: Boolean(customName),
    subtitle: typeof subtitle === 'string' ? subtitle : '',
    color: validColor(color),
    icon: validIcon(icon),
    pinned: Boolean(pinned),
    collapsed: Boolean(collapsed),
    createdAt: createdAt || Date.now(),
    // Terminais na ordem das abas, o ativo e a pilha de abas fechadas que
    // ainda podem voltar, so na memoria.
    terminals: [],
    activeTerminalId: null,
    closedTerminals: [],
    // Posicao do card publicada pelo outro lado, lida da apresentacao.
    remoteOrder: undefined,
    // Terminal e texto do resumo que o card mostra, para emitir so quando muda.
    summaryId: null,
    summaryKey: null,
    editor: {
      tabs: [],
      activeId: editor?.activeId || null,
      ratio: Number.isFinite(editor?.ratio) ? editor.ratio : null,
      maximized: null,
      restoreTabs: Array.isArray(editor?.tabs) ? editor.tabs.filter((path) => typeof path === 'string') : [],
    },
    explorer: {
      root: explorer?.root && typeof explorer.root === 'string' ? explorer.root : cwd,
      expanded: new Set(Array.isArray(explorer?.expanded) ? explorer.expanded : [cwd]),
      followCwd: Boolean(explorer?.followCwd),
      nodes: new Map(),
      git: null,
      gitAt: 0,
      selected: null,
      revision: 0,
    },
    // Dev Browser da sessao: idle, starting, ready, stopped ou error. O
    // controlador vive em browser/runtime.js; aqui fica o que a interface le.
    browser: {
      status: 'idle',
      restoreOpen: Boolean(browser?.open),
      autoStart: false,
      url: typeof browser?.url === 'string' ? browser.url : '',
      title: '',
      info: null,
      loading: false,
      canGoBack: false,
      canGoForward: false,
      error: null,
      canvas: null,
      canvasHandlers: null,
      epoch: 0,
      // Andamento da instalacao automatica do Chromium; `null` fora dela.
      install: null,
    },
    // O que a aba do grafo precisa saber antes do pedaco sob demanda subir. O
    // controlador vive em docgraph/controller.js.
    docgraph: {
      restoreOpen: Boolean(docgraph?.open),
      // Documento aberto na previa ao lado do grafo, ou `null` com a previa
      // fechada. Mora na sessao, e nao no painel, porque o painel desmonta
      // toda vez que outra aba e ativada.
      preview: null,
    },
  });
  state.sessions.set(session.id, session);
  // Sem lista guardada, a sessao nasce com um terminal de tag igual ao id
  // dela, que e o que mantem historico e retomada de antes das abas.
  const entries = Array.isArray(terminals) && terminals.length ? terminals : [{ id: session.id }];
  for (const entry of entries) {
    if (!validTerminalTag(entry.id) || state.terminals.has(entry.id)) continue;
    session.terminals.push(createTerminalRecord(session, { ...entry, shellFlavor }));
  }
  if (!session.terminals.length) session.terminals.push(createTerminalRecord(session, { id: state.terminals.has(session.id) ? newTerminalTag() : session.id, shellFlavor }));
  session.activeTerminalId = session.terminals.some((terminal) => terminal.id === activeTerminalId) ? activeTerminalId : session.terminals[0].id;
  return session;
}

// Tag aceita para um terminal local: a regra de `valid_tag` do Rust. A tag de
// um Broto, com dois-pontos, chega sempre do Rust e nunca passa por aqui.
function validTerminalTag(tag) {
  return typeof tag === 'string' && tag.length > 0;
}

function createTerminalRecord(session, { id, title = '', customTitle = false, agent = null, shellFlavor } = {}) {
  const { term, fit, search } = createTerminal();
  const cleanedTitle = cleanTitle(title);
  const terminal = {
    // A tag no Rust: nome do historico, da conversa guardada e da retomada.
    id,
    sessionId: session.id,
    // Titulo dado pela pessoa, que vale so com `customTitle`.
    title: cleanedTitle,
    customTitle: Boolean(customTitle) && Boolean(cleanedTitle),
    // Titulo escrito por um agente em primeiro plano, por OSC 0 ou 2, so na
    // memoria. Nunca decide estado, cor nem icone.
    agentTitle: '',
    // Agente pedido na criacao da aba, com a conta.
    agent: cleanAgent(agent),
    // Posicao da aba publicada pelo outro lado, lida da apresentacao.
    remoteTabOrder: undefined,
    term,
    fit,
    search,
    webgl: null,
    host: null,
    ptyId: null,
    pid: null,
    shellFlavor: shellFlavor || platform().defaultShellFlavor,
    identityEpoch: 0,
    status: 'starting',
    exitCode: null,
    // O fim foi pedido por `pty_kill`, aqui ou em outro cliente: fim normal,
    // sem erro, sem atencao, sem som e fora do retrato do celular.
    exitRequested: false,
    signal: null,
    early: false,
    error: null,
    spawning: false,
    reattachId: null,
    // Contagem de reattaches seguidos sem sucesso e o timer da próxima
    // tentativa, para a escada de backoff de reattach.js.
    reattachAttempt: 0,
    reattachTimer: null,
    spawnToken: null,
    pendingAck: 0,
    outputOffset: 0,
    receivedOffset: 0,
    channelId: null,
    ackTimer: null,
    fitTimer: null,
    lastOutputAt: 0,
    // Promessa da ultima escrita no PTY, para quem precisa de ordem entre duas
    // escritas seguidas, como Enviar do compositor do celular.
    lastWrite: null,
    activityTimer: null,
    idleTimer: null,
    activity: null,
    metricsAt: 0,
    // Revisao da apresentacao publicada, atribuida pelo Rust. Adota-se a
    // apresentacao recebida so quando ela e maior que esta.
    presentationRevision: 0,
    // Estado do turno do agente e idade da ultima saida, medidos no relogio
    // do computador e trazidos por `pty_metrics`. Zerados na queda da ponte,
    // porque evidencia velha nao sustenta animacao nenhuma.
    agentTurn: null,
    outputAgeMs: null,
    // Marca do turno entregue que ja foi visto, para a ordem de urgencia.
    turnSeen: null,
    // Epoca da conexao atual: amostra anterior a ela nao vale.
    evidenceSince: 0,
    // Epoca em que `pty_list` viu este PTY vivo pela ultima vez. Igual a
    // epoca atual significa processo vivo no computador agora, anexado ou
    // estacionado.
    ptyAliveEpoch: -1,
    jobStartedAt: null,
    jobLabel: null,
    attention: null,
    // Estado guardado pelo Rust depois que o app fechou: tamanho, historico e
    // o comando que retoma o agente. `replaying` cala sino e notificacoes do
    // historico enquanto ele volta para o xterm.
    saved: null,
    restoring: null,
    replaying: false,
    // Bytes de replay que faltam chegar ao xterm antes de a marca desligar.
    replayRemaining: 0,
    // A vista acompanha o fim da saida. Medido quando o terminal sai da tela,
    // ligado depois de restaurar o historico, e cumprido quando ele volta.
    followTail: true,
    tailRender: null,
    // O historico volta no tamanho em que foi gravado: nenhum encaixe muda o
    // tamanho no meio dele.
    sizeHeld: false,
    reopening: false,
    // Aparelho do PTY: um Broto. A sessao de um Broto tem um terminal so.
    deviceId: null,
    brotoName: null,
    disposables: [],
  };
  // A sessao dona nunca muda: o Rust recusa outra `session` depois de
  // definida.
  Object.defineProperty(terminal, 'owner', { value: session, enumerable: false });

  terminal.disposables.push(term.onData((data) => {
    if (terminal.ptyId == null || terminal.status !== 'running') return;
    // Replay nunca gera entrada: as respostas do xterm às consultas gravadas
    // no histórico não podem sair como se fossem digitação.
    if (terminal.replaying) return;
    if (isTerminalFocusReport(data)) return;
    // Modificador armado no teclado especial do celular: o caractere seguinte
    // do teclado nativo vira a combinação. Colagem nunca é transformada.
    if (terminal.inputTransform && !terminal.pasting) data = terminal.inputTransform(data);
    if (!data) return;
    if (terminal.attention) clearAttention(terminal);
    // Atividade, nao presenca: o xterm responde sozinho a consultas como
    // ESC[6n, e essas respostas nao podem manter o terminal visto. A presenca
    // vem dos gestos captados na janela, ABA-18.
    noteActivity();
    writeTerminal(terminal, data);
  }));
  terminal.disposables.push(term.onBinary((data) => {
    if (terminal.ptyId == null || terminal.status !== 'running') return;
    if (terminal.replaying) return;
    // Só relatos de mouse X10 usam o caminho binário; o lado Rust rejeita bytes
    // acima de U+00FF nesse canal, então nenhum outro conteúdo binário passa
    // por ele, senão um ç cairia no truncamento Latin-1.
    if (!MOUSE_REPORT.test(data)) return;
    noteActivity();
    writeTerminal(terminal, data, true);
  }));
  terminal.disposables.push(term.onResize(({ cols, rows }) => {
    if (terminal.applyingView) return;
    if (terminal.ptyId == null || terminal.status !== 'running') return;
    if (isTauri()) {
      if (!terminal.hostHold) sendPtySize(terminal);
    } else terminal.viewport?.resize({ cols, rows }).catch(() => {});
  }));
  // Sino e notificacoes: o unico jeito honesto de saber que um programa no
  // terminal pediu atencao. Claude Code, WezTerm e iTerm usam estes canais.
  terminal.disposables.push(term.onBell(() => { if (!terminal.replaying) signalAttention(terminal, 'bell', translate('terminal.session.needsAttention')); }));
  const oscNotify = (data) => {
    if (terminal.replaying) return true;
    const text = String(data || '').split(';').filter(Boolean).slice(-1)[0] || '';
    signalAttention(terminal, 'notify', text.trim() || translate('terminal.session.notification'));
    return true;
  };
  terminal.disposables.push(term.parser.registerOscHandler(9, oscNotify));
  terminal.disposables.push(term.parser.registerOscHandler(777, oscNotify));
  // Titulo da aba escrito pelo agente. So vale o que chega com um agente em
  // primeiro plano; o titulo que o shell escreve apaga o anterior. A aba so
  // redesenha quando o texto limpo muda, nunca a cada quadro do glifo.
  terminal.disposables.push(term.onTitleChange((value) => {
    if (terminal.replaying) return;
    const next = terminal.activity?.foreground?.agent ? agentTitleText(value) : '';
    if (next === terminal.agentTitle) return;
    terminal.agentTitle = next;
    emitTerminalActivity(terminal);
  }));

  term.open(parking());
  // Teclado virtual rapido nao duplica nem perde texto; a conta esta em ime-input.js.
  terminal.disposables.push(installImeInput(term));
  terminal.clipboard = installTerminalClipboard(term, {
    paste: (text) => pasteText(terminal.id, text),
    paths: (paths) => insertPaths(terminal.id, paths),
    files: async (files) => {
      if (!isTauri() || terminal.deviceId) throw new Error('clipboard_files_require_desktop');
      const paths = [];
      for (const file of files) {
        if (file.size > 32 * 1024 * 1024) throw new Error('clipboard_file_too_large');
        const data = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1]);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(file);
        });
        const extension = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }[file.type] || 'bin';
        paths.push(await invoke('clipboard_store_file', { name: file.name || `clipboard.${extension}`, data }));
      }
      return paths;
    },
    readNative: isTauri() && currentOs() === 'linux' ? () => invoke('clipboard_read') : null,
    onError: () => dispatch({ type: 'error', message: translate('terminal.common.pasteFailed') }),
    valid: () => isLive(terminal) && terminal.status === 'running',
    identity: () => terminal.ptyId,
    focus: () => { if (state.selectedId === terminal.sessionId && terminal.host) term.focus(); },
  });
  terminal.disposables.push(terminal.clipboard);
  term.element?.addEventListener('pointerdown', () => {
    requestControl(terminal).catch((error) => dispatch({ type: 'error', message: messageOf(error) }));
  });
  installWheelScroll(terminal);
  installTouchScroll(terminal);
  // O link de caminho abre no editor do estudio, que e do computador; no
  // celular o terminal e so toque e nao tem esse editor.
  if (!isPhone()) installPathLinks(terminal);
  applyTerminalTheme(terminal);
  state.terminals.set(terminal.id, terminal);
  return terminal;
}

function flushAck(terminal) {
  if (terminal.ackTimer) { clearTimeout(terminal.ackTimer); terminal.ackTimer = null; }
  if (terminal.pendingAck <= 0 || terminal.ptyId == null) return;
  const bytes = terminal.pendingAck;
  terminal.pendingAck = 0;
  invoke('pty_ack', { id: terminal.ptyId, bytes, ...(!isTauri() ? { channel: terminal.channelId } : {}) }).catch(() => {});
}

function scheduleAck(terminal) {
  if (terminal.ackTimer) return;
  terminal.ackTimer = setTimeout(() => { terminal.ackTimer = null; flushAck(terminal); }, ACK_DELAY_MS);
}

// Saida chegou. O replay do historico nao conta: ele reenvia bytes antigos, e
// contar como saida nova faria o card dizer Em execucao logo depois de
// reanexar. Com o shell em prompt nada redesenha: o eco do que se digita nao
// muda o card. Com um processo rodando, o card acompanha o estado com no
// maximo dois redesenhos por segundo e um ultimo quando a saida para. A saida
// de uma aba fora da vista so chega ao card quando o resumo dele muda.
function touchOutput(terminal) {
  if (terminal.replaying) return;
  terminal.lastOutputAt = Date.now();
  noteActivity();
  if (!terminal.activity?.foreground) return;
  if (!terminal.activityTimer) {
    emitTerminalActivity(terminal);
    terminal.activityTimer = setTimeout(() => { terminal.activityTimer = null; }, ACTIVITY_THROTTLE_MS);
  }
  if (terminal.idleTimer) clearTimeout(terminal.idleTimer);
  terminal.idleTimer = setTimeout(() => { terminal.idleTimer = null; emitTerminalActivity(terminal); }, OUTPUT_WINDOW_MS + 100);
}

function handleMessage(terminal, token, message) {
  if (terminal.spawnToken !== token) return;
  const isBinary = message instanceof ArrayBuffer || message instanceof Uint8Array || Array.isArray(message);
  if (isBinary) {
    let bytes;
    if (message instanceof Uint8Array) bytes = message;
    else if (message instanceof ArrayBuffer) bytes = new Uint8Array(message);
    else bytes = Uint8Array.from(message);
    const output = consumeOutput(terminal, bytes);
    // Enquanto o quadro do replay não terminou de ser processado, a marca
    // continua ligada. Ela desliga só no callback do term.write, depois que o
    // xterm reparseou os bytes e já disparou as respostas às consultas.
    // A decisão sobre a saída é tomada antes do write, porque esse callback
    // pode rodar na hora e desligar a marca antes de `touchOutput` olhar.
    const replaying = terminal.replaying;
    const closesReplay = terminal.replaying && (terminal.replayRemaining -= bytes.byteLength) <= 0;
    terminal.term.write(output, () => {
      if (closesReplay) { terminal.replaying = false; terminal.replayRemaining = 0; }
      if (terminal.spawnToken !== token) return;
      terminal.pendingAck += bytes.byteLength;
      if (terminal.pendingAck >= ACK_THRESHOLD) flushAck(terminal);
      else scheduleAck(terminal);
    });
    if (!replaying) touchOutput(terminal);
    return;
  }
  if (message?.type === 'replay') {
    beginReplay(terminal, message);
    return;
  }
  if (message?.type === 'detached') {
    terminal.spawnToken = null;
    terminal.pendingAck = 0;
    setStatus(terminal, 'disconnected');
    if (remote.state().status === 'connected') {
      // Backoff com teto por terminal: 500 ms, 1 s, 2 s, 4 s e 8 s. Cada
      // reattach reenvia o histórico, então repetir a cada 500 ms realimenta o
      // ciclo de detached. A contagem zera quando o reattach dá certo.
      terminal.reattachAttempt = settledAttempt(terminal.reattachAttempt, terminal.attachedAt ? Date.now() - terminal.attachedAt : NaN);
      const delay = reattachDelay(terminal.reattachAttempt);
      terminal.reattachAttempt += 1;
      if (terminal.reattachTimer) clearTimeout(terminal.reattachTimer);
      terminal.reattachTimer = setTimeout(() => { terminal.reattachTimer = null; reattachSession(terminal, terminal.ptyId); }, delay);
    }
    return;
  }
  if (message && message.type === 'exit') {
    markExited(terminal, message);
  }
}

// Mudanca de estado do shell: a aba, o card e o cabecalho redesenham. A lista
// inteira so redesenha quando o terminal e o que a sessao mostra; uma aba
// fora da vista chega ao card pelo resumo.
function setStatus(terminal, status) {
  if (terminal.status === 'running' && status === 'disconnected') armDisconnectSound(terminal);
  terminal.status = status;
  applyPtyMode(terminal);
  if (status !== 'exited') terminal.exitRequested = false;
  if (isPhone() && ['exited', 'error'].includes(status)) fitNow(terminal);
  emitTerminalActivity(terminal);
  // Sessao de um terminal avisa a lista como sempre. Com varias abas, so a
  // ativa avisa, e com o id da sessao: a aba fora da vista nao redesenha a
  // lista inteira.
  const session = sessionOf(terminal);
  if (!session || session.terminals.length === 1) emitSessions();
  else if (session.activeTerminalId === terminal.id) emitTerminals(session);
}

function markExited(terminal, { code, signal, early, requested }) {
  if (terminal.status !== 'running' && terminal.status !== 'starting' && terminal.status !== 'disconnected') return;
  // O fim de um PTY que alguem matou de proposito nao e erro do programa. Aqui
  // a marca vale so para a conexao em que foi feita: um PTY novo, mesmo com o
  // mesmo numero, tem outro token. De outro cliente, o Rust manda
  // `requested`.
  const asked = terminal.spawnToken != null && terminal.killedToken === terminal.spawnToken;
  const quiet = asked || requested === true;
  // Aba fechada em outro cliente numa sessao com outras abas: sai da faixa
  // como se tivesse sido fechada aqui, para a pilha de reabrir e com lapide.
  // A ultima aba fica, encerrada, como a sessao fechada em outro cliente
  // sempre ficou.
  const session = sessionOf(terminal);
  if (quiet && !asked && session && session.terminals.length > 1 && state.sessions.get(session.id) === session) {
    tombstone(terminal);
    retireTerminal(session, terminal);
    return;
  }
  if (terminal.ackTimer) { clearTimeout(terminal.ackTimer); terminal.ackTimer = null; }
  terminal.pendingAck = 0;
  // Morte pedida conta como fim normal: o codigo do sinal que a encerrou nao
  // diz nada sobre o programa.
  terminal.exitCode = quiet ? 0 : Number.isFinite(code) ? code : -1;
  terminal.signal = quiet ? null : signal || null;
  terminal.early = quiet ? false : Boolean(early);
  invalidateTerminalIdentity(terminal);
  terminal.ptyId = null;
  terminal.pid = null;
  terminal.spawnToken = null;
  terminal.spawning = false;
  terminal.activity = null;
  terminal.jobStartedAt = null;
  const failed = terminal.exitCode !== 0;
  terminal.attention = quiet ? null : {
    kind: failed ? 'error' : 'exited',
    message: failed
      ? translate('terminal.session.endedCode', { code: terminal.exitCode })
      : translate('terminal.session.processFinished'),
    at: Date.now(),
  };
  setStatus(terminal, 'exited');
  terminal.exitRequested = quiet;
  if (failed && !quiet) soundAlert(terminal, 'error');
}

// Morte pedida pela pessoa: fechar, reiniciar ou trocar de pasta. O fim dela
// pode chegar pelo canal antes da resposta do `pty_kill`.
function killPty(terminal, id) {
  terminal.killedToken = terminal.spawnToken;
  return invoke('pty_kill', { id });
}

function spawnSize(terminal) {
  const cols = terminal.term.cols || DEFAULT_COLS;
  const rows = terminal.term.rows || DEFAULT_ROWS;
  return { cols, rows };
}

// Onde o cursor do xterm esta quando o shell abre, contado a partir de 1. O
// ConPTY do Windows pergunta isso ao nascer e o Rust responde por quem abriu a
// sessao, mesmo com o historico de um reinicio acima do cursor.
function spawnCursor(term) {
  const buffer = term?.buffer?.active;
  const row = Number.isInteger(buffer?.cursorY) ? buffer.cursorY + 1 : 1;
  const col = Number.isInteger(buffer?.cursorX) ? buffer.cursorX + 1 : 1;
  return { cursorRow: row, cursorCol: col };
}

// Dono do PTY no `pty_spawn`: so a aba cuja tag difere do id da sessao manda
// `session`, para o computador e o celular agruparem as abas desde a criacao.
// A primeira aba nasce como sempre nasceu, sem o campo.
function spawnOwner(terminal) {
  const sessionId = terminal.sessionId;
  return terminal.id !== sessionId && validTag(sessionId) ? { session: sessionId } : {};
}

// `restore` so na reabertura de um terminal desconectado, que o app perdeu ou
// que a pessoa fechou: o Rust entrega ao shell a conversa guardada da tag.
// Sem ele, como ao reiniciar ou trocar de pasta, o shell nasce limpo e a
// conversa velha e esquecida.
async function spawnSession(terminal, { restore = false } = {}) {
  if (terminal.spawning) return;
  const session = sessionOf(terminal);
  invalidateTerminalIdentity(terminal);
  terminal.ptyId = null;
  terminal.pid = null;
  terminal.spawning = true;
  terminal.error = null;
  terminal.exitCode = null;
  terminal.signal = null;
  terminal.early = false;
  const token = {};
  terminal.outputOffset = 0; terminal.receivedOffset = 0;
  terminal.spawnToken = token;
  setStatus(terminal, 'starting');
  try {
    const channel = await createChannel((message) => handleMessage(terminal, token, message));
    if (terminal.spawnToken !== token) { channel?.dispose?.(); return; }
    if (!channel) throw new Error(translate('terminal.common.desktopOnly'));
    terminal.outputChannel?.dispose?.();
    terminal.outputChannel = channel;
    terminal.channelId = channel.id;
    const { cols, rows } = spawnSize(terminal);
    const info = await invoke('pty_spawn', { cwd: session.cwd, cols, rows, ...spawnCursor(terminal.term), tag: terminal.id, ...spawnOwner(terminal), ...(restore ? { restore: true } : {}), onOutput: channel });
    // A aba fechou enquanto o shell abria: o PTY que acabou de nascer nao tem
    // mais dono e e encerrado, para a varredura nao trazer a aba de volta.
    if (!isLive(terminal) && info?.id != null) {
      const tomb = state.tombstones.get(terminal.id);
      if (tomb) Object.assign(tomb, { ptyId: info.id, pid: info.pid ?? null, spawning: false });
      invoke('pty_kill', { id: info.id }).catch(() => {});
      return;
    }
    if (terminal.spawnToken !== token) return;
    applyTerminalInfo(terminal, info);
    terminal.reattachAttempt = 0;
    setStatus(terminal, 'running');
    fitNow(terminal);
    if (isPhone() && terminal.host) requestControl(terminal).catch(() => {});
    rememberRecent(session.cwd);
    persist();
    ensureMetrics();
  } catch (error) {
    if (terminal.spawnToken !== token) return;
    terminal.outputChannel?.dispose?.();
    terminal.error = messageOf(error);
    setStatus(terminal, 'error');
    dispatch({ type: 'error', message: terminal.error });
    soundAlert(terminal, 'error');
  } finally {
    if (terminal.spawnToken === token) terminal.spawning = false;
    const tomb = state.tombstones.get(terminal.id);
    if (tomb && !isLive(terminal)) tomb.spawning = false;
  }
}

// Depois de uma recarga do webview em desenvolvimento, o PTY continua vivo no
// Rust e so precisa de um canal novo.
async function reattachSession(terminal, ptyId) {
  if (terminal.spawning || ptyId == null || !isLive(terminal)) return;
  terminal.pendingAck = 0;
  if (terminal.ackTimer) clearTimeout(terminal.ackTimer);
  terminal.ackTimer = null;
  terminal.reattachId = null;
  terminal.spawning = true;
  const token = {};
  terminal.spawnToken = token;
  try {
    const channel = await createChannel((message) => handleMessage(terminal, token, message));
    if (terminal.spawnToken !== token) { channel?.dispose?.(); return; }
    terminal.outputChannel?.dispose?.();
    terminal.outputChannel = channel;
    terminal.channelId = channel?.id;
    terminal.ptyId = ptyId;
    // Pela ponte, o computador reenvia só o que esta página ainda não recebeu.
    const have = isTauri() ? null : resumeOffset(terminal.receivedOffset);
    const info = await invoke('pty_attach', have == null ? { id: ptyId, onOutput: channel } : { id: ptyId, onOutput: channel, have });
    if (terminal.spawnToken !== token) return;
    applyTerminalInfo(terminal, info);
    // A contagem de tentativas só zera depois de o terminal ficar anexado por
    // um tempo; ver `settledAttempt`.
    terminal.attachedAt = Date.now();
    setStatus(terminal, 'running');
    fitNow(terminal);
    if (isPhone() && terminal.host && quietHostId !== terminal.id) requestControl(terminal).catch(() => {});
    ensureMetrics();
  } catch (error) {
    if (terminal.spawnToken !== token) return;
    terminal.error = messageOf(error);
    setStatus(terminal, 'error');
  } finally {
    if (terminal.spawnToken === token) terminal.spawning = false;
  }
}

/* ── sessoes que voltam ───────────────────────────────────────────── */

// Historico e estado de um terminal que o app perdeu ao fechar. O Rust grava
// a saida de cada PTY e a conversa do agente em uso; aqui o historico volta
// ao xterm no tamanho em que foi escrito, com um aviso no fim, e o plano de
// retomada fica no terminal para o proximo Reabrir. A promessa e
// compartilhada: o Reabrir espera a restauracao que ja estava em curso.
function restoreSaved(terminal) {
  if (!isTauri() || state.demo) return Promise.resolve(null);
  if (!terminal.restoring) {
    terminal.restoring = (async () => {
      try {
        const saved = await invoke('pty_saved', { tag: terminal.id });
        if (!saved || !isLive(terminal)) return null;
        terminal.saved = saved;
        if (saved.historyBytes > 0 && terminal.status === 'disconnected') {
          const body = await invoke('pty_saved_history', { tag: terminal.id });
          const bytes = body instanceof ArrayBuffer ? new Uint8Array(body) : Uint8Array.from(body || []);
          if (bytes.byteLength && terminal.status === 'disconnected') await replayHistory(terminal, bytes, saved);
        }
        emitTerminalActivity(terminal);
        return saved;
      } catch (error) {
        console.error('[terminais] histórico da sessão', error);
        return null;
      }
    })();
  }
  return terminal.restoring;
}

function replayHistory(terminal, bytes, saved) {
  const { term } = terminal;
  const current = { cols: term.cols, rows: term.rows };
  const size = savedSize(saved);
  terminal.replaying = true;
  applyPtyMode(terminal);
  if (size) resizeRenderer(terminal, size);
  terminal.sizeHeld = Boolean(size);
  // Cada volta do shell gravada no historico desceria ao pe da tela. O replay
  // escreve um pedaco por vez e, antes do seguinte, poe o cursor logo abaixo
  // da ultima linha desenhada: num historico curto, as linhas ficam no alto,
  // o aviso logo abaixo delas e nenhuma sai da vista.
  const pieces = historyPieces(bytes);
  return new Promise((resolve) => {
    const finish = () => {
      term.write(restoredNotice(saved.updatedAtMs), () => {
        terminal.replaying = false;
        terminal.sizeHeld = false;
        if (size) resizeRenderer(terminal, current);
        fitNow(terminal);
        // O historico abre no fim, com o aviso a vista, na aba ativa e na que
        // so vai aparecer depois.
        terminal.followTail = true;
        if (terminal.host) settleTail(terminal);
        resolve();
      });
    };
    const next = (index) => {
      if (index >= pieces.length) { finish(); return; }
      const lead = index > 0 ? belowLastDrawn(term.buffer.active, term.rows) : '';
      if (!lead && !pieces[index].length) { next(index + 1); return; }
      term.write(lead, () => term.write(pieces[index], () => next(index + 1)));
    };
    next(0);
  });
}

// O ConPTY redesenha a tela quando o terminal ganha linhas, e o xterm que
// sabe dele abre linhas vazias embaixo em vez de devolver as do historico.
// Terminal sem PTY, com o historico restaurado, nao tem quem redesenhe: ao
// ganhar linhas, devolve as do historico, como nos outros sistemas.
function applyPtyMode(terminal) {
  const pty = terminal.status === 'disconnected' && terminal.ptyId == null ? {} : windowsPty(platform(), { phone: isPhone(), remote: Boolean(terminal.deviceId) });
  // Opcao nova a cada chamada dispararia a troca de opcao no xterm: so grava
  // quando o valor muda de fato.
  if (JSON.stringify(terminal.term.options.windowsPty || {}) !== JSON.stringify(pty)) terminal.term.options.windowsPty = pty;
}

function atTail(term) {
  const buffer = term.buffer.active;
  return buffer.viewportY >= buffer.baseY;
}

// A barra de rolagem do xterm guarda a medida do desenho velho e so a refaz
// quando a vista anda. O pedido do fim para no limite velho; parado ali sem
// andar, nada a refaz. Um passo acima move a vista e refaz a medida, e o
// pedido seguinte chega ao fim.
function revealTail(terminal) {
  const { term } = terminal;
  for (let attempt = 0; attempt < 3 && !atTail(term); attempt += 1) {
    const before = term.buffer.active.viewportY;
    term.scrollToBottom();
    if (!atTail(term) && term.buffer.active.viewportY === before && before > 0) term.scrollLines(-1);
  }
}

// Fora da tela o xterm para de desenhar e adia o redimensionamento do
// desenho. A barra de rolagem medida pelo desenho velho prende a vista acima
// do fim e desliga o acompanhamento da saida. O primeiro quadro desenhado de
// novo prova o desenho em dia, e ali a vista volta ao fim mais uma vez.
function settleTail(terminal) {
  const { term } = terminal;
  revealTail(terminal);
  terminal.tailRender?.dispose();
  terminal.tailRender = term.onRender(() => {
    terminal.tailRender?.dispose();
    terminal.tailRender = null;
    queueMicrotask(() => { if (terminal.host && terminal.followTail) revealTail(terminal); });
  });
  term.refresh(0, term.rows - 1);
}

// Ordem de vista: primeiro a aba ativa da sessao aberta, depois a aba ativa
// das outras sessoes, na ordem da lista, e por fim as demais abas.
function terminalsInViewOrder() {
  const sessions = state.order.map((id) => state.sessions.get(id)).filter(Boolean);
  const selected = state.selectedId ? state.sessions.get(state.selectedId) : null;
  const first = [];
  if (selected) first.push(activeTerminal(selected));
  sessions.forEach((session) => { if (session !== selected) first.push(activeTerminal(session)); });
  const rest = [];
  sessions.forEach((session) => session.terminals.forEach((terminal) => { if (!first.includes(terminal)) rest.push(terminal); }));
  return [...first.filter(Boolean), ...rest];
}

// Tags que o disco precisa manter: todo terminal aberto e toda aba fechada que
// ainda pode voltar. `pty_prune` apaga o historico e a conversa de qualquer
// outra tag.
function keptTags() {
  const tags = new Set(state.terminals.keys());
  state.sessions.forEach((session) => session.closedTerminals.forEach((entry) => tags.add(entry.id)));
  return [...tags];
}

// Depois da hidratacao, um terminal por vez, na ordem de vista, para a
// abertura nao esperar o historico de todos. No fim, o disco perde o que
// sobrou de terminais que nao existem mais.
// Na duvida, nao apaga: armazenamento de versao desconhecida, texto ilegivel
// ou entrada descartada deixam o disco como esta, porque a lista lida nao diz
// tudo o que a pessoa tem.
async function restoreDisconnected() {
  for (const terminal of terminalsInViewOrder()) {
    if (isLive(terminal) && terminal.status === 'disconnected') await restoreSaved(terminal);
  }
  if (!state.storeTrusted) return;
  invoke('pty_prune', { keep: keptTags() }).catch(() => {});
}

// Espera o shell novo e pede ao backend a retomada da conversa salva.
// O backend confere o PTY e autoriza cada envio, inclusive novas tentativas.
const resumeCoordinator = createResumeCoordinator({ concurrency: 2 });
const resumeOperations = new WeakMap();
function resumeAgent(terminal, plan, { retry = false } = {}) {
  const ptyId = terminal.ptyId;
  const token = terminal.spawnToken;
  const pending = resumeOperations.get(terminal);
  if (pending?.ptyId === ptyId && pending.token === token) return pending.promise;
  const operation = { ptyId, token };
  const same = () => isLive(terminal) && terminal.ptyId === ptyId && terminal.spawnToken === token && terminal.status === 'running';
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // Only backend calls occupy a slot; observing one startup must not delay
  // other conversations sharing its profile during the backoff sleeps.
  const request = (args) => resumeCoordinator.run(operation, plan.profileKey || plan.agent, () => invoke('pty_resume_agent', args), same);
  const promise = (async () => {
    terminal.resumeState = 'waiting';
    const ready = await waitForPrompt(() => (same() ? terminal.receivedOffset : null), sleep);
    if (!same()) return;
    if (!ready) {
      terminal.resumeState = 'failed';
      dispatch({ type: 'error', message: translate('terminal.restore.notReady') });
      return;
    }
    try {
      const args = { id: ptyId, tag: terminal.id, sessionId: plan.sessionId, ...(retry ? { retry: true } : {}) };
      let result = await request(args);
      if (!same()) return;
      let notified = false;
      const accept = () => {
        terminal.resumeState = result?.status === 'waiting' ? 'waiting' : 'sent';
        if (result?.status === 'sent' && !notified) {
          notified = true;
          dispatch({ type: 'notify', sessionId: terminal.sessionId, terminalId: terminal.id, message: translate('terminal.session.resuming', { agent: plan.agent, name: sessionOf(terminal)?.name || '' }) });
        }
      };
      accept();
      // Only the backend may retry, after recognizing a transient startup
      // failure and checking that the shell owns this PTY with no user input.
      for (const delay of [1000, 2000, 4000]) {
        // A running CLI may report its startup failure after this response.
        if (!['sent', 'waiting', 'already_started'].includes(result?.status)) break;
        await sleep(delay);
        if (!same()) return;
        result = await request({ ...args, retry: true });
        if (!same()) return;
        accept();
      }
      if (result?.status === 'waiting') throw new Error(translate('terminal.restore.draining'));
    } catch (error) {
      if (!same()) return;
      terminal.resumeState = 'failed';
      dispatch({ type: 'error', message: messageOf(error) });
    }
  })().finally(() => {
    if (resumeOperations.get(terminal)?.promise === promise) resumeOperations.delete(terminal);
  });
  operation.promise = promise;
  resumeOperations.set(terminal, operation);
  return promise;
}

// GPU que desenha o WebGL do xterm, lida do proprio contexto do terminal e
// guardada para diagnostico. O runner do Windows sem GPU usa SwiftShader, e ali
// a pagina ficou lenta com WebGL e deixou de responder ao WebDriver tambem ao
// trocar para o DOM; ate existir evidencia num WebView2 real, o renderizador
// nao muda e so a GPU fica registrada.
const SOFTWARE_GL = /swiftshader|llvmpipe|softpipe|software|basic render/i;
const renderer = { gpu: '', software: false };

export function isSoftwareRenderer(name) {
  return SOFTWARE_GL.test(String(name || ''));
}

export function terminalRenderer() {
  const hosted = state.hostedId ? state.terminals.get(state.hostedId) : null;
  return { webgl: Boolean(hosted?.webgl), gpu: renderer.gpu, software: renderer.software };
}

function webglGpu(addon) {
  try {
    const gl = addon?._renderer?._gl;
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) || '') : '';
  } catch (_error) {
    return '';
  }
}

function loadWebgl(terminal) {
  if (terminal.webgl) return;
  // No celular o WebView perde o contexto WebGL ao ir para segundo plano e
  // ao trocar de dono do terminal, e a tela ficava em branco ate o proximo
  // redesenho. Com poucas colunas o renderizador DOM basta e nao pisca.
  if (isPhone()) return;
  try {
    const addon = new WebglAddon();
    addon.onContextLoss(() => {
      addon.dispose();
      if (terminal.webgl === addon) terminal.webgl = null;
      // O xterm volta ao renderizador DOM, que mede a celula de outro jeito.
      // Sem encaixar de novo, colunas e linhas ficavam as do WebGL e a saida
      // quebrava fora do lugar.
      if (terminal.host) {
        fitNow(terminal);
        try { terminal.term.refresh(0, terminal.term.rows - 1); } catch (_error) { /* terminal fechado */ }
      }
    });
    terminal.term.loadAddon(addon);
    terminal.webgl = addon;
    if (!renderer.gpu) {
      renderer.gpu = webglGpu(addon);
      renderer.software = isSoftwareRenderer(renderer.gpu);
    }
  } catch (_error) {
    // Sem WebGL o xterm segue no renderizador DOM.
    terminal.webgl = null;
  }
}

function unloadWebgl(terminal) {
  if (!terminal.webgl) return;
  // Blur while the renderer is still attached so its cursor blink timers
  // stop before disposal. addon-webgl 0.19 does not dispose that manager.
  terminal.term.blur();
  // O addon nao devolve o contexto ao descartar, e o navegador so solta um
  // contexto no coletor de lixo. Cada troca de sessao abre um novo, e o
  // WebView2 derruba o mais antigo ao passar do limite de contextos vivos.
  // Perder o contexto de proposito, depois do descarte, o devolve na hora.
  const gl = terminal.webgl._renderer?._gl;
  try { terminal.webgl.dispose(); } catch (_error) { /* contexto ja perdido */ }
  try { gl?.getExtension('WEBGL_lose_context')?.loseContext(); } catch (_error) { /* sem a extensao */ }
  terminal.webgl = null;
}

function fitNow(terminal) {
  if (terminal.sizeHeld) return;
  const phoneHistory = isPhone() && ['exited', 'error'].includes(terminal.status);
  if (!isTauri() && !state.demo && !terminal.viewport?.owned && !phoneHistory) return;
  const element = terminal.term.element;
  if (!element || !element.isConnected) return;
  const host = element.parentElement;
  if (!host || host === state.parking) return;
  const rect = host.getBoundingClientRect();
  if (rect.width < 40 || rect.height < 24) return;
  if (isTauri() && terminal.viewport?.latest?.owner === 'remote') {
    const size = measureTerminal(terminal);
    if (size && terminal.ptyId != null) invoke('pty_resize', { id: terminal.ptyId, ...size }).catch(() => {});
    return;
  }
  try { terminal.fit.fit(); } catch (_error) { /* painel sem tamanho ainda */ }
  // Garantia contra a ultima linha cortada: se a tela do xterm ficou mais
  // alta que o espaco do painel, por arredondamento do renderizador ou por
  // troca de tela, tira uma linha. Nenhuma linha fica escondida atras da
  // borda.
  try {
    const screen = element.querySelector('.xterm-screen');
    if (!screen) return;
    const style = getComputedStyle(host);
    const bottom = rect.bottom - (parseFloat(style.paddingBottom) || 0);
    const overflow = screen.getBoundingClientRect().bottom - bottom;
    if (overflow > 1 && terminal.term.rows > 2) terminal.term.resize(terminal.term.cols, terminal.term.rows - 1);
  } catch (_error) { /* medida indisponivel */ }
}

export function supportsPhoneTerminal() {
  return state.demo || isTauri() || remote.state().features?.includes('terminal-mobile-v1') === true;
}

function measureTerminal(terminal) {
  if (!terminal.host || terminal.host.getBoundingClientRect().width < 40) return null;
  try {
    const size = terminal.fit.proposeDimensions();
    if (size && Number.isFinite(size.cols) && Number.isFinite(size.rows)) {
      return { cols: Math.max(2, Math.min(500, size.cols)), rows: Math.max(1, Math.min(300, size.rows)) };
    }
  } catch (_) { /* Await a visible renderer. */ }
  return null;
}

function resizeRenderer(terminal, view) {
  terminal.applyingView = true;
  try { terminal.term.resize(view.cols, view.rows); } finally { terminal.applyingView = false; }
}

function viewportFor(terminal) {
  if (terminal.ptyId == null) return null;
  if (terminal.viewport?.id === terminal.ptyId) return terminal.viewport;
  terminal.viewport?.invalidate();
  terminal.viewport = new TerminalViewport({
    id: terminal.ptyId, invoke,
    apply: (view) => { terminal.ptySize = { cols: view.cols, rows: view.rows }; resizeRenderer(terminal, view); },
    changed: () => emitSoon({ type: 'viewport', id: terminal.sessionId }),
  });
  return terminal.viewport;
}

function terminalIdentity(terminal) {
  return `${terminal.identityEpoch}:${terminal.ptyId}:${terminal.pid}`;
}

function invalidateTerminalIdentity(terminal) {
  terminal.viewport?.invalidate();
  terminal.viewport = null;
  terminal.identityEpoch += 1;
  terminal.publishedPresentation = null;
  terminal.presentationRequest = null;
}

function applyTerminalInfo(terminal, info) {
  const pid = info.pid ?? null;
  if (terminal.ptyId !== info.id || terminal.pid !== pid) invalidateTerminalIdentity(terminal);
  terminal.ptyId = info.id;
  terminal.pid = pid;
  terminal.shellFlavor = info.shellFlavor || terminal.shellFlavor || platform().defaultShellFlavor;
  const known = info.view || info;
  terminal.ptySize = known.cols && known.rows ? { cols: known.cols, rows: known.rows } : null;
  if (info.view) viewportFor(terminal)?.receive(info.view);
  else if (info.cols && info.rows && !terminal.viewport?.owned) resizeRenderer(terminal, info);
}

// `id` e a tag do terminal; o id de uma sessao vale o terminal ativo dela.
export function requestTerminalControl(id) {
  return requestControl(resolveTerminal(id));
}

// Aba que entrou a vista sem gesto, quando a que estava a vista fechou. Ela
// nao pede a vista sozinha; o primeiro pedido que chega aqui e de um gesto.
let quietHostId = null;

async function requestControl(terminal) {
  if (terminal && quietHostId === terminal.id) quietHostId = null;
  if (!terminal?.host || terminal.status !== 'running' || document.visibilityState === 'hidden') return;
  if (state.demo) { fitNow(terminal); return; }
  if (!supportsPhoneTerminal()) return;
  const size = measureTerminal(terminal);
  if (!size) return;
  await viewportFor(terminal)?.claim(size);
}

// Escreve no PTY e guarda a promessa no terminal. Quem precisa de ordem, como o
// compositor do celular, espera a escrita anterior antes de mandar a proxima:
// as chamadas de terminal ja rodam numa fila ordenada no Rust, mas a espera
// pelo controle do terminal acontece aqui e pode reordenar duas escritas
// disparadas juntas. Nunca rejeita: devolve `false` quando nada foi escrito.
function writeTerminal(terminal, data, binary = false) {
  const identity = terminalIdentity(terminal);
  const pending = (async () => {
    // Na demonstracao nao ha PTY nem concessao de largura: a escrita segue
    // direto, para as verificacoes fora do app observarem o que seria
    // enviado.
    if (supportsPhoneTerminal() && !state.demo) {
      await requestControl(terminal);
      if (terminalIdentity(terminal) !== identity || !terminal.host || !terminal.viewport?.owned) return false;
    }
    await invoke('pty_write', { id: terminal.ptyId, data, ...(binary ? { binary: true } : {}) });
    return true;
  })().catch((error) => {
    dispatch({ type: 'error', message: messageOf(error) });
    return false;
  });
  terminal.lastWrite = pending;
  return pending;
}

// Trocar de tela muda a razao de pixels e o tamanho da celula; o terminal
// exibido precisa caber de novo.
function watchPixelRatio() {
  if (typeof window === 'undefined') return;
  const query = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
  const onChange = () => {
    query.removeEventListener('change', onChange);
    if (state.hostedId) fitAndResizeTerminal(state.terminals.get(state.hostedId));
    watchPixelRatio();
  };
  query.addEventListener('change', onChange);
}

/* ── atencao e atividade ──────────────────────────────────────────── */

// Sessao a vista: escolhida, com a tela de Terminais montada e a janela na
// frente. Um terminal so esta a vista quando, alem disso, e a aba ativa.
export function isViewed(target) {
  if (!target) return false;
  const terminal = Array.isArray(target.terminals) ? null : target;
  const sessionId = terminal ? terminal.sessionId ?? terminal.id : target.id;
  if (!(state.viewMounted && state.viewVisible && state.windowFocused && state.selectedId === sessionId)) return false;
  // A janela na frente com a pessoa longe da mesa não é leitura: sem
  // interação nos últimos 180 s, nada está à vista, pela ABA-18.
  if (!recentlyInteracted(state.lastInteractionAt, Date.now())) return false;
  // No celular a lista cobre a sessao escolhida, que continua escolhida depois
  // de voltar: so conta a tela do terminal, a unica que hospeda o xterm.
  if (isPhone()) {
    const hosted = state.hostedId ? state.terminals.get(state.hostedId) : null;
    if (!hosted || hosted.sessionId !== sessionId) return false;
    if (terminal && terminal.sessionId != null && hosted !== terminal) return false;
  }
  if (!terminal || terminal.sessionId == null) return true;
  return activeTerminal(state.sessions.get(sessionId)) === terminal;
}

function signalAttention(terminal, kind, message) {
  if (kind === 'bell' || kind === 'notify') {
    // Com o terminal na frente e a janela ativa, o usuario ja esta vendo.
    if (isViewed(terminal)) {
      dispatch({ type: 'notify', sessionId: terminal.sessionId, terminalId: terminal.id, message });
      return;
    }
  }
  terminal.attention = { kind, message, at: Date.now() };
  emitTerminalActivity(terminal);
  emitSessions();
  // O fim de um trabalho comum toca como entregue. Sino e OSC tocam so quando
  // a pessoa ligou, pela ABA-14; desligados, ficam so no card.
  if (kind === 'finished') soundAlert(terminal, 'delivered');
  else if (kind === 'bell' || kind === 'notify') attentionSound(terminal, kind);
}

// Sino e aviso de um terminal com agente esperam uma leitura de turno, para a
// aprovacao, o entregue ou o erro do mesmo terminal tocarem no lugar deles:
// tocado um desses, a regra dos 5 s cala o sino. Sem agente, tocam na hora.
function attentionSound(terminal, kind) {
  if (!(terminal.activity?.agent || terminal.agentTurn)) {
    soundAlert(terminal, kind);
    return;
  }
  if (terminal.attentionSoundTimer) clearTimeout(terminal.attentionSoundTimer);
  terminal.attentionSoundTimer = setTimeout(() => {
    terminal.attentionSoundTimer = null;
    if (state.terminals.get(terminal.id) !== terminal) return;
    soundAlert(terminal, kind);
  }, ALERT_ATTENTION_DEFER_MS);
}

// Terminal em uso que cai so toca se seguir caido depois de 5 s: a queda
// curta, que a reconexao resolve, nao faz barulho. A abertura do app e o
// replay nao contam, e terminal fechado pela pessoa nao passa por aqui.
function armDisconnectSound(terminal) {
  if (!state.hydrated || terminal.replaying) return;
  if (terminal.disconnectSoundTimer) clearTimeout(terminal.disconnectSoundTimer);
  terminal.disconnectSoundTimer = setTimeout(() => {
    terminal.disconnectSoundTimer = null;
    if (state.terminals.get(terminal.id) !== terminal || terminal.status !== 'disconnected') return;
    soundAlert(terminal, 'disconnected');
  }, ALERT_DISCONNECT_GRACE_MS);
}

// Som de aviso, decisao 084. Nasce nos mesmos pontos que mudam o que card,
// chip e sino mostram; vista, rajada e repeticao sao decididas em
// `alert-decision.js`. Replay do historico e a abertura, ate a hidratacao,
// contam como restauracao.
function soundAlert(terminal, kind) {
  notifyTerminalEvent({
    kind,
    terminalId: terminal.id,
    viewed: isViewed(terminal),
    restoring: Boolean(terminal.replaying) || !state.hydrated,
  });
}

// Aceita o terminal, a tag dele ou a sessao, que vale o terminal ativo.
export function clearAttention(target) {
  const terminal = typeof target === 'string' ? resolveTerminal(target) : Array.isArray(target?.terminals) ? activeTerminal(target) : target;
  if (!terminal || !terminal.attention) return;
  terminal.attention = null;
  emitTerminalActivity(terminal);
  emitSessions();
}

// O terminal esta a vista: o sinal de atencao sai e o turno entregue conta
// como visto, para a ordem de urgencia.
function markSeen(terminal) {
  if (!terminal) return;
  // O som comprido de um arquivo proprio para quando a pessoa chega ao
  // terminal que chamou, ABA-15.
  stopAlertSoundFor(terminal.id);
  const turn = terminal.agentTurn;
  if (turn?.state === 'done') {
    const mark = turnMark(turn);
    if (terminal.turnSeen !== mark) {
      terminal.turnSeen = mark;
      if (sessionOf(terminal)?.terminals.length > 1) emitTerminalActivity(terminal);
    }
  }
  if (terminal.attention) clearAttention(terminal);
}

// O que a ultima amostra de metricas trouxe sobre esta sessao, no formato
// que `deriveActivity` espera. O relogio local de bytes so refina a idade da
// saida de uma sessao anexada, com canal vivo, e fora de replay: o replay do
// historico nao e saida nova, e uma sessao estacionada nao recebe bytes.
function activitySample(session) {
  const sampleAt = session.metricsAt || null;
  let outputAgeMs = session.outputAgeMs;
  if (sampleAt && session.spawnToken && !session.replaying && session.lastOutputAt) {
    const localAge = Math.max(0, sampleAt - session.lastOutputAt);
    outputAgeMs = typeof outputAgeMs === 'number' ? Math.min(outputAgeMs, localAge) : localAge;
  }
  return {
    agentTurn: session.agentTurn,
    foreground: session.activity?.foreground || null,
    outputAgeMs,
    cpuPercent: session.activity?.cpu ?? null,
    sampleAt,
    evidenceSince: session.evidenceSince || 0,
  };
}

// Estado de atividade da sessao, sempre pela mesma funcao pura. Card, cabecalho
// do computador e cabecalho do celular leem daqui, entao os tres concordam.
export function activityOf(session) {
  if (session.status !== 'running' && !measurable(session)) {
    return { code: 'idle', tone: 'ok', animated: false, waitingFor: null, sinceMs: null };
  }
  return deriveActivity(activitySample(session));
}

// A animacao acompanha o estado derivado, nunca a simples existencia de um
// processo em primeiro plano.
export function isWorking(session) {
  return activityOf(session).animated;
}

// Estado em linguagem simples, derivado so do que foi observado.
export function describe(session) {
  if (session.status === 'starting') return { code: 'starting', label: translate('terminal.session.openingShell'), tone: 'busy', animated: true };
  if (session.status === 'error') return { code: 'error', label: translate('terminal.session.openFailed'), tone: 'bad', animated: false };
  // Sessao estacionada so e desconectada de verdade quando o computador nao
  // declara mais o PTY vivo. Com a ponte de pe e o processo vivo, o estado e o
  // que `pty_metrics` informa, sem abrir o terminal e sem repetir o replay.
  if (session.status === 'disconnected' && !measurable(session)) return { code: 'disconnected', label: translate('terminal.session.disconnected'), tone: 'muted', animated: false };
  if (session.status === 'exited') {
    if (session.exitCode === 0) return { code: 'exited', label: translate('terminal.session.processFinished'), tone: 'muted', animated: false };
    return {
      code: 'failed',
      label: session.signal
        ? translate('terminal.session.endedSignal', { signal: session.signal })
        : translate('terminal.session.endedCode', { code: session.exitCode }),
      tone: 'bad',
      animated: false,
    };
  }
  // Sem uma amostra sequer a sessao ainda esta sendo medida.
  if (session.activity === null) return { code: 'running', label: translate('terminal.session.shellOpen'), tone: 'ok', animated: false };
  const activity = activityOf(session);
  return {
    code: activity.code,
    label: translate(`terminal.session.activity.${activity.code}`),
    tone: activity.tone,
    animated: activity.animated,
    waitingFor: activity.waitingFor,
  };
}

// Nome do que esta rodando: o agente, quando reconhecido pela linha de
// comando, senao o programa em primeiro plano.
export function runningLabel(session) {
  const activity = session.activity;
  if (!activity || !(session.status === 'running' || measurable(session))) return null;
  if (activity.foreground) {
    if (activity.foreground.agent) return { text: activity.foreground.agent, agent: true };
    return { text: activity.foreground.command || activity.foreground.name, agent: false };
  }
  if (activity.agent) return { text: activity.agent, agent: true, background: true };
  return null;
}

// Tons da sessao para o claro e o escuro, ou null quando nao tem cor.
export function sessionAccent(session) {
  const entry = session.color ? SESSION_COLORS.find((color) => color.id === session.color) : null;
  return entry ? { light: entry.light, dark: entry.dark } : null;
}

function sameForeground(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.pid === b.pid && a.agent === b.agent && a.stopped === b.stopped && a.command === b.command
    && a.profile === b.profile && a.cwd === b.cwd;
}

// Uma leitura para todos os terminais: o laco e so sobre a lista que chegou.
function applyMetrics(list) {
  const now = Date.now();
  const byTag = new Map(list.map((item) => [item.tag, item]));
  state.terminals.forEach((terminal) => {
    if (!measurable(terminal)) return;
    const metrics = byTag.get(terminal.id) || list.find((item) => item.id === terminal.ptyId);
    if (!metrics) return;
    const before = terminal.activity;
    // A pasta do processo em primeiro plano tambem entra na forma portatil: no
    // Windows ela chega com barra invertida, e e por ela que o card acha a
    // conversa do agente.
    const raw = metrics.foreground || null;
    const foreground = raw && raw.cwd ? { ...raw, cwd: portablePath(raw.cwd) } : raw;
    const agent = metrics.agent || null;
    // O perfil vem do processo do agente: o do primeiro plano quando e ele o
    // agente, senao o do agente encontrado na arvore.
    const fromForeground = Boolean(foreground?.agent);
    const profile = (fromForeground ? foreground.profile : metrics.agentProfile) || null;
    const profileName = (fromForeground ? foreground.profileName : metrics.agentProfileName) || null;
    const configDir = (fromForeground ? foreground.configDir : metrics.agentConfigDir) || null;
    const next = {
      available: Boolean(metrics.available),
      cpu: metrics.cpuPercent ?? null,
      // Núcleos do computador que mediu, para a tela mostrar o CPU de 0 a
      // 100%, COR-5. O valor por núcleo acima segue decidindo o estado.
      cores: Number.isInteger(metrics.cpuCores) && metrics.cpuCores > 0 ? metrics.cpuCores : null,
      memory: metrics.memoryBytes ?? null,
      processes: metrics.processes || 0,
      foreground,
      agent,
      profile,
      profileName,
      configDir,
      shellCwd: metrics.shellCwd ? portablePath(metrics.shellCwd) : null,
      usage: usageFor(agent, profile),
      // Id da conversa do agente, lido pelo Rust do arquivo que o proprio
      // agente grava: e por ele que o card acha o uso desta conversa, e nao
      // o de outra na mesma pasta. Nulo sem agente ou num Rust antigo.
      agentSessionId: metrics.agentSessionId || null,
    };
    const turnBefore = terminal.agentTurn;
    terminal.activity = next;
    terminal.metricsAt = now;
    terminal.agentTurn = metrics.agentTurn || null;
    terminal.outputAgeMs = typeof metrics.outputAgeMs === 'number' ? metrics.outputAgeMs : null;
    // Resposta entregue com o terminal a vista ja nasce vista.
    if (terminal.agentTurn?.state === 'done' && isViewed(terminal)) terminal.turnSeen = turnMark(terminal.agentTurn);
    const hadJob = Boolean(before?.foreground);
    const hasJob = Boolean(foreground);
    if (!hadJob && hasJob) {
      terminal.jobStartedAt = now;
      terminal.jobLabel = foreground.agent || foreground.command || foreground.name;
    } else if (hadJob && !hasJob) {
      const lasted = terminal.jobStartedAt ? now - terminal.jobStartedAt : 0;
      const label = terminal.jobLabel;
      terminal.jobStartedAt = null;
      terminal.jobLabel = null;
      if (lasted >= FINISHED_MIN_MS && !isViewed(terminal)) {
        signalAttention(terminal, 'finished', label
          ? translate('terminal.session.finishedNamed', { name: label })
          : translate('terminal.session.finishedProcess'));
      }
    } else if (hasJob && before?.foreground && before.foreground.pid !== foreground.pid) {
      terminal.jobStartedAt = now;
      terminal.jobLabel = foreground.agent || foreground.command || foreground.name;
    }
    // Um card so redesenha quando algo que ele mostra mudou. CPU e memoria
    // entram como aparecem na tela, ja arredondadas: o numero cru muda em quase
    // toda amostra e o texto quase nunca. O estado derivado entra inteiro,
    // porque o piso de CPU e a idade da saida mudam rotulo e animacao sem mudar
    // o texto do numero. O tempo decorrido do job tem relogio proprio.
    const status = describe(terminal);
    const shown = `${shownMetrics(next)}|${status.code}|${status.tone}|${status.animated}|${status.waitingFor || ''}`;
    const shownBefore = terminal.shownMetrics;
    terminal.shownMetrics = shown;
    const changed = !before
      || shown !== shownBefore
      || before.agent !== next.agent
      || before.profile !== next.profile
      || before.usage !== next.usage
      || before.shellCwd !== next.shellCwd
      || before.agentSessionId !== next.agentSessionId
      || !sameForeground(before.foreground, next.foreground)
      || turnBefore?.state !== terminal.agentTurn?.state
      || turnBefore?.waitingFor !== terminal.agentTurn?.waitingFor;
    if (changed) emitTerminalActivity(terminal);
    // Mudanca de turno vira som, com o card ja avisado acima. Sem turno
    // anterior, como na primeira leitura do terminal ou depois de a ponte
    // voltar, nao ha mudanca, so o estado que ja existia.
    const turnWas = turnBefore?.state || null;
    const turnNow = terminal.agentTurn?.state || null;
    if (turnWas && turnNow !== turnWas) {
      if (turnNow === 'waiting') soundAlert(terminal, 'approval');
      else if (turnWas === 'busy' && turnNow === 'done') soundAlert(terminal, 'delivered');
      // Saiu da espera ou da entrega e voltou a trabalhar, ABA-14.
      else if (turnNow === 'busy' && (turnWas === 'waiting' || turnWas === 'done')) soundAlert(terminal, 'working');
    }
    // O explorador acompanha o diretorio do shell do terminal ativo quando a
    // sessao pediu.
    const session = sessionOf(terminal);
    if (session && activeTerminal(session) === terminal && session.explorer.followCwd && next.shellCwd && next.shellCwd !== session.explorer.root) {
      setExplorerRoot(session.id, next.shellCwd, { keepFollow: true });
    }
  });
  scheduleElapsedClock();
}

// Relogio do tempo decorrido dos jobs, um so para todos os terminais. O card
// mostra segundos no primeiro minuto e minutos depois; cada card redesenha so
// quando o texto dele vira, sem depender do ritmo das amostras.
function scheduleElapsedClock() {
  if (state.elapsedTimer) {
    clearTimeout(state.elapsedTimer);
    state.elapsedTimer = null;
  }
  const now = Date.now();
  let wait = Infinity;
  state.terminals.forEach((terminal) => {
    if (terminal.jobStartedAt && terminal.status === 'running') wait = Math.min(wait, nextElapsedChangeMs(now - terminal.jobStartedAt));
  });
  if (!Number.isFinite(wait)) return;
  state.elapsedTimer = setTimeout(() => {
    state.elapsedTimer = null;
    const at = Date.now();
    state.terminals.forEach((terminal) => {
      if (!terminal.jobStartedAt || terminal.status !== 'running') return;
      const text = fmtElapsed(at - terminal.jobStartedAt);
      if (text === terminal.shownElapsed) return;
      terminal.shownElapsed = text;
      emitTerminalActivity(terminal);
    });
    scheduleElapsedClock();
  }, wait + 20);
}

/* ── uso do plano dos agentes ─────────────────────────────────────── */

// Quanto do plano o agente ja gastou, na conta do perfil que a sessao usa:
// duas sessoes do mesmo agente no mesmo perfil mostram o mesmo numero, e
// perfis diferentes mostram numeros diferentes. Sem perfil no processo, vale
// o perfil padrao do agente.
const DEFAULT_PROFILE = { 'Claude Code': 'claude', Codex: 'codex' };

function usageKey(agent, profile) {
  return `${agent}|${profile || DEFAULT_PROFILE[agent] || ''}`;
}

export function usageFor(agent, profile) {
  if (!agent) return null;
  return state.aiUsage.get(usageKey(agent, profile)) || null;
}

export function accountFor(profile) {
  if (!profile) return null;
  return state.agentAccounts.get(profile) || null;
}

// Selo de perfil do card, com o apelido da conta quando houver.
export function sessionProfileLabel(activity) {
  return profileBadge(activity, accountFor(activityProfile(activity)));
}

// Uso do plano da conta do agente da sessao, ja normalizado para o card.
//
// A leitura preferida e a das contas, porque e uma so para Claude Code e
// Codex: sem ela o card do Claude Code ficava sem numero enquanto o do Codex
// mostrava o dele, e a diferenca era so a fonte. O arquivo que o proprio
// agente publica entra como reserva e continua sendo o unico que traz modelo,
// contexto e custo.
//
// Cada janela sai com o rotulo dela; duas janelas de periodos diferentes
// nunca aparecem como a mesma medida.
export function sessionPlan(activity) {
  const account = accountFor(activity?.profile);
  const snapshot = account?.usage;
  const windows = Array.isArray(snapshot?.windows) ? snapshot.windows : [];
  const headline = snapshot?.headlineId ? windows.find((window) => window.id === snapshot.headlineId) : null;
  if (headline && Number.isFinite(headline.usedFraction)) {
    return {
      plan: account.plan || null,
      stale: snapshot.status?.kind === 'stale',
      source: snapshot.source || null,
      updatedAtMs: snapshot.fetchedAtMs || 0,
      windows: windows
        .filter((window) => Number.isFinite(window.usedFraction))
        .map((window) => ({ id: window.id, label: windowLabel(window), percent: window.usedFraction * 100, resetsAtMs: window.resetsAtMs || null })),
    };
  }
  const usage = activity?.usage;
  if (!usage?.windows?.length) return null;
  return {
    plan: usage.plan || null,
    stale: Boolean(usage.stale),
    source: usage.source || null,
    updatedAtMs: usage.updatedAtMs || 0,
    windows: usage.windows.map((window) => ({ id: window.id, label: window.label, percent: window.usedPercent, resetsAtMs: window.resetsAtMs || null })),
  };
}

// Uso da conversa do agente que roda nesta sessao. O hook publica uma entrada
// por conversa em `sessions[]`, com o mesmo `sessionId` que o Rust le do
// arquivo do proprio agente e manda em `pty_metrics`. Com o id, a entrada e a
// desta conversa e de mais nenhuma; um id conhecido que ainda nao esta na
// lista e sem casamento, porque outra entrada na mesma pasta e outra
// conversa. Sem id, como no Codex, no `claude -p` ou num Rust antigo, vale a
// pasta, e so quando uma unica entrada roda nela. Traz o modelo e, quando o
// hook publica, quanto da janela de contexto ja foi usado e o custo estimado
// da conversa. O modelo do perfil nao e emprestado: ele e de outra conversa.
export function sessionUsage(activity) {
  const usage = activity?.usage;
  if (!usage) return null;
  const sessions = Array.isArray(usage.sessions) ? usage.sessions : [];
  const match = matchingSession(activity, sessions);
  const number = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
  return {
    model: match?.model || null,
    contextUsedPercent: number(match?.contextUsedPercent),
    costUsd: number(match?.costUsd),
    matched: Boolean(match),
  };
}

function matchingSession(activity, sessions) {
  const id = typeof activity.agentSessionId === 'string' ? activity.agentSessionId.trim().toLowerCase() : '';
  if (id) {
    // O hook grava o id como o agente o entrega; a comparacao ignora caixa
    // para um UUID em maiusculas de um lado nao perder a conversa do outro.
    return sessions.find((session) => typeof session.sessionId === 'string' && session.sessionId.toLowerCase() === id) || null;
  }
  const cwd = activity.foreground?.cwd || activity.shellCwd || null;
  if (!cwd) return null;
  // Os dois lados passam pela forma portatil: o hook publica o caminho como o
  // sistema o escreve, e no Windows isso e barra invertida.
  const target = portablePath(cwd);
  const inFolder = sessions.filter((session) => session.cwd && portablePath(session.cwd) === target);
  return inFolder.length === 1 ? inFolder[0] : null;
}

export function sessionModel(activity) {
  return sessionUsage(activity)?.model || null;
}

function usageSignature(usage) {
  if (!usage) return '';
  const sessions = Array.isArray(usage.sessions) ? usage.sessions.map((session) => `${session.sessionId ?? ''}@${session.cwd}:${session.model}:${session.contextUsedPercent ?? ''}:${session.costUsd ?? ''}`).join(',') : '';
  return `${usage.windows.map((window) => `${window.id}:${window.usedPercent}`).join('|')}#${usage.model || ''}#${sessions}`;
}

// Guarda o objeto anterior quando os numeros nao mudaram: assim os cards nao
// redesenham a cada leitura.
function mergeUsage(list) {
  const next = new Map();
  list.forEach((item) => {
    if (!item || !item.agent || item.stale || !item.windows?.length) return;
    const key = usageKey(item.agent, item.profile);
    const before = state.aiUsage.get(key);
    next.set(key, before && usageSignature(before) === usageSignature(item) ? before : item);
  });
  return next;
}

// Devolve false quando nem tentou ler, para o intervalo nao ser consumido:
// assim o numero aparece poucos segundos depois de um agente comecar.
async function sampleUsage() {
  if (!hasBridge() || state.demo) return false;
  const wanted = [...state.terminals.values()].some((terminal) => terminal.status === 'running' && terminal.activity?.agent);
  if (!wanted) return false;
  const previousAccounts = state.agentAccounts;
  try {
    const list = await invoke('ai_usage');
    if (!Array.isArray(list)) return;
    state.aiUsage = mergeUsage(list);
  } catch (_error) {
    // Sem o comando ou sem dado publicado, os cards ficam so com CPU e memoria.
    state.aiUsage = new Map();
  }
  if (Date.now() - state.accountsAt > ACCOUNTS_MS) {
    state.accountsAt = Date.now();
    try {
      const accounts = await invoke('agent_profiles');
      if (Array.isArray(accounts)) state.agentAccounts = new Map(accounts.map((account) => [account.id, account]));
    } catch (_error) {
      // A leitura das contas e opcional: o card cai no arquivo do proprio agente.
    }
  }
  state.terminals.forEach((terminal) => {
    const activity = terminal.activity;
    if (!activity) return;
    const usage = usageFor(activity.agent, activity.profile);
    const previousLabel = profileBadge(activity, previousAccounts.get(activityProfile(activity)));
    if (usage === activity.usage && previousLabel === sessionProfileLabel(activity)) return;
    terminal.activity = { ...activity, usage };
    emitTerminalActivity(terminal);
  });
  return true;
}

// Terminal cujo PTY o computador declarou vivo nesta conexao. O vinculo do
// fluxo de saida e assunto de cada cliente; o estado e do computador, e vale
// para terminal anexado e para terminal estacionado.
function measurable(terminal) {
  if (terminal.ptyId == null) return false;
  if (terminal.status === 'running') return true;
  return terminal.status === 'disconnected' && terminal.ptyAliveEpoch === state.connectionEpoch;
}

async function sampleMetrics() {
  if (state.metricsBusy || !hasBridge() || state.demo) return;
  if (![...state.terminals.values()].some(measurable)) return;
  state.metricsBusy = true;
  // Uma resposta que volta depois de uma queda da ponte e da conexao velha: o
  // carimbo de agora a faria passar por nova e sobrescrever o estado atual.
  const epoch = state.connectionEpoch;
  try {
    const list = await invoke('pty_metrics');
    if (epoch !== state.connectionEpoch) return;
    if (Array.isArray(list)) applyMetrics(list);
  } catch (_error) {
    // Kernel recusou a leitura: os cards mostram o dado como indisponivel.
    state.terminals.forEach((terminal) => {
      if (measurable(terminal) && terminal.activity) {
        terminal.activity = { ...terminal.activity, available: false, cpu: null, memory: null };
        emitTerminalActivity(terminal);
      }
    });
  } finally {
    state.metricsBusy = false;
  }
}

async function metricsTick() {
  state.metricsTimer = null;
  const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
  if (![...state.terminals.values()].some(measurable)) return;
  const idle = isIdle(state.lastActivityAt, Date.now());
  // No aplicativo a amostra continua, devagar, com a pagina oculta: e ela
  // que traz a vez do agente e o fim do processo, que viram aviso enquanto
  // o sistema mantem o app vivo em segundo plano.
  if (!hidden || isMobileShell()) await sampleMetrics();
  if (!hidden && usageDue({ usageAt: state.usageAt, now: Date.now(), idle })) {
    if (await sampleUsage()) state.usageAt = Date.now();
  }
  if (state.metricsTimer) return;
  // A atividade pode ter chegado durante a amostra: o ritmo e decidido agora.
  const visible = state.viewMounted && state.viewVisible && !hidden;
  const idleNow = isIdle(state.lastActivityAt, Date.now());
  state.metricsIdle = visible && idleNow;
  state.metricsTimer = setTimeout(metricsTick, metricsDelay({ visible, idle: idleNow }));
}

function ensureMetrics() {
  if (state.metricsTimer) return;
  state.metricsTimer = setTimeout(metricsTick, 250);
}

// Sinal de atividade: tecla, clique, rolagem, saida de terminal, foco da
// janela ou mudanca de turno de um agente. Fora do modo ocioso so anota a hora;
// dentro dele, antecipa a proxima amostra para ja, e o ritmo volta ao normal.
// Gesto da pessoa. Quem volta depois de mais de 180 s longe passa a ver de
// novo o terminal da tela, que perde a marca sem tocar som.
function noteInteraction() {
  const away = !recentlyInteracted(state.lastInteractionAt, Date.now());
  state.lastInteractionAt = Date.now();
  noteActivity();
  if (away) onViewedChange();
}

function noteActivity() {
  state.lastActivityAt = Date.now();
  if (!state.metricsIdle) return;
  state.metricsIdle = false;
  if (!state.metricsTimer) return;
  clearTimeout(state.metricsTimer);
  state.metricsTimer = setTimeout(metricsTick, 250);
}

function ensureWatchers() {
  if (!state.themeWatcher) {
    state.themeWatcher = watchTerminalTheme(() => {
      state.sessions.forEach(applySessionTheme);
      dispatch({ type: 'theme' });
    });
  }
  if (!state.layoutWatcher) {
    let fontSize = getLayout().fontSize;
    state.layoutWatcher = subscribeLayout((layout) => {
      if (layout.fontSize === fontSize) return;
      if (isPhone()) return;
      fontSize = layout.fontSize;
      state.terminals.forEach((terminal) => {
        terminal.term.options.fontSize = fontSize;
        fitAndResizeTerminal(terminal);
      });
    });
  }
  if (typeof window !== 'undefined' && !state.focusWatcher) {
    state.focusWatcher = true;
    watchPixelRatio();
    window.addEventListener('focus', () => { state.windowFocused = true; state.lastInteractionAt = Date.now(); noteActivity(); onViewedChange(); });
    window.addEventListener('blur', () => { state.windowFocused = false; });
    // Qualquer gesto na janela tira o app do modo ocioso: cards, menus,
    // explorador e editor contam, nao so o terminal.
    for (const type of ['keydown', 'pointerdown', 'wheel']) window.addEventListener(type, noteInteraction, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') noteActivity();
      state.viewVisible = state.viewMounted && document.visibilityState === 'visible';
      if (!state.viewVisible) state.terminals.forEach(terminal => terminal.viewport?.release());
      try { browserHooks.visibility?.(state.viewVisible); } catch (_error) { /* sem browser */ }
      onViewedChange();
    });
    onShellLock(() => state.terminals.forEach(terminal => terminal.viewport?.release()));
  }
  if (!state.exitListener && hasBridge()) {
    state.exitListener = true;
    // A Barra de IA publica cada mudanca de turno dos agentes, lida pelo Rust
    // a cada segundo. Ela acorda o ritmo, entao o fim de um turno sem saida
    // nova no terminal tambem chega na amostra seguinte.
    listen('notch://sessions', () => noteActivity()).catch(() => {});
    listen('pty://view', (view) => {
      const terminal = [...state.terminals.values()].find(entry => entry.ptyId === view?.id);
      if (terminal) viewportFor(terminal)?.receive(view);
    }).catch(() => {});
    // Rede de seguranca: o fim normalmente chega pelo canal, depois do ultimo
    // lote; o evento global cobre um canal perdido.
    // A morte pedida por outro cliente, com `requested`, tambem alcanca a aba
    // estacionada, que nao tem canal: no celular so a aba a vista fica
    // anexada.
    listen('pty://exit', (payload) => {
      if (!payload) return;
      const waiting = (terminal) => terminal.status === 'running'
        || (payload.requested === true && (terminal.status === 'disconnected' || terminal.status === 'starting'));
      state.terminals.forEach((terminal) => {
        if (terminal.ptyId === payload.id && waiting(terminal)) {
          setTimeout(() => {
            if (isLive(terminal) && terminal.ptyId === payload.id && waiting(terminal)) markExited(terminal, payload);
          }, 300);
        }
      });
    }).catch(() => {});
  }
  if (!state.changeListener && isTauri()) {
    state.changeListener = true;
    listen('fs://change', (payload) => {
      if (!payload || !payload.path) return;
      state.changeListeners.forEach((listener) => {
        try { listener(payload); } catch (error) { console.error('[terminais/fs]', error); }
      });
    }).catch(() => {});
  }
}

// A sessao selecionada foi consultada: o sinal de atencao da aba ativa dela
// sai e o turno entregue conta como visto.
function onViewedChange() {
  const session = state.selectedId ? state.sessions.get(state.selectedId) : null;
  if (session && isViewed(session)) markSeen(activeTerminal(session));
}

/* ── ciclo de vida da view ────────────────────────────────────────── */

export function viewMounted(mounted) {
  state.viewMounted = mounted;
  state.viewVisible = mounted && (typeof document === 'undefined' || document.visibilityState === 'visible');
  try { browserHooks.visibility?.(state.viewVisible); } catch (_error) { /* sem browser */ }
  if (mounted) {
    ensureMetrics();
    onViewedChange();
  }
}

/* ── API publica ──────────────────────────────────────────────────── */

export function getState() {
  const sessions = state.order.map((id) => state.sessions.get(id)).filter(Boolean);
  return {
    sessions,
    selectedId: state.selectedId,
    selected: state.selectedId ? state.sessions.get(state.selectedId) || null : null,
    hydrated: state.hydrated,
    demo: state.demo,
  };
}

export function getSession(id) {
  return state.sessions.get(id) || null;
}

// Ordem de exibicao: fixadas primeiro, cada grupo na ordem manual.
export function orderedSessions() {
  const sessions = state.order.map((id) => state.sessions.get(id)).filter(Boolean);
  return [...sessions.filter((session) => session.pinned), ...sessions.filter((session) => !session.pinned)];
}

// Both screens adopt live PTYs. Browser storage contains presentation metadata,
// never ownership or permission to terminate a process.
// O que a lista de sessoes mostra e o que a varredura pode mudar sem avisar:
// ordem, escolhida, nome e aparencia, estado, PTY, Broto e atencao. Os campos
// de terminal sao os da aba ativa; as abas entram pela lista de tags.
function sessionsShape() {
  return JSON.stringify([state.selectedId, state.order.map((id) => {
    const session = state.sessions.get(id);
    if (!session) return id;
    const terminal = activeTerminal(session);
    return [
      session.id, session.cwd, session.name, session.customName, session.subtitle, session.color, session.icon,
      session.pinned, session.collapsed, terminal.status, terminal.exitCode, terminal.signal, terminal.error,
      terminal.ptyId, terminal.pid, terminal.shellFlavor, terminal.deviceId, terminal.brotoName,
      session.remoteOrder ?? null, terminal.presentationRevision, measurable(terminal),
      terminal.attention?.kind || null, terminal.attention?.message || null,
      session.terminals.length > 1 ? session.terminals.map((entry) => entry.id).join(',') : null,
    ];
  })]);
}

// Dono declarado de um PTY: a `session` do `pty_spawn`, a da apresentacao ou,
// sem nenhuma, a propria tag, que e o id da sessao da primeira aba. Terminal
// de outro aparelho nunca tem dono local: a sessao de um Broto continua com
// um terminal so.
function declaredOwner(info) {
  if (info.deviceId) return null;
  if (validTag(info.session)) return info.session;
  if (validTag(info.presentation?.session)) return info.presentation.session;
  return info.tag || null;
}

// O PTY pertence a uma aba fechada de proposito e ainda nao sumiu da lista do
// Rust: o evento atrasado nao ressuscita a aba.
function buried(info) {
  const tomb = info.tag ? state.tombstones.get(info.tag) : null;
  return Boolean(tomb) && (tomb.ptyId == null || tomb.ptyId === info.id);
}

// Terminal novo para um PTY que esta pagina ainda nao conhece. Com dono local
// conhecido, vira aba dele; sem dono, ou com dono que nao esta aqui, vira
// sessao propria, com o id do dono quando ele esta livre.
function adoptTerminal(info) {
  const ownerId = declaredOwner(info);
  const owner = ownerId ? state.sessions.get(ownerId) : null;
  if (owner && !owner.deviceId && info.tag) {
    // A aba que outro cliente fechou e depois reabriu ou reiniciou volta para
    // a posicao dela, e sai da pilha daqui.
    const closed = owner.closedTerminals.findIndex((entry) => entry.id === info.tag);
    const entry = closed >= 0 ? owner.closedTerminals.splice(closed, 1)[0] : null;
    const terminal = createTerminalRecord(owner, entry || { id: info.tag });
    owner.terminals.splice(entry ? Math.min(entry.index, owner.terminals.length) : owner.terminals.length, 0, terminal);
    emitTerminals(owner);
    emitActivity(owner);
    return terminal;
  }
  // A sessão de um Broto leva o nome da máquina, que é o que a pessoa
  // reconhece; a pasta inicial de lá costuma ser só o nome do usuário.
  const sessionId = ownerId && !state.sessions.has(ownerId) ? ownerId : info.tag && !state.sessions.has(info.tag) ? info.tag : undefined;
  const session = createSession({ id: sessionId, cwd: info.cwd, name: info.tag?.endsWith(':ia') ? translate('desktop.brotos.aiName', { name: info.brotoName || info.deviceId }) : (info.deviceId && info.brotoName) || baseName(info.cwd), collapsed: getLayout().cardsCompact, terminals: info.tag ? [{ id: info.tag }] : undefined });
  state.order.push(session.id);
  return session.terminals[0];
}

// No celular a ordem das abas vem da apresentacao publicada pelo computador.
function sortRemoteTabs(session) {
  if (session.terminals.length < 2) return;
  const before = session.terminals.map((terminal) => terminal.id).join(',');
  session.terminals.sort((a, b) => (a.remoteTabOrder ?? Infinity) - (b.remoteTabOrder ?? Infinity));
  if (session.terminals.map((terminal) => terminal.id).join(',') !== before) emitTerminals(session);
}

async function syncSharedSessions() {
  if (state.sessionsSyncing || state.demo) return;
  state.sessionsSyncing = true;
  const connectionEpoch = state.connectionEpoch;
  const observed = new Map([...state.terminals.values()].map((terminal) => [terminal.id, { terminal, ptyId: terminal.ptyId, token: terminal.spawnToken }]));
  const adopted = [];
  try {
    const alive = await invoke('pty_list') || [];
    if (connectionEpoch !== state.connectionEpoch) return;
    // A lapide sai quando o PTY dela some da lista do Rust.
    state.tombstones.forEach((tomb, tag) => {
      if (tomb.spawning) return;
      const listed = tomb.ptyId != null ? alive.some((info) => info.id === tomb.ptyId) : alive.some((info) => info.tag === tag && !state.terminals.has(tag));
      if (!listed) state.tombstones.delete(tag);
    });
    for (const info of alive) {
      let terminal = [...state.terminals.values()].find((entry) => entry.ptyId === info.id) || null;
      if (!terminal && buried(info)) continue;
      if (!terminal && info.tag) terminal = state.terminals.get(info.tag) || null;
      // Sem tag, a pasta so identifica a dona quando aponta um terminal so.
      if (!terminal && !info.tag) {
        const candidates = [...state.terminals.values()].map((entry) => ({ entry, ptyId: entry.ptyId, spawning: entry.spawning, cwd: sessionOf(entry)?.cwd }));
        terminal = untaggedOwner(candidates, info)?.entry || null;
      }
      // A spawn result can arrive after pty_list observed its tag.
      if (terminal?.spawning) continue;
      if (!terminal) {
        terminal = adoptTerminal(info);
        terminal.ptyId = info.id;
        // A primeira sessão descoberta é a escolhida, para ser a única
        // anexada na abertura do celular.
        if (!state.selectedId) state.selectedId = terminal.sessionId;
      }
      const session = sessionOf(terminal);
      if (terminal.ptyId !== info.id || terminal.pid !== (info.pid ?? null)) {
        terminal.term.reset();
        terminal.outputOffset = 0; terminal.receivedOffset = 0;
        terminal.spawnToken = null;
      }
      // Adota a apresentacao publicada quando ela e mais nova que a conhecida
      // aqui. Vale para o computador e para o celular: quem gravou por ultimo
      // tem a revisao maior, e o outro lado se alinha sem apagar nada. Nome e
      // aparencia sao da sessao; posicao e titulo, da aba.
      const shared = info.presentation;
      if (shared && Number(shared.revision || 0) > (terminal.presentationRevision || 0)) {
        terminal.presentationRevision = Number(shared.revision || 0);
        if (typeof shared.name === 'string' && shared.name) session.name = shared.name;
        session.subtitle = typeof shared.subtitle === 'string' ? shared.subtitle : '';
        session.color = validColor(shared.color);
        applySessionTheme(session);
        session.icon = validIcon(shared.icon);
        session.pinned = Boolean(shared.pinned);
        session.remoteOrder = shared.order;
        terminal.remoteTabOrder = Number.isInteger(shared.tabOrder) ? shared.tabOrder : 0;
        const title = cleanTitle(shared.title);
        if (title || terminal.customTitle) {
          terminal.title = title;
          terminal.customTitle = Boolean(title);
          emitSoon({ type: 'terminal', id: terminal.id, sessionId: session.id });
        }
        adopted.push(terminal);
      }
      terminal.deviceId = info.deviceId || null;
      applyPtyMode(terminal);
      if (info.brotoName && info.brotoName !== terminal.brotoName) {
        const oldName = info.tag?.endsWith(':ia') ? translate('desktop.brotos.aiName', { name: terminal.brotoName || terminal.deviceId }) : terminal.brotoName;
        if (!session.name || session.name === oldName) session.name = info.tag?.endsWith(':ia') ? translate('desktop.brotos.aiName', { name: info.brotoName }) : info.brotoName;
      }
      terminal.brotoName = info.brotoName || null;
      applyTerminalInfo(terminal, info);
      terminal.ptyAliveEpoch = connectionEpoch;
      if (!terminal.spawnToken || terminal.status !== 'running') {
        // Não reattachar terminal em erro nem repetir o replay de um terminal
        // estacionado fora da tela; ele reattacha quando for exibido.
        const visible = terminal.host != null || (state.selectedId === session.id && activeTerminal(session) === terminal);
        if (shouldReattachOnPoll({ status: terminal.status, visible, phone: isPhone() })) await reattachSession(terminal, info.id);
        // Descoberta fora da tela no celular: fica estacionado, com o estado
        // vindo das métricas, e anexa quando for exibido.
        else if (terminal.status === 'starting') setStatus(terminal, 'disconnected');
      }
    }
    if (!isTauri()) {
      state.order.sort((a, b) => (state.sessions.get(a)?.remoteOrder ?? Infinity) - (state.sessions.get(b)?.remoteOrder ?? Infinity));
      state.sessions.forEach(sortRemoteTabs);
    }
    // Quem adotou a apresentacao guarda a assinatura ja com a ordem final,
    // depois da ordenacao, para o proximo `persist` nao republicar o que
    // acabou de receber. E o armazenamento local precisa acompanhar, senao a
    // proxima abertura volta ao nome antigo.
    if (adopted.length) {
      adopted.forEach((terminal) => {
        const session = sessionOf(terminal);
        if (!session) return;
        const order = state.order.indexOf(session.id);
        const presentation = {
          name: session.name, subtitle: session.subtitle, color: session.color, icon: session.icon, pinned: session.pinned, order,
          ...tabPresentation(session, terminal, session.terminals.indexOf(terminal)),
        };
        terminal.publishedPresentation = JSON.stringify([terminalIdentity(terminal), presentation]);
        terminal.settledPresentation = settledPresentationKey(terminal, presentation);
      });
      persist();
    }
    state.terminals.forEach((terminal) => {
      const previous = observed.get(terminal.id);
      if (previous?.terminal === terminal && !terminal.spawning && previous.ptyId != null && previous.ptyId === terminal.ptyId && previous.token === terminal.spawnToken && !alive.some((info) => info.id === terminal.ptyId)) markExited(terminal, { code: 0 });
    });
    if (!state.selectedId) state.selectedId = state.order[0] || null;
    persist();
    // A lista so redesenha quando algo que ela mostra mudou. Na maior parte das
    // varreduras nada muda, e redesenhar todos os cards a cada 3 s refazia o
    // layout da coluna inteira.
    const shape = sessionsShape();
    if (shape !== state.sessionsShape) {
      state.sessionsShape = shape;
      emitSessions();
    }
    // Primeira sincronizacao desta conexao: mede na hora, para a lista se
    // corrigir sem esperar um ciclo inteiro do laco.
    if (state.metricsEpoch !== connectionEpoch) {
      state.metricsEpoch = connectionEpoch;
      sampleMetrics().catch(() => {});
    }
    ensureMetrics();
  } finally { state.sessionsSyncing = false; }
}

export function hydrate() {
  if (state.hydrating) return state.hydrating;
  state.hydrating = (async () => {
    ensureWatchers();
    if (demoParam('terminais') === 'demo') {
      state.demo = true;
      seedDemo();
      state.hydrated = true;
      emitSessions();
      return;
    }
    if (!hasBridge()) {
      state.hydrated = true;
      emitSessions();
      return;
    }
    const store = readStore();
    // Entrada invalida sai sozinha, e as outras sessoes abrem. Versao
    // desconhecida e de um Cialai mais novo e nunca e sobrescrita.
    if (store.dropped) console.warn('[terminais] entradas inválidas descartadas do armazenamento', store.dropped);
    if (store.format === 'unknown') console.warn('[terminais] armazenamento de versão desconhecida, mantido sem gravação');
    if (store.format === 'corrupt') console.warn('[terminais] armazenamento ilegível, histórico mantido no disco');
    if (store.reconciled) console.warn('[terminais] sessões reconciliadas com o espelho gravado por outra versão');
    state.storeTrusted = Boolean(store.trusted);
    if (isTauri()) {
      for (const saved of store.sessions) {
        if (!saved || typeof saved.cwd !== 'string' || !saved.cwd) { state.storeTrusted = false; continue; }
        if (saved.id && state.sessions.has(saved.id)) { state.storeTrusted = false; continue; }
        const session = createSession(saved);
        session.terminals.forEach((terminal) => { terminal.status = 'disconnected'; });
        state.order.push(session.id);
      }
      state.selectedId = store.selectedId && state.sessions.has(store.selectedId) ? store.selectedId : state.order[0] || null;
    }
    if (!isTauri() && !state.remoteListener) state.remoteListener = remote.subscribeState((value) => {
      if (value.status === 'connected') syncSharedSessions().catch(() => {});
      else {
        state.connectionEpoch += 1;
        const since = Date.now();
        state.terminals.forEach(terminal => {
          invalidateTerminalIdentity(terminal);
          terminal.spawnToken = null;
          terminal.spawning = false;
          // A evidencia de atividade morre com a conexao: o primeiro plano de
          // antes da queda nao prova nada agora, e sem amostra nova nada anima.
          terminal.agentTurn = null;
          terminal.outputAgeMs = null;
          terminal.metricsAt = 0;
          terminal.evidenceSince = since;
          if (terminal.ptyId != null) setStatus(terminal, 'disconnected');
        });
      }
    });
    // Keep discovery alive even while the local session list is empty.
    if (!state.sessionsPoll) state.sessionsPoll = setInterval(() => {
      if (!(isTauri() || remote.state().status === 'connected') || document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (!sessionsPollDue({ polledAt: state.sessionsPolledAt, now, idle: isIdle(state.lastActivityAt, now) })) return;
      state.sessionsPolledAt = now;
      syncSharedSessions().catch(() => {});
    }, SESSIONS_POLL_MS);
    if (isTauri() || remote.state().status === 'connected') {
      await syncSharedSessions().catch((error) => dispatch({ type: 'error', message: messageOf(error) }));
    }
    state.hydrated = true;
    emitSessions();
    ensureMetrics();
    if (isTauri()) restoreDisconnected().catch(() => {});
  })();
  return state.hydrating;
}

// Abre o shell do terminal novo. Na demonstracao nao ha PTY: o terminal fica
// de pe com uma linha explicando.
function startTerminal(terminal) {
  const session = sessionOf(terminal);
  if (state.demo) {
    terminal.status = 'running';
    terminal.activity = { available: false, cpu: null, memory: null, processes: 1, foreground: null, agent: null, shellCwd: session.cwd };
    terminal.term.write(`\x1b[2m${translate('terminal.session.demo', { path: session.cwd })}\x1b[0m\r\n$ `);
  } else {
    spawnSession(terminal);
  }
}

// Cria a sessao e abre o shell na hora, mesmo sem ser exibida. Devolve o
// identificador ou null quando recusou.
//
// `color` e `icon` ausentes querem dizer que ninguem escolheu: a sessao herda
// o que a pasta lembra. `null` e escolha explicita do padrao e vence a
// memoria, que passa a lembrar a escolha nova.
export function openSession(cwd, { name, subtitle, color, icon, select = true } = {}) {
  if (!hasBridge() && !state.demo) {
    dispatch({ type: 'error', message: translate('terminal.common.desktopOnly') });
    return null;
  }
  if (!cwd) return null;
  const chosen = color !== undefined || icon !== undefined;
  const look = chosen ? { color: color || null, icon: icon || null } : recallDirectoryLook(cwd) || { color: null, icon: null };
  const session = createSession({ cwd, name: name?.trim() || undefined, customName: Boolean(name?.trim()), subtitle: subtitle?.trim() || '', color: look.color, icon: look.icon, collapsed: getLayout().cardsCompact });
  if (chosen) rememberDirectoryLook(session);
  state.order.push(session.id);
  if (select || !state.selectedId) state.selectedId = session.id;
  persist();
  emitSessions();
  startTerminal(activeTerminal(session));
  return session.id;
}

// Abre o agente na conta escolhida assim que o shell do terminal novo subir.
// O computador recusa se houver processo em primeiro plano; a conta ativa
// dele para os proximos shells continua a mesma. Com `login`, digita o login
// da conta no lugar do agente. `id` e a tag do terminal; o id de uma sessao
// vale o terminal ativo dela.
const LAUNCH_WAIT_MS = 30_000;
export function launchAgentWhenReady(id, agent, profile, { timeoutMs = LAUNCH_WAIT_MS, login = false } = {}) {
  const target = resolveTerminal(id);
  return new Promise((resolve, reject) => {
    let off = () => {};
    let timer = null;
    let done = false;
    const finish = (error) => {
      if (done) return;
      done = true;
      off();
      clearTimeout(timer);
      if (error) reject(error); else resolve();
    };
    const check = () => {
      if (!target || !isLive(target)) { finish(new Error(translate('terminal.session.launchClosed'))); return; }
      if (target.status === 'error' || target.status === 'exited') { finish(new Error(target.error || translate('terminal.session.launchClosed'))); return; }
      if (target.status !== 'running' || target.ptyId == null) return;
      if (state.demo) { finish(); return; }
      done = true;
      off();
      clearTimeout(timer);
      invoke('pty_launch_agent', { id: target.ptyId, agent, profile, ...(login ? { login: true } : {}) }).then(() => resolve(), reject);
    };
    off = subscribe((event) => { if (event.type === 'sessions' || (event.type === 'terminal' && event.id === target?.id)) check(); });
    timer = setTimeout(() => finish(new Error(translate('terminal.session.launchTimeout'))), timeoutMs);
    check();
  });
}

export async function pickAndOpen(defaultPath, options) {
  const picked = await chooseDirectory({ title: translate('terminal.session.openAt'), defaultPath: defaultPath || undefined });
  return picked ? openSession(picked, options) : null;
}

// Uma sessão aberta fora da tela de Terminais, como a de um Broto, chega pelo
// laço de sessões. Sincroniza até ela aparecer e a seleciona.
export async function revealSession(id, { attempts = 20, delay = 300 } = {}) {
  await hydrate();
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    await syncSharedSessions().catch(() => {});
    if (state.sessions.has(id)) {
      selectSession(id);
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  return false;
}

// Traz um terminal para a frente pela tag, como a Barra de IA pede: seleciona
// a sessao dona e ativa a aba. Uma tag que e o id de uma sessao sem aquele
// terminal seleciona a sessao. Devolve false quando nao achou nada.
export function revealTerminal(tag) {
  const found = findTerminal(tag);
  if (found) {
    selectSession(found.session.id);
    activateTerminal(tag);
    return true;
  }
  if (state.sessions.has(tag)) {
    selectSession(tag);
    return true;
  }
  return false;
}

export function selectSession(id) {
  if (!state.sessions.has(id) || state.selectedId === id) return;
  state.selectedId = id;
  persist();
  emitSessions();
  onViewedChange();
}

/* ── abas da sessao ───────────────────────────────────────────────── */

// Abre um terminal novo numa sessao existente, na pasta dela, e devolve a tag
// ou null quando recusou. Com `agent` e `profile`, abre o agente na conta
// assim que o shell subir, pelo mesmo caminho da sessao nova. A sessao de um
// Broto continua com um terminal so.
export function openTerminal(sessionId, { agent = null, profile = null, login = false, activate = true } = {}) {
  if (!hasBridge() && !state.demo) {
    dispatch({ type: 'error', message: translate('terminal.common.desktopOnly') });
    return null;
  }
  const session = state.sessions.get(sessionId);
  if (!session || session.deviceId) return null;
  const terminal = createTerminalRecord(session, { id: newTerminalTag(), agent: agent ? { kind: agent, profile } : null });
  session.terminals.push(terminal);
  if (activate) activateTerminalRecord(session, terminal);
  else refreshSummary(session);
  persist();
  emitTerminals(session);
  emitActivity(session);
  startTerminal(terminal);
  if (agent && profile) {
    launchAgentWhenReady(terminal.id, agent, profile, { login }).catch((error) => dispatch({ type: 'error', message: messageOf(error) }));
  }
  return terminal.id;
}

function activateTerminalRecord(session, terminal) {
  const hosted = state.hostedId ? state.terminals.get(state.hostedId) : null;
  session.activeTerminalId = terminal.id;
  // Com a sessao na area central, a aba nova toma o lugar da anterior pelo
  // mesmo caminho de trocar de sessao: o elemento muda de host e nada e
  // recriado. O WebGL vai junto, so para a aba a vista.
  if (hosted && hosted !== terminal && hosted.sessionId === session.id && state.hostElement) hostTerminalRecord(terminal, state.hostElement);
  refreshSummary(session);
  onViewedChange();
}

// Torna a aba `tag` a ativa da sessao dela.
export function activateTerminal(tag) {
  const terminal = state.terminals.get(tag);
  const session = sessionOf(terminal);
  if (!terminal || !session || state.sessions.get(session.id) !== session) return false;
  if (session.activeTerminalId === tag) return true;
  activateTerminalRecord(session, terminal);
  persist();
  emitTerminals(session);
  emitActivity(session);
  return true;
}

// Nome dado pela pessoa a aba. Vazio volta ao titulo automatico.
export function renameTerminal(tag, title) {
  const terminal = state.terminals.get(tag);
  const session = sessionOf(terminal);
  if (!terminal || !session) return false;
  const next = cleanTitle(String(title ?? ''));
  if (terminal.title === next && terminal.customTitle === Boolean(next)) return true;
  terminal.title = next;
  terminal.customTitle = Boolean(next);
  persist();
  emitTerminals(session);
  emitSoon({ type: 'terminal', id: terminal.id, sessionId: session.id });
  return true;
}

// Leva a aba `tag` para a posicao `index` da fileira, contada a partir de 0.
export function moveTerminal(tag, index) {
  const terminal = state.terminals.get(tag);
  const session = sessionOf(terminal);
  if (!terminal || !session || !Number.isInteger(index)) return false;
  const from = session.terminals.indexOf(terminal);
  const to = Math.max(0, Math.min(session.terminals.length - 1, index));
  if (from < 0 || from === to) return from >= 0;
  session.terminals.splice(from, 1);
  session.terminals.splice(to, 0, terminal);
  persist();
  emitTerminals(session);
  return true;
}

// Lapide de um terminal fechado de proposito: o PTY que ainda aparecer na
// lista do Rust com esta tag nao volta como aba. Uma lapide com PTY conhecido
// nao e trocada por outra sem PTY.
function tombstone(terminal) {
  const existing = state.tombstones.get(terminal.id);
  if (existing?.ptyId != null && terminal.ptyId == null) return;
  state.tombstones.set(terminal.id, { ptyId: terminal.ptyId ?? null, pid: terminal.pid ?? null, spawning: Boolean(terminal.spawning) });
}

// Solta tudo que o terminal segura no webview: canal, temporizadores, vista,
// WebGL e o xterm. O PTY e o historico no Rust ficam com quem chamou.
function disposeTerminal(terminal) {
  terminal.spawnToken = null;
  if (terminal.ackTimer) clearTimeout(terminal.ackTimer);
  if (terminal.fitTimer) clearTimeout(terminal.fitTimer);
  terminal.hostHold = false;
  if (terminal.activityTimer) clearTimeout(terminal.activityTimer);
  if (terminal.idleTimer) clearTimeout(terminal.idleTimer);
  if (terminal.attentionSoundTimer) clearTimeout(terminal.attentionSoundTimer);
  if (terminal.disconnectSoundTimer) clearTimeout(terminal.disconnectSoundTimer);
  if (terminal.reattachTimer) clearTimeout(terminal.reattachTimer);
  terminal.viewport?.invalidate();
  terminal.outputChannel?.dispose?.();
  terminal.disposables.forEach((disposable) => { try { disposable.dispose(); } catch (_error) { /* ja descartado */ } });
  unloadWebgl(terminal);
  try { terminal.term.dispose(); } catch (_error) { /* ja descartado */ }
  if (state.terminals.get(terminal.id) === terminal) state.terminals.delete(terminal.id);
  if (state.hostedId === terminal.id) { state.hostedId = null; state.hostElement = null; }
}

// Fecha uma aba: o PTY morre, o historico e a retomada ficam no disco e a aba
// entra na pilha das que podem voltar, ate 10 por sessao, so na memoria. A
// ultima aba fecha a sessao pelo caminho de sempre.
export async function closeTerminal(tag) {
  const terminal = state.terminals.get(tag);
  const session = sessionOf(terminal);
  if (!terminal || !session || state.sessions.get(session.id) !== session) return false;
  if (session.terminals.length <= 1) return closeSession(session.id);
  if (terminal.ptyId != null) {
    try { await killPty(terminal, terminal.ptyId); }
    catch (error) { dispatch({ type: 'error', message: messageOf(error) }); return false; }
  }
  if (!isLive(terminal)) return false;
  tombstone(terminal);
  if (session.terminals.length <= 1) {
    terminal.ptyId = null;
    return closeSession(session.id);
  }
  retireTerminal(session, terminal);
  return true;
}

// Tira a aba da fileira e a guarda na pilha de reabrir. O PTY ja morreu ou
// esta morrendo, e a lapide e de quem chamou. A aba que sai da pilha nao
// volta mais: o historico dela sai do disco.
function retireTerminal(session, terminal) {
  const index = session.terminals.indexOf(terminal);
  if (index < 0 || session.terminals.length <= 1) return;
  const host = state.hostedId === terminal.id ? state.hostElement : null;
  session.terminals.splice(index, 1);
  session.closedTerminals.push({ id: terminal.id, title: terminal.title, customTitle: terminal.customTitle, agent: terminal.agent, index, closedAt: Date.now() });
  while (session.closedTerminals.length > CLOSED_TERMINALS_LIMIT) {
    const dropped = session.closedTerminals.shift();
    if (isTauri() && !state.demo) invoke('pty_forget', { tag: dropped.id }).catch(() => {});
  }
  disposeTerminal(terminal);
  if (session.activeTerminalId === terminal.id) {
    const next = session.terminals[Math.min(index, session.terminals.length - 1)];
    session.activeTerminalId = next.id;
    // A vizinha entra a vista sem pedir a largura do computador: no celular
    // isso so acontece por um gesto da pessoa nela.
    if (host) { quietHostId = next.id; hostTerminalRecord(next, host); }
    onViewedChange();
  }
  refreshSummary(session);
  persist();
  emitTerminals(session);
  emitActivity(session);
}

// Reabre a ultima aba fechada da sessao, com a mesma tag: o historico volta
// do disco e, quando um agente rodava nela, a conversa volta pela mesma
// chamada de retomada do Reabrir. Devolve a tag ou null.
export function reopenClosedTerminal(sessionId = state.selectedId) {
  const session = state.sessions.get(sessionId);
  if (!session || session.deviceId) return null;
  const entry = session.closedTerminals.pop();
  if (!entry) return null;
  if (state.terminals.has(entry.id)) return null;
  const tomb = state.tombstones.get(entry.id);
  if (tomb && tomb.ptyId == null && !tomb.spawning) state.tombstones.delete(entry.id);
  const terminal = createTerminalRecord(session, entry);
  session.terminals.splice(Math.min(entry.index, session.terminals.length), 0, terminal);
  terminal.status = 'disconnected';
  activateTerminalRecord(session, terminal);
  persist();
  emitTerminals(session);
  emitActivity(session);
  if (state.demo) startTerminal(terminal);
  else reopen(terminal.id).catch((error) => dispatch({ type: 'error', message: messageOf(error) }));
  return terminal.id;
}

// Abas fechadas que ainda podem voltar, da mais antiga para a mais recente.
export function closedTerminals(sessionId) {
  return [...(state.sessions.get(sessionId)?.closedTerminals || [])];
}

/* ── area central ─────────────────────────────────────────────────── */

// Adota o elemento do terminal no host da area central. O anterior volta para
// o contenedor fora da tela. `id` e a tag; o id de uma sessao vale o terminal
// ativo dela.
export function hostTerminal(id, element) {
  const terminal = resolveTerminal(id);
  if (!terminal || !element) return;
  hostTerminalRecord(terminal, element);
}

// Sai da tela para o estacionamento. A vista que estava no fim continua no
// fim quando o terminal voltar; a que a pessoa subiu fica onde esta. Com o
// acerto da volta ainda pendente, vale a medida anterior.
function parkTerminalRecord(terminal) {
  if (quietHostId === terminal.id) quietHostId = null;
  if (terminal.host && !terminal.tailRender) terminal.followTail = atTail(terminal.term);
  terminal.tailRender?.dispose();
  terminal.tailRender = null;
  terminal.hostHold = false;
  terminal.holdToken = (terminal.holdToken || 0) + 1;
  terminal.viewport?.release();
  unloadWebgl(terminal);
  if (terminal.term.element) parking().appendChild(terminal.term.element);
  terminal.host = null;
}

// Na troca de sessão o webview mede o painel novo uma coluna mais estreito
// antes de assentar, e o shell levava dois SIGWINCH a cada troca. Shell vivo
// que volta à tela: o PTY só recebe a medida que passou dois quadros sem
// mudar depois de um encaixe, e nada se ela for a que ele já tem. Conta
// quadros, não milissegundos: no WebKitGTK sem GPU o primeiro quadro chegava
// depois do prazo de 200 ms da 0.8.0, e a espera agora cresce junto, COR-3.
function settleHold(terminal) {
  const token = (terminal.holdToken || 0) + 1;
  terminal.holdToken = token;
  const { cols, rows } = terminal.term;
  if (terminal.ptySize?.cols === cols && terminal.ptySize?.rows === rows) { terminal.hostHold = false; return; }
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (terminal.holdToken !== token || !terminal.hostHold) return;
    terminal.hostHold = false;
    sendPtySize(terminal);
  }));
}

function sendPtySize(terminal) {
  if (terminal.ptyId == null || terminal.status !== 'running') return;
  const { cols, rows } = terminal.term;
  if (terminal.ptySize?.cols === cols && terminal.ptySize?.rows === rows) return;
  terminal.ptySize = { cols, rows };
  terminal.viewport?.track({ cols, rows });
  invoke('pty_resize', { id: terminal.ptyId, cols, rows }).catch(() => {});
}

function hostTerminalRecord(terminal, element) {
  // Ja na tela, a pessoa pode ter subido a vista: vale a posicao de agora.
  if (terminal.host && !terminal.tailRender) terminal.followTail = atTail(terminal.term);
  if (isTauri() && terminal.host !== element && terminal.status === 'running' && terminal.ptyId != null) {
    terminal.hostHold = true;
    // Rede de seguranca: sem encaixe nenhum depois de entrar na tela, como
    // na mesma caixa de antes, a espera fecha sozinha e o PTY recebe a
    // medida do xterm se ela for outra. Nao corre com um encaixe ja contando
    // quadros, que troca o `holdToken`.
    const token = terminal.holdToken || 0;
    setTimeout(() => {
      if (terminal.hostHold && (terminal.holdToken || 0) === token) settleHold(terminal);
    }, HOST_HOLD_FALLBACK_MS);
  }
  if (state.hostedId && state.hostedId !== terminal.id) {
    const previous = state.terminals.get(state.hostedId);
    if (previous) parkTerminalRecord(previous);
  }
  const { term } = terminal;
  if (term.element && term.element.parentElement !== element) element.appendChild(term.element);
  terminal.host = element;
  state.hostedId = terminal.id;
  state.hostElement = element;
  loadWebgl(terminal);
  fitNow(terminal);
  if (terminal.followTail) settleTail(terminal);
  // Um terminal estacionado que volta à tela reattacha agora, já que o poll
  // de 3 s adiou o reattach dele enquanto estava fora da tela.
  if (!isTauri() && terminal.status === 'disconnected') syncSharedSessions().catch(() => {});
  if (isPhone() && quietHostId !== terminal.id) requestControl(terminal).catch((error) => dispatch({ type: 'error', message: messageOf(error) }));
  else if (!isPhone() && state.selectedId === terminal.sessionId) term.focus();
  // No celular a sessao so fica a vista com a tela do terminal aberta: e aqui
  // que o sinal de atencao sai, e nao ao escolher a sessao na lista.
  if (isPhone()) onViewedChange();
}

export function releaseTerminal(id) {
  const terminal = resolveTerminal(id);
  if (!terminal) return;
  parkTerminalRecord(terminal);
  if (state.hostedId === terminal.id) { state.hostedId = null; state.hostElement = null; }
}

function fitAndResizeTerminal(terminal) {
  if (!terminal) return;
  if (terminal.fitTimer) clearTimeout(terminal.fitTimer);
  terminal.fitTimer = setTimeout(() => {
    terminal.fitTimer = null;
    fitNow(terminal);
    if (terminal.hostHold && terminal.host) settleHold(terminal);
  }, FIT_DEBOUNCE_MS);
}

export function fitAndResize(id) {
  fitAndResizeTerminal(resolveTerminal(id));
}

export function focusTerminal(id) {
  const terminal = targetTerminal(id);
  if (terminal && terminal.host) terminal.term.focus();
}

// Fecha o teclado nativo sem mexer no resto: o teclado especial e o do
// aparelho nunca ficam abertos juntos.
export function blurTerminal(id) {
  targetTerminal(id)?.term.textarea?.blur();
}

// Avisa quando o terminal ganha o foco, o que no celular é o teclado nativo
// subindo. Devolve a função que desliga o aviso.
export function onTerminalFocus(id, callback) {
  const textarea = resolveTerminal(id)?.term.textarea;
  if (!textarea?.addEventListener) return () => {};
  textarea.addEventListener('focus', callback);
  return () => textarea.removeEventListener('focus', callback);
}

// Liga o tradutor do teclado especial ao que é digitado no terminal. `null`
// desliga. Devolve a função que desfaz a ligação, se ainda for a mesma.
export function setInputTransform(id, transform) {
  const terminal = resolveTerminal(id);
  if (!terminal) return () => {};
  terminal.inputTransform = typeof transform === 'function' ? transform : null;
  return () => { if (terminal.inputTransform === transform) terminal.inputTransform = null; };
}

// Modo de cursor do programa em primeiro plano, DECCKM. Ligado, as setas e
// Home/End saem em SS3, `ESC O A`, como vim e less esperam.
export function applicationCursorKeys(id) {
  return Boolean(targetTerminal(id)?.term?.modes?.applicationCursorKeysMode);
}

// O terminal ainda não está acessível: o shell está abrindo ou a página
// ainda não recebeu a primeira medida do computador para saber de quem é a tela.
export function terminalAttaching(id) {
  const terminal = targetTerminal(id);
  if (!terminal) return false;
  if (terminal.status === 'starting') return true;
  if (state.demo || terminal.status !== 'running') return false;
  return terminal.ptyId == null || !terminal.viewport?.latest;
}

// No iPhone, foco no terminal significa teclado aberto.
export function terminalHasFocus(id) {
  const textarea = targetTerminal(id)?.term.textarea;
  return Boolean(textarea) && typeof document !== 'undefined' && document.activeElement === textarea;
}

export function focusSelected() {
  focusTerminal(null);
}

// Abre um shell novo no terminal: depois de exit, de erro ou de desconexao.
// Desconectado, o terminal antes recebe o historico gravado e, quando um
// agente rodava nele, a conversa volta pelo comando de retomada. `id` e a
// tag; o id de uma sessao vale o terminal ativo dela.
export async function reopen(id) {
  const terminal = resolveTerminal(id);
  if (terminal?.deviceId) return false;
  if (terminal?.status === 'running' && ['failed', 'sent'].includes(terminal.resumeState) && terminal.saved?.resume) {
    return resumeAgent(terminal, terminal.saved.resume, { retry: true });
  }
  if (!terminal || terminal.status === 'running' || terminal.spawning || terminal.reopening) return;
  terminal.reopening = true;
  try {
    const disconnected = terminal.status === 'disconnected';
    const saved = disconnected ? await restoreSaved(terminal) : null;
    if (!isLive(terminal) || terminal.status === 'running' || terminal.spawning) return;
    if (!disconnected) terminal.term.write(`\r\n\x1b[2m${translate('terminal.session.reopened')}\x1b[0m\r\n`);
    terminal.attention = null;
    await spawnSession(terminal, { restore: disconnected });
    if (saved?.resume?.command && terminal.status === 'running') await resumeAgent(terminal, saved.resume);
  } finally {
    terminal.reopening = false;
  }
}

// Encerra o shell e abre outro na mesma pasta, preservando o historico.
export async function restart(id) {
  const terminal = resolveTerminal(id);
  if (!terminal) return;
  if (terminal.ptyId != null) {
    const old = terminal.ptyId;
    try { await killPty(terminal, old); }
    catch (error) { dispatch({ type: 'error', message: messageOf(error) }); return; }
    terminal.spawnToken = null;
    terminal.ptyId = null;
    terminal.activity = null;
  }
  terminal.term.write(`\r\n\x1b[2m${translate('terminal.session.terminalRestarted')}\x1b[0m\r\n`);
  terminal.attention = null;
  // O shell novo nasce limpo, sem a conversa: a aba deixa de ser do agente
  // que rodava nela. O nome dado pela pessoa fica.
  if (terminal.agent) { terminal.agent = null; emitTerminals(sessionOf(terminal)); }
  spawnSession(terminal);
}

// Troca a pasta da sessao. So o terminal ativo reabre na pasta nova; as
// outras abas seguem com o shell onde estao.
export async function changeDirectory(id, cwd) {
  const session = state.sessions.get(id) || sessionOf(state.terminals.get(id));
  if (session?.deviceId) return false;
  if (!session) return;
  const picked = cwd || await chooseDirectory({ title: translate('terminal.session.changeFolderTitle'), defaultPath: session.cwd });
  if (!picked || picked === session.cwd) return;
  const terminal = activeTerminal(session);
  if (terminal.ptyId != null) {
    const old = terminal.ptyId;
    try { await killPty(terminal, old); }
    catch (error) { dispatch({ type: 'error', message: messageOf(error) }); return; }
    terminal.spawnToken = null;
    terminal.ptyId = null;
  }
  // O arquivo de porta do browser fica na pasta antiga: o Chromium encerra
  // e reabre na nova quando a aba for usada de novo.
  try { browserHooks.directoryChanged?.(session); } catch (_error) { /* sem browser */ }
  session.cwd = picked;
  if (!session.customName) session.name = baseName(picked);
  session.explorer.root = picked;
  session.explorer.expanded = new Set([picked]);
  session.explorer.nodes = new Map();
  session.explorer.git = null;
  session.explorer.revision += 1;
  terminal.term.write(`\r\n\x1b[2m${translate('terminal.session.folderChanged', { path: picked })}\x1b[0m\r\n`);
  persist();
  emitExplorer(session);
  spawnSession(terminal);
}

// Encerra a sessao inteira: todos os terminais morrem e o historico e a
// conversa guardados de cada um, inclusive das abas fechadas, saem do disco.
export async function closeSession(id) {
  const session = state.sessions.get(id);
  if (!session) return false;
  for (const terminal of [...session.terminals]) {
    if (terminal.ptyId == null) continue;
    try { await killPty(terminal, terminal.ptyId); }
    catch (error) { dispatch({ type: 'error', message: messageOf(error) }); return false; }
  }
  if (state.sessions.get(id) !== session) return false;
  // Encerrada de proposito: o historico e a conversa guardados saem do disco.
  if (isTauri() && !state.demo) {
    session.terminals.forEach((terminal) => invoke('pty_forget', { tag: terminal.id }).catch(() => {}));
    session.closedTerminals.forEach((entry) => invoke('pty_forget', { tag: entry.id }).catch(() => {}));
  }
  session.terminals.forEach((terminal) => { if (terminal.ptyId != null || terminal.spawning) tombstone(terminal); });
  try { browserHooks.sessionClosed?.(session); } catch (_error) { /* sem browser */ }
  try { docgraphHooks.sessionClosed?.(session); } catch (_error) { /* sem grafo */ }
  session.editor.tabs.forEach((tab) => disposeTab(tab));
  releaseSessionWatches(session);
  session.terminals.forEach(disposeTerminal);
  session.closedTerminals = [];
  state.sessions.delete(id);
  state.order = state.order.filter((entry) => entry !== id);
  if (state.selectedId === id) {
    const ordered = orderedSessions();
    state.selectedId = ordered[0]?.id || null;
  }
  persist();
  emitSessions();
  return true;
}

export function renameSession(id, name) {
  const session = state.sessions.get(id);
  if (!session) return;
  const next = String(name || '').trim();
  if (next) {
    session.name = next;
    session.customName = true;
  } else {
    session.name = baseName(session.cwd);
    session.customName = false;
  }
  persist();
  emitSessions();
}

// Subtitulo livre: para que serve esta sessao, ja que a mesma pasta pode
// estar aberta varias vezes com papeis diferentes.
export function setSessionSubtitle(id, subtitle) {
  const session = state.sessions.get(id);
  if (!session) return;
  session.subtitle = String(subtitle || '').trim();
  persist();
  emitSessions();
}

export function setSessionColor(id, color) {
  const session = state.sessions.get(id);
  if (!session) return;
  session.color = validColor(color);
  applySessionTheme(session);
  rememberDirectoryLook(session);
  persist();
  emitSessions();
}

// Icone do card. `null` volta ao padrao, que sai do que roda na sessao.
export function setSessionIcon(id, icon) {
  const session = state.sessions.get(id);
  if (!session) return;
  session.icon = validIcon(icon);
  rememberDirectoryLook(session);
  persist();
  emitSessions();
}

// A pasta guarda a ultima cor e o ultimo icone escolhidos para ela, e a
// proxima sessao aberta ali nasce igual. Sessao de Broto fica de fora: a pasta
// e de outra maquina e o mesmo texto pode nomear uma pasta daqui.
function directoryLookKey(cwd) {
  return lookKey(cwd, platform().os);
}

function rememberDirectoryLook(session) {
  if (state.demo || session.deviceId) return;
  try { rememberLook(localStorage, directoryLookKey(session.cwd), { color: session.color, icon: session.icon }); } catch (_error) { /* sem storage */ }
}

function recallDirectoryLook(cwd) {
  if (state.demo) return null;
  try { return recallLook(localStorage, directoryLookKey(cwd)); } catch (_error) { return null; }
}

export function togglePinned(id) {
  const session = state.sessions.get(id);
  if (!session) return;
  session.pinned = !session.pinned;
  persist();
  emitSessions();
}

// Card recolhido mostra so icone, nome e o botao de expandir. E escolha
// deste aparelho, como a ordem das abas, e nao vai para a apresentacao
// compartilhada com o celular.
export function toggleCollapsed(id) {
  const session = state.sessions.get(id);
  if (!session) return;
  session.collapsed = !session.collapsed;
  persist();
  emitSessions();
}

export function setAllCollapsed(collapsed) {
  let changed = false;
  state.sessions.forEach((session) => {
    if (session.collapsed === Boolean(collapsed)) return;
    session.collapsed = Boolean(collapsed);
    changed = true;
  });
  if (!changed) return;
  persist();
  emitSessions();
}

// Move a sessao para antes de `beforeId` dentro do proprio grupo, fixadas
// ou nao. `beforeId` nulo manda para o fim do grupo.
export function moveSession(id, beforeId) {
  const session = state.sessions.get(id);
  if (!session || id === beforeId) return;
  const target = beforeId ? state.sessions.get(beforeId) : null;
  if (target && target.pinned !== session.pinned) return;
  const rest = state.order.filter((entry) => entry !== id);
  if (target) {
    const index = rest.indexOf(beforeId);
    rest.splice(index, 0, id);
  } else {
    // Fim do grupo: depois da ultima do mesmo estado de fixacao.
    let last = -1;
    rest.forEach((entry, position) => { if (state.sessions.get(entry)?.pinned === session.pinned) last = position; });
    rest.splice(last + 1, 0, id);
  }
  state.order = rest;
  persist();
  emitSessions();
}

// Uma posicao para cima ou para baixo dentro do proprio grupo, para o
// teclado e o menu. Devolve false nas pontas.
export function canMoveSession(id, delta) {
  const session = state.sessions.get(id);
  if (!session || !delta) return false;
  const group = orderedSessions().filter((entry) => entry.pinned === session.pinned);
  const index = group.findIndex((entry) => entry.id === id);
  const target = index + delta;
  return index >= 0 && target >= 0 && target < group.length;
}

export function moveSessionBy(id, delta) {
  if (!canMoveSession(id, delta)) return false;
  const session = state.sessions.get(id);
  const group = orderedSessions().filter((entry) => entry.pinned === session.pinned);
  const index = group.findIndex((entry) => entry.id === id);
  const target = index + delta;
  if (delta < 0) moveSession(id, group[target].id);
  else moveSession(id, group[target + 1]?.id || null);
  return true;
}

export function selectNext(delta = 1) {
  const ordered = orderedSessions();
  if (!ordered.length) return;
  const index = ordered.findIndex((session) => session.id === state.selectedId);
  const next = ordered[(index + delta + ordered.length) % ordered.length];
  selectSession(next.id);
}

// Sessoes com algum terminal pedindo atencao, a aba ativa ou outra.
export function sessionsNeedingAttention() {
  return orderedSessions().filter((session) => sessionTerminals(session).some((terminal) => terminal.attention));
}

export function selectNextAttention() {
  const pending = sessionsNeedingAttention();
  if (!pending.length) return false;
  const current = pending.findIndex((session) => session.id === state.selectedId);
  const next = pending[(current + 1) % pending.length];
  const active = activeTerminal(next);
  const target = active?.attention ? active : next.terminals.find((terminal) => terminal.attention);
  if (target && target !== active) activateTerminal(target.id);
  selectSession(next.id);
  return true;
}

// Texto para inserir no terminal, sem executar.
export function insertText(id, text) {
  const terminal = targetTerminal(id);
  if (!terminal || terminal.ptyId == null || terminal.status !== 'running') return false;
  writeTerminal(terminal, text);
  terminal.term.focus();
  return true;
}

// Tecla do teclado especial do celular: escreve sem mexer no foco. Quem
// decide se o teclado do iPhone abre e o toque no proprio terminal, nao o
// botao; assim Ctrl C ou Esc no meio da leitura nao sobem o teclado. Devolve
// a promessa da escrita, que a repeticao das setas espera antes da proxima.
export function sendKey(id, data) {
  const terminal = targetTerminal(id);
  if (!terminal || terminal.ptyId == null || terminal.status !== 'running') return false;
  if (terminal.replaying) return false;
  return writeTerminal(terminal, data);
}

// Colagem pelo xterm sem passar pelo tradutor do teclado especial: um texto
// colado com Ctrl armado continua sendo o texto colado.
function pasteRaw(terminal, text) {
  terminal.pasting = true;
  try { terminal.term.paste(text); }
  finally { terminal.pasting = false; }
}

// Colar pelo paste do xterm, que respeita o bracketed paste do shell ou do
// agente e normaliza as quebras de linha, em vez de escrever o texto cru.
export function pasteText(id, text) {
  const terminal = targetTerminal(id);
  if (!terminal || terminal.ptyId == null || terminal.status !== 'running' || !text) return false;
  pasteRaw(terminal, text);
  return true;
}

// O programa em primeiro plano ligou a colagem entre colchetes, modo 2004. Com
// ela, um texto de varias linhas chega como um bloco so; sem ela, cada quebra
// executa a linha anterior.
export function bracketedPaste(id) {
  return Boolean(targetTerminal(id)?.term?.modes?.bracketedPasteMode);
}

// Entrega um texto escrito fora do terminal, com duas acoes separadas.
// Inserir escreve e para ali; enviar espera a escrita terminar e so entao
// manda o Enter, numa segunda escrita, para o agente nunca receber meia
// mensagem. Devolve falso sem escrever nada quando o terminal nao esta vivo,
// esta em replay ou o celular nao tem o controle do terminal.
export async function submitText(id, text, { enter = false } = {}) {
  const terminal = targetTerminal(id);
  if (!terminal || terminal.ptyId == null || terminal.status !== 'running' || !text) return false;
  if (terminal.replaying) return false;
  if (supportsPhoneTerminal() && !state.demo) {
    // Uma concessao negada nao e erro de uso: o texto fica na caixa e a pessoa
    // tenta de novo depois de assumir o controle.
    try { await requestControl(terminal); } catch (_error) { return false; }
    if (!terminal.host || !terminal.viewport?.owned) return false;
  }
  terminal.lastWrite = null;
  // O paste do xterm respeita a colagem entre colchetes e converte as quebras
  // de linha; escrever o texto cru executaria linha por linha.
  pasteRaw(terminal, text);
  const written = await (terminal.lastWrite || false);
  if (!written) return false;
  if (!enter) return true;
  return writeTerminal(terminal, '\r');
}

// Rolagem afastada do fim, para a interface oferecer a volta e avisar de
// saida nova enquanto a pessoa le o historico. So o buffer normal tem
// historico; na tela alternativa nada e sinalizado.
export function watchTail(id, listener) {
  const terminal = resolveTerminal(id);
  if (!terminal) return () => {};
  const { term } = terminal;
  let detached = false;
  let fresh = false;
  const check = (output) => {
    const buffer = term.buffer.active;
    const now = buffer.type === 'normal' && buffer.viewportY < buffer.baseY;
    if (now !== detached) { detached = now; fresh = false; listener({ detached, fresh }); return; }
    if (now && output && !fresh) { fresh = true; listener({ detached, fresh }); }
  };
  const disposables = [term.onScroll(() => check(false)), term.onWriteParsed(() => check(true))];
  check(false);
  return () => disposables.forEach((disposable) => disposable.dispose());
}

export function scrollToBottom(id) {
  targetTerminal(id)?.term.scrollToBottom();
}

// Soltar arquivos equivale a colar argumentos, sem Enter. O paste do xterm
// respeita bracketed paste quando o shell ou agente o habilitou. O caminho
// vai sempre absoluto e citado, venha do Finder ou do explorador: um
// caminho relativo deixava de valer assim que o shell trocava de pasta.
export function insertPaths(id, paths) {
  const terminal = resolveTerminal(id);
  if (terminal?.deviceId) return false;
  if (!terminal || terminal.ptyId == null || terminal.status !== 'running') return false;
  const valid = paths.filter((path) => typeof path === 'string' && path.length > 0 && !/[\x00-\x1f\x7f]/.test(path));
  if (!valid.length) return false;
  terminal.term.paste(`${valid.map((path) => shellQuote(path, terminal.shellFlavor)).join(' ')} `);
  terminal.term.focus();
  return true;
}

// Manda caminhos para um terminal trazendo-o para frente antes. A escrita so
// vale com o terminal hospedado na area central e com a concessao de largura
// do Mac, entao num terminal em segundo plano a colagem se perderia em
// silencio; aqui ela espera o terminal ser adotado. `id` e a tag; o id de
// uma sessao vale o terminal ativo dela.
export function deliverPaths(id, paths) {
  const terminal = resolveTerminal(id);
  if (terminal?.deviceId) return false;
  if (!terminal || terminal.ptyId == null || terminal.status !== 'running') return false;
  revealTerminal(terminal.id);
  const attempt = (left) => {
    if (state.hostedId === terminal.id && terminal.host) { insertPaths(terminal.id, paths); return; }
    if (left > 0) setTimeout(() => attempt(left - 1), 50);
  };
  attempt(40);
  return true;
}

/* ── intencoes vindas do menu nativo ──────────────────────────────── */

// ⌘T: se a view esta montada ela abre o seletor; senao a intencao espera.
export function requestNewTerminal() {
  if (state.newTerminalHandler) {
    state.newTerminalHandler();
    return;
  }
  state.pendingNewTerminal = true;
}

// ⌘N: novo arquivo temporario. Mesma ideia do ⌘T, com a intencao esperando
// quando a secao ainda nao esta montada.
export function requestNewFile() {
  if (state.newFileHandler) {
    state.newFileHandler();
    return;
  }
  state.pendingNewFile = true;
}

export function onNewFileRequest(handler) {
  state.newFileHandler = handler;
  if (state.pendingNewFile) {
    state.pendingNewFile = false;
    setTimeout(() => handler(), 0);
  }
  return () => {
    if (state.newFileHandler === handler) state.newFileHandler = null;
  };
}

export function onNewTerminalRequest(handler) {
  state.newTerminalHandler = handler;
  if (state.pendingNewTerminal) {
    state.pendingNewTerminal = false;
    setTimeout(() => handler(), 0);
  }
  return () => {
    if (state.newTerminalHandler === handler) state.newTerminalHandler = null;
  };
}

// ⌘W: a view decide entre fechar a aba do editor e encerrar a sessao, com
// as confirmacoes que cabem. Devolve false quando nao ha o que fechar, para
// o atalho cair no comportamento de fechar a janela.
export function onCloseRequest(handler) {
  state.closeHandler = handler;
  return () => {
    if (state.closeHandler === handler) state.closeHandler = null;
  };
}

export function closeActive() {
  if (state.closeHandler) return state.closeHandler();
  return false;
}

/* ── explorador ───────────────────────────────────────────────────── */

export function subscribeChanges(listener) {
  state.changeListeners.add(listener);
  return () => state.changeListeners.delete(listener);
}

// Observa um caminho para um dono. O mesmo caminho observado por dois donos
// vira um observador so, aqui e no Rust. O dono costuma ser a sessao; o grafo
// da documentacao usa `docgraph:<sessao>`, senao o explorador, ao recolher uma
// pasta, soltaria o observador que o grafo ainda usa.
export function watchPathAs(ownerId, path) {
  if (!isTauri() || state.demo || !path || !ownerId) return;
  let entry = state.watches.get(path);
  if (!entry) {
    entry = { id: null, owners: new Set(), pending: fs.watch(path).then((id) => { entry.id = id; return id; }).catch(() => null) };
    state.watches.set(path, entry);
  }
  entry.owners.add(ownerId);
}

export function unwatchPathAs(ownerId, path) {
  const entry = state.watches.get(path);
  if (!entry) return;
  entry.owners.delete(ownerId);
  if (entry.owners.size > 0) return;
  state.watches.delete(path);
  entry.pending.then((id) => { if (id != null) fs.unwatch(id).catch(() => {}); });
}

export function watchPath(session, path) {
  watchPathAs(session.id, path);
}

export function unwatchPath(session, path) {
  unwatchPathAs(session.id, path);
}

// Quantos caminhos um dono observa, para as verificacoes de vazamento.
export function watchCountOf(ownerId) {
  let count = 0;
  state.watches.forEach((entry) => { if (entry.owners.has(ownerId)) count += 1; });
  return count;
}

// Solta o que a sessao observa e o que foi observado em nome dela, com dono
// `<recurso>:<sessao>`. O id de uma sessao nunca tem dois-pontos.
function releaseSessionWatches(session) {
  const suffix = `:${session.id}`;
  state.watches.forEach((entry, path) => {
    [...entry.owners].forEach((owner) => { if (owner === session.id || owner.endsWith(suffix)) unwatchPathAs(owner, path); });
  });
}

export function setExplorerRoot(id, root, { keepFollow = false } = {}) {
  const session = state.sessions.get(id);
  if (!session || !root) return;
  const explorer = session.explorer;
  const previous = explorer.root;
  if (previous === root) {
    if (!keepFollow) explorer.followCwd = false;
    return;
  }
  // Mantem expandidas as pastas que continuam dentro da nova raiz.
  const expanded = new Set([root]);
  explorer.expanded.forEach((path) => { if (isInside(root, path)) expanded.add(path); });
  explorer.expanded = expanded;
  explorer.root = root;
  if (!keepFollow) explorer.followCwd = false;
  explorer.revision += 1;
  persist();
  emitExplorer(session);
}

export function setFollowCwd(id, follow) {
  const session = state.sessions.get(id);
  if (!session) return;
  session.explorer.followCwd = Boolean(follow);
  const shellCwd = activeTerminal(session)?.activity?.shellCwd;
  if (follow && shellCwd) setExplorerRoot(id, shellCwd, { keepFollow: true });
  persist();
  emitExplorer(session);
}

export function markExplorerChanged(id) {
  const session = state.sessions.get(id);
  if (!session) return;
  session.explorer.revision += 1;
  emitExplorer(session);
}

/* ── editor por sessao ────────────────────────────────────────────── */

function disposeTab(tab) {
  // Um visualizador pode segurar recurso do documento, como a fonte.
  try { tab.viewer?.release?.(); } catch (_error) { /* ja liberado */ }
  if (tab.view) {
    try { tab.onDispose?.(); } catch (_error) { /* sem ouvinte */ }
    try { tab.view.destroy(); } catch (_error) { /* ja destruido */ }
    tab.view = null;
  }
  if (tab.watchPath && tab.session) unwatchPath(tab.session, tab.watchPath);
}

export function getTabs(id) {
  const session = state.sessions.get(id);
  return session ? session.editor.tabs : [];
}

export function allTabs() {
  const result = [];
  state.sessions.forEach((session) => result.push(...session.editor.tabs));
  return result;
}

export function findTab(id, path) {
  const session = state.sessions.get(id);
  if (!session || !path) return null;
  return session.editor.tabs.find((tab) => tab.path === path && tab.kind !== 'diff') || null;
}

// Registra uma aba. `tab` ja vem montada pelo modulo do editor; aqui so entra
// na lista da sessao e vira a ativa.
export function addTab(id, tab, { activate = true } = {}) {
  const session = state.sessions.get(id);
  if (!session) return null;
  tab.session = session;
  session.editor.tabs.push(tab);
  if (activate || !session.editor.activeId) session.editor.activeId = tab.id;
  if (tab.watchPath) watchPath(session, tab.watchPath);
  persist();
  emitEditor(session);
  return tab;
}

export function activateTab(id, tabId) {
  const session = state.sessions.get(id);
  if (!session) return;
  if (!session.editor.tabs.some((tab) => tab.id === tabId)) return;
  session.editor.activeId = tabId;
  persist();
  emitEditor(session);
}

export function removeTab(id, tabId) {
  const session = state.sessions.get(id);
  if (!session) return;
  const index = session.editor.tabs.findIndex((tab) => tab.id === tabId);
  if (index < 0) return;
  const [tab] = session.editor.tabs.splice(index, 1);
  disposeTab(tab);
  if (session.editor.activeId === tabId) {
    const neighbour = session.editor.tabs[index] || session.editor.tabs[index - 1] || null;
    session.editor.activeId = neighbour ? neighbour.id : null;
  }
  if (!session.editor.tabs.length) session.editor.maximized = null;
  persist();
  emitEditor(session);
}

// O arquivo da aba mudou de lugar ou ganhou nome: o observador segue o
// caminho novo e o conteudo do editor fica onde esta, com o desfazer.
export function setTabPath(tab, path, name) {
  const session = tab.session;
  if (tab.watchPath && session) unwatchPath(session, tab.watchPath);
  tab.path = path;
  tab.name = name;
  tab.watchPath = tab.kind === 'diff' ? null : path;
  if (tab.watchPath && session) watchPath(session, tab.watchPath);
  persist();
  if (session) emitEditor(session);
}

// Uma aba mudou por dentro: sujo, conflito, modo ou carregamento.
export function touchTab(tab) {
  if (tab?.session) emitEditor(tab.session);
  else state.sessions.forEach((session) => emitEditor(session));
}

export function setEditorRatio(id, ratio) {
  const session = state.sessions.get(id);
  if (!session) return;
  session.editor.ratio = ratio;
  persist();
  emitEditor(session);
}

export function setMaximized(id, target) {
  const session = state.sessions.get(id);
  if (!session) return;
  session.editor.maximized = session.editor.maximized === target ? null : target;
  emitEditor(session);
}

/* ── fixtures para capturas fora do Tauri ─────────────────────────── */

function seedDemo() {
  const home = `${platform().home}/Projects`;
  // Contas de exemplo, as mesmas da tela de contas: e por elas que o card do
  // Codex ganha a porcentagem do plano sem arquivo do proprio agente, que e
  // o caminho novo de 19/09/2026.
  state.agentAccounts = new Map(demoProfiles().map((account) => [account.id, account]));
  // Uso do plano de exemplo, para o card mostrar o chip nas capturas.
  state.aiUsage = new Map([
    ['Claude Code|claude-main', {
      agent: 'Claude Code',
      profile: 'claude-main',
      profileName: translate('terminal.demo.profileMain'),
      configDir: '/Users/exemplo/.claude-main',
      model: 'Fable 5.1',
      sessions: [{ sessionId: 'demo', cwd: `${home}/cialai-platform`, model: 'Fable 5.1', contextUsedPercent: 42, costUsd: 1.83, updatedAtMs: Date.now() }],
      plan: 'max',
      source: 'statusline',
      stale: false,
      updatedAtMs: Date.now(),
      windows: [
        { id: 'five_hour', label: translate('terminal.demo.sessionWindow'), usedPercent: 41, windowMinutes: 300, resetsAtMs: Date.now() + 2 * 3600 * 1000 },
        { id: 'seven_day', label: translate('terminal.demo.weekWindow'), usedPercent: 63, windowMinutes: 10080, resetsAtMs: Date.now() + 3 * 86400 * 1000 },
      ],
    }],
  ]);
  const first = createSession({ cwd: `${home}/cialai-platform`, name: 'cialai-platform', subtitle: translate('terminal.demo.studioSubtitle') });
  first.status = 'running';
  first.activity = {
    available: true, cpu: 38.4, memory: 412 * 1024 * 1024, processes: 6, shellCwd: `${home}/cialai-platform/packages/ui`,
    foreground: { pid: 4242, name: 'node', command: 'node', agent: 'Claude Code', stopped: false, cwd: `${home}/cialai-platform`, profile: 'claude-main', profileName: translate('terminal.demo.profileMain'), configDir: '/Users/exemplo/.claude-main' },
    agent: 'Claude Code', profile: 'claude-main', profileName: translate('terminal.demo.profileMain'), configDir: '/Users/exemplo/.claude-main',
    usage: usageFor('Claude Code', 'claude-main'),
    // O mesmo id da entrada de exemplo em `sessions[]`: e por ele que o card
    // casa modelo, contexto e custo.
    agentSessionId: 'demo',
  };
  first.lastOutputAt = Date.now();
  // Sessao de tres abas na mesma pasta: Claude Code pede aprovacao, Codex
  // trabalha e um shell espera parado. A aba ativa e a do Claude Code.
  first.agentTurn = { state: 'waiting', sinceMs: Date.now() - 12000 };
  first.outputAgeMs = 400;
  first.metricsAt = Date.now();
  first.jobStartedAt = Date.now() - 154000;
  first.term.write(`\x1b[2m$ claude --resume\x1b[0m\r\n\r\n\x1b[1m⏺\x1b[0m ${translate('terminal.demo.reading')}\r\n\x1b[2m  ⎿  Read 612 lines\x1b[0m\r\n\r\n\x1b[1m⏺\x1b[0m ${translate('terminal.demo.adjustCard')}\r\n\r\n\x1b[1mBash command\x1b[0m\r\n\r\n  cargo test -p cialai-bridge\r\n\r\n\x1b[1mDo you want to proceed?\x1b[0m\r\n\x1b[35m❯\x1b[0m 1. Yes\r\n  2. Yes, and don't ask again\r\n  3. No\r\n`);
  const demoTab = (session, { agent = null, titleKey = null } = {}) => {
    const terminal = createTerminalRecord(session, { id: newTerminalTag(), agent });
    session.terminals.push(terminal);
    terminal.status = 'running';
    terminal.metricsAt = Date.now();
    if (titleKey) { terminal.demoTitleKey = titleKey; terminal.agentTitle = translate(titleKey); }
    return terminal;
  };
  first.terminals[0].demoTitleKey = 'terminal.demo.tabTitleTabs';
  first.terminals[0].agentTitle = translate('terminal.demo.tabTitleTabs');
  const review = demoTab(first, { agent: { kind: 'codex', profile: 'codex' }, titleKey: 'terminal.demo.tabTitleProtocol' });
  review.activity = {
    available: true, cpu: 12.4, memory: 190 * 1024 * 1024, processes: 3, shellCwd: `${home}/cialai-platform`,
    foreground: { pid: 4310, name: 'codex', command: 'codex', agent: 'Codex', stopped: false, cwd: `${home}/cialai-platform`, profile: 'codex' },
    agent: 'Codex', profile: 'codex', profileName: null, configDir: null, usage: null,
  };
  review.agentTurn = { state: 'busy', sinceMs: Date.now() - 190000 };
  review.outputAgeMs = 300;
  review.lastOutputAt = Date.now();
  review.jobStartedAt = Date.now() - 190000;
  review.term.write(`$ codex\r\n\r\n• ${translate('terminal.demo.codexReview')}\r\n\x1b[2m  └ cargo test -p cialai-bridge\x1b[0m\r\n`);
  const idle = demoTab(first);
  idle.activity = { available: true, cpu: 0, memory: 6 * 1024 * 1024, processes: 1, foreground: null, agent: null, shellCwd: `${home}/cialai-platform/apps/desktop` };
  idle.outputAgeMs = 900000;
  idle.lastOutputAt = Date.now() - 900000;
  idle.term.write('$ git status --short\r\n M packages/ui/src/terminals/runtime.js\r\n$ ');
  refreshSummary(first);
  first.explorer.git = { isRepo: true, branch: 'main', ahead: 2, behind: 0, changes: [{ path: 'packages/ui/src/terminals/runtime.js', status: 'modified', staged: false, worktree: true }, { path: 'packages/ui/src/views/Terminais.css', status: 'modified', staged: false, worktree: true }, { path: 'docs/arquitetura/04-desktop.md', status: 'untracked', staged: false, worktree: true }] };
  const second = createSession({ cwd: `${home}/site-exemplo`, name: 'site-exemplo', pinned: true, color: 'azul', icon: 'globe', subtitle: translate('terminal.demo.devServer') });
  second.status = 'running';
  second.activity = { available: true, cpu: 0.6, memory: 96 * 1024 * 1024, processes: 2, foreground: { pid: 5100, name: 'node', command: 'npm', agent: null, stopped: false }, agent: null, shellCwd: `${home}/site-exemplo` };
  // Sem sinal proprio, com saida chegando agora: Em execucao.
  second.lastOutputAt = Date.now();
  second.outputAgeMs = 600;
  second.metricsAt = Date.now();
  second.term.write('$ npm run dev\r\n\r\n  VITE v7.3.6  ready in 412 ms\r\n\r\n  ➜  Local:   http://127.0.0.1:5173/\r\n');
  second.jobStartedAt = Date.now() - 3600000;
  const third = createSession({ cwd: `${home}/api-exemplo`, name: 'api-exemplo', color: 'roxo', icon: 'flask', subtitle: translate('terminal.demo.backendTests') });
  third.status = 'running';
  third.activity = { available: true, cpu: 0, memory: 14 * 1024 * 1024, processes: 1, foreground: null, agent: null, shellCwd: `${home}/api-exemplo` };
  // Shell em prompt: Pronto para comando, sem animacao.
  third.lastOutputAt = Date.now() - 400000;
  third.outputAgeMs = 400000;
  third.metricsAt = Date.now();
  third.term.write('$ git pull\r\nAlready up to date.\r\n$ ');
  third.attention = { kind: 'finished', message: translate('terminal.session.finishedNamed', { name: 'pytest' }), at: Date.now() - 60000 };
  // Segunda aba da mesma pasta: Claude Code corrigindo uma rota.
  const login = demoTab(third, { agent: { kind: 'claude', profile: 'claude-main' }, titleKey: 'terminal.demo.tabTitleLogin' });
  login.activity = {
    available: true, cpu: 21.7, memory: 380 * 1024 * 1024, processes: 5, shellCwd: `${home}/api-exemplo`,
    foreground: { pid: 7020, name: 'node', command: 'node', agent: 'Claude Code', stopped: false, cwd: `${home}/api-exemplo`, profile: 'claude-main', profileName: translate('terminal.demo.profileMain'), configDir: '/Users/exemplo/.claude-main' },
    agent: 'Claude Code', profile: 'claude-main', profileName: translate('terminal.demo.profileMain'), configDir: '/Users/exemplo/.claude-main',
    usage: usageFor('Claude Code', 'claude-main'),
  };
  login.agentTurn = { state: 'busy', sinceMs: Date.now() - 95000 };
  login.outputAgeMs = 500;
  login.lastOutputAt = Date.now();
  login.jobStartedAt = Date.now() - 95000;
  login.term.write(`\x1b[2m$ claude\x1b[0m\r\n\r\n\x1b[1m⏺\x1b[0m ${translate('terminal.demo.loginFix')}\r\n\x1b[2m  ⎿  Read 214 lines\x1b[0m\r\n`);
  refreshSummary(third);
  // Codex que ja entregou a resposta e espera a proxima instrucao.
  const codex = createSession({ cwd: `${home}/relatorios`, name: 'relatórios', subtitle: translate('terminal.demo.codexAnswered') });
  codex.status = 'running';
  codex.activity = {
    available: true, cpu: 0.2, memory: 180 * 1024 * 1024, processes: 3, shellCwd: `${home}/relatorios`,
    foreground: { pid: 6120, name: 'codex', command: 'codex', agent: 'Codex', stopped: false, cwd: `${home}/relatorios`, profile: 'codex' },
    agent: 'Codex', profile: 'codex', profileName: null, configDir: null, usage: null,
  };
  codex.agentTurn = { state: 'done', sinceMs: Date.now() - 45000 };
  codex.outputAgeMs = 45000;
  codex.metricsAt = Date.now();
  codex.lastOutputAt = Date.now() - 45000;
  codex.term.write(`$ codex\r\n\r\n${translate('terminal.demo.codexAnswer')}\r\n`);
  const fourth = createSession({ cwd: `${home}/rascunho`, name: 'rascunho', color: 'laranja' });
  fourth.status = 'exited';
  fourth.exitCode = 1;
  fourth.term.write('$ npm test\r\n\x1b[31m✖ 3 tests failed\x1b[0m\r\n');
  fourth.attention = { kind: 'error', message: translate('terminal.session.endedCode', { code: 1 }), at: Date.now() - 5000 };
  const fifth = createSession({ cwd: `${home}/automacoes`, name: 'automações', customName: true });
  fifth.status = 'disconnected';
  state.order = [first.id, second.id, codex.id, third.id, fourth.id, fifth.id];
  state.selectedId = first.id;
}

export function localizeDemo() {
  if (!state.demo) return;
  const usage = state.aiUsage.get('Claude Code|claude-main');
  if (usage) {
    usage.profileName = translate('terminal.demo.profileMain');
    usage.windows = usage.windows.map((window) => ({
      ...window,
      label: translate(window.id === 'five_hour' ? 'terminal.demo.sessionWindow' : 'terminal.demo.weekWindow'),
    }));
  }
  for (const session of state.sessions.values()) {
    // A primeira aba e a que a demonstracao preenche; as outras so mudam de
    // titulo.
    const lead = session.terminals[0];
    session.terminals.forEach((terminal) => {
      if (!terminal.demoTitleKey) return;
      terminal.agentTitle = translate(terminal.demoTitleKey);
      emitSoon({ type: 'terminal', id: terminal.id, sessionId: session.id });
    });
    if (session.cwd.endsWith('/cialai-platform')) {
      session.subtitle = translate('terminal.demo.studioSubtitle');
      if (lead?.activity) {
        lead.activity.profileName = translate('terminal.demo.profileMain');
        lead.activity.usage = usage || null;
        if (lead.activity.foreground) lead.activity.foreground.profileName = translate('terminal.demo.profileMain');
      }
    } else if (session.cwd.endsWith('/site-exemplo')) {
      session.subtitle = translate('terminal.demo.devServer');
    } else if (session.cwd.endsWith('/api-exemplo')) {
      session.subtitle = translate('terminal.demo.backendTests');
      if (lead?.attention) lead.attention = { ...lead.attention, message: translate('terminal.session.finishedNamed', { name: 'pytest' }) };
    } else if (session.cwd.endsWith('/rascunho')) {
      session.attention = { ...session.attention, message: translate('terminal.session.endedCode', { code: 1 }) };
    }
    emitActivity(session);
  }
  emitSessions();
}
