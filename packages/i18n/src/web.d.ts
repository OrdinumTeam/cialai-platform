// SPDX-License-Identifier: Apache-2.0
import type { Locale, TranslationValues } from './index.js';

export type { Locale, TranslationValues } from './index.js';
export declare const DEFAULT_LOCALE: Locale;
export declare const SUPPORTED_LOCALES: readonly Locale[];
export declare function normalizeLocale(value: unknown): Locale;
export declare function isLocaleLoaded(value: unknown): boolean;
export declare function loadLocale(value: unknown): Promise<Locale>;
export declare function translate(locale: unknown, key: string, values?: TranslationValues): string;
export declare function createI18n(initialLocale?: unknown): Readonly<{
  getLocale(): Locale;
  setLocale(value: unknown): Locale;
  subscribe(listener: () => void): () => boolean;
  t(key: string, values?: TranslationValues): string;
}>;
