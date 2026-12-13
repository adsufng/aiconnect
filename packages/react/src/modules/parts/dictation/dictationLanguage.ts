// Keep the site's full tag for dictation. For a bare language, take the visitor's region from the browser,
// then the built in default where there is one.

import type { Locale } from '../../../pickerMessages.ts';

const DEFAULT_REGIONS: Record<Locale, string> = {
  en: 'en-US',
  fr: 'fr-FR',
  he: 'he-IL',
  ar: 'ar-EG',
  zh: 'zh-CN',
};

export function dictationLanguage(locale: string, browserLanguages: readonly string[]): string {
  if (locale.includes('-')) {
    return locale;
  }
  const match = browserLanguages.find((tag) => tag.toLowerCase().startsWith(`${locale}-`));
  return match ?? (Object.hasOwn(DEFAULT_REGIONS, locale) ? DEFAULT_REGIONS[locale as Locale] : locale);
}
