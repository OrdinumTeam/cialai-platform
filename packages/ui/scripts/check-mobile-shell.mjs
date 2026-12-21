// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import vm from 'node:vm';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const bundle = await build({
  entryPoints: ['src/mobile/MobileHeader.jsx'],
  bundle: true,
  write: false,
  format: 'cjs',
  external: ['react'],
});

const i18nBundle = await build({
  entryPoints: ['src/mobile/i18n.js'],
  bundle: true,
  write: false,
  format: 'cjs',
  external: ['react'],
});

function header(connection) {
  const context = vm.createContext({ module: { exports: {} }, exports: {}, require: createRequire(import.meta.url) });
  vm.runInContext(bundle.outputFiles[0].text, context);
  return renderToStaticMarkup(React.createElement(context.module.exports.default, {
    desktopName: 'MacBook de Foco', connection,
  }));
}

// Inglês e espanhol chegam sob demanda, numa microtarefa depois do pedido.
const settle = () => new Promise((resolve) => { setImmediate(resolve); });

async function mobileTranslation(shellLocale, storedLocale) {
  const context = vm.createContext({
    module: { exports: {} },
    exports: {},
    require: createRequire(import.meta.url),
    document: { documentElement: { lang: '' } },
    localStorage: { getItem: () => storedLocale, setItem() {} },
    navigator: { language: 'pt-BR', languages: ['pt-BR'] },
    __CIALAI_SHELL__: { locale: shellLocale },
  });
  vm.runInContext(i18nBundle.outputFiles[0].text, context);
  await settle();
  return context.module.exports.translate('view.terminais.label');
}

test('o cabecalho mostra computador e estado em todos os momentos', () => {
  assert.match(header('connected'), /MacBook de Foco/);
  assert.match(header('connected'), /Conectado/);
  assert.match(header('connecting'), /Conectando/);
  assert.match(header('removed'), /Celular removido/);
});

test('o idioma enviado pelo aplicativo prevalece na pagina do celular', async () => {
  assert.equal(await mobileTranslation('es-MX', 'pt-BR'), 'Terminales');
});

test('a composicao do celular contem somente Terminais', async () => {
  const source = await readFile('src/mobile/MobileApp.jsx', 'utf8');
  assert.match(source, /VIEW_COMPONENTS\.terminais/);
  assert.doesNotMatch(source, /TabBar|MoreSheet|PHONE_TABS/);
});

test('navigate-back percorre a ponte nos dois sentidos', async () => {
  const shellBundle = await build({
    entryPoints: ['src/lib/shell.js'],
    bundle: true,
    write: false,
    format: 'cjs',
  });
  const sent = [];
  const shellContext = vm.createContext({
    module: { exports: {} },
    exports: {},
    window: { ReactNativeWebView: { postMessage: (message) => sent.push(message) } },
    setTimeout,
    clearTimeout,
  });
  vm.runInContext(shellBundle.outputFiles[0].text, shellContext);
  let received = 0;
  shellContext.module.exports.onNavigateBack(() => { received += 1; });
  shellContext.module.exports.receiveShellMessage({ type: 'navigate-back' });
  shellContext.module.exports.requestNavigateBack();
  assert.equal(received, 1);
  assert.deepEqual(sent, ['{"type":"navigate-back"}']);
});

test('o painel da pagina chega a casca como view, so para lista, terminal e arquivos', async () => {
  const shellBundle = await build({
    entryPoints: ['src/lib/shell.js'],
    bundle: true,
    write: false,
    format: 'cjs',
  });
  const load = (window) => {
    const context = vm.createContext({ module: { exports: {} }, exports: {}, window, setTimeout, clearTimeout });
    vm.runInContext(shellBundle.outputFiles[0].text, context);
    return context.module.exports;
  };
  const sent = [];
  const shell = load({ ReactNativeWebView: { postMessage: (message) => sent.push(message) } });
  assert.deepEqual([...shell.VIEW_PANES], ['list', 'terminal', 'files']);
  shell.postView('terminal');
  assert.deepEqual(sent, ['{"type":"view","pane":"terminal"}']);
  shell.postView('preview');
  shell.postView(undefined);
  assert.deepEqual(sent, ['{"type":"view","pane":"terminal"}'], 'painel fora do contrato nao sai');
  // Sem a casca, no navegador de desenvolvimento, o efeito roda e nada acontece.
  assert.doesNotThrow(() => load({}).postView('terminal'));
  assert.doesNotThrow(() => load({ __CIALAI_SHELL__: {} }).postView('list'), 'casca anunciada sem postMessage tambem nao derruba a pagina');
});
