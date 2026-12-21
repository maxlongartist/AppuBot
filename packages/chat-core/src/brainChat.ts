/**
 * The cloud brain's chats as the apps already draw a computer's (protocol `brain.ts` → `Thread` and `Message`), so a
 * cloud bot's chat is the same transcript, work trail and composer as any other:
 *
 * - a person's message (`user` entry) is a user message of its own;
 * - each turn is one reply: its answers (`assistant`) as text, each tool call (the newest state per `callId`) and each
 *   task (the newest state per task) as a step of the work trail, a `note` as a line, an `error` as the reply's error;
 * - the turn still going ends with what is streaming now (`live`), and the reply is `streaming` until it ends.
 *
 * Entries outside a turn (a task's step after its turn ended, a note) join the reply of the turn they name, else make
 * a reply of their own.
 */
import type { BrainChat, BrainEntry, BrainTask, BrainTaskState, BrainTurnState, Message, Part, Thread } from '@appubot/protocol';

/** the provider id a cloud bot's chats carry (they run on the brain, not on an agent of a computer) */
export const BRAIN_PROVIDER_ID = 'brain';

/** a reply's id: its turn's, so each turn is one message however many entries it has */
export const brainReplyId = (turnId: string): string => `turn_${turnId}`;

const TASK_ACTIVE: readonly BrainTaskState[] = ['queued', 'starting', 'restoring', 'running', 'waiting', 'saving'];

/** A task still going (it holds the account's one computer, or waits for it). */
export const brainTaskActive = (t: Pick<BrainTask, 'state'>): boolean => TASK_ACTIVE.includes(t.state);

export interface BrainChatState {
  /** the turn still going in this chat */
  turn?: { turnId: string; state: BrainTurnState };
  /** what that turn says so far (a `live` frame) */
  live?: { turnId: string; text?: string; reasoning?: string };
}

/** A brain chat as the apps' thread. */
export function brainThread(chat: BrainChat, o: { turn?: BrainChatState['turn']; preview?: string; waiting?: boolean } = {}): Thread {
  const running = o.turn && (o.turn.state === 'queued' || o.turn.state === 'running');
  return {
    id: chat.id, botId: chat.botId, title: chat.title, providerId: BRAIN_PROVIDER_ID, cwd: '',
    status: o.waiting ? 'waiting' : running ? 'running' : 'idle',
    modes: [], models: [], efforts: [], fastAvailable: false, fast: false, commands: [],
    source: chat.channel ? 'channel' : 'desktop',
    ...(chat.channel ? { channel: chat.channel.kind } : {}),
    lastMessagePreview: o.preview ?? '',
    createdAt: chat.createdAt, updatedAt: chat.updatedAt, lastActiveAt: chat.updatedAt,
  };
}

const toolStatus = (s: NonNullable<BrainEntry['tool']>['status']): 'in_progress' | 'completed' | 'failed' => (s === 'running' ? 'in_progress' : s === 'done' ? 'completed' : 'failed');
const taskStatus = (s: BrainTaskState): 'pending' | 'in_progress' | 'completed' | 'failed' =>
  (s === 'queued' ? 'pending' : s === 'done' ? 'completed' : s === 'failed' || s === 'cancelled' ? 'failed' : 'in_progress');

const replyStatus = (s: BrainTurnState | undefined): Message['status'] =>
  (s === 'queued' || s === 'running' ? 'streaming' : s === 'failed' ? 'error' : s === 'cancelled' ? 'cancelled' : 'complete');

interface Reply { id: string; turnId?: string; at: number; updatedAt: number; parts: Part[]; steps: Map<string, number>; error?: string }

/**
 * A chat's messages from its entries (any order; each kept once by seq; another chat's are left out), oldest first. `state`: the turn still going
 * and what it says so far; `tasks`: the account's tasks, so a task step shows its newest state.
 */
export function brainMessages(chatId: string, entries: readonly BrainEntry[], state: BrainChatState = {}, tasks: readonly BrainTask[] = []): Message[] {
  const sorted = [...new Map(entries.filter((e) => e.chatId === chatId).map((e) => [e.seq, e])).values()].sort((a, b) => a.seq - b.seq);
  const out: (Message | Reply)[] = [];
  const replies = new Map<string, Reply>();
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const replyFor = (e: BrainEntry): Reply => {
    const key = e.turnId ?? `entry_${e.id}`;
    let r = replies.get(key);
    if (!r) {
      r = { id: e.turnId ? brainReplyId(e.turnId) : e.id, ...(e.turnId ? { turnId: e.turnId } : {}), at: e.at, updatedAt: e.at, parts: [], steps: new Map() };
      replies.set(key, r);
      out.push(r);
    }
    r.updatedAt = Math.max(r.updatedAt, e.at);
    return r;
  };
  const step = (r: Reply, key: string, part: Extract<Part, { type: 'tool_call' }>): void => {
    const at = r.steps.get(key);
    if (at === undefined) { r.steps.set(key, r.parts.length); r.parts.push(part); return; }
    const was = r.parts[at] as Extract<Part, { type: 'tool_call' }>;
    r.parts[at] = { ...part, ...(was.startedAt !== undefined ? { startedAt: was.startedAt } : {}) };
  };
  for (const e of sorted) {
    switch (e.kind) {
      case 'user':
        out.push({
          id: e.id, threadId: e.chatId, role: 'user', parts: [{ type: 'text', text: e.text ?? '' }], status: 'complete',
          via: e.source ? 'channel' : 'desktop', ...(e.clientId ? { clientId: e.clientId } : {}), createdAt: e.at, updatedAt: e.at,
        });
        break;
      case 'assistant':
        if (e.text) replyFor(e).parts.push({ type: 'text', text: e.text });
        else replyFor(e);
        break;
      case 'tool': {
        const tool = e.tool;
        if (!tool) break;
        const r = replyFor(e);
        const ended = tool.status !== 'running';
        step(r, `call:${tool.callId}`, {
          type: 'tool_call', toolCallId: tool.callId, title: tool.title ?? tool.name, kind: tool.taskId ? 'execute' : 'other',
          status: toolStatus(tool.status), content: [], locations: [], startedAt: e.at, ...(ended ? { endedAt: e.at } : {}),
        });
        break;
      }
      case 'task': {
        const task = e.task;
        if (!task) break;
        const now = taskById.get(task.taskId);
        const st = now?.state ?? task.state;
        const ended = !TASK_ACTIVE.includes(st);
        step(replyFor(e), `task:${task.taskId}`, {
          type: 'tool_call', toolCallId: `task_${task.taskId}`, title: now?.title ?? task.title, kind: 'execute', status: taskStatus(st),
          content: [], locations: [], rawInput: { taskId: task.taskId, state: st }, startedAt: now?.startedAt ?? e.at,
          ...(ended ? { endedAt: now?.endedAt ?? e.at } : {}),
        });
        break;
      }
      case 'note':
        if (e.text) replyFor(e).parts.push({ type: 'system', text: e.text, level: 'info' });
        break;
      case 'error': {
        const r = replyFor(e);
        r.error = e.text ?? r.error ?? '';
        break;
      }
    }
  }
  const going = state.turn && (state.turn.state === 'queued' || state.turn.state === 'running') ? state.turn : undefined;
  if (going && !replies.has(going.turnId)) {
    const last = sorted.at(-1);
    const r: Reply = { id: brainReplyId(going.turnId), turnId: going.turnId, at: (last?.at ?? 0) + 1, updatedAt: (last?.at ?? 0) + 1, parts: [], steps: new Map() };
    replies.set(going.turnId, r);
    out.push(r);
  }
  return out.map((m): Message => {
    if (!('steps' in m)) return m;
    const live = going && m.turnId === going.turnId && state.live?.turnId === going.turnId ? state.live : undefined;
    const parts = [...m.parts];
    if (live?.reasoning) parts.push({ type: 'thought', text: live.reasoning });
    if (live?.text) parts.push({ type: 'text', text: live.text });
    const turnState = m.turnId && going?.turnId === m.turnId ? going.state : m.error !== undefined ? 'failed' : undefined;
    const status = replyStatus(turnState);
    return {
      id: m.id, threadId: chatId, role: 'agent', parts, status, via: 'desktop',
      ...(m.error !== undefined ? { error: m.error } : {}),
      createdAt: m.at, updatedAt: m.updatedAt,
    };
  });
}

/** The words a chat's newest message ends on (the sidebar's preview). */
export function brainPreview(entries: readonly BrainEntry[]): string {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]!;
    if ((e.kind === 'assistant' || e.kind === 'user') && e.text) return e.text.replace(/\s+/g, ' ').slice(0, 200);
  }
  return '';
}
