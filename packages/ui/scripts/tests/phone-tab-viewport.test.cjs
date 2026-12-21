// SPDX-License-Identifier: Apache-2.0
// Trocar de aba no celular solta na hora a concessão de vista da aba anterior,
// para o computador recuperar o tamanho dela, e pede a da aba nova. Roda o
// runtime real, com PTY e renderizador em memória, no modo do celular.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('esbuild');

const mocks = {
  native: `export const isTauri = () => false; export const hasBridge = () => true;
    export const NATIVE_ONLY_MESSAGE = 'macOS'; export const invoke = (cmd, args) => fixture.invoke(cmd, args);
    export const listen = async () => () => {}; export const createChannel = async (onmessage) => ({ onmessage });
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
  remote: 'export const state = () => ({ status: "connected", features: ["terminal-mobile-v1"] }); export const subscribeState = () => () => {};',
  shell: 'export const isPhone = () => true; export const onShellLock = () => () => {}; export const isMobileShell = () => false;',
  'alert-sound': 'export const notifyTerminalEvent = () => Promise.resolve(null); export const stopAlertSoundFor = () => {};',
};

let bundled = null;
async function runtimeSource() {
  if (!bundled) {
    bundled = await build({
      entryPoints: [path.join(__dirname, '../../src/terminals/runtime.js')], bundle: true, write: false, format: 'iife', globalName: 'runtime',
      plugins: [{ name: 'phone-tab-boundaries', setup(api) {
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
  const fixture = {
    calls: [],
    alive: [{ id: 1, pid: 1001, tag: 'sessao', cwd: '/fixture/projeto', cols: 120, rows: 32, view: { id: 1, owner: 'local', leaseId: 1, revision: 1, cols: 120, rows: 32 } }],
    async invoke(cmd, args) {
      this.calls.push({ cmd, args });
      if (cmd === 'pty_list') return this.alive.map((item) => ({ ...item }));
      if (cmd === 'pty_attach') { const info = this.alive.find((item) => item.id === args.id); if (!info) throw new Error('exited'); return { ...info }; }
      if (cmd === 'pty_spawn') { const id = Math.max(0, ...this.alive.map((item) => item.id)) + 1; const info = { id, pid: 1000 + id, tag: args.tag, cwd: args.cwd, cols: 120, rows: 32, ...(args.session ? { session: args.session } : {}), view: { id, owner: 'local', leaseId: 1, revision: 1, cols: 120, rows: 32 } }; this.alive.push(info); return { ...info }; }
      if (cmd === 'pty_view_claim' || cmd === 'pty_view_renew') { const info = this.alive.find((item) => item.id === args.id); info.view = { id: args.id, cols: args.cols, rows: args.rows, owner: 'remote', leaseId: (info.view?.leaseId || 0) + 1, revision: (info.view?.revision || 0) + 1 }; return { ...info.view }; }
      if (cmd === 'pty_presentation') return 1;
      if (cmd === 'pty_metrics' || cmd === 'ai_usage' || cmd === 'agent_profiles') return [];
      if (cmd === 'pty_saved') return null;
      if (cmd === 'pty_view_release' || cmd === 'pty_write' || cmd === 'pty_prune' || cmd === 'pty_forget' || cmd === 'pty_kill') return undefined;
      throw new Error(`chamada inesperada: ${cmd}`);
    },
  };
  const timers = new Map();
  let next = 0;
  const context = vm.createContext({
    fixture, console, URLSearchParams, Uint8Array, ArrayBuffer, Date, CustomEvent: class CustomEvent {},
    setTimeout: (fn, ms) => { next += 1; timers.set(next, fn); return next; }, clearTimeout: (id) => timers.delete(id),
    setInterval: () => 0, clearInterval: () => {},
    performance: { now: () => 0 },
    localStorage: { getItem: () => null, setItem: () => {} },
    window: { location: { search: '' }, addEventListener() {}, devicePixelRatio: 1, innerWidth: 390, matchMedia: () => ({ addEventListener() {}, removeEventListener() {} }), setInterval: () => 0, clearInterval: () => {} },
    document: { hasFocus: () => true, visibilityState: 'visible', addEventListener() {}, body: { appendChild() {} }, createElement: () => ({ isConnected: true, setAttribute() {}, appendChild(child) { child.parentElement = this; } }) },
  });
  vm.runInContext(await runtimeSource(), context);
  return { runtime: context.runtime, fixture };
}
const settle = async () => { for (let index = 0; index < 40; index += 1) await Promise.resolve(); };
const host = () => ({ getBoundingClientRect: () => ({ width: 350, height: 480, bottom: 480 }), appendChild(child) { child.parentElement = this; } });
const viewCalls = (fixture) => fixture.calls.filter((call) => call.cmd.startsWith('pty_view_')).map((call) => [call.cmd, call.args.id]);

test('trocar de aba no celular solta na hora a vista da anterior e pede a da nova', async () => {
  const { runtime, fixture } = await phone();
  await runtime.hydrate(); await settle();
  const tag = runtime.openTerminal('sessao', { activate: false }); await settle();
  const first = runtime.getTerminal('sessao');
  const second = runtime.getTerminal(tag);
  runtime.hostTerminal('sessao', host()); await settle();
  assert.equal(first.viewport.owned, true, 'a aba à vista tem a concessão');
  fixture.calls.length = 0;

  runtime.activateTerminal(tag);
  // Sem esperar relógio: a devolução sai na mesma volta da troca.
  assert.deepEqual(viewCalls(fixture)[0], ['pty_view_release', first.ptyId]);
  await settle();
  assert.equal(first.viewport.owned, false);
  assert.deepEqual(viewCalls(fixture), [['pty_view_release', first.ptyId], ['pty_view_claim', second.ptyId]]);

  // A página remonta o terminal pela tag: soltar o antigo e hospedar o novo
  // não repetem a devolução nem pedem a vista da aba que saiu.
  runtime.releaseTerminal('sessao');
  runtime.hostTerminal(tag, host()); await settle();
  const after = viewCalls(fixture);
  assert.equal(after.filter(([cmd, id]) => cmd === 'pty_view_release' && id === first.ptyId).length, 1);
  assert.equal(after.some(([cmd, id]) => cmd === 'pty_view_claim' && id === first.ptyId), false);
  assert.equal(second.viewport.owned, true);
});
