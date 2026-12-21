// SPDX-License-Identifier: Apache-2.0
// Renderiza o SessionCard que vai para producao com o runtime real e uma
// amostra de uso publicada pelo hook, sem PTY, rede ou projeto do usuario.
// O dado de esforco continua chegando na amostra; o card nao pode mostra-lo.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const source = (relative) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

const mocks = {
  renderer: `const off = () => ({dispose(){}}); export class Terminal {
    constructor(options) { this.options=options; this.cols=options.cols; this.rows=options.rows; this.parser={registerOscHandler:off}; this.buffer={active:{}}; }
    onData=off; onBinary=off; onBell=off; onResize(){return {dispose(){}};}
    open(){} loadAddon(addon){addon.term=this;} registerLinkProvider(){return off();} attachCustomKeyEventHandler(){} write(_data,done){done?.();}
    resize(){} reset(){} focus(){} dispose(){}
  } export class FitAddon {fit(){} proposeDimensions(){return {cols:80,rows:24};}} export class SearchAddon {} export class WebglAddon {onContextLoss(){} dispose(){}} export class WebLinksAddon {}`,
  native: `export const isTauri = () => fixture.desktop; export const hasBridge = () => true;
    export const NATIVE_ONLY_MESSAGE = 'macOS'; export const invoke = async () => { throw new Error('sem ponte no gate'); };
    export const listen = async () => () => {}; export const createChannel = async (onmessage) => ({onmessage});
    export const chooseDirectory = async () => null;`,
  downloads: 'export const openExternal = async () => {};',
  theme: 'export const buildTheme = () => ({}); export const terminalFont = () => "mono"; export const watchTheme = () => () => {}; export const watchTerminalTheme = () => () => {};',
  layout: 'export const getLayout = () => ({fontSize:13}); export const subscribeLayout = () => () => {};',
  remote: 'export const state = () => ({status:"connected",features:[]}); export const subscribeState = () => () => {};',
  shell: 'export const isPhone = () => !fixture.desktop; export const onShellLock = () => () => {}; export const isMobileShell = () => false;',
  hooks: 'export const useRuntimeEvents = () => {};',
  ui: 'export const useToast = () => () => {}; export const AppModal = () => null;',
  drag: 'export const wasDragged = () => false;',
};

const bundle = await build({
  entryPoints: [fileURLToPath(new URL('../src/terminals/ui/SessionCard.jsx', import.meta.url))], bundle: true, write: false, format: 'cjs',
  external: ['react', 'react-dom', 'lucide-react'],
  plugins: [{ name: 'session-card-boundaries', setup(api) {
    api.onResolve({ filter: /\.svg\?raw$/ }, ({ path }) => ({ path, namespace: 'glyph' }));
    api.onLoad({ filter: /.*/, namespace: 'glyph' }, () => ({ contents: 'export default "<svg></svg>";', loader: 'js' }));
    api.onResolve({ filter: /./ }, ({ path }) => {
      if (path.startsWith('@xterm/')) return { path: 'renderer', namespace: 'fixture' };
      const key = path.split('/').at(-1)?.replace(/\.jsx?$/, '');
      if (mocks[key]) return { path: key, namespace: 'fixture' };
    });
    api.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({ contents: mocks[path], loader: 'js' }));
  } }],
});

// Amostra publicada pelo hook de linha de estado do Claude Code, com o
// esforco presente como o Rust o publica hoje. A lista `sessions[]` vem como
// o hook a grava, a mais nova primeiro: a conversa desta sessao e a segunda,
// e a primeira e outra conversa na mesma pasta, que o card nao pode mostrar.
const CWD = '/fixture/projeto';
const NOW = Date.now();
// A amostra padrão nasce na hora de cada prova, e não na carga do arquivo:
// com a máquina carregada, uma amostra da carga envelhecia até a prova rodar
// e o card deixava de contar a saída como recente.
const OWN = { sessionId: 'demo', cwd: CWD, model: 'Fable 5.1', effort: 'max', contextUsedPercent: 42, costUsd: 1.83 };
const OTHER = { sessionId: 'other', cwd: CWD, model: 'Opus 5.5', contextUsedPercent: 82, costUsd: 1005 };
function sample({ status = 'running', agentTurn = null, outputAgeMs = null, cpuPercent = 12.5, sampleAt = Date.now() - 300, evidenceSince = NOW - 60_000, agentSessionId = 'demo', sessions = [OTHER, OWN] } = {}) {
  return {
    id: 'fixture', name: 'projeto', status, cwd: CWD, pinned: false, color: null, subtitle: null,
    lastOutputAt: 0, jobStartedAt: null, attention: null,
    agentTurn, outputAgeMs, metricsAt: sampleAt, evidenceSince, spawnToken: null,
    activity: {
      available: true, cpu: cpuPercent, memory: 268435456, agent: 'Claude Code',
      profile: 'claude', profileName: 'claude', configDir: '/fixture/.claude',
      shellCwd: CWD, foreground: { pid: 4242, agent: 'Claude Code', command: 'claude', stopped: false, cwd: CWD, profile: 'claude' },
      agentSessionId,
      usage: {
        agent: 'Claude Code', plan: 'Max', profile: 'claude', model: 'Fable 5.1', updatedAtMs: Date.now(),
        windows: [{ id: 'session', label: 'Sessão', usedPercent: 37, resetsAtMs: null }],
        sessions,
      },
    },
  };
}

function render({ touch = false, session = sample(), menu = true, close = true } = {}) {
  const fixture = { desktop: !touch };
  const context = vm.createContext({
    fixture, console, URLSearchParams, Uint8Array, ArrayBuffer,
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    localStorage: { getItem: () => null, setItem: () => {} },
    window: { location: { search: '' }, addEventListener() {}, devicePixelRatio: 1, matchMedia: () => ({ addEventListener() {}, removeEventListener() {} }) },
    document: { hasFocus: () => true, visibilityState: 'visible', addEventListener() {}, body: { appendChild() {} }, createElement: () => ({ isConnected: true, setAttribute() {}, appendChild() {} }) },
    module: { exports: {} }, exports: {}, require: createRequire(import.meta.url),
  });
  vm.runInContext(bundle.outputFiles[0].text, context);
  const Card = context.module.exports.default;
  return renderToStaticMarkup(React.createElement(Card, {
    session, touch, selected: false, dragging: false, renaming: false,
    onSelect() {}, onMenu: menu ? () => {} : undefined, onClose: close ? () => {} : undefined, onRename() {}, onRenameDone() {},
  }));
}

// Varios cards no mesmo runtime, como na lista de sessoes: um modulo so,
// carregado uma vez, para provar que um card nao le o estado de outro.
function renderMany(sessions) {
  const fixture = { desktop: true };
  const context = vm.createContext({
    fixture, console, URLSearchParams, Uint8Array, ArrayBuffer,
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    localStorage: { getItem: () => null, setItem: () => {} },
    window: { location: { search: '' }, addEventListener() {}, devicePixelRatio: 1, matchMedia: () => ({ addEventListener() {}, removeEventListener() {} }) },
    document: { hasFocus: () => true, visibilityState: 'visible', addEventListener() {}, body: { appendChild() {} }, createElement: () => ({ isConnected: true, setAttribute() {}, appendChild() {} }) },
    module: { exports: {} }, exports: {}, require: createRequire(import.meta.url),
  });
  vm.runInContext(bundle.outputFiles[0].text, context);
  const Card = context.module.exports.default;
  return sessions.map((session) => renderToStaticMarkup(React.createElement(Card, {
    session, touch: false, selected: false, dragging: false, renaming: false,
    onSelect() {}, onMenu() {}, onClose() {}, onRename() {}, onRenameDone() {},
  })));
}

// Sessao Codex na pasta de sempre, com o turno que o Rust publicou para ela.
function codexSession(id, agentTurn) {
  const base = sample({ agentTurn, agentSessionId: null, sessions: [] });
  return {
    ...base, id, name: id,
    activity: {
      ...base.activity, agent: 'Codex', profile: 'codex', profileName: 'codex', configDir: '/fixture/.codex',
      foreground: { pid: 5000, agent: 'Codex', command: 'codex', stopped: false, cwd: CWD, profile: 'codex' },
      agentSessionId: null, usage: null,
    },
  };
}

const EFFORT_WORDS = /Esforço|Esfuerzo|effort|reasoning/i;

test('o erro oferece encerrar acima da falha e mostra o motivo na dica', () => {
  const session = { ...sample({ status: 'error' }), error: 'Pasta não encontrada' };
  const html = render({ session });
  assert.ok(html.indexOf('Encerrar sessão') < html.indexOf('Falha ao abrir'));
  assert.match(html, /title="Pasta não encontrada"/);
  assert.doesNotMatch(render(), /terminais-card__close/);
  assert.doesNotMatch(render({ session, close: false }), /terminais-card__close/);
});

test('o card mostra modelo, uso do plano e contexto no computador e nao mostra esforco', () => {
  const html = render();
  assert.match(html, /terminais-card__model[^>]*>Fable 5\.1</, 'o modelo continua na linha do agente');
  assert.match(html, /terminais-card__plan[^>]*>\s*37\s*%/u, 'a porcentagem da janela do plano continua no card');
  assert.match(html, /Contexto 42\s*%/u, 'a tag de contexto continua no card');
  assert.match(html, /US\$\s*1,83/u, 'o custo estimado continua no card');
  // A entrada mais nova da pasta e de outra conversa: o id decide, nao a pasta.
  assert.doesNotMatch(html, /Opus 5\.5|Contexto 82\s*%|1\.005/u, 'a conversa vizinha na mesma pasta nao entra no card');
  assert.doesNotMatch(html, EFFORT_WORDS, 'nenhum rotulo de esforco pode sobrar no card');
  assert.doesNotMatch(html, />max</, 'o nivel cru de esforco nao pode vazar como texto');
});

/* ── uso casado pelo id da conversa ────────────────────────────────── */

test('id conhecido que o hook ainda nao publicou deixa o card sem modelo, contexto e custo', () => {
  // A conversa existe, mas o hook ainda nao redesenhou: nada e emprestado da
  // outra conversa da pasta nem do modelo do perfil.
  const html = render({ session: sample({ agentSessionId: 'ainda-nao-publicada' }) });
  assert.doesNotMatch(html, /terminais-card__model/, 'sem a entrada propria nao ha modelo');
  assert.doesNotMatch(html, /Contexto/, 'sem a entrada propria nao ha contexto');
  assert.doesNotMatch(html, /US\$/, 'sem a entrada propria nao ha custo');
  assert.match(html, /terminais-card__running/, 'a linha do que esta rodando continua');
  assert.match(html, /terminais-card__plan[^>]*>\s*37\s*%/u, 'o plano e da conta e continua');
});

test('sem id a pasta so decide quando uma unica conversa roda nela', () => {
  const ambiguous = render({ session: sample({ agentSessionId: null, sessions: [OTHER, OWN] }) });
  assert.doesNotMatch(ambiguous, /terminais-card__model/, 'duas conversas na pasta: nenhuma e escolhida');
  assert.doesNotMatch(ambiguous, /Contexto|US\$/, 'nenhum chip de conversa com a pasta ambigua');
  assert.match(ambiguous, /terminais-card__running/);

  const single = render({ session: sample({ agentSessionId: null, sessions: [OWN] }) });
  assert.match(single, /terminais-card__model[^>]*>Fable 5\.1</, 'uma conversa so na pasta e a desta sessao');
  assert.match(single, /Contexto 42\s*%/u);
  assert.match(single, /US\$\s*1,83/u);
});

test('o mesmo card no modo touch tambem nao mostra esforco', () => {
  const html = render({ touch: true });
  assert.match(html, /terminais-card__model[^>]*>Fable 5\.1</);
  assert.match(html, /terminais-card__plan[^>]*>\s*37\s*%/u);
  assert.match(html, /Contexto 42\s*%/u);
  assert.doesNotMatch(html, EFFORT_WORDS);
  // No toque o botao de tres pontos existe, com alvo maior, e abre a folha de
  // acoes em vez do menu ancorado, que nao tem onde ancorar num aparelho.
  assert.match(html, /terminais-card__menu/);
  assert.match(html, /width="20" height="20"/, 'o icone do toque e maior que o do computador');
  assert.doesNotMatch(render({ touch: true, menu: false }), /terminais-card__menu/, 'sem manipulador o botao nao aparece');
});

test('sem amostra do hook a linha do agente some sem quebrar o card', () => {
  const bare = sample();
  bare.activity.usage = null;
  const html = render({ session: bare });
  assert.doesNotMatch(html, /terminais-card__agent-row/);
  assert.match(html, /terminais-card__running/);
  assert.doesNotMatch(html, EFFORT_WORDS);
});

/* ── estado de atividade, EST-01.5 ─────────────────────────────────── */

test('com o turno em andamento o card anima as tres barras', () => {
  const html = render({ session: sample({ agentTurn: { state: 'busy', sinceMs: NOW - 5000 } }) });
  assert.match(html, /terminais-activity/, 'as barras aparecem enquanto o agente processa');
  assert.match(html, /Processando/);
  assert.doesNotMatch(html, /Processo em execução|Recebendo saída/, 'os rotulos de processo sairam do card');
});

test('com a resposta entregue o card para de animar', () => {
  const html = render({ session: sample({ agentTurn: { state: 'done', sinceMs: NOW - 5000 } }) });
  assert.doesNotMatch(html, /terminais-activity/, 'nenhuma barra depois que o turno fechou');
  assert.match(html, /terminais-card__dot--ok/);
  assert.match(html, /Resposta entregue/);
});

test('tres cards Codex na mesma pasta mostram cada um o turno da propria sessao', () => {
  const [busy, done, waiting] = renderMany([
    codexSession('aba1', { state: 'busy', sinceMs: NOW - 4000 }),
    codexSession('aba2', { state: 'done', sinceMs: NOW - 9000 }),
    codexSession('aba3', { state: 'waiting', sinceMs: NOW - 1000, waitingFor: 'permission' }),
  ]);
  assert.match(busy, /Processando/);
  assert.doesNotMatch(busy, /Resposta entregue|Aguardando você/);
  assert.match(done, /Resposta entregue/);
  assert.doesNotMatch(done, /Processando|Aguardando você/);
  assert.match(waiting, /Aguardando você/);
  assert.doesNotMatch(waiting, /Processando|Resposta entregue/);
  // Sem turno publicado, o card nao empresta o de um vizinho na mesma pasta.
  const [quiet] = renderMany([codexSession('aba4', null)]);
  assert.doesNotMatch(quiet, /Processando|Resposta entregue|Aguardando você/);
});

test('o agente que parou para perguntar nao anima e sobe de tom', () => {
  const html = render({ session: sample({ agentTurn: { state: 'waiting', sinceMs: NOW - 1000, waitingFor: 'permission' } }) });
  assert.doesNotMatch(html, /terminais-activity/);
  assert.match(html, /terminais-card__dot--warn/);
  assert.match(html, /Aguardando você/);
});

test('sem sinal proprio, so saida recente anima, e silencio fica em processo aberto', () => {
  const live = render({ session: sample({ outputAgeMs: 200, cpuPercent: 0 }) });
  assert.match(live, /terminais-activity/);
  assert.match(live, /Em execução/);

  const quiet = render({ session: sample({ outputAgeMs: 300_000, cpuPercent: 0 }) });
  assert.doesNotMatch(quiet, /terminais-activity/);
  assert.match(quiet, /Processo aberto/);
  assert.doesNotMatch(quiet, /Resposta entregue/, 'silencio nunca vira concluido');
});

test('amostra de antes da reconexao nao anima o card', () => {
  const html = render({ session: sample({
    agentTurn: { state: 'busy', sinceMs: NOW - 5000 },
    sampleAt: NOW - 90_000, evidenceSince: NOW - 10_000,
  }) });
  assert.doesNotMatch(html, /terminais-activity/);
});

test('o uso do plano no card vem da leitura das contas, igual para os dois provedores', () => {
  const card = source('../src/terminals/ui/SessionCard.jsx');
  const runtime = source('../src/terminals/runtime.js');
  assert.match(card, /sessionPlan\(activity\)/, 'o card pede o plano normalizado ao runtime');
  assert.match(runtime, /export function sessionPlan/);
  const body = runtime.slice(runtime.indexOf('export function sessionPlan'));
  // A leitura das contas vem primeiro: e a unica que serve Claude Code e
  // Codex do mesmo jeito. O arquivo que o proprio agente publica e reserva,
  // e continua sendo o unico com modelo, contexto e custo.
  assert.ok(body.indexOf('accountFor(activity?.profile)') < body.indexOf('activity?.usage'), 'a conta e consultada antes do arquivo do agente');
  assert.match(body, /windowLabel\(window\)/, 'cada percentual sai com o rotulo da janela dele');
  // Sem fracao publicada nao ha numero, e muito menos zero por cento.
  assert.match(body, /Number\.isFinite\(headline\.usedFraction\)/);
});

test('leitura velha do plano fica a vista e apagada, com o aviso na dica', () => {
  const card = source('../src/terminals/ui/SessionCard.jsx');
  assert.match(card, /plan\.stale \? ' is-stale' : ''/);
  assert.match(card, /terminal\.profiles\.stale/);
  const css = source('../src/views/Terminais.css');
  assert.match(css, /\.terminais-card__plan\.is-stale\{opacity:/);
});

/* ── card recolhido ────────────────────────────────────────────────── */

test('recolhido, o card fica com icone, nome, ponto de atividade e o botao de expandir', () => {
  const session = { ...sample(), subtitle: 'servidor de testes', collapsed: true };
  const html = render({ session });
  assert.match(html, /class="terminais-card session-scope[^"]*\bis-collapsed\b/);
  assert.match(html, /terminais-card__name[^>]*>projeto</, 'o nome fica');
  assert.match(html, /terminais-card__expand[^>]*aria-expanded="false"/, 'o botao diz que o card esta recolhido');
  assert.match(html, /Expandir card de projeto/, 'o rotulo nomeia a sessao');
  assert.match(html, /terminais-card__glance/, 'o estado continua a vista num ponto');
  assert.match(html, /terminais-card__menu/, 'o menu de tres pontos continua');
  for (const hidden of ['terminais-card__subtitle', 'terminais-card__running', 'terminais-card__agent-row', 'terminais-card__state', 'terminais-card__metrics']) {
    assert.doesNotMatch(html, new RegExp(hidden), `${hidden} sai do card recolhido`);
  }
});

test('aberto, o card oferece recolher e mostra tudo como antes', () => {
  const html = render();
  assert.doesNotMatch(html, /is-collapsed/);
  assert.match(html, /terminais-card__expand[^>]*aria-expanded="true"/);
  assert.match(html, /Recolher card de projeto/);
  assert.doesNotMatch(html, /terminais-card__glance/, 'aberto, o estado ja tem a linha dele');
  assert.match(html, /terminais-card__state/);
  assert.match(html, /terminais-card__metrics/);
});

test('o celular nao recolhe o card nem mostra o botao', () => {
  const html = render({ touch: true, session: { ...sample(), collapsed: true } });
  assert.doesNotMatch(html, /is-collapsed|terminais-card__expand/);
  assert.match(html, /terminais-card__state/);
});

test('recolher e escolha deste aparelho e nao vai para a apresentacao do Rust', () => {
  const runtime = source('../src/terminals/runtime.js');
  const serialize = runtime.slice(runtime.indexOf('function serializeSession'), runtime.indexOf('let persistTimer'));
  assert.match(serialize, /collapsed: session\.collapsed/, 'o armazenamento local guarda o card recolhido');
  const persisted = runtime.slice(runtime.indexOf('export function persist()'), runtime.indexOf('function rememberRecent'));
  const presentation = persisted.match(/const presentation = \{[^}]*\}/)?.[0] || '';
  assert.ok(presentation, 'a apresentacao continua sendo publicada');
  assert.doesNotMatch(presentation, /collapsed/, 'TerminalPresentation recusa campo desconhecido');
  assert.match(runtime, /export function toggleCollapsed\(id\)/);
  assert.match(runtime, /export function setAllCollapsed\(collapsed\)/);
  assert.match(runtime, /collapsed: getLayout\(\)\.cardsCompact/, 'cards novos seguem a preferencia de nascer recolhidos');
  const layout = source('../src/terminals/layout.js');
  assert.match(layout, /cardsCompact: false/);
  assert.match(layout, /next\.cardsCompact = raw\.cardsCompact === true/);
});

// ── sessão com várias abas ──────────────────────────────────────────────
// O mesmo card com o runtime real, só com `revealTerminal` trocado por um
// espião. O `createElement` do React é embrulhado para guardar os botões dos
// chips e chamar o clique deles sem DOM.
const chipMocks = {
  ...mocks,
  runtime: "export * from 'real-runtime'; export const revealTerminal = (tag) => { fixture.revealed.push(tag); return true; };",
};
// Montado na primeira prova com abas, e não no carregamento: os testes de
// relógio acima medem a idade da amostra a partir do `NOW` do arquivo, e um
// segundo bundle antes deles os faria envelhecer sob carga.
let chipBundle = null;
const buildChipBundle = () => build({
  stdin: {
    contents: `export { default, multiCardKey } from './src/terminals/ui/SessionCard.jsx';
      export { terminalLook, CHIP_LIMIT } from './src/terminals/ui/TerminalChips.jsx';
      export { watchShown, cardEvents, terminalEvents } from './src/terminals/card-watch.js';`,
    resolveDir: fileURLToPath(new URL('..', import.meta.url)), loader: 'js',
  },
  bundle: true, write: false, format: 'cjs', external: ['react', 'react-dom', 'lucide-react'],
  plugins: [{ name: 'session-card-chips', setup(api) {
    api.onResolve({ filter: /^real-runtime$/ }, () => ({ path: fileURLToPath(new URL('../src/terminals/runtime.js', import.meta.url)) }));
    api.onResolve({ filter: /\.svg\?raw$/ }, ({ path }) => ({ path, namespace: 'glyph' }));
    api.onLoad({ filter: /.*/, namespace: 'glyph' }, () => ({ contents: 'export default "<svg></svg>";', loader: 'js' }));
    api.onResolve({ filter: /./ }, ({ path }) => {
      if (path.startsWith('@xterm/')) return { path: 'renderer', namespace: 'fixture' };
      const key = path.split('/').at(-1)?.replace(/\.jsx?$/, '');
      if (chipMocks[key]) return { path: key, namespace: 'fixture' };
    });
    api.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({ contents: chipMocks[path], loader: 'js', resolveDir: fileURLToPath(new URL('..', import.meta.url)) }));
  } }],
});

async function chipModule(fixture) {
  chipBundle ??= await buildChipBundle();
  const base = createRequire(import.meta.url);
  // Botões com `data-terminal-id`, na ordem em que o card os criou.
  const chips = [];
  const patched = { ...React, createElement(type, props, ...children) {
    if (type === 'button' && props?.['data-terminal-id']) chips.push(props);
    return React.createElement(type, props, ...children);
  } };
  const context = vm.createContext({
    fixture, console, URLSearchParams, Uint8Array, ArrayBuffer,
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    localStorage: { getItem: () => null, setItem: () => {} },
    window: { location: { search: '' }, addEventListener() {}, devicePixelRatio: 1, matchMedia: () => ({ addEventListener() {}, removeEventListener() {} }) },
    document: { hasFocus: () => true, visibilityState: 'visible', addEventListener() {}, body: { appendChild() {} }, createElement: () => ({ isConnected: true, setAttribute() {}, appendChild() {} }) },
    module: { exports: {} }, exports: {}, require: (name) => (name === 'react' ? patched : base(name)),
  });
  vm.runInContext(chipBundle.outputFiles[0].text, context);
  return { exports: context.module.exports, chips };
}

async function renderMulti(session, { touch = false, selected = false, collapsed } = {}) {
  const fixture = { desktop: !touch, revealed: [] };
  const { exports, chips } = await chipModule(fixture);
  const picked = [];
  const html = renderToStaticMarkup(React.createElement(exports.default, {
    session: collapsed === undefined ? session : { ...session, collapsed }, touch, selected, dragging: false, renaming: false,
    onSelect: (id) => picked.push(id), onMenu() {}, onClose() {}, onRename() {}, onRenameDone() {},
  }));
  return { html, chips, fixture, picked };
}

// Um terminal da sessão `multi`, no formato que o runtime guarda.
function tab(id, { agent = null, turn = null, cpu = 2, cores = 1, memory = 64 * 1048576, title = '', customTitle = false, status = 'running', attention = null, exitCode = null } = {}) {
  const foreground = agent ? { pid: 1, agent, command: agent.toLowerCase(), stopped: false, cwd: CWD } : null;
  return {
    id, sessionId: 'multi', status, exitCode, cwd: CWD, title, customTitle, attention,
    agentTurn: turn ? { state: turn } : null, jobStartedAt: null, lastOutputAt: 0, outputAgeMs: null,
    metricsAt: null, evidenceSince: null, spawnToken: null,
    activity: { available: true, cpu, cores, memory, agent, foreground, shellCwd: CWD },
  };
}
function multiSession(terminals, activeTerminalId = terminals[0].id, extra = {}) {
  return { id: 'multi', name: 'cialai-platform', cwd: CWD, subtitle: 'Estúdio de terminal', pinned: false, color: null,
    terminals, activeTerminalId, closedTerminals: [], ...extra };
}
const chipLabels = (html) => [...html.matchAll(/<button[^>]*class="terminal-chip[^"]*"[^>]*aria-label="([^"]+)"/g)].map((match) => match[1]);

test('card de um terminal sai igual com ou sem a lista de terminais, sem chips', () => {
  for (const touch of [false, true]) {
    const plain = render({ touch });
    const wrapped = render({ touch, session: { ...sample(), terminals: [sample()], activeTerminalId: 'fixture' } });
    assert.equal(wrapped, plain);
    assert.doesNotMatch(plain, /terminal-chip|terminais-card__who/);
  }
});

test('com várias abas o card mostra o estado da mais urgente, qual aba é e um chip por terminal', async () => {
  const session = multiSession([
    tab('multi', { agent: 'Claude Code', turn: 'busy', cpu: 30, memory: 512 * 1048576, title: 'Abas na sessão', customTitle: true }),
    tab('t_codex', { agent: 'Codex', turn: 'waiting', cpu: 5, memory: 256 * 1048576, title: 'Revisão do protocolo', customTitle: true }),
    tab('t_shell', { cpu: 0.5, memory: 32 * 1048576 }),
  ]);
  const { html } = await renderMulti(session);
  assert.match(html, /terminais-card__status[^>]*>Aguardando você</, 'a aprovação pendente passa na frente do trabalho');
  assert.match(html, /terminais-card__who[\s\S]*?Revisão do protocolo/, 'a linha de baixo diz qual aba');
  assert.ok(html.indexOf('terminais-card__state') < html.indexOf('terminais-card__who'));
  assert.ok(html.indexOf('terminais-card__who') < html.indexOf('terminal-chips'));
  const labels = chipLabels(html);
  assert.equal(labels.length, 3);
  assert.match(labels[0], /^Abas na sessão, /);
  assert.match(labels[1], /^Revisão do protocolo, Aguardando você/);
  assert.match(labels[2], /^projeto, /, 'o terminal sem agente leva o nome da pasta');
  assert.match(html, /terminal-mark terminal-mark--exclaim terminal-chip__badge/, 'a aprovação mostra a exclamação, ABA-17');
  assert.match(html, /class="terminal-arc"/, 'o trabalho mostra o arco na borda do chip');
  assert.doesNotMatch(html, /is-pulse|is-breath|badge--(warn|ok|bad|accent)/, 'nenhum estado troca a cor nem pisca');
  assert.match(html, /<em>CPU<\/em> 36%/, 'CPU soma as abas');
  assert.match(html, /terminais-card__metrics" title="CPU 36%, 0,4 núcleo\nAbas na sessão: CPU 30%, Mem 512 MB\nRevisão do protocolo: CPU 5,0%, Mem 256 MB/, 'a dica diz de qual aba vem o peso, COR-5');
  assert.match(html, /<em>Mem<\/em> 800 MB/, 'memória soma as abas');
  assert.doesNotMatch(html, /terminais-card__running-row|terminais-card__agent-row|terminais-card__close/);
  assert.match(html, /role="group" aria-label="Terminais de cialai-platform"/);
});

test('até cinco chips, e o resto num contador com texto para leitor de tela', async () => {
  const session = multiSession(Array.from({ length: 7 }, (_, index) => tab(index ? `t_${index}` : 'multi')));
  const { html } = await renderMulti(session);
  assert.equal(chipLabels(html).length, 5);
  assert.match(html, /terminal-chips__more[^>]*><span aria-hidden="true">\+2<\/span><span class="sr-only">Mais 2 terminais nesta sessão<\/span>/);
  const six = (await renderMulti(multiSession(Array.from({ length: 6 }, (_, index) => tab(index ? `t_${index}` : 'multi'))))).html;
  assert.match(six, /Mais um terminal nesta sessão/);
});

test('o chip seleciona a sessão e ativa aquela aba, sem passar o clique ao card', async () => {
  const session = multiSession([tab('multi'), tab('t_two', { agent: 'Codex', turn: 'busy' }), tab('t_three')]);
  const { chips, fixture, picked } = await renderMulti(session);
  assert.deepEqual(chips.map((props) => props['data-terminal-id']), ['multi', 't_two', 't_three']);
  let stopped = 0;
  chips[1].onClick({ stopPropagation: () => { stopped += 1; } });
  assert.equal(stopped, 1, 'o clique para no chip');
  assert.deepEqual(fixture.revealed, ['t_two']);
  assert.deepEqual(picked, ['multi']);
  assert.equal(chips[1].type, 'button');
});

test('o chip da aba à vista fica marcado só no card escolhido do computador', async () => {
  const session = multiSession([tab('multi'), tab('t_two')], 't_two');
  assert.match((await renderMulti(session, { selected: true })).html, /terminal-chip--card terminal-chip--idle is-active" data-terminal-id="t_two"[^>]*aria-current="true"/);
  assert.doesNotMatch((await renderMulti(session)).html, /is-active/);
});

test('o card recolhido de uma sessão com várias abas guarda os chips', async () => {
  const session = multiSession([tab('multi'), tab('t_two', { turn: 'waiting', agent: 'Codex' })]);
  const { html } = await renderMulti(session, { collapsed: true });
  assert.match(html, /is-collapsed/);
  assert.equal(chipLabels(html).length, 2);
  assert.doesNotMatch(html, /terminais-card__metrics/);
});

test('a ordem de urgência decide qual terminal o resumo do card mostra', async () => {
  const cases = [
    [[tab('multi', { turn: 'busy', agent: 'Codex' }), tab('t_x', { status: 'exited', exitCode: 1 })], 't_x'],
    [[tab('multi', { status: 'exited', exitCode: 2 }), tab('t_x', { turn: 'waiting', agent: 'Codex' })], 't_x'],
    [[tab('multi'), tab('t_x', { turn: 'busy', agent: 'Claude Code' })], 't_x'],
    [[tab('multi', { turn: 'done', agent: 'Codex' }), tab('t_x', { turn: 'busy', agent: 'Codex' })], 't_x'],
  ];
  for (const [terminals, expected] of cases) {
    const session = multiSession(terminals);
    const { exports } = await chipModule({ desktop: true, revealed: [] });
    assert.equal(exports.multiCardKey(session).split('|')[0], expected);
  }
});

// Conta os redesenhos com a mesma regra dos componentes: cada card assina a
// própria sessão e compara o resumo; cada chip assina o próprio terminal e
// compara o que mostra.
function mountWatchers(exports, sessions) {
  const listeners = new Set();
  const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
  const emit = (event) => { for (const listener of [...listeners]) listener(event); };
  const redraws = new Map();
  const count = (key) => redraws.set(key, (redraws.get(key) || 0) + 1);
  for (const session of sessions) {
    let card = exports.multiCardKey(session);
    exports.watchShown({
      subscribe, matches: exports.cardEvents(session.id, () => session.terminals.length > 1),
      shown: () => exports.multiCardKey(session), rendered: () => card,
      redraw: () => { card = exports.multiCardKey(session); count(`card:${session.id}`); },
    });
    for (const terminal of session.terminals.slice(0, exports.CHIP_LIMIT)) {
      let look = exports.terminalLook(terminal, session.cwd).key;
      exports.watchShown({
        subscribe, matches: exports.terminalEvents(terminal.id),
        shown: () => exports.terminalLook(terminal, session.cwd).key, rendered: () => look,
        redraw: () => { look = exports.terminalLook(terminal, session.cwd).key; count(`chip:${terminal.id}`); },
      });
    }
  }
  return { emit, redraws, total: () => [...redraws.values()].reduce((sum, value) => sum + value, 0) };
}

async function redrawScript(sessionCount, tabsPerSession) {
  const { exports } = await chipModule({ desktop: true, revealed: [] });
  const sessions = Array.from({ length: sessionCount }, (_, s) => ({
    ...multiSession(Array.from({ length: tabsPerSession }, (_, t) => ({ ...tab(t ? `s${s}_t${t}` : `s${s}`, { agent: 'Claude Code', turn: 'busy', cpu: 10 }), sessionId: `s${s}` }))),
    id: `s${s}`, name: `sessao ${s}`,
  }));
  const watch = mountWatchers(exports, sessions);
  const [first] = sessions;
  const working = first.terminals[1];
  // Saída contínua numa aba: o runtime manda o evento do terminal e, no pior
  // caso, o da sessão. Nada do que aparece muda.
  for (let index = 0; index < 200; index += 1) {
    watch.emit({ type: 'terminal', id: working.id, sessionId: first.id });
    watch.emit({ type: 'activity', id: first.id });
  }
  const quiet = watch.total();
  // A aba passa a pedir aprovação: muda o chip dela e o resumo do card.
  working.agentTurn = { state: 'waiting' };
  watch.emit({ type: 'terminal', id: working.id, sessionId: first.id });
  watch.emit({ type: 'activity', id: first.id });
  const changed = Object.fromEntries(watch.redraws);
  // CPU de outra aba sobe: só a soma do card muda, nenhum chip.
  first.terminals[2].activity = { ...first.terminals[2].activity, cpu: 70 };
  watch.emit({ type: 'terminal', id: first.terminals[2].id, sessionId: first.id });
  watch.emit({ type: 'activity', id: first.id });
  return { quiet, changed, after: Object.fromEntries(watch.redraws), working: working.id, session: first.id };
}

test('a saída de uma aba não redesenha os outros chips nem o card vizinho, com N e 10 vezes N terminais', async () => {
  const small = await redrawScript(3, 4);
  const large = await redrawScript(30, 4);
  for (const run of [small, large]) {
    assert.equal(run.quiet, 0, 'saída sem mudança visível não redesenha nada');
    assert.deepEqual(run.changed, { [`chip:${run.working}`]: 1, [`card:${run.session}`]: 1 });
    assert.deepEqual(run.after, { [`chip:${run.working}`]: 1, [`card:${run.session}`]: 2 }, 'a soma de CPU redesenha só o card');
  }
  assert.deepEqual(Object.values(small.after), Object.values(large.after), 'dez vezes mais terminais, os mesmos redesenhos');
});

test('o card de um terminal segue redesenhando a cada atividade da própria sessão, como antes', async () => {
  const { exports } = await chipModule({ desktop: true, revealed: [] });
  const matches = exports.cardEvents('fixture', () => false);
  assert.equal(matches({ type: 'activity', id: 'fixture' }), 'always');
  assert.equal(matches({ type: 'sessions' }), 'always');
  assert.equal(matches({ type: 'terminals', id: 'fixture' }), 'always');
  assert.equal(matches({ type: 'activity', id: 'outra' }), false);
  assert.equal(matches({ type: 'terminal', id: 'fixture' }), false, 'o card não assina o terminal');
  assert.equal(exports.cardEvents('fixture', () => true)({ type: 'activity', id: 'fixture' }), 'compare');
});
