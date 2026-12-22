/**
 * The computer on demand as the computer entry shows it (brainSandbox.ts): its phases in a computer's words for the
 * Computer tab's card and preview, the brain's connection standing for the screen's only while it is ready, and its
 * status read on connect and then kept by its events.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SandboxStatus } from '@appubot/protocol';

const calls: string[] = [];
let answer: SandboxStatus = { phase: 'none' };
vi.mock('../cloud/cloudAccount', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../cloud/cloudAccount')>()),
  cloudCall: vi.fn(async (method: string) => { calls.push(method); return answer; }),
}));

const { brainOwnView, followSandbox, sandboxGone, sandboxReady, sandboxScreenState, sandboxStopped, startSandbox, useSandbox } = await import('./brainSandbox');
const { useCloud } = await import('../cloud/cloudAccount');
const { mayStream, screenCard } = await import('../cloud/screenView');

const card = (s: SandboxStatus | null, conn = 'connected') => screenCard({ ...sandboxScreenState(s, conn), phase: 'idle' }).kind;

beforeEach(() => {
  calls.length = 0;
  answer = { phase: 'none' };
  useSandbox.setState({ status: null });
  useCloud.setState({ view: { signedIn: true, paired: false, brain: true, brainWire: true } });
});

describe('the computer on demand in the Computer tab', () => {
  it('none or being saved sleeps (Wake), being made or brought back wakes, ready streams', () => {
    expect(card({ phase: 'none' })).toBe('asleep');
    expect(card({ phase: 'saving' })).toBe('asleep');
    expect(card({ phase: 'starting' })).toBe('waking');
    expect(card({ phase: 'restoring' })).toBe('waking');
    expect(mayStream(sandboxScreenState({ phase: 'none' }, 'connected'))).toBe(false);
    expect(mayStream(sandboxScreenState({ phase: 'ready' }, 'connected'))).toBe(true);
  });

  it('the brain unreachable is said as it is, whatever the computer', () => {
    expect(card({ phase: 'ready' }, 'closed')).toBe('unreachable');
    expect(mayStream(sandboxScreenState({ phase: 'ready' }, 'closed'))).toBe(false);
  });

  it('only for an account whose cloud is its brain, reached as a gateway, with no computer of its own', () => {
    expect(brainOwnView({ signedIn: true, paired: false, brain: true, brainWire: true })).toBe(true);
    expect(brainOwnView({ signedIn: true, paired: false, brain: true })).toBe(false);
    expect(brainOwnView(null)).toBe(false);
  });

  it('read on each connect, then kept by its events; a start keeps its answer', async () => {
    let onState: ((s: string) => void) | null = null;
    let onAny: ((e: string, p: unknown) => void) | null = null;
    const off = followSandbox({ onAny: (fn) => { onAny = fn as never; return () => undefined; }, onState: (fn) => { onState = fn as never; return () => undefined; } });
    onState!('connected');
    await vi.waitFor(() => expect(useSandbox.getState().status).toEqual({ phase: 'none' }));
    expect(calls).toEqual(['cloudAccount.sandbox']);
    onAny!('sandbox.status', { phase: 'restoring' });
    expect(useSandbox.getState().status?.phase).toBe('restoring');
    answer = { phase: 'starting' };
    await startSandbox();
    expect(useSandbox.getState().status?.phase).toBe('starting');
    off();
    expect(useSandbox.getState().status).toBeNull();
  });

  it('ready and gone are said only of an account whose computer it is; one that can’t start says why in the cloud’s words, with Try again', async () => {
    useSandbox.setState({ status: { phase: 'ready' } });
    expect([sandboxReady(), sandboxGone()]).toEqual([true, false]);
    useSandbox.setState({ status: { phase: 'saving' } });
    expect([sandboxReady(), sandboxGone()]).toEqual([false, true]);
    answer = { phase: 'none', error: { code: 'limit', message: 'This month’s computer time is used up.' } };
    await startSandbox();
    expect(sandboxStopped()).toBe('This month’s computer time is used up.');
    expect(screenCard({ ...sandboxScreenState(useSandbox.getState().status, 'connected'), phase: 'idle' })).toEqual({ kind: 'unreachable', title: 'This month’s computer time is used up.' });
    // a start clears it: it wakes
    answer = { phase: 'starting' };
    await startSandbox();
    expect([sandboxStopped(), card(useSandbox.getState().status)]).toEqual([undefined, 'waking']);
    useSandbox.setState({ status: { phase: 'none', error: { code: 'failed', message: 'x' } } });
    useCloud.setState({ view: { signedIn: true, paired: false, brain: true } });
    expect([sandboxReady(), sandboxGone(), sandboxStopped()]).toEqual([false, false, undefined]);
  });
});
