// The copy the interface modules and their conversation parts read: the page's language and the words of
// that language. AiConnectProvider supplies it beside its client. PartsProvider supplies it alone, for a
// host that draws the parts in its own pages and has no client.

import { createContext, useContext } from 'react';
import { builtInModuleMessages } from './moduleMessages.ts';
import type { ModuleMessages } from './moduleMessages.ts';
import type { Locale } from './pickerMessages.ts';

export interface ModuleCopy {
  // The full tag formats sizes and prices and sets the language of dictation.
  locale: string;
  messageLocale: Locale;
  moduleMessages: ModuleMessages;
}

export const ModuleCopyContext = createContext<ModuleCopy | null>(null);

// A site can supply words in any language. Only the built in words fall back to English.
export function moduleCopyOf(tag = 'en', overrides?: Partial<ModuleMessages>): ModuleCopy {
  let locale: Intl.Locale;
  try {
    locale = new Intl.Locale(tag);
  } catch {
    locale = new Intl.Locale('en');
  }
  const language = locale.language;
  const messageLocale = Object.hasOwn(builtInModuleMessages, language) ? language as Locale : 'en';
  const builtIn = builtInModuleMessages[messageLocale];
  return {
    locale: locale.toString(),
    messageLocale,
    moduleMessages: overrides ? { ...builtIn, ...overrides } : builtIn,
  };
}

export function useModuleCopy(): ModuleCopy {
  const copy = useContext(ModuleCopyContext);
  if (!copy) {
    throw new Error('useModuleCopy must be used inside AiConnectProvider or PartsProvider');
  }
  return copy;
}
