// SPDX-License-Identifier: Apache-2.0
// Every desktop platform keeps its menu and window controls in the toolbar.
// macOS also retains its native menubar, Escape guard and traffic-light colors.
// Linux and Windows handle shortcuts in the DOM to preserve terminal Ctrl keys.

import { currentOs } from '../lib/keys.js';
import { toggleShortcut } from '../notch/model.js';
import { tabShortcutCombo } from '../terminals/shortcut-actions.js';
import { translate } from './i18n.js';

export function windowChrome(os) {
  const mac = os === 'macos';
  return {
    nativeMenu: mac,
    menuButton: true,
    windowControls: true,
    trafficLights: mac,
    escapeGuard: mac,
  };
}

export function windowControlLabels(t = translate) {
  return Object.freeze({ minimize: t('desktop.window.minimize'), maximize: t('desktop.window.maximize'), restore: t('desktop.window.restore'), close: t('desktop.window.close') });
}

// Contrato legado dos checks e consumidores sem reatividade. A interface usa
// windowControlLabels para acompanhar mudanças de idioma em tempo de execução.
export const WINDOW_CONTROL_LABELS = windowControlLabels();

// Itens do botão de menu, na ordem da menubar do macOS. `label` recebe uma
// combinação como 'Mod+T' e devolve o rótulo do sistema; `os` decide a
// combinação da barra de IA, que muda fora do macOS.
export function appMenuItems(actions, views = [], { label = () => '', t = translate, os = currentOs() } = {}) {
  const run = (name, ...args) => () => actions?.[name]?.(...args);
  const item = (id, text, combo, name, ...args) => ({ id, label: text, hint: combo ? label(combo) : '', run: run(name, ...args) });
  // Abas de terminal com os nomes e atalhos da paleta; no Linux e no Windows
  // reabrir aba não tem atalho, pela tabela do documento 18.
  const tabItem = (id, text, action) => {
    const combo = tabShortcutCombo(action, os);
    return {
      id,
      label: text,
      hint: combo ? label(combo) : '',
      run: () => {
        actions?.navigate?.('terminais');
        import('../terminals/tab-commands.js').then((commands) => commands.runTabCommand(action)).catch(() => {});
      },
    };
  };
  return [
    item('new-terminal', t('desktop.action.newTerminal'), 'Mod+T', 'newTerminal'),
    item('new-file', t('desktop.action.newFile'), 'Mod+N', 'newFile'),
    tabItem('reopen-tab', t('terminal.tabs.reopen'), 'reopen'),
    item('close-terminal', t('desktop.action.close'), 'Mod+W', 'closeActiveTerminalOrWindow'),
    item('reload-data', t('desktop.action.reloadBrowserShort'), 'Mod+R', 'reloadData'),
    { separator: true },
    tabItem('next-tab', t('terminal.tabs.next'), 'next'),
    tabItem('previous-tab', t('terminal.tabs.previous'), 'previous'),
    { separator: true },
    item('command-palette', t('desktop.palette.title'), 'Mod+K', 'openPalette'),
    item('toggle-sidebar', t('desktop.action.toggleSidebar'), '', 'toggleSidebar'),
    item('notch-toggle', t('desktop.notch.action.toggle'), toggleShortcut(os), 'toggleNotch'),
    item('notch-hide', t('desktop.notch.action.hide'), '', 'hideNotch'),
    { separator: true },
    item('appearance-system', t('desktop.appearance.systemMenu'), '', 'setAppearance', 'system'),
    item('appearance-light', t('desktop.appearance.light'), '', 'setAppearance', 'light'),
    item('appearance-dark', t('desktop.appearance.dark'), '', 'setAppearance', 'dark'),
    { separator: true },
    ...views.slice(0, 9).map((view, index) => item(`view-${view.id}`, view.label, `Mod+${index + 1}`, 'navigate', view.id)),
    { separator: true },
    item('preferences', t('desktop.preferences.title'), 'Mod+Comma', 'openPreferences'),
    item('agent-profiles', t('agentProfiles.title'), '', 'openAgentProfiles'),
    item('close-window', t('desktop.action.closeWindow'), '', 'closeWindow'),
    item('quit', t('desktop.action.quit'), '', 'quitApp'),
  ];
}
