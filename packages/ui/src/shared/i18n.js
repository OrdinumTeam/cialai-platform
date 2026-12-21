// SPDX-License-Identifier: Apache-2.0
import { useSyncExternalStore } from 'react';
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, createI18n, isLocaleLoaded, loadLocale, normalizeLocale } from '@cialai/i18n/web';

export const LANGUAGE_STORAGE_KEY = 'cialai_language';

function systemLocale() {
  if (typeof globalThis.document === 'undefined' || typeof globalThis.navigator === 'undefined') return 'pt-BR';
  return globalThis.navigator.languages?.[0] || globalThis.navigator.language || 'pt-BR';
}

function initialLocale() {
  const shellLocale = globalThis.__CIALAI_SHELL__?.locale;
  if (shellLocale) return shellLocale;
  try {
    const stored = globalThis.localStorage?.getItem(LANGUAGE_STORAGE_KEY);
    if (stored) return stored;
  } catch {
    // A WebView pode negar o armazenamento antes que a origem local esteja pronta.
  }
  return systemLocale();
}

// Só o português de reserva vem com a página. Os outros idiomas chegam sob
// demanda: o pedido de idioma vale na hora, e a interface troca quando o
// catálogo dele está pronto, com o português no meio tempo.
const instance = createI18n(DEFAULT_LOCALE);
let wanted = normalizeLocale(initialLocale());

function applyLocale(locale) {
  const root = globalThis.document?.documentElement;
  if (!root) return;
  root.lang = locale;
  if (root.dataset) root.dataset.locale = locale;
  else root.setAttribute?.('data-locale', locale);
}

function activate(locale) {
  if (locale !== wanted) return;
  instance.setLocale(locale);
  applyLocale(instance.getLocale());
}

function request(locale) {
  wanted = locale;
  if (isLocaleLoaded(locale)) {
    activate(locale);
    return Promise.resolve(locale);
  }
  return loadLocale(locale).then(() => { activate(locale); return locale; });
}

applyLocale(instance.getLocale());

// Resolve quando o idioma de abertura está ativo, ou ficou no português porque
// o catálogo não carregou. Nunca rejeita: as entradas esperam por ela antes da
// primeira pintura, para não mostrar um idioma e trocar logo depois.
export const localeReady = request(wanted).catch(() => instance.getLocale());

export const getLocale = instance.getLocale;
export const translate = instance.t;

export function setLocale(value) {
  const locale = normalizeLocale(value);
  try {
    globalThis.localStorage?.setItem(LANGUAGE_STORAGE_KEY, locale);
  } catch {
    // A escolha continua válida nesta sessão quando o armazenamento não está disponível.
  }
  request(locale).catch(() => {});
  return locale;
}

// Traz todos os idiomas, para a troca em Preferências ser imediata. Resolve
// quando todos chegaram ou falharam.
export function preloadLocales() {
  return Promise.all(SUPPORTED_LOCALES.map((locale) => loadLocale(locale).catch(() => null)));
}

export function useI18n() {
  const locale = useSyncExternalStore(instance.subscribe, instance.getLocale, instance.getLocale);
  return { locale, setLocale, t: translate };
}
