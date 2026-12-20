// SPDX-License-Identifier: Apache-2.0
// Toque num aviso de aba na casca: o pedido de sessao leva `terminalId`, e a
// pagina do celular abre aquela aba. A tag segue a regra do journal.rs; fora
// dela, ou de outra sessao, ou de uma aba que ja nao existe, a sessao abre na
// aba em que estava, sem erro.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');

globalThis.window = globalThis.window || {};
const load = () => import('../../src/lib/shell.js');

function memoryStorage() {
  const map = new Map();
  return { getItem: (key) => (map.has(key) ? map.get(key) : null), setItem: (key, value) => { map.set(key, String(value)); } };
}

test('o pedido de sessao leva a aba so com a tag no formato', async () => {
  const shell = await load();
  const storage = memoryStorage();
  window.__CIALAI_SHELL__ = { intent: { id: 'n1', kind: 'session', sessionId: 's1', terminalId: 't_mjq2x9abcd' } };
  assert.deepEqual({ ...shell.takeShellIntent(storage) }, { id: 'n1', kind: 'session', sessionId: 's1', terminalId: 't_mjq2x9abcd' });
  for (const [id, terminalId] of [['n2', '../t 2'], ['n3', 'x'.repeat(81)], ['n4', 42], ['n5', ''], ['n6', 't\u202e2']]) {
    window.__CIALAI_SHELL__ = { intent: { id, kind: 'session', sessionId: 's1', terminalId } };
    assert.deepEqual({ ...shell.takeShellIntent(storage) }, { id, kind: 'session', sessionId: 's1' }, `tag ${String(terminalId).slice(0, 12)} sai do pedido`);
  }
  // Sem a aba, o pedido de sempre.
  window.__CIALAI_SHELL__ = { intent: { id: 'n7', kind: 'session', sessionId: 's1' } };
  assert.deepEqual({ ...shell.takeShellIntent(storage) }, { id: 'n7', kind: 'session', sessionId: 's1' });
  // Com a pagina aberta, a mensagem da casca tambem chega.
  let heard = 0;
  const stop = shell.onShellIntent(() => { heard += 1; });
  shell.receiveShellMessage({ type: 'intent', intent: { id: 'n8', kind: 'session', sessionId: 's1', terminalId: 't_2' } });
  assert.equal(heard, 1);
  assert.deepEqual({ ...shell.takeShellIntent(storage) }, { id: 'n8', kind: 'session', sessionId: 's1', terminalId: 't_2' });
  stop();
});

test('a aba do pedido so vale quando existe e e da mesma sessao', async () => {
  const { intentTerminal } = await load();
  // As abas da sessao s1; t_9 e de outra sessao.
  const terminals = [{ id: 's1', sessionId: 's1' }, { id: 't_2', sessionId: 's1' }];
  assert.equal(intentTerminal({ kind: 'session', sessionId: 's1', terminalId: 't_2' }, terminals), 't_2');
  assert.equal(intentTerminal({ kind: 'session', sessionId: 's1', terminalId: 's1' }, terminals), 's1');
  assert.equal(intentTerminal({ kind: 'session', sessionId: 's1', terminalId: 't_9' }, terminals), null, 'aba de outra sessao');
  assert.equal(intentTerminal({ kind: 'session', sessionId: 's1', terminalId: 't_fechada' }, terminals), null, 'aba que nao existe mais');
  assert.equal(intentTerminal({ kind: 'session', sessionId: 's1', terminalId: '../t 2' }, [{ id: '../t 2' }]), null, 'tag fora do formato');
  assert.equal(intentTerminal({ kind: 'session', sessionId: 's1' }, terminals), null, 'pedido sem aba');
  assert.equal(intentTerminal({ kind: 'session', sessionId: 's1', terminalId: 't_2' }, null), null, 'sessao sem abas');
  assert.equal(intentTerminal({ kind: 'profiles', terminalId: 't_2' }, terminals), null, 'outro pedido');
});

test('a lista do celular abre a aba pelo runtime e cai na sessao sem ela', async () => {
  const source = await readFile(path.join(__dirname, '../../src/terminals/ui/PhoneWorkbench.jsx'), 'utf8');
  assert.match(source, /const tag = intentTerminal\(intent, sessionTerminals\(getSession\(intent\.sessionId\)\)\);\n\s+if \(!tag \|\| !revealTerminal\(tag\)\) selectSession\(intent\.sessionId\);\n\s+navigate\(\{ type: 'select', id: intent\.sessionId \}\);/);
});
