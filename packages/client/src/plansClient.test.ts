import { describe, expect, test, vi } from 'vitest';
import { PlansApiError, PlansClient, planSignInEnded } from './plansClient';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const signIn = (state: string) => ({ id: 'si1', plan: 'chatgpt', state, url: 'https://auth.openai.com/codex/device', code: 'ABCD-1234', expiresAt: 9, message: null, startedAt: 1 });

function setup(answer: (url: string, init?: RequestInit) => Response) {
  const calls: { url: string; method: string; body?: unknown; auth?: string | null }[] = [];
  const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined, auth: new Headers(init?.headers).get('authorization') });
    return answer(String(url), init);
  });
  return { c: new PlansClient({ baseUrl: 'https://b.example/', token: () => 'tok', fetch: fetchFn as unknown as typeof fetch }), calls };
}

describe('PlansClient', () => {
  test('reads the plans, signed in', async () => {
    const { c, calls } = setup(() => json({ plans: [{ plan: 'chatgpt', signIn: 'device', available: true, connection: null }], signIn: null }));
    expect((await c.list()).plans[0]!.plan).toBe('chatgpt');
    expect(calls[0]).toMatchObject({ url: 'https://b.example/v1/plans', method: 'GET', auth: 'Bearer tok' });
  });

  test('starts a sign-in, follows it, sends a code back, cancels and disconnects', async () => {
    const { c, calls } = setup((url) => {
      if (url.endsWith('/chatgpt/sign-in')) return json({ signIn: signIn('starting'), connection: null });
      if (url.endsWith('/claude/sign-in')) return json({ signIn: { ...signIn('starting'), id: 'si2', plan: 'claude', url: null, code: null }, connection: null });
      if (url.endsWith('/si2/code')) return json({ ...signIn('waiting'), id: 'si2', plan: 'claude', code: null });
      if (url.endsWith('/cancel')) return json(signIn('cancelled'));
      if (url.endsWith('/disconnect')) return json({ ok: true });
      return json(signIn('waiting'));
    });
    expect((await c.signIn('chatgpt')).signIn?.state).toBe('starting');
    expect((await c.signIn('claude')).signIn?.id).toBe('si2');
    expect((await c.signInCode('si2', 'abc#def')).codeBack).toBeUndefined();
    const waiting = await c.signInGet('si1');
    expect([waiting.url, waiting.code, planSignInEnded(waiting)]).toEqual(['https://auth.openai.com/codex/device', 'ABCD-1234', false]);
    expect(planSignInEnded(await c.signInCancel('si1'))).toBe(true);
    expect(await c.disconnect('claude')).toEqual({ ok: true });
    expect(calls.map((x) => [x.method, x.url.replace('https://b.example', ''), x.body])).toEqual([
      ['POST', '/v1/plans/chatgpt/sign-in', {}],
      ['POST', '/v1/plans/claude/sign-in', {}],
      ['POST', '/v1/plans/sign-in/si2/code', { code: 'abc#def' }],
      ['GET', '/v1/plans/sign-in/si1', undefined],
      ['POST', '/v1/plans/sign-in/si1/cancel', undefined],
      ['POST', '/v1/plans/claude/disconnect', undefined],
    ]);
  });

  test('a refusal keeps its code; the switch off is not_found; signed out asks nothing', async () => {
    const { c } = setup((url) => (url.includes('grok') ? json({ error: { code: 'rate_limited', message: 'Too many sign-ins.' } }, 429) : new Response('', { status: 404 })));
    await expect(c.signIn('grok')).rejects.toMatchObject({ code: 'rate_limited', status: 429, message: 'Too many sign-ins.' });
    await expect(c.list()).rejects.toMatchObject({ code: 'not_found', status: 404 });
    const fetchFn = vi.fn();
    await expect(new PlansClient({ token: () => null, fetch: fetchFn as unknown as typeof fetch }).list()).rejects.toBeInstanceOf(PlansApiError);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
