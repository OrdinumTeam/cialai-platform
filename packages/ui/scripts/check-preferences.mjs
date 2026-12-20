// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  addUniquePath,
  DEFAULT_PREFERENCES,
  normalizePreferenceDraft,
  removePath,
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
});
assert.equal(DEFAULT_PREFERENCES.network.requireApproval, true);
assert.equal(sanitizePreferences({ network: { requireApproval: false } }).network.requireApproval, false, 'Who turned approval off keeps it off');
assert.deepEqual(Object.keys(normalized.network), ['desktopName', 'requireApproval', 'keepAwakeWhilePaired'], 'Headscale fields leave the draft');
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
assert.deepEqual(DEFAULT_PREFERENCES.alerts, { sound: true, approval: true, delivered: true, error: true, volume: 70 });
assert.deepEqual(normalized.alerts, DEFAULT_PREFERENCES.alerts, 'Missing block starts on');
assert.deepEqual(
  sanitizePreferences({ alerts: { sound: false, approval: 'sim', delivered: false, error: true, volume: 130, extra: true } }).alerts,
  { sound: false, approval: true, delivered: false, error: true, volume: 100 },
);
assert.equal(sanitizePreferences({ alerts: { volume: -5 } }).alerts.volume, 0);
assert.match(source, /desktop\.preferences\.alerts'/, 'Missing translated preferences section: alerts');
assert.match(source, /id="prefs-alerts"/, 'The alerts section can be opened directly');
for (const field of ['sound', 'volume']) {
  assert.match(source, new RegExp(`alerts\\.${field}\\b`), `Missing alert preference: ${field}`);
}
for (const kind of ['approval', 'delivered', 'error']) {
  assert.match(source, new RegExp(`kind: '${kind}'`), `Missing alert switch: ${kind}`);
}
assert.match(source, /draft\.alerts\[row\.kind\]/, 'One switch per alert kind');
// Vale na hora e Cancelar devolve o que estava salvo.
assert.match(source, /setAlertPreferences\(draft\.alerts\)/, 'Alert changes apply immediately');
assert.match(source, /setAlertPreferences\(saved\.alerts\)/, 'Cancel restores the saved alerts');
assert.match(source, /previewAlertSound\(/, 'Each sound can be heard from Preferences');

console.log('PASS preferences: seven sections, signed updater, phone access panel, native pickers, alert sounds and normalized snapshots');
