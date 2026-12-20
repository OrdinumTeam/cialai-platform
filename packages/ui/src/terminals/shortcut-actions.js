// SPDX-License-Identifier: Apache-2.0
// Decisões puras dos atalhos do estúdio. Os componentes ficam responsáveis
// somente pelos efeitos, enquanto esta camada concentra as colisões com o
// shell e as diferenças entre macOS, Linux e Windows.

import { currentOs, isAppShortcut, isShortcut, terminalSafe } from '../lib/keys.js';

const WORKBENCH_SHORTCUTS = [
  ['toggle-explorer', 'Mod+Shift+E'],
  ['toggle-sessions', 'Mod+Shift+J'],
  ['open-browser', 'Mod+Shift+B'],
  ['next-session', 'Mod+Shift+BracketRight'],
  ['previous-session', 'Mod+Shift+BracketLeft'],
  ['quick-open', 'Mod+P'],
  ['find', 'Mod+F'],
  ['font-increase', 'Mod+Equal'],
  ['font-decrease', 'Mod+Minus'],
  ['font-reset', 'Mod+0'],
];

const GLOBAL_SHORTCUTS = ['Mod+K', 'Mod+T', 'Mod+N', 'Mod+W', 'Mod+R', 'Mod+Comma'];

export function workbenchShortcutAction(event, { inTerminal = false, os = currentOs() } = {}) {
  return WORKBENCH_SHORTCUTS.find(([, combo]) => isAppShortcut(event, combo, { inTerminal, os }))?.[0] || null;
}

export function isTerminalAppShortcut(event, os = currentOs()) {
  return [...WORKBENCH_SHORTCUTS.map(([, combo]) => combo), ...GLOBAL_SHORTCUTS]
    .some((combo) => isAppShortcut(event, combo, { inTerminal: true, os }))
    || Boolean(tabShortcutAction(event, os));
}

// Atalhos das abas de terminal, pela tabela do documento 18. Nenhum tira do
// lugar uma tecla que já tem dono: ⌘N, ⌘1 a ⌘9 e ⇧⌘[ com ⇧⌘] continuam como
// estão, e ⌘T com ⌘W seguem nos atalhos globais, com a regra nova decidida
// pelo estúdio. No Linux e no Windows, Ctrl Shift T já é a variante segura de
// ⌘T, então reabrir aba fica no menu do mais e na paleta; e nenhum atalho
// novo usa Ctrl Alt, que no Windows é o AltGr e digita caractere.
const TAB_SHORTCUTS = Object.freeze({
  macos: Object.freeze({ next: 'Ctrl+Tab', previous: 'Ctrl+Shift+Tab', reopen: 'Mod+Shift+T', number: 'Alt+Mod' }),
  linux: Object.freeze({ next: 'Ctrl+Tab', previous: 'Ctrl+Shift+Tab', reopen: null, number: null }),
  windows: Object.freeze({ next: 'Ctrl+Tab', previous: 'Ctrl+Shift+Tab', reopen: null, number: null }),
});

function tabShortcutsOf(os) {
  return TAB_SHORTCUTS[os] || TAB_SHORTCUTS.linux;
}

// Combinação de uma ação de aba no sistema, ou null quando ela não tem
// atalho ali. `number` recebe o algarismo de 1 a 9.
export function tabShortcutCombo(action, os = currentOs(), number = 1) {
  const table = tabShortcutsOf(os);
  if (action === 'number') return table.number ? `${table.number}+${number}` : null;
  return table[action] || null;
}

// Ação de aba que a tecla pede, ou null: `next`, `previous`, `reopen` ou
// `{ number }`. Vale com o foco em qualquer lugar, inclusive no terminal, que
// devolve estas teclas à página em vez de consumi-las.
export function tabShortcutAction(event, os = currentOs()) {
  if (!event || event.type === 'keyup') return null;
  const table = tabShortcutsOf(os);
  if (isShortcut(event, table.next, os)) return 'next';
  if (isShortcut(event, table.previous, os)) return 'previous';
  if (table.reopen && isShortcut(event, table.reopen, os)) return 'reopen';
  if (table.number) {
    for (let number = 1; number <= 9; number += 1) {
      if (isShortcut(event, `${table.number}+${number}`, os)) return { number };
    }
  }
  return null;
}

export function terminalEditAction(event, os = currentOs(), { hasSelection = false } = {}) {
  // Linux reserves plain Ctrl+C/V for the foreground program, regardless of
  // its name. macOS also accepts the requested Ctrl aliases; Cmd stays native.
  if (os !== 'linux' && hasSelection && isShortcut(event, 'Ctrl+C', os)) return 'copy';
  if (os !== 'linux' && isShortcut(event, 'Ctrl+V', os)) return 'paste';
  if (os === 'macos') return isShortcut(event, 'Mod+Backspace', os) ? 'delete-line' : null;
  if (isShortcut(event, terminalSafe('Mod+C', os), os) || isShortcut(event, 'Ctrl+Insert', os)) return 'copy';
  if (isShortcut(event, terminalSafe('Mod+V', os), os) || isShortcut(event, 'Shift+Insert', os)) return 'paste';
  if (isShortcut(event, terminalSafe('Mod+Backspace', os), os)) return 'delete-line';
  return null;
}

// Relato de foco do xterm, `ESC[I` ao ganhar e `ESC[O` ao perder. O ConPTY liga
// o modo 1004 em todo shell novo, mas o conhost do Windows 11 24H2 não consome
// a resposta e o PSReadLine a ecoa como texto: quem clica fora e volta fica
// com `[I` na linha de comando. Nos outros sistemas o shell trata sozinho.
export function isTerminalFocusReport(data, os = currentOs()) {
  return os === 'windows' && (data === '\x1b[I' || data === '\x1b[O');
}

export function isExplorerDeleteShortcut(event, os = currentOs()) {
  if (os === 'macos') return isShortcut(event, 'Mod+Backspace', os);
  return isShortcut(event, 'Delete', os)
    || isShortcut(event, terminalSafe('Mod+Backspace', os), os);
}

// Edição no explorador, no padrão do VS Code. A árvore tem foco próprio e não
// é o terminal, então Mod+C, Mod+X e Mod+V valem sem Shift em todo sistema.
// Refazer vem antes de desfazer porque só o Shift os separa.
export function explorerEditAction(event, os = currentOs()) {
  if (isShortcut(event, 'Mod+X', os)) return 'cut';
  if (isShortcut(event, 'Mod+C', os)) return 'copy';
  if (isShortcut(event, 'Mod+V', os)) return 'paste';
  if (isShortcut(event, 'Mod+A', os)) return 'select-all';
  if (isShortcut(event, 'Mod+Shift+Z', os) || isShortcut(event, 'Mod+Y', os)) return 'redo';
  if (isShortcut(event, 'Mod+Z', os)) return 'undo';
  if (isShortcut(event, 'F2', os)) return 'rename';
  return null;
}
