// What `useAiChat` does with the conversation every chat keeps for the rest of the tab's visit
// (savedConversation.ts): the key, read once as the chat starts; taking back what an earlier page kept once an AI
// answers the page; keeping the conversation each time an answer ends and as the page goes; and forgetting it when the
// page loses the AI it had.
//
// A page forgets the conversation only once it was connected during this visit and then lost the connection, as when
// the visitor signs out of a web account or disconnects the site in the wallet. A page that has not connected yet keeps
// it, whatever it answers until then: a locked wallet answers `disconnected` until the visitor unlocks it, and an
// Android phone answers `noWallet` until the TensorPass app answers the page. New chat forgets it too.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { createApprovalMemory, createChatGuard } from '@tensorpass/aiconnect';
import type { AiConnect, ChatMessage, ConnectionState, GuardPolicy } from '@tensorpass/aiconnect';
import {
  belongsTo, claimConversation, conversationKey, forgetSaved, keptConversation, parseConversation, readConversation,
  storedText, writeConversation,
} from './savedConversation.ts';
import type { ChatVariant, SavedConversation } from './savedConversation.ts';
import type { ChatState } from './useAiChat.ts';

// The states of a page that lost the AI it had: no wallet and no web account, or a wallet that does not connect the
// site. They forget the conversation only after the page was connected.
const LOST = new Set<ConnectionState['status']>(['noWallet', 'disconnected']);

// What keeping a conversation reads from the hook and writes back into it.
export interface KeptChat {
  // The key the conversation is kept under, or null for a chat that keeps none, as the search bar.
  key: string | null;
  client: AiConnect;
  system: string;
  guards?: GuardPolicy;
  chat: ChatState;
  left: RefObject<boolean>;
}

// What the page knows of its conversation: whether it was connected during this visit, and whether this chat holds
// the conversation's key on the page.
interface KeptProgress {
  connectedRef: RefObject<boolean>;
  ownsRef: RefObject<boolean>;
}

// The key the chat keeps its conversation under, read once as the chat starts, as its instructions are: a chat whose
// key changed would write one conversation under another's key. A null variant keeps none.
export function useConversationKey(variant: ChatVariant | null, system: string): string | null {
  const [key] = useState(() => (variant ? conversationKey({ variant, system }) : null));
  return key;
}

// A late tab restore keeps any question already sent on this page. A conversation the site picks replaces the
// previous one, including the links its guard remembered and the calls the visitor approved.
function putBack(saved: SavedConversation, { chat, system, guards }: KeptChat, mode: 'prepend' | 'replace'): void {
  const replace = mode === 'replace';
  const messages: ChatMessage[] = [{ role: 'system', content: system }, ...saved.transcript];
  if (!replace) {
    messages.push(...chat.transcriptRef.current.slice(1));
  }
  const guard = (replace ? null : chat.activeGuardRef.current) ?? createChatGuard(guards);
  guard.remember(messages);
  chat.transcriptRef.current = messages;
  chat.activeGuardRef.current = guard;
  chat.setGuard(guard);
  if (replace) {
    chat.approvalMemoryRef.current = createApprovalMemory();
    chat.setFailure(null);
    chat.setTurns(saved.turns);
  } else {
    chat.setTurns((current) => [...saved.turns, ...current]);
  }
}

// The tab and the site keep the same exchanges. The open state belongs to this tab alone.
function snapshot({ client, chat }: KeptChat): SavedConversation | null {
  const { state } = client;
  if (state.status !== 'connected') {
    return null;
  }
  const conversation = keptConversation({
    turns: chat.turnsRef.current, busy: chat.abortRef.current !== null, transcript: chat.transcriptRef.current,
  });
  return { ...conversation, open: false, account: state.account ?? null };
}

function save(key: string, kept: KeptChat): void {
  const saved = snapshot(kept);
  if (saved) {
    writeConversation(key, { ...saved, open: readConversation(key)?.open ?? false });
  }
}

// Takes back what an earlier page kept under `key`, when the account that answers this page answered it. A
// conversation of another account is forgotten, since its questions and its tools' results belong to that account.
function takeBack(key: string, state: Extract<ConnectionState, { status: 'connected' }>, kept: KeptChat): boolean {
  const saved = readConversation(key);
  if (!saved) {
    return false;
  }
  if (!belongsTo(saved, state.account ?? null)) {
    forgetSaved(key);
    return false;
  }
  putBack(saved, kept, 'prepend');
  return true;
}

// Claims the key for this chat of the page, takes back what an earlier page kept the first time the page connects,
// and forgets it when a page that was connected loses its AI (`LOST`). A wallet that is locked or failed, and a page
// that has not connected yet, keep it.
function useTakeBack(key: string | null, client: AiConnect, latest: RefObject<KeptChat>,
  { connectedRef, ownsRef }: KeptProgress) {
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    const release = key ? claimConversation(key) : null;
    ownsRef.current = release !== null;
    if (!key || !release) {
      return undefined;
    }
    let live = true;
    const follow = (state: ConnectionState) => {
      if (state.status === 'connected' && !connectedRef.current) {
        connectedRef.current = true;
        setRestored(takeBack(key, state, latest.current));
      } else if (connectedRef.current && LOST.has(state.status)) {
        forgetSaved(key);
      }
    };
    void client.settledState().then((state) => live && follow(state));
    const unsubscribe = client.subscribe(follow);
    return () => {
      live = false;
      unsubscribe();
      release();
    };
  }, [client, key, latest, connectedRef, ownsRef]);
  return { restored, setRestored };
}

// Keeps the conversation each time an answer ends and as the page goes, once the page took back what an earlier
// page kept: the empty conversation a page opens with replaces nothing.
function useSaving(key: string | null, { turns, busy }: ChatState, latest: RefObject<KeptChat>,
  { connectedRef, ownsRef }: KeptProgress) {
  useEffect(() => {
    if (key && connectedRef.current && ownsRef.current && !busy) {
      save(key, latest.current);
    }
  }, [key, turns, busy, latest, connectedRef, ownsRef]);
  useEffect(() => {
    if (!key || typeof window === 'undefined') {
      return undefined;
    }
    const onHide = () => connectedRef.current && ownsRef.current && save(key, latest.current);
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, [key, latest, connectedRef, ownsRef]);
}

// The site can keep its own copy even where the tab's storage is blocked or another chat holds this key.
export function useKeptConversation(kept: KeptChat) {
  const { key } = kept;
  const connectedRef = useRef(false);
  const ownsRef = useRef(false);
  const latest = useRef(kept);
  useEffect(() => {
    latest.current = kept;
  });
  const { restored, setRestored } = useTakeBack(key, kept.client, latest, { connectedRef, ownsRef });
  useSaving(key, kept.chat, latest, { connectedRef, ownsRef });
  const forget = useCallback(() => {
    if (key && ownsRef.current) {
      forgetSaved(key);
    }
  }, [key]);

  const saveConversation = useCallback(() => {
    const current = latest.current;
    const saved = key && !current.left.current && snapshot(current);
    return saved ? storedText(saved) : null;
  }, [key]);

  const restoreConversation = useCallback((text: string) => {
    const current = latest.current;
    const { state } = current.client;
    if (!key || current.left.current || current.chat.abortRef.current || state.status !== 'connected') {
      return false;
    }
    const saved = parseConversation(text);
    if (!saved || !belongsTo(saved, state.account ?? null)) {
      return false;
    }
    putBack(saved, current, 'replace');
    // A pending settledState must not prepend the tab's conversation after the site chose one.
    connectedRef.current = true;
    setRestored(true);
    return true;
  }, [key, setRestored]);

  return { restored, forget, saveConversation, restoreConversation };
}
