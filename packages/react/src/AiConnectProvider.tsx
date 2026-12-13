// Holds the AiConnect client for a React tree, the copy of the connect window and of the interface
// modules in the page's language, and renders the connect window when it is open. It supplies
// ModuleCopyContext, where the modules' conversation parts read their copy.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import type { AiConnect, ConnectionState } from '@tensorpass/aiconnect';
import { ConnectModal } from './ConnectModal.tsx';
import { builtInFailureMessages, builtInMessages } from './messages.ts';
import type { FailureMessages, ModuleMessages, PickerMessages } from './messages.ts';
import { ModuleCopyContext, moduleCopyOf } from './ModuleCopyContext.ts';
import { builtInWebMessages } from './webAccountMessages.ts';
import type { WebAccountMessages } from './webAccountMessages.ts';

interface AiConnectContextValue {
  client: AiConnect;
  state: ConnectionState;
  // The page's language, which also formats prices and numbers.
  locale: string;
  messages: PickerMessages;
  moduleMessages: ModuleMessages;
  webMessages: WebAccountMessages;
  failureMessages: FailureMessages;
  isPickerOpen: boolean;
  openPicker: () => void;
  closePicker: () => void;
}

const AiConnectContext = createContext<AiConnectContextValue | null>(null);

// The server cannot see the visitor's wallet, so the page hydrates checking and shows the
// connection right after.
const SERVER_STATE: ConnectionState = { status: 'checking' };

export interface AiConnectProviderProps {
  client: AiConnect;
  // The page's BCP 47 language tag for prices, file sizes and dictation, including languages the site supplies.
  locale?: string;
  messages?: PickerMessages;
  moduleMessages?: ModuleMessages;
  webMessages?: WebAccountMessages;
  // The words of each failure, in place of the built in ones of the page's language.
  failureMessages?: FailureMessages;
  children: ReactNode;
}

export function AiConnectProvider(props: AiConnectProviderProps) {
  const { client, locale = 'en', messages, moduleMessages, webMessages, failureMessages, children } = props;
  const state = useSyncExternalStore(
    (listener) => client.subscribe(listener),
    () => client.state,
    () => SERVER_STATE,
  );
  const [isPickerOpen, setPickerOpen] = useState(false);
  const openPicker = useCallback(() => setPickerOpen(true), []);
  const closePicker = useCallback(() => setPickerOpen(false), []);

  // The window closes once the wallet connects the site.
  useEffect(() => client.subscribe((next) => {
    if (next.status === 'connected') {
      setPickerOpen(false);
    }
  }), [client]);

  const copy = useMemo(() => moduleCopyOf(locale, moduleMessages), [locale, moduleMessages]);
  const value = useMemo(() => ({
    client,
    state,
    locale: copy.locale,
    moduleMessages: copy.moduleMessages,
    messages: messages ?? builtInMessages[copy.messageLocale],
    webMessages: webMessages ?? builtInWebMessages[copy.messageLocale],
    failureMessages: failureMessages ?? builtInFailureMessages[copy.messageLocale],
    isPickerOpen,
    openPicker,
    closePicker,
  }), [client, state, copy, messages, webMessages, failureMessages, isPickerOpen, openPicker, closePicker]);

  return (
    <ModuleCopyContext.Provider value={copy}>
      <AiConnectContext.Provider value={value}>
        {children}
        {isPickerOpen ? <ConnectModal /> : null}
      </AiConnectContext.Provider>
    </ModuleCopyContext.Provider>
  );
}

export function useAiConnect(): AiConnectContextValue {
  const value = useContext(AiConnectContext);
  if (!value) {
    throw new Error('useAiConnect must be used inside AiConnectProvider');
  }
  return value;
}
