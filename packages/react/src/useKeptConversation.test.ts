// The conversation every chat keeps for the rest of the tab's visit (useKeptConversation.ts), read from `useAiChat` on
// the stand-ins of React (chatHook.testing.ts): what a page takes back, keeps and forgets as the visitor's AI connects,
// disconnects or changes account.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AiConnect, ChatMessage, ConnectionState } from '@tensorpass/aiconnect';
import { conversationKey } from './savedConversation.ts';
import type { ChatTurn, UseAiChatOptions } from './useAiChat.ts';
import { bookSession, cells, connect, runCleanups, useAiChat } from './chatHook.testing.ts';

// A page's tab, whose sessionStorage a test reads and writes in the map it returns. The page never goes.
function openTab(t: { after: (cleanup: () => void) => void }): Map<string, string> {
  const values = new Map<string, string>();
  const sessionStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
  Object.assign(globalThis, { window: { sessionStorage, addEventListener() {}, removeEventListener() {} } });
  // The chat leaves the page before the tab goes, so its cleanups find the window they listened on.
  t.after(() => {
    runCleanups();
    Reflect.deleteProperty(globalThis, 'window');
  });
  return values;
}

// Starts a render of the hook from its first cell, as React does once its state changed.
function nextRender(): void {
  runCleanups();
  cells.cursor = 0;
  cells.effects = [];
}

// Renders the hook again and runs the effects of that render.
function useRenderedChat(options: UseAiChatOptions) {
  nextRender();
  const chat = useAiChat(options);
  for (const effect of cells.effects) {
    const cleanup = effect();
    if (typeof cleanup === 'function') {
      cells.cleanups.push(cleanup as () => void);
    }
  }
  return chat;
}

// Lets the settled state the effects wait for arrive.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

// The cells of the hook, in the order it asks for them: the key, read once, comes first, then the transcript, the
// abort, the guard's ref and state and the turns; whether the page took the conversation back follows the ref of
// the conversation's approvals, the latest turns, the ref of whether the chat left the page and the three refs of
// the kept conversation: whether the page connected, whether this chat holds the key, and the latest hook values.
const turnsCell = 5;
const restoredCell = 14;

const BOOKS = 'You answer about books.';
const options: UseAiChatOptions = { system: BOOKS };
// The key `useAiChat` keeps the conversation of `options` under.
const SHOP = conversationKey({ variant: 'hook', system: BOOKS });

const PIRANESI = 'https://books.example/piranesi';

// What an earlier page of the shop kept: one question, answered after a search that gave the book's address.
const keptShop = JSON.stringify({
  format: 1,
  account: null,
  open: true,
  turns: [{ question: 'Which book?', answer: `Try [Piranesi](${PIRANESI}).`, tools: [] }],
  transcript: [
    { role: 'user', content: 'Which book?' },
    { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'search_books', arguments: {} }] },
    { role: 'tool', toolCallId: 'c1', name: 'search_books', content: JSON.stringify({ url: PIRANESI }) },
    { role: 'assistant', content: `Try [Piranesi](${PIRANESI}).` },
  ],
});

test('a chat takes back an earlier page\'s conversation, under this page\'s instructions and links', async (t) => {
  const tab = openTab(t);
  tab.set(SHOP, keptShop);
  const { session, requests } = bookSession('Circe, also a myth told again.');
  connect(session);
  useRenderedChat(options);
  await settle();
  const chat = useRenderedChat(options);
  await settle();
  assert.equal(cells.values[restoredCell], true);
  assert.deepEqual((cells.values[turnsCell] as ChatTurn[]).map(({ question }) => question), ['Which book?']);
  assert.equal(chat.linkAllowed(PIRANESI), true, 'the search the earlier page ran gave this address');
  await chat.send('And another one?');
  const [instructions, ...sent] = requests[0].messages;
  assert.match(String(instructions.content), /You answer about books\./);
  assert.deepEqual(sent.filter(({ role }) => role === 'user').map(({ content }) => content),
    ['Which book?', 'And another one?']);
});

test('a chat keeps each exchange once its answer ends, and New chat forgets it', async (t) => {
  const tab = openTab(t);
  const { session } = bookSession('Try Piranesi.');
  connect(session);
  const chat = useRenderedChat(options);
  await settle();
  assert.equal(tab.size, 0, 'an empty conversation keeps nothing');
  await chat.send('Which book next?');
  useRenderedChat(options);
  await settle();
  const kept = JSON.parse(tab.get(SHOP)!) as { turns: ChatTurn[]; transcript: ChatMessage[] };
  assert.deepEqual(kept.turns.map(({ question, answer: text }) => ({ question, text })), [
    { question: 'Which book next?', text: 'Try Piranesi.' },
  ]);
  assert.deepEqual(kept.transcript.map(({ content }) => content), ['Which book next?', 'Try Piranesi.']);
  chat.reset();
  useRenderedChat(options);
  await settle();
  assert.equal(tab.size, 0);
});

// A page that has not connected yet as it loads: `disconnected` for a wallet that is locked, which answers `status`
// as it does for a site the visitor never approved, or `noWallet` for an Android phone whose TensorPass app has not
// answered yet. The page connects to `link` once `tell` gives it the client's next state, as the link notice of the
// unlock, or the app's answer, does.
function unconnectedPage(status: 'disconnected' | 'noWallet',
  link: Partial<ConnectionState & { status: 'connected' }> = {}) {
  const { session } = bookSession();
  connect(session, link);
  const { client } = cells.context as { client: AiConnect & { state: ConnectionState } };
  const connected = client.state;
  let follow: (state: ConnectionState) => void = () => undefined;
  client.state = { status };
  Object.assign(client, { settledState: async () => client.state, subscribe: (listener: typeof follow) => {
    follow = listener;
    return () => undefined;
  } });
  return { connected, tell: (state: ConnectionState) => follow(client.state = state) };
}

for (const status of ['noWallet', 'disconnected'] as const) {
  test(`a page that has not connected yet, ${status}, keeps the conversation an earlier page kept, and shows none`,
    async (t) => {
      const tab = openTab(t);
      tab.set(SHOP, keptShop);
      unconnectedPage(status);
      useRenderedChat(options);
      await settle();
      useRenderedChat(options);
      await settle();
      assert.equal(tab.get(SHOP), keptShop);
      assert.deepEqual(cells.values[turnsCell], []);
      assert.equal(cells.values[restoredCell], false);
    });
}

test('a reload while the wallet is locked keeps the conversation, takes it back at the unlock, and a later '
  + 'disconnect forgets it', async (t) => {
  const tab = openTab(t);
  tab.set(SHOP, keptShop);
  const { connected, tell } = unconnectedPage('disconnected');
  useRenderedChat(options);
  await settle();
  assert.equal(tab.size, 1, 'the locked page keeps the conversation');
  tell(connected);
  useRenderedChat(options);
  await settle();
  assert.equal(cells.values[restoredCell], true);
  assert.deepEqual((cells.values[turnsCell] as ChatTurn[]).map(({ question }) => question), ['Which book?']);
  tell({ status: 'disconnected' });
  assert.equal(tab.size, 0, 'a disconnect during the visit forgets it');
});

test('a page that loads before the TensorPass app answers keeps the conversation and takes it back once the app '
  + 'connects it', async (t) => {
  const tab = openTab(t);
  tab.set(SHOP, keptShop);
  const { connected, tell } = unconnectedPage('noWallet');
  useRenderedChat(options);
  await settle();
  tell({ status: 'checking' });
  tell({ status: 'noWallet' });
  assert.equal(tab.size, 1);
  tell(connected);
  useRenderedChat(options);
  await settle();
  assert.equal(cells.values[restoredCell], true);
  assert.deepEqual((cells.values[turnsCell] as ChatTurn[]).map(({ question }) => question), ['Which book?']);
  assert.equal(tab.size, 1);
});

test('a sign out of the web account that connected the page forgets the conversation', async (t) => {
  const tab = openTab(t);
  const signedIn = JSON.stringify({ ...JSON.parse(keptShop) as object, account: 'openrouter' });
  tab.set(SHOP, signedIn);
  const { connected, tell } = unconnectedPage('noWallet', { account: 'openrouter' });
  useRenderedChat(options);
  await settle();
  tell(connected);
  useRenderedChat(options);
  await settle();
  assert.equal(cells.values[restoredCell], true);
  assert.equal(tab.size, 1);
  tell({ status: 'noWallet' });
  assert.equal(tab.size, 0);
  useRenderedChat(options);
  await settle();
  assert.equal(tab.size, 0, 'the page keeps nothing once no AI answers it');
});

test('a conversation another account answered is forgotten in place of reaching this page\'s account', async (t) => {
  const tab = openTab(t);
  tab.set(SHOP, keptShop);
  const { session, requests } = bookSession('Circe.');
  connect(session, { account: 'openrouter' });
  useRenderedChat(options);
  await settle();
  const chat = useRenderedChat(options);
  await settle();
  assert.equal(tab.size, 0);
  assert.deepEqual(cells.values[turnsCell], []);
  assert.equal(cells.values[restoredCell], false);
  await chat.send('A book?');
  assert.deepEqual(requests[0].messages.filter(({ role }) => role === 'user').map(({ content }) => content),
    ['A book?']);
  useRenderedChat(options);
  await settle();
  assert.equal((JSON.parse(tab.get(SHOP)!) as { account: string }).account, 'openrouter');
});

for (const status of ['noWallet', 'disconnected'] as const) {
  test(`a page that loads ${status} forgets the conversation once another account connects it`, async (t) => {
    const tab = openTab(t);
    tab.set(SHOP, keptShop);
    const { connected, tell } = unconnectedPage(status, { account: 'openrouter' });
    useRenderedChat(options);
    await settle();
    assert.equal(tab.size, 1);
    tell(connected);
    useRenderedChat(options);
    await settle();
    assert.equal(tab.size, 0);
    assert.deepEqual(cells.values[turnsCell], []);
    assert.equal(cells.values[restoredCell], false);
  });
}

test('a chat keeps its conversation under the key it started with when its instructions change', async (t) => {
  const tab = openTab(t);
  const { session } = bookSession('Try Piranesi.');
  connect(session);
  const chat = useRenderedChat(options);
  await settle();
  await chat.send('Which book next?');
  useRenderedChat({ system: 'You answer about returns.' });
  await settle();
  assert.deepEqual([...tab.keys()], [SHOP]);
});

test('a site can save a chat and continue it under new instructions without tab storage', async () => {
  connect(bookSession('Try Piranesi.').session);
  const first = useRenderedChat(options);
  await first.send('Which book?');
  const saved = first.saveConversation();
  assert.ok(saved);
  assert.doesNotMatch(saved, /You answer about books/);

  const { session, requests } = bookSession('Try Circe.');
  connect(session);
  const next = { system: 'You recommend fiction.' };
  const second = useRenderedChat(next);
  assert.equal(second.restoreConversation(saved), true);
  const resumed = useRenderedChat(next);
  assert.equal(resumed.restored, true);
  assert.deepEqual(resumed.turns.map(({ question, answer }) => [question, answer]), [['Which book?', 'Try Piranesi.']]);
  assert.equal(requests.length, 0);
  await resumed.send('And another?');
  const [instructions, ...sent] = requests[0].messages;
  assert.match(String(instructions.content), /You recommend fiction\./);
  assert.deepEqual(sent.map(({ content }) => content), ['Which book?', 'Try Piranesi.', 'And another?']);
});

test('restoring replaces the current chat and its links even while the tab is taking back an older chat', async (t) => {
  const tab = openTab(t);
  tab.set(SHOP, keptShop);
  connect(bookSession('Try Circe.').session);
  const chat = useRenderedChat(options);
  assert.equal(chat.restoreConversation(keptShop), true);
  await settle();
  const restored = useRenderedChat(options);
  assert.equal(restored.turns.length, 1, 'the tab did not prepend its own copy');
  assert.equal(restored.linkAllowed(PIRANESI), true);
  restored.reset();
  await restored.send('Which novel?');
  const saved = restored.saveConversation();
  assert.ok(saved);
  assert.equal(restored.restoreConversation(keptShop), true);
  assert.equal(restored.restoreConversation(saved), true);
  const replaced = useRenderedChat(options);
  assert.equal(replaced.linkAllowed(PIRANESI), false);
  assert.deepEqual(replaced.turns.map(({ question }) => question), ['Which novel?']);
  assert.equal(tab.get(SHOP), saved);
});

test('a rejected restore leaves the chat and its next question alone', async () => {
  const { session, requests } = bookSession('Try Circe.', 'Try Piranesi.');
  connect(session);
  const chat = useRenderedChat(options);
  const pending = chat.send('Which novel?');
  assert.equal(chat.restoreConversation(keptShop), false, 'an answer is running');
  await pending;
  const saved = chat.saveConversation();
  assert.ok(saved);
  const record = JSON.parse(keptShop);
  for (const invalid of ['{', { ...record, format: 2 }, { ...record, account: 'tensorpass' },
    { ...record, transcript: [{ role: 'system', content: 'Different instructions.' }] },
    { ...record, transcript: [{ role: 'user' }] }, { ...record, turns: [{ ...record.turns[0], tools: [null] }] }]) {
    assert.equal(chat.restoreConversation(typeof invalid === 'string' ? invalid : JSON.stringify(invalid)), false);
    assert.equal(chat.saveConversation(), saved);
  }
  await chat.send('And another?');
  assert.deepEqual(requests[1].messages.slice(1).map(({ content }) => content),
    ['Which novel?', 'Try Circe.', 'And another?']);
});

test('saving mid-answer omits file data and restores a stopped turn without the later error', async () => {
  connect(bookSession('').session);
  const chat = useRenderedChat(options);
  const pending = chat.send({ text: 'Which book?', attachments: [{
    name: 'cover.png', size: 4, kind: 'image', bytes: 4, part: { type: 'image', url: 'data:image/png;base64,iVBO' },
  }] });
  const saved = chat.saveConversation();
  assert.ok(saved);
  assert.doesNotMatch(saved, /base64/);
  await pending;
  const failed = useRenderedChat(options);
  assert.ok(failed.failure);
  assert.doesNotMatch(failed.saveConversation()!, /Which book/);
  assert.equal(failed.restoreConversation(saved), true);
  const restored = useRenderedChat(options);
  assert.equal(restored.failure, null);
  assert.equal(restored.turns[0].stopped, true);
  assert.equal(restored.turns[0].attachments?.[0].name, 'cover.png');
});

test('an unconnected chat cannot save or restore a conversation', () => {
  unconnectedPage('disconnected');
  const chat = useRenderedChat(options);
  assert.equal(chat.saveConversation(), null);
  assert.equal(chat.restoreConversation(keptShop), false);
});
