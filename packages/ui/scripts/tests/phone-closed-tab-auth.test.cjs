// SPDX-License-Identifier: Apache-2.0
// O celular nunca repete sozinho uma ação que pede autorização, e a aba vista
// fechada em outro cliente não faz o celular pedir a largura do computador
// para a vizinha. Roda o runtime real no modo do celular, com a política de
// autorização real do protocolo na frente do computador em memória.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('esbuild');

const mocks = {
  native: `export const isTauri = () => false; export const hasBridge = () => true;
    export const NATIVE_ONLY_MESSAGE = 'macOS'; export const invoke = (cmd, args) => fixture.invoke(cmd, args);
    export const listen = async (event, handler) => { fixture.listeners[event] = handler; return () => {}; };
    export const createChannel = async (onmessage) => ({ onmessage });
    export const chooseDirectory = async () => null;`,
  renderer: `const off = () => ({ dispose() {} }); export class Terminal {
    constructor(options) { this.options = options; this.cols = options.cols; this.rows = options.rows; this.parser = { registerOscHandler: off }; this.buffer = { active: { type: 'normal' } }; this.modes = { mouseTrackingMode: 'none' }; }
    onData = off; onBinary = off; onTitleChange = off; onBell = off; onResize() { return { dispose() {} }; }
    open(parent) { this.element = { isConnected: true, parentElement: parent, addEventListener() {}, removeEventListener() {}, querySelector: () => null, dispatchEvent() {} }; }
    loadAddon(addon) { addon.term = this; } registerLinkProvider() { return off(); } attachCustomKeyEventHandler() {}
    write(_data, done) { done?.(); } resize(cols, rows) { this.cols = cols; this.rows = rows; } reset() {} focus() {} blur() {} dispose() {} refresh() {} scrollLines() {} scrollToBottom() {} onRender() { return { dispose() {} }; }
  } export class FitAddon { fit() { this.term.resize(45, 28); } proposeDimensions() { return { cols: 45, rows: 28 }; } }
  export class SearchAddon {} export class WebglAddon { onContextLoss() {} dispose() {} } export class WebLinksAddon {}`,
  downloads: 'export const openExternal = async () => {};',
  theme: 'export const buildTheme = () => ({}); export const terminalFont = () => "mono"; export const watchTheme = () => () => {}; export const watchTerminalTheme = () => () => {};',
  layout: 'export const getLayout = () => ({ fontSize: 13 }); export const subscribeLayout = () => () => {};',
  remote: 'export const state = () => fixture.remote; export const subscribeState = (fn) => { fixture.remoteSubs.push(fn); return () => {}; };',
  shell: 'export const isPhone = () => true; export const onShellLock = (fn) => { fixture.lockSubs.push(fn); return () => {}; }; export const isMobileShell = () => true;',
  'alert-sound': 'export const notifyTerminalEvent = () => Promise.resolve(null); export const stopAlertSoundFor = () => {};',
};

let bundled = null;
async function runtimeSource() {
  if (!bundled) {
    // CIALAI_RUNTIME_SOURCE troca o código do runtime, para provar que o teste
    // falha numa versão anterior; o padrão é o arquivo do repositório.
    const dir = path.join(__dirname, '../../src/terminals');
    const alternative = process.env.CIALAI_RUNTIME_SOURCE;
    bundled = await build({
      ...(alternative
        ? { stdin: { contents: require('node:fs').readFileSync(alternative, 'utf8'), resolveDir: dir, sourcefile: 'runtime.js' } }
        : { entryPoints: [path.join(dir, 'runtime.js')] }),
      bundle: true, write: false, format: 'iife', globalName: 'runtime',
      plugins: [{ name: 'phone-boundaries', setup(api) {
        api.onResolve({ filter: /./ }, ({ path: request }) => {
          if (request.startsWith('@xterm/')) return { path: 'renderer', namespace: 'fixture' };
          const key = request.split('/').at(-1)?.replace(/\.js$/, '');
          if (mocks[key]) return { path: key, namespace: 'fixture' };
        });
        api.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path: key }) => ({ contents: mocks[key], loader: 'js' }));
      } }],
    });
  }
  return bundled.outputFiles[0].text;
}

async function phone() {
  const { createSensitiveAuthorizer } = await import('@cialai/protocol/sensitive');
  const fixture = {
    calls: [], prompts: [], listeners: {}, remoteSubs: [], lockSubs: [], screen: Promise.resolve(), unlocked: false,
    remote: { status: 'connected', features: ['terminal-mobile-v1'] },
    // A pessoa responde a cada pedido de autorização.
    answer: () => true,
    alive: [
      { id: 1, pid: 1001, tag: 's_beta', cwd: '/p/beta', cols: 120, rows: 32, presentation: { revision: 3, name: 'beta', order: 0 }, view: { id: 1, owner: 'local', leaseId: 1, revision: 1, cols: 120, rows: 32 } },
      { id: 2, pid: 1002, tag: 't_dois', cwd: '/p/beta', cols: 120, rows: 32, presentation: { revision: 4, name: 'beta', order: 0, session: 's_beta', tabOrder: 1 }, view: { id: 2, owner: 'local', leaseId: 1, revision: 1, cols: 120, rows: 32 } },
    ],
    async invoke(cmd, args) {
      this.current = `${cmd}#${args?.id ?? ''}`;
      await authorizer.authorize(cmd, args);
      this.calls.push({ cmd, args });
      if (cmd === 'pty_list') return this.alive.map((item) => ({ ...item }));
      if (cmd === 'pty_attach') { const info = this.alive.find((item) => item.id === args.id); if (!info) throw new Error('exited'); return { ...info }; }
      if (cmd === 'pty_spawn') throw new Error('spawn não esperado');
      if (cmd === 'pty_view_claim' || cmd === 'pty_view_renew') { const info = this.alive.find((item) => item.id === args.id); if (!info) throw new Error('exited'); info.view = { id: args.id, cols: args.cols, rows: args.rows, owner: 'remote', leaseId: (info.view?.leaseId || 0) + 1, revision: (info.view?.revision || 0) + 1 }; return { ...info.view }; }
      if (cmd === 'pty_presentation') return 9;
      if (cmd === 'pty_metrics' || cmd === 'ai_usage' || cmd === 'agent_profiles') return [];
      if (cmd === 'pty_saved') return null;
      if (cmd === 'pty_view_release' || cmd === 'pty_write' || cmd === 'pty_prune' || cmd === 'pty_forget' || cmd === 'pty_kill') return undefined;
      throw new Error(`chamada inesperada: ${cmd}`);
    },
  };
  const authorizer = createSensitiveAuthorizer({
    // Como o app: um pedido por vez na tela, e a sessão autorizada não pede
    // de novo até o bloqueio. A resposta pode demorar, como a pessoa diante
    // do pedido.
    requireSensitive: (level, reason) => {
      const ask = async () => {
        if (level === 'session' && fixture.unlocked) return;
        fixture.prompts.push(`${reason}:${fixture.current}`);
        if (!(await fixture.answer(level, reason))) throw new Error('Ação cancelada');
        if (level === 'session') fixture.unlocked = true;
      };
      const turn = fixture.screen.then(ask);
      fixture.screen = turn.catch(() => {});
      return turn;
    },
    onLock: (fn) => { fixture.lockSubs.push(() => { fixture.unlocked = false; fn(); }); return () => {}; },
  });
  const timers = new Map();
  let next = 0;
  const intervals = [];
  const context = vm.createContext({
    fixture, console, URLSearchParams, Uint8Array, ArrayBuffer, Date, CustomEvent: class CustomEvent {},
    setTimeout: (fn) => { next += 1; timers.set(next, fn); return next; }, clearTimeout: (id) => timers.delete(id),
    setInterval: (fn) => { intervals.push(fn); return intervals.length; }, clearInterval: () => {},
    performance: { now: () => 0 },
    localStorage: { getItem: () => null, setItem: () => {} },
    window: { location: { search: '' }, addEventListener() {}, devicePixelRatio: 1, innerWidth: 390, matchMedia: () => ({ addEventListener() {}, removeEventListener() {} }), setInterval: (fn) => { intervals.push(fn); return intervals.length; }, clearInterval: () => {} },
    document: { hasFocus: () => true, visibilityState: 'visible', addEventListener() {}, body: { appendChild() {} }, createElement: () => ({ isConnected: true, setAttribute() {}, appendChild(child) { child.parentElement = this; } }) },
  });
  vm.runInContext(await runtimeSource(), context);
  // Roda os relógios pendentes, como o laço de varredura e o persist.
  const tick = async (rounds = 3) => {
    for (let round = 0; round < rounds; round += 1) {
      const due = [...timers.entries()]; timers.clear();
      due.forEach(([, fn]) => fn());
      await settle();
    }
  };
  // Uma volta do laço de varredura de 3 s, com o persist que vem depois.
  const poll = async () => { intervals.forEach((fn) => fn()); await settle(); await tick(); };
  const reconnect = async () => {
    fixture.remote = { status: 'reconnecting' };
    fixture.remoteSubs.forEach((fn) => fn(fixture.remote));
    fixture.remote = { status: 'connected', features: ['terminal-mobile-v1'] };
    fixture.remoteSubs.forEach((fn) => fn(fixture.remote));
    await settle(); await tick();
  };
  // A sessão beta com as duas abas, aberta na segunda, como o celular fica
  // depois de a pessoa tocar nela.
  const open = async () => {
    await context.runtime.hydrate(); await settle(); await tick();
    context.runtime.selectSession('s_beta');
    context.runtime.activateTerminal('t_dois');
    context.runtime.hostTerminal('t_dois', host()); await settle(); await tick();
    fixture.prompts.length = 0;
    fixture.calls.length = 0;
    fixture.unlocked = false;
  };
  return { runtime: context.runtime, fixture, tick, poll, reconnect, open };
}
const settle = async () => { for (let index = 0; index < 60; index += 1) await Promise.resolve(); };
const host = () => ({ getBoundingClientRect: () => ({ width: 350, height: 480, bottom: 480 }), appendChild(child) { child.parentElement = this; } });


const claims = (fixture) => fixture.calls.filter((call) => call.cmd === 'pty_view_claim').map((call) => call.args.id);

test('a reconexão não pede de novo para publicar a apresentação que o computador já tem', async () => {
  const { fixture, poll, reconnect, open } = await phone();
  await open();
  // Volta do fundo: a casca bloqueou e a conexão caiu e voltou. A pessoa
  // recusaria qualquer pedido.
  fixture.lockSubs.forEach((fn) => fn());
  fixture.answer = () => false;
  await reconnect();
  for (let round = 0; round < 4; round += 1) await poll();
  assert.deepEqual(fixture.prompts.filter((prompt) => prompt.startsWith('computer_change')), []);
});

test('cancelar a autorização de uma mudança encerra o pedido: ele não volta sozinho', async () => {
  const { runtime, fixture, poll, open } = await phone();
  await open();
  fixture.answer = () => false;
  runtime.renameSession('s_beta', 'beta nova'); await settle();
  await poll();
  const asked = fixture.prompts.filter((prompt) => prompt.startsWith('computer_change'));
  assert.ok(asked.length >= 1, 'o gesto de renomear pede a autorização');
  for (let round = 0; round < 4; round += 1) await poll();
  assert.equal(fixture.prompts.filter((prompt) => prompt.startsWith('computer_change')).length, asked.length, 'depois de cancelar, nenhuma varredura pede de novo');
  assert.equal(fixture.calls.some((call) => call.cmd === 'pty_presentation'), false);
  // A página volta ao nome que o computador tem, sem recarregar, COR-4.
  assert.equal(runtime.getSession('s_beta').name, 'beta', 'o nome recusado sai da tela');
  // Um gesto novo pede de novo, e autorizado chega ao computador.
  fixture.answer = () => true;
  runtime.renameSession('s_beta', 'beta de novo'); await settle();
  await poll();
  assert.equal(fixture.calls.filter((call) => call.cmd === 'pty_presentation').length >= 1, true);
});

test('a aba vista fechada pelo computador leva à vizinha sem pedir a largura dela', async () => {
  const { runtime, fixture, tick, poll, open } = await phone();
  await open();
  // O computador fecha a aba 2; a morte pedida por outro cliente chega.
  fixture.alive = fixture.alive.filter((item) => item.id !== 2);
  fixture.listeners['pty://exit']?.({ id: 2, code: 0, requested: true });
  await tick();
  await poll(); await poll();
  const session = runtime.getSession('s_beta');
  assert.deepEqual([...session.terminals].map((terminal) => terminal.id), ['s_beta']);
  assert.equal(session.activeTerminalId, 's_beta');
  assert.deepEqual(claims(fixture), [], 'nenhuma concessão de largura sem gesto');
  assert.deepEqual(fixture.prompts, [], 'nada pede autorização sozinho');
  // A página remonta o terminal pela tag: hospedar de novo também não pede.
  runtime.hostTerminal('s_beta', host()); await settle(); await tick();
  assert.deepEqual(claims(fixture), []);
  // O gesto da pessoa na aba assume o terminal, como ao abrir uma sessão.
  await runtime.requestTerminalControl('s_beta'); await settle();
  assert.deepEqual(claims(fixture), [1]);
  assert.deepEqual(fixture.prompts, ['terminal_input:pty_view_claim#1']);
});

test('trocar de aba por gesto continua pedindo a vista da aba nova', async () => {
  const { runtime, fixture, open } = await phone();
  await open();
  runtime.activateTerminal('s_beta'); await settle();
  assert.deepEqual(claims(fixture), [1]);
});

test('com o pedido aberto na tela, as varreduras não mandam outro igual, e cancelar não revela outro', async () => {
  const { runtime, fixture, poll, open } = await phone();
  await open();
  const waiting = [];
  fixture.answer = () => new Promise((resolve) => waiting.push(resolve));
  const asked = () => fixture.prompts.filter((prompt) => prompt.startsWith('computer_change')).length;
  const published = () => fixture.calls.filter((call) => call.cmd === 'pty_presentation');
  runtime.renameSession('s_beta', 'beta nova'); await settle();
  // A pessoa demora diante do pedido: várias varreduras passam.
  for (let round = 0; round < 6; round += 1) await poll();
  assert.equal(asked(), 1, 'um pedido só, mesmo com duas abas e seis varreduras');
  assert.equal(waiting.length, 1);
  // Cancelar encerra o pedido: nada aparece em seguida nem nas varreduras.
  waiting.shift()(false); await settle();
  for (let round = 0; round < 6; round += 1) await poll();
  assert.equal(asked(), 1, 'cancelar não revela outro pedido');
  assert.equal(waiting.length, 0);
  assert.deepEqual(published(), []);
  // Um nome novo pede uma vez e, autorizado, chega ao computador nas duas abas.
  runtime.renameSession('s_beta', 'beta de novo'); await settle();
  for (let round = 0; round < 3; round += 1) await poll();
  assert.equal(asked(), 2);
  assert.equal(waiting.length, 1);
  waiting.shift()(true); await settle();
  for (let round = 0; round < 3; round += 1) await poll();
  assert.equal(asked(), 2, 'a outra aba sai sem pedir de novo, com a sessão já autorizada');
  assert.deepEqual(published().map((call) => [call.args.id, call.args.presentation.name]), [[1, 'beta de novo'], [2, 'beta de novo']]);
  for (let round = 0; round < 3; round += 1) await poll();
  assert.equal(published().length, 2, 'publicada, não sai de novo');
});
