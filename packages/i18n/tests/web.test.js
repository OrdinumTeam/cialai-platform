// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { dictionaries } from '../src/index.js';
import { createI18n, isLocaleLoaded, loadLocale, translate } from '../src/web.js';

test('the web catalog ships Portuguese and loads the other languages on demand', async () => {
  const source = await readFile(new URL('../src/web.js', import.meta.url), 'utf8');
  assert.match(source, /^import portuguese from '\.\/locales\/pt-BR\/index\.js';$/m);
  assert.doesNotMatch(source, /^import .*locales\/(en|es)\//m, 'English and Spanish never enter the first paint');
  assert.match(source, /import\('\.\/locales\/en\/index\.js'\)/);
  assert.match(source, /import\('\.\/locales\/es\/index\.js'\)/);
});

test('before its catalog arrives a language falls back to Portuguese, then translates', async () => {
  assert.equal(isLocaleLoaded('pt-BR'), true);
  assert.equal(isLocaleLoaded('es-AR'), false);
  assert.equal(translate('es', 'view.terminais.label'), 'Terminais');
  const twice = [loadLocale('es-AR'), loadLocale('es')];
  assert.deepEqual(await Promise.all(twice), ['es', 'es']);
  assert.equal(isLocaleLoaded('es'), true);
  assert.equal(translate('es', 'view.terminais.label'), 'Terminales');
  assert.equal(await loadLocale('en-US'), 'en');
  assert.equal(await loadLocale('pt-PT'), 'pt-BR');
});

test('once loaded the web catalog matches the full catalog key by key', async () => {
  await Promise.all([loadLocale('en'), loadLocale('es')]);
  for (const locale of ['pt-BR', 'en', 'es']) {
    for (const [key, value] of Object.entries(dictionaries[locale])) {
      if (/\{[A-Za-z]/.test(value)) continue;
      assert.equal(translate(locale, key), value, `${locale} ${key}`);
    }
  }
  const i18n = createI18n('en');
  assert.equal(i18n.t('view.terminais.label'), 'Terminals');
  assert.throws(() => translate('en', 'missing.key'), /Missing i18n key/);
});
