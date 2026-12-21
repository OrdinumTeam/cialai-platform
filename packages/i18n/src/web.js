// SPDX-License-Identifier: Apache-2.0
// Catálogos para a interface web: o português de reserva vem junto, e inglês e
// espanhol chegam sob demanda, cada um no seu pedaço. A primeira pintura
// carrega só o idioma em uso, em vez dos três. `index.js` continua com os três
// presentes, para o app nativo, os testes e as ferramentas.
import portuguese from './locales/pt-BR/index.js';
import { DEFAULT_LOCALE, createLocaleStore, normalizeLocale, translateFrom } from './core.js';

export { DEFAULT_LOCALE, SUPPORTED_LOCALES, normalizeLocale } from './core.js';

const loaders = {
  en: () => import('./locales/en/index.js'),
  es: () => import('./locales/es/index.js'),
};
const dictionaries = { [DEFAULT_LOCALE]: portuguese };
const pending = new Map();

export function isLocaleLoaded(value) {
  return Boolean(dictionaries[normalizeLocale(value)]);
}

// Resolve com o idioma normalizado quando o catálogo dele está pronto. Uma
// falha de carga rejeita e pode ser tentada de novo.
export function loadLocale(value) {
  const locale = normalizeLocale(value);
  if (dictionaries[locale]) return Promise.resolve(locale);
  if (!pending.has(locale)) {
    pending.set(locale, loaders[locale]()
      .then((module) => {
        dictionaries[locale] = module.default;
        return locale;
      })
      .finally(() => pending.delete(locale)));
  }
  return pending.get(locale);
}

export function translate(locale, key, values = {}) {
  return translateFrom(dictionaries, locale, key, values);
}

export function createI18n(initialLocale) {
  return createLocaleStore(initialLocale, translate);
}
