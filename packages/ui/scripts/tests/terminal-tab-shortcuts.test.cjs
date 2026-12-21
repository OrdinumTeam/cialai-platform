// SPDX-License-Identifier: Apache-2.0
// Atalhos das abas de terminal por sistema, pela tabela do documento 18.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../../src/terminals/shortcut-actions.js');
const loadKeys = () => import('../../src/lib/keys.js');

// Evento de teclado como o navegador entrega. Com Option no Mac, `key` vem
// com o caractere composto e só `code` diz o algarismo.
function key(over = {}) {
  return { type: 'keydown', key: '', code: '', metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...over };
}
const ctrlTab = key({ key: 'Tab', code: 'Tab', ctrlKey: true });
const ctrlShiftTab = key({ key: 'Tab', code: 'Tab', ctrlKey: true, shiftKey: true });
const digit = (n, over) => key({ key: String(n), code: `Digit${n}`, ...over });
const letter = (l, over) => key({ key: l, code: `Key${l.toUpperCase()}`, ...over });

test('no macOS: ⌃Tab e ⌃⇧Tab andam, ⇧⌘T reabre e ⌥⌘1 a ⌥⌘9 escolhem a aba', async () => {
  const { tabShortcutAction } = await load();
  assert.equal(tabShortcutAction(ctrlTab, 'macos'), 'next');
  assert.equal(tabShortcutAction(ctrlShiftTab, 'macos'), 'previous');
  assert.equal(tabShortcutAction(letter('T', { key: 'T', metaKey: true, shiftKey: true }), 'macos'), 'reopen');
  for (let n = 1; n <= 9; n += 1) {
    // Option muda o caractere: ⌥1 no teclado americano é ¡.
    assert.deepEqual(tabShortcutAction(digit(n, { key: '¡', metaKey: true, altKey: true }), 'macos'), { number: n });
  }
  assert.equal(tabShortcutAction({ ...ctrlTab, type: 'keyup' }, 'macos'), null, 'só o keydown conta');
});

test('no Linux e no Windows: Ctrl Tab e Ctrl Shift Tab andam; reabrir e aba por número ficam sem atalho', async () => {
  const { tabShortcutAction, tabShortcutCombo } = await load();
  for (const os of ['linux', 'windows']) {
    assert.equal(tabShortcutAction(ctrlTab, os), 'next', os);
    assert.equal(tabShortcutAction(ctrlShiftTab, os), 'previous', os);
    // WebKitGTK entrega Shift com Tab sem o nome da tecla, só com o código.
    assert.equal(tabShortcutAction(key({ key: 'Unidentified', code: 'Tab', ctrlKey: true, shiftKey: true }), os), 'previous', os);
    // Ctrl Shift T é a variante segura de ⌘T dentro do terminal: abre o menu
    // do mais, nunca reabre aba.
    assert.equal(tabShortcutAction(letter('t', { ctrlKey: true, shiftKey: true }), os), null, os);
    assert.equal(tabShortcutCombo('reopen', os), null, os);
    for (let n = 1; n <= 9; n += 1) {
      assert.equal(tabShortcutCombo('number', os, n), null, os);
      assert.equal(tabShortcutAction(digit(n, { ctrlKey: true, altKey: true }), os), null, `Ctrl Alt ${n} é AltGr no ${os}`);
    }
  }
});

test('nenhum atalho novo usa Ctrl Alt fora do macOS', async () => {
  const { tabShortcutCombo } = await load();
  const { parse } = await loadKeys();
  for (const os of ['linux', 'windows']) {
    const combos = ['next', 'previous', 'reopen'].map((action) => tabShortcutCombo(action, os))
      .concat(Array.from({ length: 9 }, (_, i) => tabShortcutCombo('number', os, i + 1)))
      .filter(Boolean);
    assert.ok(combos.length >= 2, os);
    for (const combo of combos) {
      const wanted = parse(combo);
      assert.ok(!((wanted.ctrl || wanted.mod) && wanted.alt), `${combo} no ${os}`);
    }
  }
});

test('as teclas que já têm dono continuam com ele', async () => {
  const { tabShortcutAction, workbenchShortcutAction } = await load();
  const mac = 'macos';
  // ⌘T, ⌘N, ⌘W, ⌘1 a ⌘9 e ⇧⌘[ com ⇧⌘] não são atalhos de aba.
  assert.equal(tabShortcutAction(letter('t', { metaKey: true }), mac), null);
  assert.equal(tabShortcutAction(letter('n', { metaKey: true }), mac), null);
  assert.equal(tabShortcutAction(letter('w', { metaKey: true }), mac), null);
  for (let n = 1; n <= 9; n += 1) assert.equal(tabShortcutAction(digit(n, { metaKey: true }), mac), null);
  const bracket = key({ key: '}', code: 'BracketRight', metaKey: true, shiftKey: true });
  assert.equal(tabShortcutAction(bracket, mac), null);
  assert.equal(workbenchShortcutAction(bracket, { os: mac }), 'next-session');
  assert.equal(workbenchShortcutAction(key({ key: '{', code: 'BracketLeft', metaKey: true, shiftKey: true }), { os: mac }), 'previous-session');
  // Tab sozinho e Shift Tab seguem com o terminal e com o foco da página.
  assert.equal(tabShortcutAction(key({ key: 'Tab', code: 'Tab' }), mac), null);
  assert.equal(tabShortcutAction(key({ key: 'Tab', code: 'Tab', shiftKey: true }), 'linux'), null);
});

test('o terminal devolve à página as teclas de aba, e Tab sozinho fica com ele', async () => {
  const { isTerminalAppShortcut } = await load();
  for (const os of ['macos', 'linux', 'windows']) {
    assert.equal(isTerminalAppShortcut(ctrlTab, os), true, os);
    assert.equal(isTerminalAppShortcut(ctrlShiftTab, os), true, os);
    assert.equal(isTerminalAppShortcut(key({ key: 'Tab', code: 'Tab' }), os), false, os);
  }
  assert.equal(isTerminalAppShortcut(digit(3, { key: '£', metaKey: true, altKey: true }), 'macos'), true);
  assert.equal(isTerminalAppShortcut(letter('T', { key: 'T', metaKey: true, shiftKey: true }), 'macos'), true);
  // No Linux, Ctrl Alt digita pelo AltGr e continua com o shell.
  assert.equal(isTerminalAppShortcut(digit(3, { ctrlKey: true, altKey: true }), 'linux'), false);
});

test('rótulos dos atalhos de aba em cada sistema', async () => {
  const { tabShortcutCombo } = await load();
  const { label } = await loadKeys();
  assert.equal(label(tabShortcutCombo('next', 'macos'), 'macos'), '⌃Tab');
  assert.equal(label(tabShortcutCombo('previous', 'macos'), 'macos'), '⌃⇧Tab');
  assert.equal(label(tabShortcutCombo('reopen', 'macos'), 'macos'), '⇧⌘T');
  assert.equal(label(tabShortcutCombo('number', 'macos', 4), 'macos'), '⌥⌘4');
  assert.equal(label(tabShortcutCombo('next', 'windows'), 'windows'), 'Ctrl Tab');
  assert.equal(label(tabShortcutCombo('previous', 'linux'), 'linux'), 'Ctrl Shift Tab');
});
