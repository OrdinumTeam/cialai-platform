// SPDX-License-Identifier: Apache-2.0
// Menu de ações de terminal no celular: os itens e os manipuladores. O card no
// modo toque desligava todo caminho para essas ações; aqui elas voltam pelo
// botão de três pontos e pelo toque longo.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const source = (relative) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

const mocks = {
  runtime: `export const SESSION_COLORS=[{id:'azul',light:'#1a4fa0',dark:'#4a8ae6'},{id:'verde',light:'#1f9d5b',dark:'#3ccf76'}];
    export const canMoveSession=(id,delta)=>fixture.canMove(id,delta);`,
  // A folha mostra o conteúdo direto, sem o MUI, para o tom da sessão aparecer.
  dialogs: `import React from 'react'; export const Sheet=({children})=>React.createElement('section',{className:'sheet'},children);`,
  ui: `export const useToast=()=>()=>{};`,
  files: `export const shortPath=(path)=>path;`,
};

const bundle = await build({
  entryPoints: [fileURLToPath(new URL('../src/terminals/ui/PhoneSessionMenu.jsx', import.meta.url))],
  bundle: true, write: false, format: 'cjs', external: ['react', 'react-dom', 'lucide-react'],
  plugins: [{ name: 'menu-boundaries', setup(api) {
    api.onResolve({ filter: /\.(js|jsx)$/ }, ({ path }) => {
      const key = path.split('/').at(-1).replace(/\.jsx?$/, '');
      if (mocks[key]) return { path: key, namespace: 'fixture' };
    });
    api.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({ contents: mocks[path], loader: 'js' }));
  } }],
});

function load({ canMove = () => true } = {}) {
  const context = vm.createContext({
    fixture: { canMove }, console,
    module: { exports: {} }, exports: {}, require: createRequire(import.meta.url),
    window: { innerHeight: 852 }, document: { documentElement: { lang: 'pt-BR', dataset: {} } },
    localStorage: { getItem: () => null, setItem: () => {} },
  });
  vm.runInContext(bundle.outputFiles[0].text, context);
  return context.module.exports;
}

const session = { id: 's1', name: 'Projeto', subtitle: '', pinned: false, status: 'running', cwd: '/fixture/projeto' };

test('o menu traz as dez ações do computador que fazem sentido no celular', () => {
  const { menuItems } = load();
  const kinds = [...menuItems(session).map((item) => item.kind)];
  assert.deepEqual(kinds, [
    'rename', 'subtitle', 'color', 'pin', 'up', 'down', 'tab', 'clone', 'launch', 'directory', 'copy', 'restart', 'close',
  ]);
  // Nova aba é o caminho da segunda aba; sessão de Broto tem um terminal só.
  assert.ok(!menuItems({ ...session, deviceId: 'broto-1' }).some((item) => item.kind === 'tab'));
  // O que só existe no computador fica de fora.
  for (const absent of ['browser', 'browser-stop', 'finder']) {
    assert.ok(!kinds.includes(absent), `${absent} não pode aparecer no celular`);
  }
});

test('mover para cima e para baixo desabilitam nos extremos da lista', () => {
  const { menuItems } = load({ canMove: (_id, delta) => delta > 0 });
  const items = Object.fromEntries(menuItems(session).map((item) => [item.kind, item]));
  assert.equal(items.up.disabled, true, 'a primeira sessão não sobe');
  assert.equal(items.down.disabled, false);
});

test('trocar a pasta exige sessão viva, porque a ação encerra o processo', () => {
  const { menuItems } = load();
  const running = Object.fromEntries(menuItems(session).map((item) => [item.kind, item]));
  assert.equal(running.directory.disabled, false);
  const dead = Object.fromEntries(menuItems({ ...session, status: 'exited' }).map((item) => [item.kind, item]));
  assert.equal(dead.directory.disabled, true);
});

test('os rótulos acompanham o estado da sessão', () => {
  const { menuItems } = load();
  const label = (list, kind) => list.find((item) => item.kind === kind).label;
  assert.equal(label(menuItems(session), 'pin'), 'Fixar no topo');
  assert.equal(label(menuItems({ ...session, pinned: true }), 'pin'), 'Desafixar do topo');
  assert.equal(label(menuItems(session), 'subtitle'), 'Definir subtítulo…');
  assert.equal(label(menuItems({ ...session, subtitle: 'Plantão' }), 'subtitle'), 'Editar subtítulo…');
  assert.equal(menuItems(null).length, 0);
});

test('cada ação do menu tem manipulador na tela do celular', () => {
  const { menuItems } = load();
  const workbench = source('../src/terminals/ui/PhoneWorkbench.jsx');
  const action = workbench.slice(workbench.indexOf('async function runSessionAction'), workbench.indexOf('async function endSession'));
  for (const item of menuItems(session)) {
    assert.match(action, new RegExp(`kind === '${item.kind}'`), `ação sem manipulador: ${item.kind}`);
  }
  // Renomear e subtítulo passam pelo diálogo de nome, não tocam no processo.
  assert.match(action, /setNameRequest\(\{ kind: 'rename'/);
  assert.match(action, /setNameRequest\(\{ kind: 'subtitle'/);
  assert.doesNotMatch(action.slice(0, action.indexOf("kind === 'color'")), /restart|closeSession|pty_kill/);
  // Abrir outra sessão na mesma pasta usa o cwd da sessão, e a existente segue.
  assert.match(action, /kind === 'clone'.*openSession\(session\.cwd\)/);
});

test('o card no toque abre o menu pelo botão de três pontos e pelo toque longo', () => {
  const card = source('../src/terminals/ui/SessionCard.jsx');
  assert.match(card, /const LONG_PRESS_MS = 500;/);
  assert.match(card, /onPointerDown=\{touch && onMenu \?/);
  for (const cancel of ['onPointerMove', 'onPointerUp', 'onPointerCancel']) {
    assert.match(card, new RegExp(`${cancel}=\\{touch && onMenu \\? cancelLongPress`), `${cancel} precisa cancelar o toque longo`);
  }
  // O botão existe nos dois modos; no toque ele abre a folha em vez do menu
  // ancorado, que não tem onde ancorar num aparelho.
  assert.match(card, /if \(touch\) \{ onMenu\(session, \{ touch: true \}\); return; \}/);
  assert.doesNotMatch(card, /\{!touch && <button/);
});

test('a folha agrupa as ações em quatro blocos, com as destrutivas no fim', () => {
  const { menuGroups, menuItems } = load();
  // Os objetos nascem em outro contexto do vm; o JSON tira o protótipo de lá.
  const groups = JSON.parse(JSON.stringify(menuGroups(session).map((group) => ({ id: group.id, items: group.items.map((item) => ({ kind: item.kind, danger: item.danger })) }))));
  assert.deepEqual(groups.map((group) => group.id), ['identity', 'order', 'folder', 'process']);
  assert.deepEqual(groups.map((group) => group.items.map((item) => item.kind)), [
    ['rename', 'subtitle', 'color'], ['pin', 'up', 'down'], ['tab', 'clone', 'launch', 'directory', 'copy'], ['restart', 'close'],
  ]);
  assert.deepEqual(groups.flatMap((group) => group.items.map((item) => item.kind)), [...menuItems(session).map((item) => item.kind)]);
  assert.equal(groups.at(-1).items.find((item) => item.kind === 'close').danger, true);
  assert.equal(menuGroups(null).length, 0);
});

test('encerrar e reiniciar pedem confirmação na própria lista, sem abrir o terminal', () => {
  const workbench = source('../src/terminals/ui/PhoneWorkbench.jsx');
  const action = workbench.slice(workbench.indexOf('async function runSessionAction'), workbench.indexOf('async function endSession'));
  assert.match(action, /kind === 'restart'\) \{ setRestartFor\(session\)/);
  assert.match(action, /kind === 'close'\) \{ setCloseFor\(session\)/);
  assert.doesNotMatch(action.slice(action.indexOf("kind === 'restart'")), /navigate\(|restart\(session|closeSession/);
  assert.match(workbench, /<AppModal open=\{Boolean\(closeFor\)\}/);
  assert.match(workbench, /<AppModal open=\{Boolean\(restartFor\)\}/);
});

test('a folha do menu leva o tom da sessão, e o seletor marca cor e ícone nesse tom', () => {
  const { default: Menu } = load();
  const render = (over) => renderToStaticMarkup(React.createElement(Menu, { session: { ...session, ...over }, open: true, onClose() {}, onAction() {} }));
  const plain = render({ color: null });
  assert.match(plain, /<div class="phone-menu__scope session-scope" style="--session-accent-light:#E23B84;/);
  assert.match(render({ color: 'azul' }), /phone-menu__scope session-scope" style="--session-accent-light:#1A4FA0;/);
  const css = source('../src/views/Terminais.css');
  assert.match(css, /:is\(\.phone-menu__icon,\.phone-icon-choice\)\.is-current \{ background: var\(--session-accent-soft, var\(--phone-primary-soft\)\); color: var\(--session-accent-text, var\(--phone-primary\)\); box-shadow: inset 0 0 0 1\.5px var\(--session-accent, var\(--phone-primary\)\); \}/);
  assert.match(css, /\.phone-menu__color\[aria-checked="true"\] \.phone-menu__swatch \{ box-shadow: 0 0 0 2px var\(--phone-surface\), 0 0 0 4px var\(--session-accent, var\(--phone-primary\)\); \}/);
  // Sem ícone escolhido, o padrão aparece marcado, como na sessão nova.
  assert.match(source('../src/terminals/ui/PhoneSessionMenu.jsx'), /phone-menu__icon is-default\$\{!session\.icon \? ' is-current' : ''\}/);
});
