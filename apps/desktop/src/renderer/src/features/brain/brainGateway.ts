/**
 * The cloud's chats on screen: the account's cloud brain as the window's cloud computer (a `GatewayLike`), so a cloud
 * bot's chat is the same sidebar, transcript, work trail and composer as any other. It speaks to the Mac's core
 * (`brain.*`, brainStore.ts), which holds the brain's socket; chat-core `brainChat.ts` draws the brain's entries as the
 * app's threads and messages. What the brain has no part in yet answers `unsupported`.
 *
 * Put on screen by the computer switcher in place of the person's own cloud computer while the account's switch is
 * on (cloudClient.ts).
 */
import { BRAIN_LIMITS, ComputerStatusSchema, SettingsSchema, type Bot, type BrainChat, type BrainEntry, type EventName, type FileAttachment, type Message, type MethodName, type MethodParams, type MethodResult, type Snapshot, type Thread } from '@appubot/protocol';
import { brainMessages, brainPreview, brainReplyId, brainTaskActive, brainThread } from '@appubot/chat-core';
import { GatewayError, localGateway, type CallOptions, type ConnectionState, type GatewayLike } from '../../lib/gateway';
import { t } from '../../lib/i18n';
import { brainCall, loadBrain, loadEntries, useBrain, type BrainStore } from './brainStore';

/** a chat shown before the brain has it: its first message makes it (`threads.start`) */
const DRAFT = 'brain-new-';
const isDraft = (id: string | undefined): boolean => !!id?.startsWith(DRAFT);
/** how long a send waits for the brain's copy of the message after the brain took it */
const ECHO_WAIT_MS = 5_000;

export const BRAIN_CLIENT = Symbol('brain');

function emptySystem(): Snapshot['system'] {
  return {
    version: '', hostName: 'AppuBot Cloud', platform: 'linux', arch: 'x64', homeDir: '/', dataDir: '/', uptimeSec: 0,
    tailscale: { installed: false, running: false, ips: [] }, gateway: { port: 0, hosts: [] },
  };
}

export class BrainGateway implements GatewayLike {
  readonly [BRAIN_CLIENT] = true;
  state: ConnectionState = 'idle';
  snapshot: Snapshot | null = null;
  readonly serverFeatures: readonly string[] = [];
  readonly role = 'owner' as const;
  private any = new Set<(event: EventName, payload: unknown, seq: number) => void>();
  private states = new Set<(s: ConnectionState, err?: string) => void>();
  private seq = 0;
  private off: (() => void) | null = null;
  private drafts = new Map<string, Thread>();
  /** what was last said about each chat's messages, so only a change goes out */
  private sent = new Map<string, Map<string, string>>();
  private threadsSent = new Map<string, string>();
  private botsSent = new Map<string, string>();
  /** a clientId shortened for the brain: the window's own */
  private clientIds = new Map<string, string>();

  connect(): void {
    if (this.state === 'connected' || this.state === 'connecting') return;
    this.setState('connecting');
    void (async () => {
      const view = useBrain.getState().view ?? await loadBrain();
      if (this.state !== 'connecting') return;
      if (!view?.on) { this.setState('closed', t('brain.off')); return; }
      this.hello();
      this.off = useBrain.subscribe((s, before) => this.follow(s, before));
    })();
  }

  close(): void {
    this.off?.();
    this.off = null;
    this.setState('closed');
  }

  onAny(fn: (event: EventName, payload: unknown, seq: number) => void): () => void { this.any.add(fn); return () => { this.any.delete(fn); }; }
  onState(fn: (s: ConnectionState, err?: string) => void): () => void { this.states.add(fn); return () => { this.states.delete(fn); }; }
  fileUrl(file: Pick<FileAttachment, 'url'> | string): string { const raw = typeof file === 'string' ? file : file.url; return /^(data:|blob:|https?:)/.test(raw) ? raw : ''; }

  async call<M extends MethodName>(method: M, params?: MethodParams<M>, _opts?: CallOptions): Promise<MethodResult<M>> {
    const fn = (this.handlers as Record<string, ((p: never) => unknown) | undefined>)[method];
    if (!fn) throw new GatewayError('unsupported', t('brain.unsupported'));
    return (await fn((params ?? {}) as never)) as MethodResult<M>;
  }

  /* ---------- what the brain holds, as the window's ---------- */

  private bots(): Bot[] { return useBrain.getState().view?.bots ?? []; }

  private threadOf(chat: BrainChat, s: BrainStore = useBrain.getState()): Thread {
    const waiting = (s.view?.tasks ?? []).some((k) => k.chatId === chat.id && k.state === 'waiting');
    const turn = s.view?.turns[chat.id];
    return brainThread(chat, { ...(turn ? { turn } : {}), preview: brainPreview(s.entries[chat.id] ?? []), waiting });
  }

  private threads(s: BrainStore = useBrain.getState()): Thread[] {
    return [...(s.view?.chats ?? []).map((c) => this.threadOf(c, s)), ...this.drafts.values()];
  }

  private messages(chatId: string, s: BrainStore = useBrain.getState()): Message[] {
    const turn = s.view?.turns[chatId];
    const live = s.live[chatId];
    const msgs = brainMessages(chatId, s.entries[chatId] ?? [], { ...(turn ? { turn } : {}), ...(live ? { live } : {}) }, s.view?.tasks ?? []);
    return msgs.map((m) => (m.clientId && this.clientIds.has(m.clientId) ? { ...m, clientId: this.clientIds.get(m.clientId)! } : m));
  }

  private hello(): void {
    const s = useBrain.getState();
    const settings = localGateway().snapshot?.settings ?? SettingsSchema.parse({});
    this.snapshot = {
      bots: this.bots(), threads: this.threads(s), providers: [], pendingPermissions: [], devices: [], routines: [], channels: [], skills: [], groups: [], characters: [],
      computer: ComputerStatusSchema.parse({ backend: 'none', available: false, permissions: { accessibility: false, screenRecording: false } }),
      settings, system: emptySystem(),
    };
    for (const b of this.snapshot.bots) this.botsSent.set(b.id, JSON.stringify(b));
    for (const th of this.snapshot.threads) this.threadsSent.set(th.id, JSON.stringify(th));
    this.setState('connected');
    this.deliver('hello' as EventName, this.snapshot);
  }

  /** each change the Mac tells of, said as the computer's events */
  private follow(s: BrainStore, before: BrainStore): void {
    if (this.state !== 'connected' && this.state !== 'reconnecting') return;
    if (!s.view?.on) { this.close(); return; }
    if (s.view.link === 'connecting' && before.view?.link === 'open') this.setState('reconnecting');
    else if (s.view.link === 'open' && this.state === 'reconnecting') this.setState('connected');
    if (s.view !== before.view) {
      const bots = new Map(s.view.bots.map((b) => [b.id, b]));
      for (const id of [...this.botsSent.keys()]) if (!bots.has(id)) { this.botsSent.delete(id); this.deliver('bot.deleted', { id }); }
      for (const b of bots.values()) { const json = JSON.stringify(b); if (this.botsSent.get(b.id) !== json) { this.botsSent.set(b.id, json); this.deliver('bot.updated', b); } }
    }
    if (s.view !== before.view || s.entries !== before.entries) {
      const ids = new Set(s.view.chats.map((c) => c.id));
      for (const id of [...this.threadsSent.keys()]) if (!ids.has(id) && !this.drafts.has(id)) { this.threadsSent.delete(id); this.sent.delete(id); this.deliver('thread.deleted', { id }); }
      for (const c of s.view.chats) {
        const th = this.threadOf(c, s);
        const json = JSON.stringify(th);
        if (this.threadsSent.get(th.id) !== json) { this.threadsSent.set(th.id, json); this.deliver('thread.updated', th); }
      }
    }
    // a chat's messages: when its entries, its turn, what streams or a task of it changed
    const chats = new Set<string>();
    for (const id of Object.keys(s.entries)) if (s.entries[id] !== before.entries[id]) chats.add(id);
    for (const id of new Set([...Object.keys(s.live), ...Object.keys(before.live)])) if (s.live[id] !== before.live[id]) chats.add(id);
    const turns = s.view.turns;
    const was = before.view?.turns ?? {};
    for (const id of new Set([...Object.keys(turns), ...Object.keys(was)])) if (turns[id]?.turnId !== was[id]?.turnId || turns[id]?.state !== was[id]?.state) chats.add(id);
    if (s.view.tasks !== before.view?.tasks) for (const k of s.view.tasks) chats.add(k.chatId);
    for (const id of chats) if (s.loaded[id]) this.sayMessages(id, s, before);
  }

  private sayMessages(chatId: string, s: BrainStore, before: BrainStore): void {
    const said = this.sent.get(chatId) ?? new Map<string, string>();
    this.sent.set(chatId, said);
    const ended = (before.view?.turns[chatId] && !s.view?.turns[chatId]) ? before.view.turns[chatId]!.turnId : null;
    for (const m of this.messages(chatId, s)) {
      const json = JSON.stringify(m);
      if (said.get(m.id) === json) continue;
      const first = !said.has(m.id);
      said.set(m.id, json);
      this.deliver('message.created', { ...m, updatedAt: first ? m.updatedAt : Math.max(m.updatedAt, Date.now()) });
      if (m.role === 'agent' && m.status !== 'streaming' && ended && m.id === brainReplyId(ended)) {
        this.deliver('message.completed', { threadId: chatId, messageId: m.id, status: m.status === 'error' ? 'error' : m.status === 'cancelled' ? 'cancelled' : 'complete', ...(m.error ? { error: m.error } : {}) });
      }
    }
  }

  private async history(chatId: string): Promise<Message[]> {
    if (isDraft(chatId)) return [];
    await loadEntries(chatId);
    const s = useBrain.getState();
    const msgs = this.messages(chatId, s);
    const said = new Map(msgs.map((m) => [m.id, JSON.stringify(m)]));
    this.sent.set(chatId, said);
    return msgs;
  }

  private newDraft(botId: string): Thread {
    const now = Date.now();
    const chat: BrainChat = { id: `${DRAFT}${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`, title: '', createdAt: now, updatedAt: now, lastSeq: 0, botId };
    const th = brainThread(chat);
    this.drafts.set(th.id, th);
    this.deliver('thread.updated', th);
    return th;
  }

  /** the bot's newest chat (its current one) */
  private currentChat(botId: string): BrainChat | undefined {
    return (useBrain.getState().view?.chats ?? []).filter((c) => c.botId === botId).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  }

  private async send(p: MethodParams<'chat.send'>): Promise<MethodResult<'chat.send'>> {
    if (!p.text.trim()) throw new GatewayError('unsupported', t('brain.textOnly'));
    if (p.attachments?.length || p.images?.length) throw new GatewayError('unsupported', t('brain.textOnly'));
    const draft = p.threadId && isDraft(p.threadId) ? this.drafts.get(p.threadId) : undefined;
    const chatId = draft ? undefined : p.threadId ?? (p.botId ? this.currentChat(p.botId)?.id : undefined);
    const botId = draft?.botId ?? p.botId ?? (chatId ? useBrain.getState().view?.chats.find((c) => c.id === chatId)?.botId : undefined);
    const own = p.clientId ?? `local:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const clientId = own.length > BRAIN_LIMITS.clientId ? own.slice(-BRAIN_LIMITS.clientId) : own;
    this.clientIds.set(clientId, own);
    const r = await brainCall('brain.send', { text: p.text.slice(0, BRAIN_LIMITS.text), clientId, ...(chatId ? { chatId } : { botId: botId! }) }, 60_000);
    if (draft) {
      this.drafts.delete(draft.id);
      // the window moves to the brain's chat once this answers (its thread id); the shown one goes after
      setTimeout(() => this.deliver('thread.deleted', { id: draft.id }), 0);
    }
    await loadEntries(r.chatId).catch(() => []);
    const echo = await this.echoOf(r.chatId, clientId);
    const now = Date.now();
    const userMessage: Message = echo
      ? { ...(this.messages(r.chatId).find((m) => m.id === echo.id) as Message), clientId: own }
      : { id: `brain-sent-${clientId}`, threadId: r.chatId, role: 'user', parts: [{ type: 'text', text: p.text }], status: 'complete', via: 'desktop', clientId: own, createdAt: now, updatedAt: now };
    return { userMessage, agentMessageId: brainReplyId(r.turnId) };
  }

  /** the brain's copy of a message this window sent */
  private echoOf(chatId: string, clientId: string): Promise<BrainEntry | null> {
    const find = (): BrainEntry | null => (useBrain.getState().entries[chatId] ?? []).find((e) => e.kind === 'user' && e.clientId === clientId) ?? null;
    const now = find();
    if (now) return Promise.resolve(now);
    return new Promise((resolve) => {
      const timer = setTimeout(() => { off(); resolve(null); }, ECHO_WAIT_MS);
      const off = useBrain.subscribe(() => { const e = find(); if (e) { clearTimeout(timer); off(); resolve(e); } });
    });
  }

  private handlers: { [M in MethodName]?: (p: MethodParams<M>) => MethodResult<M> | Promise<MethodResult<M>> } = {
    'bots.list': () => this.bots(),
    // what the window reads of any computer on screen, which the brain has no part in yet: nothing to show
    'apps.status': () => ({ configured: false, signingIn: false, pending: [] }),
    'teach.status': () => null,
    'devices.presence': () => ({ ok: true as const }),
    'routines.list': () => [],
    'skills.list': () => [],
    'bots.memory.get': () => ({ memory: '', path: '' }),
    'vault.list': () => ({ items: [], encrypted: true }),
    'endpoints.list': () => [],
    'providers.catalog': () => ({ catalogs: [] }),
    'providers.registry': () => ({ agents: [] }),
    'providers.profiles': () => ({ found: [] }),
    'threads.list': (p) => this.threads().filter((th) => !p?.botId || th.botId === p.botId).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, p?.limit ?? 100),
    'threads.start': (p) => this.newDraft(p.botId),
    'threads.create': (p) => { const c = this.currentChat(p.botId); return c ? this.threadOf(c) : this.newDraft(p.botId); },
    'threads.history': async (p) => (p.before ? { messages: [], hasMore: false } : { messages: await this.history(p.id), hasMore: false }),
    'threads.messages': async (p) => (p.before ? [] : this.history(p.id)),
    'threads.get': async (p) => {
      const chat = useBrain.getState().view?.chats.find((c) => c.id === p.id);
      const th = chat ? this.threadOf(chat) : this.drafts.get(p.id);
      if (!th) throw new GatewayError('not_found', t('brain.chatGone'));
      return { thread: th, messages: await this.history(p.id) };
    },
    'threads.rename': async (p) => {
      const draft = this.drafts.get(p.id);
      if (draft) { const th = { ...draft, title: p.title }; this.drafts.set(p.id, th); return th; }
      return this.threadOf(await brainCall('brain.rename', { chatId: p.id, title: p.title.slice(0, BRAIN_LIMITS.title) }));
    },
    'threads.delete': async (p) => {
      if (this.drafts.delete(p.id)) { this.deliver('thread.deleted', { id: p.id }); return { ok: true as const }; }
      await brainCall('brain.delete', { chatId: p.id });
      return { ok: true as const };
    },
    'threads.warm': () => ({ ok: true as const }),
    'threads.commands': () => ({ commands: [] }),
    'chat.send': (p) => this.send(p),
    'chat.cancel': async (p) => {
      const turn = useBrain.getState().view?.turns[p.threadId];
      if (turn) await brainCall('brain.cancel', { turnId: turn.turnId });
      const task = (useBrain.getState().view?.tasks ?? []).find((k) => k.chatId === p.threadId && brainTaskActive(k));
      if (!turn && task) await brainCall('brain.task', { taskId: task.id, action: 'cancel' });
      return { ok: true as const };
    },
  };

  /* ---------- plumbing ---------- */

  private setState(s: ConnectionState, err?: string): void {
    if (this.state === s) return;
    this.state = s;
    for (const fn of this.states) { try { fn(s, err); } catch (e) { console.warn('[brain] state listener', e); } }
  }

  private deliver<E extends EventName>(event: E, payload: unknown): void {
    this.seq += 1;
    for (const fn of this.any) { try { fn(event, payload, this.seq); } catch (e) { console.warn('[brain] listener', e); } }
  }
}

export const isBrainClient = (c: GatewayLike | null | undefined): c is BrainGateway => !!c && (c as Partial<BrainGateway>)[BRAIN_CLIENT] === true;
