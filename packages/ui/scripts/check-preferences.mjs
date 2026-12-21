// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  addUniquePath,
  DEFAULT_PREFERENCES,
  normalizePreferenceDraft,
  removePath,
  nextPreferenceTab,
  PREFERENCE_TABS,
  preferenceTabFor,
  sanitizePreferences,
} from '../src/desktop/preferences-model.js';

const source = readFileSync(fileURLToPath(new URL('../src/desktop/Preferences.jsx', import.meta.url)), 'utf8');
const updater = readFileSync(fileURLToPath(new URL('../src/desktop/Updater.jsx', import.meta.url)), 'utf8');
for (const section of ['appearance', 'terminal', 'projects', 'network', 'updates']) {
  assert.match(source, new RegExp(`desktop\\.preferences\\.${section}`), `Missing translated preferences section: ${section}`);
}
assert.match(source, />Dev Browser</, 'Missing Dev Browser section');
for (const field of ['args', 'lang', 'pathPrefix', 'projectRoots', 'chromiumPath']) {
  assert.match(source, new RegExp(field), `Missing preference field: ${field}`);
}
assert.match(source, /chooseDirectory/);
assert.match(source, /chooseFile/);
assert.match(source, /<Updater \/>/);
assert.match(source, /LANGUAGE_OPTIONS/);
assert.match(source, /language\.label/);
assert.match(source, /setLocale/);
assert.match(updater, /@tauri-apps\/plugin-updater/);
assert.match(updater, /downloadAndInstall/);
assert.match(updater, /@tauri-apps\/plugin-process/);

const original = {
  appearance: 'neon',
  terminal: {
    shell: '  /bin/fish  ',
    args: [' -l ', '', '-C'],
    lang: ' pt_BR.UTF-8 ',
    pathPrefix: [' /opt/bin ', '/opt/bin', ''],
  },
  projectRoots: [' ~/Projects ', '~/Projects', ' /work '],
  devBrowser: { chromiumPath: '  /Applications/Chromium.app/Contents/MacOS/Chromium  ' },
  window: { backdrop: 'auto' },
  network: { desktopName: ' Estúdio ', controlUrl: 'https://headscale.exemplo.com', userId: '42', userName: 'alice' },
};
const normalized = normalizePreferenceDraft(original);
const sanitized = sanitizePreferences(normalized);
assert.equal(sanitized.appearance, 'system');
assert.deepEqual(sanitized.terminal, {
  shell: '/bin/fish',
  args: ['-l', '-C'],
  lang: 'pt_BR.UTF-8',
  pathPrefix: ['/opt/bin'],
});
assert.deepEqual(sanitized.projectRoots, ['~/Projects', '/work']);
assert.equal(sanitized.devBrowser.chromiumPath, '/Applications/Chromium.app/Contents/MacOS/Chromium');
// Sem o campo, a aprovação por código fica com o padrão da 0.8.0: ligada.
assert.deepEqual(sanitized.network, {
  desktopName: 'Estúdio',
  requireApproval: true,
  keepAwakeWhilePaired: false,
  keepAwakeWhileAgentWorks: true,
});
assert.equal(DEFAULT_PREFERENCES.network.requireApproval, true);
assert.equal(sanitizePreferences({ network: { requireApproval: false } }).network.requireApproval, false, 'Who turned approval off keeps it off');
assert.deepEqual(Object.keys(normalized.network), ['desktopName', 'requireApproval', 'keepAwakeWhilePaired', 'keepAwakeWhileAgentWorks'], 'Headscale fields leave the draft');
assert.equal(normalized.network.desktopName, ' Estúdio ', 'The draft keeps what is being typed');
assert.equal(sanitizePreferences({ network: { desktopName: '   ' } }).network.desktopName, null, 'Empty name falls back to the computer name in Rust');
assert.match(source, /<AccessPanel /, 'Preferences show the access panel');
assert.doesNotMatch(source, /NetworkSetup|controlUrl|apiKey/, 'Preferences have no server fields');
assert.match(source, /tunnel\.applyNetworkPreferences\(normalized\.network\)/, 'Saved name and approval reach net.start');
assert.equal(original.terminal.shell, '  /bin/fish  ', 'Sanitizing must not mutate the loaded snapshot');

assert.deepEqual(addUniquePath(['/a'], '/a'), ['/a']);
assert.deepEqual(addUniquePath(['/a'], ' /b '), ['/a', '/b']);
assert.deepEqual(removePath(['/a', '/b'], '/a'), ['/b']);

// Avisos: bloco `alerts` com o mesmo formato do Rust, ligado no computador.
// Os quatro acontecimentos da 0.8.1 nascem desligados, ABA-14.
assert.deepEqual(DEFAULT_PREFERENCES.alerts, { sound: true, approval: true, delivered: true, error: true, working: false, bell: false, notify: false, disconnected: false, volume: 70 });
assert.deepEqual(normalized.alerts, DEFAULT_PREFERENCES.alerts, 'Missing block starts on');
assert.deepEqual(
  sanitizePreferences({ alerts: { sound: false, approval: 'sim', delivered: false, error: true, volume: 130, extra: true } }).alerts,
  { sound: false, approval: true, delivered: false, error: true, working: false, bell: false, notify: false, disconnected: false, volume: 100 },
);
assert.equal(sanitizePreferences({ alerts: { bell: true } }).alerts.bell, true, 'The new switches are saved');
assert.equal(sanitizePreferences({ alerts: { volume: -5 } }).alerts.volume, 0);
assert.match(source, /desktop\.preferences\.alerts'/, 'Missing translated preferences section: alerts');
assert.match(source, /id="prefs-alerts"/, 'The alerts section can be opened directly');
for (const field of ['sound', 'volume']) {
  assert.match(source, new RegExp(`alerts\\.${field}\\b`), `Missing alert preference: ${field}`);
}
for (const kind of ['approval', 'delivered', 'error', 'working', 'disconnected', 'bell', 'notify']) {
  assert.match(source, new RegExp(`kind: '${kind}'`), `Missing alert switch: ${kind}`);
}
assert.match(source, /draft\.alerts\[row\.kind\]/, 'One switch per alert kind');
// Vale na hora e Cancelar devolve o que estava salvo.
assert.match(source, /setAlertPreferences\(draft\.alerts\)/, 'Alert changes apply immediately');
assert.match(source, /setAlertPreferences\(saved\.alerts\)/, 'Cancel restores the saved alerts');
assert.match(source, /previewAlertSound\(/, 'Each sound can be heard from Preferences');
// Som próprio, ABA-15: o Rust abre o diálogo e grava; a página só manda a chave.
assert.match(source, /invoke\('alert_sound_choose', \{ key: kind,/, 'Choosing a file goes through Rust with the key only');
assert.match(source, /invoke\('alert_sound_reset', \{ key: kind \}\)/, 'Going back to the Cialai sound');
assert.match(source, /invoke\('alert_sound_missing'\)/, 'A missing file is shown');
assert.match(source, /setAlertFiles\(/, 'The file map reaches the sound engine');
assert.match(source, /\{native \? <div className="mac-prefs__sound-source">/, 'The file choice only exists in the app');
assert.doesNotMatch(source, /dangerouslySetInnerHTML/, 'The file name is text');

// Preferências em seis abas, ABA-21 da 0.8.1.
assert.deepEqual([...PREFERENCE_TABS], ['general', 'terminal', 'alerts', 'agents', 'network', 'advanced']);
assert.equal(preferenceTabFor(null), 'general', 'Opens on the first tab');
assert.equal(preferenceTabFor('alerts'), 'alerts');
assert.equal(preferenceTabFor('notch'), 'agents', 'The AI bar shortcut opens the Agents tab');
assert.equal(preferenceTabFor('agents'), 'agents');
assert.equal(preferenceTabFor('unknown'), 'general');
assert.equal(nextPreferenceTab('general', 'ArrowDown'), 'terminal');
assert.equal(nextPreferenceTab('general', 'ArrowUp'), 'advanced', 'Arrows wrap around');
assert.equal(nextPreferenceTab('advanced', 'ArrowRight'), 'general');
assert.equal(nextPreferenceTab('alerts', 'Home'), 'general');
assert.equal(nextPreferenceTab('alerts', 'End'), 'advanced');
assert.equal(nextPreferenceTab('alerts', 'Enter'), null);
assert.match(source, /role="tablist"/, 'Tabs are a real tablist');
assert.match(source, /role: 'tabpanel'/);
assert.match(source, /maxWidth="lg" fixedHeight/, 'Bigger sheet with a fixed height');
assert.match(source, /hidden: tab !== key/, 'Inactive panels stay mounted and hidden, keeping the draft');
const panelOf = (key) => {
  const start = source.indexOf(`<div {...panel('${key}')}>`);
  assert.ok(start > 0, `Missing panel ${key}`);
  const next = source.slice(start + 10).search(/<div \{\.\.\.panel\('|\{error \? <p/);
  return source.slice(start, start + 10 + next);
};
const where = {
  general: ['desktop.preferences.appearance', 'desktop.preferences.windowTheme', 'desktop.preferences.terminalTheme', 'language.label', 'Material Mica', '<Updater />'],
  terminal: ['draft.terminal.shell', 'desktop.preferences.pathPrefixes', 'desktop.preferences.compactCards', 'desktop.preferences.terminalCommand', 'desktop.preferences.projects'],
  alerts: ['id="prefs-alerts"', 'draft.alerts[row.kind]', 'desktop.preferences.alertVolume'],
  agents: ['id="prefs-agents"', 'id="prefs-notch"', 'desktop.preferences.claudeHook', '<CialaiSkill />'],
  network: ['<AccessPanel ', 'desktop.preferences.computerName', 'desktop.preferences.confirmPhone', 'keepAwakeWhilePaired'],
  advanced: ['Dev Browser', 'desktop.preferences.appFiles'],
};
for (const [key, needles] of Object.entries(where)) {
  const block = panelOf(key);
  for (const needle of needles) assert.ok(block.includes(needle), `${needle} belongs to the ${key} tab`);
}

console.log('PASS preferences: seven sections, signed updater, phone access panel, native pickers, alert sounds and normalized snapshots');
