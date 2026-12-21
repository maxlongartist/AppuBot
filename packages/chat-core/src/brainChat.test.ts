import { describe, expect, it } from 'vitest';
import type { BrainEntry, BrainTask } from '@appubot/protocol';
import { brainMessages, brainPreview, brainReplyId, brainThread } from './brainChat';

let seq = 0;
const e = (o: Partial<BrainEntry> & Pick<BrainEntry, 'kind'>): BrainEntry => { seq += 1; return { seq, id: `e${seq}`, chatId: 'c1', at: seq * 10, ...o } as BrainEntry; };

describe('brainMessages', () => {
  it('makes one reply per turn: answers as text, each call once at its newest state', () => {
    seq = 0;
    const list = [
      e({ kind: 'user', turnId: 't1', text: 'Find flights', clientId: 'local:1' }),
      e({ kind: 'assistant', turnId: 't1', text: 'Looking.' }),
      e({ kind: 'tool', turnId: 't1', tool: { callId: 'k1', name: 'search', title: 'Search', status: 'running' } }),
      e({ kind: 'tool', turnId: 't1', tool: { callId: 'k1', name: 'search', title: 'Search', status: 'done' } }),
      e({ kind: 'assistant', turnId: 't1', text: 'Found three.' }),
    ];
    const msgs = brainMessages('c1', list);
    expect(msgs.map((m) => m.role)).toEqual(['user', 'agent']);
    expect(msgs[0]).toMatchObject({ clientId: 'local:1', parts: [{ type: 'text', text: 'Find flights' }] });
    const reply = msgs[1]!;
    expect(reply.id).toBe(brainReplyId('t1'));
    expect(reply.status).toBe('complete');
    expect(reply.parts.map((p) => p.type)).toEqual(['text', 'tool_call', 'text']);
    expect(reply.parts[1]).toMatchObject({ toolCallId: 'k1', status: 'completed', startedAt: 30, endedAt: 40 });
  });

  it('streams the turn still going, with what it says so far', () => {
    seq = 0;
    const list = [e({ kind: 'user', turnId: 't2', text: 'Hi' })];
    const msgs = brainMessages('c1', list, { turn: { turnId: 't2', state: 'running' }, live: { turnId: 't2', text: 'Hel' } });
    expect(msgs[1]).toMatchObject({ id: brainReplyId('t2'), status: 'streaming', parts: [{ type: 'text', text: 'Hel' }] });
  });

  it('shows a task as a step at its newest state, and an error as the reply\'s', () => {
    seq = 0;
    const task: BrainTask = { id: 'k', chatId: 'c1', title: 'Build it', state: 'done', agent: 'codex', createdAt: 1, startedAt: 2, endedAt: 9, steps: 4, error: null, callId: null, waitingFor: null };
    const list = [
      e({ kind: 'user', turnId: 't3', text: 'Build' }),
      e({ kind: 'task', turnId: 't3', task: { taskId: 'k', state: 'running', title: 'Build it' } }),
      e({ kind: 'error', turnId: 't4', text: 'The model couldn’t be reached' }),
    ];
    const msgs = brainMessages('c1', list, {}, [task]);
    expect(msgs[1]!.parts[0]).toMatchObject({ type: 'tool_call', title: 'Build it', status: 'completed', endedAt: 9 });
    expect(msgs[2]).toMatchObject({ status: 'error', error: 'The model couldn’t be reached' });
  });

  it('leaves out another chat\'s entries and repeats', () => {
    seq = 0;
    const a = e({ kind: 'user', text: 'one' });
    const b = e({ kind: 'user', text: 'two', chatId: 'c2' });
    expect(brainMessages('c1', [a, a, b])).toHaveLength(1);
  });
});

describe('brainThread and brainPreview', () => {
  it('a running turn makes the thread running; a waiting task makes it waiting', () => {
    const chat = { id: 'c1', title: 'Trip', createdAt: 1, updatedAt: 2, lastSeq: 3, botId: 'b1' };
    expect(brainThread(chat, { turn: { turnId: 't', state: 'running' } })).toMatchObject({ id: 'c1', botId: 'b1', status: 'running', providerId: 'brain' });
    expect(brainThread(chat, { waiting: true }).status).toBe('waiting');
    expect(brainThread({ ...chat, channel: { kind: 'telegram' as const, id: 'tg1', conversation: '42' } })).toMatchObject({ source: 'channel', channel: 'telegram' });
  });
  it('previews the newest words', () => {
    seq = 0;
    expect(brainPreview([e({ kind: 'user', text: 'a' }), e({ kind: 'assistant', text: 'b  c' }), e({ kind: 'tool', tool: { callId: 'x', name: 'n', status: 'done' } })])).toBe('b c');
  });
});
