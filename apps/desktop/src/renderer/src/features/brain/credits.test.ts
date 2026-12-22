/**
 * The window's Usage Credits (credits.ts): read for a brain account only, kept by the cloud's events, never shown to
 * another account, and kept through a read that fails; a history page read again says a line still going anew.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CloudAccountView, CreditEntry, Credits } from '@appubot/protocol';

const g = globalThis as { window?: unknown; location?: unknown; document?: unknown };
g.window ??= { addEventListener() {}, removeEventListener() {}, location: { search: '', hash: '', pathname: '/' } };
g.location ??= { search: '', hash: '', pathname: '/' };
g.document ??= { visibilityState: 'visible', documentElement: {}, hasFocus: () => true, addEventListener() {}, removeEventListener() {} };

const asked: string[] = [];
let answer: () => Promise<unknown> = async () => null;
vi.mock('../../lib/gateway', async (orig) => ({
  ...(await orig<typeof import('../../lib/gateway')>()),
  localGateway: () => ({ call: (method: string) => { asked.push(method); return answer(); } }),
}));

const { useCloud } = await import('../cloud/cloudAccount');
const { followCredits, loadCredits, mergeNewest, useCreditsStore } = await import('./credits');

const pro = (left: number): Credits => ({ left, level: 'ok', month: { left, total: 500, endsAt: 1_800_000_000_000, next: 500 }, bought: 0, restricted: [] });
const signedIn = (id: string, brain = true): void => useCloud.setState({ view: { signedIn: true, paired: false, ...(brain ? { brain: true } : {}), account: { id } } as CloudAccountView });

beforeEach(() => { asked.length = 0; useCreditsStore.setState({ account: null, credits: null }); });

describe('the window’s Usage Credits', () => {
  it('nothing is asked for an account without the cloud brain', async () => {
    signedIn('a', false);
    await loadCredits();
    expect(asked).toEqual([]);
  });

  it('are read, and a failed read keeps them', async () => {
    signedIn('a');
    answer = async () => pro(312);
    await loadCredits();
    expect(useCreditsStore.getState()).toEqual({ account: 'a', credits: pro(312) });
    answer = async () => { throw new Error('offline'); };
    await loadCredits();
    expect(useCreditsStore.getState().credits).toEqual(pro(312));
  });

  it('an answer that comes after another account signed in is dropped', async () => {
    signedIn('a');
    let done: (c: Credits) => void = () => undefined;
    answer = () => new Promise((r) => { done = r as typeof done; });
    const read = loadCredits();
    signedIn('b');
    done(pro(312));
    await read;
    expect(useCreditsStore.getState().credits).toBeNull();
  });

  it('follow the cloud: read on connect, then as it says', async () => {
    signedIn('a');
    answer = async () => pro(312);
    let say: (event: string, payload: unknown) => void = () => undefined;
    let state: (s: string) => void = () => undefined;
    const off = followCredits({ onAny: (fn) => { say = fn as unknown as typeof say; return () => undefined; }, onState: (fn) => { state = fn as unknown as typeof state; return () => undefined; } });
    state('connected');
    await vi.waitFor(() => expect(useCreditsStore.getState().credits?.left).toBe(312));
    say('credits.updated', pro(300));
    expect(useCreditsStore.getState().credits?.left).toBe(300);
    off();
  });
});

describe('the history', () => {
  it('the newest page read again replaces a line still going and keeps the older ones', () => {
    const e = (id: string, credits: number): CreditEntry => ({ id, type: 'use', credits, at: 1 });
    expect(mergeNewest([e('3', -1), e('2', -2)], [e('2', -1), e('1', -5)]).map((x) => [x.id, x.credits])).toEqual([['3', -1], ['2', -2], ['1', -5]]);
  });
});
