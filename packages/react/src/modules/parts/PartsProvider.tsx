// Gives the conversation parts their copy in a host that draws them in its own pages and has no AiConnect
// client: the question box, a turn's tools and answer, and the files of a question. The host supplies the
// turns and the callbacks. The provider draws the element the parts stand in, which carries the class
// their styles read their shades from and the reading direction of the language.

import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { ModuleCopyContext, moduleCopyOf } from '../../ModuleCopyContext.ts';
import type { ModuleMessages } from '../../moduleMessages.ts';
import { moduleClass } from './moduleClass.ts';

export interface PartsProviderProps {
  // The host's BCP 47 language tag for file sizes and dictation. English is the default.
  locale?: string;
  // The host's own words, each in place of the built in one of the language.
  moduleMessages?: Partial<ModuleMessages>;
  className?: string;
  children: ReactNode;
}

export function PartsProvider({ locale, moduleMessages, className, children }: PartsProviderProps) {
  const copy = useMemo(() => moduleCopyOf(locale, moduleMessages), [locale, moduleMessages]);
  return (
    <ModuleCopyContext.Provider value={copy}>
      <div className={moduleClass('parts', className)} dir={copy.moduleMessages.dir}>{children}</div>
    </ModuleCopyContext.Provider>
  );
}
