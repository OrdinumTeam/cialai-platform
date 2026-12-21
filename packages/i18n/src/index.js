// SPDX-License-Identifier: Apache-2.0
import { dictionaries } from './locales/index.js';
import { createLocaleStore, translateFrom } from './core.js';

export { DEFAULT_LOCALE, SUPPORTED_LOCALES, normalizeLocale } from './core.js';
export { dictionaries };

export function translate(locale, key, values = {}) {
  return translateFrom(dictionaries, locale, key, values);
}

export function createI18n(initialLocale) {
  return createLocaleStore(initialLocale, translate);
}
