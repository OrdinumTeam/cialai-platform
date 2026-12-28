// SPDX-License-Identifier: Apache-2.0
// Botão de mudo da barra do topo, ABA-24: lugar, nome para o leitor de tela e
// o clique que muda só o interruptor geral.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const { build } = require('esbuild');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const entry = path.resolve(__dirname, '../../src/desktop/AlertMuteButton.jsx');

async function load(enabled) {
  const result = await build({
    entryPoints: [entry],
    bundle: true, write: false, format: 'cjs', external: ['react', 'react-dom', 'lucide-react'],
    plugins: [{ name: 'mute-boundaries', setup(api) {
      const mocks = {
        ui: 'export const useToast = () => globalThis.fixture.notify;',
        'alert-sound': `export const alertSoundEnabled = () => globalThis.fixture.enabled;
          export const readAlertPreferences = () => null;
          export const subscribeAlertPreferences = () => () => {};
          export const setAlertSoundEnabled = (value) => globalThis.fixture.set(value);`,
      };
      api.onResolve({ filter: /\.(js|jsx)$/ }, ({ path: imported }) => {
        const key = imported.split('/').at(-1).replace(/\.jsx?$/, '');
        return mocks[key] ? { path: key, namespace: 'fixture' } : undefined;
      });
      api.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path: key }) => ({ contents: mocks[key], loader: 'js' }));
    } }],
  });
  const calls = [];
  const notices = [];
  const context = vm.createContext({
    module: { exports: {} }, exports: {}, require: createRequire(__filename), console,
    fixture: { enabled, notify: (...args) => notices.push(args), set: async (value) => { calls.push(value); if (context.fixture.fail) throw new Error('disco cheio'); return value; } },
  });
  context.globalThis = context;
  vm.runInContext(result.outputFiles[0].text, context);
  const Button = context.module.exports.default;
  // O clique sem DOM: o componente devolve o elemento e o teste chama o onClick.
  let element = null;
  const Probe = () => { element = Button(); return element; };
  const markup = renderToStaticMarkup(React.createElement(Probe));
  return { markup, click: () => element.props.onClick(), calls, notices, context };
}

test('com som o botão oferece silenciar; no mudo, ligar', async () => {
  const on = await load(true);
  assert.match(on.markup, /class="mac-tool"/);
  assert.match(on.markup, /aria-pressed="false"/);
  assert.match(on.markup, /aria-label="Silenciar avisos"/);
  assert.match(on.markup, /title="Silenciar avisos"/);
  assert.match(on.markup, /lucide-volume-2|lucide-volume2/);
  on.click();
  assert.deepEqual(on.calls, [false]);

  const off = await load(false);
  assert.match(off.markup, /aria-pressed="true"/);
  assert.match(off.markup, /aria-label="Ligar o som dos avisos"/);
  assert.match(off.markup, /lucide-volume-x|lucide-volume-off/);
  off.click();
  assert.deepEqual(off.calls, [true]);
});

test('antes de ler as preferências o botão espera, sem mostrar mudo', async () => {
  const { markup } = await load(null);
  assert.match(markup, /disabled=""/);
  assert.match(markup, /aria-pressed="false"/);
});

test('gravação que falha avisa na tela', async () => {
  const button = await load(true);
  button.context.fixture.fail = true;
  button.click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(button.notices.length, 1);
  assert.match(button.notices[0][0], /disco cheio/);
});

test('na barra do topo ele fica entre o tema e a engrenagem', () => {
  const toolbar = readFileSync(path.resolve(__dirname, '../../src/desktop/Toolbar.jsx'), 'utf8');
  const theme = toolbar.indexOf("desktop.appearance.light");
  const mute = toolbar.indexOf('<AlertMuteButton />');
  const gear = toolbar.indexOf("title={translate('desktop.preferences.title')}");
  assert.ok(theme > 0 && theme < mute && mute < gear);
});
