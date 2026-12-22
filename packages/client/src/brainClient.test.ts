import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { BRAIN_PING_EVERY_MS, BRAIN_PROTOCOL } from '@appubot/protocol';
import { BrainApiError, BrainClient, type BrainConnectionState } from './brainClient';
import type { WebSocketLike } from './relaySession';

class FakeSocket implements WebSocketLike {
  readyState = 1;
  sent: string[] = [];
  closed = false;
  onopen: WebSocketLike['onopen'] = null;
  onmessage: WebSocketLike['onmessage'] = null;
  onerror: WebSocketLike['onerror'] = null;
  onclose: WebSocketLike['onclose'] = null;
  constructor(public url: string) {}
  send(data: string) { this.sent.push(data); }
  close() { if (this.closed) return; this.closed = true; this.readyState = 3; this.onclose?.({ code: 1000, reason: '' }); }
  frames() { return this.sent.filter((s) => s !== 'ping').map((s) => JSON.parse(s) as Record<string, unknown>); }
  frame(f: Record<string, unknown>) { this.onmessage?.({ data: JSON.stringify(f) }); }
  ready(seq = 0, more: Record<string, unknown> = {}) { this.frame({ t: 'ready', v: BRAIN_PROTOCOL, seq, bots: [], chats: [], tasks: [], ...more }); }
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const entry = (seq: number, more: Record<string, unknown> = {}) => ({ seq, id: `e${seq}`, chatId: 'c1', at: seq, kind: 'assistant', text: `t${seq}`, ...more });

function setup(o: { ticket?: () => Response; lastSeq?: number } = {}) {
  const sockets: FakeSocket[] = [];
  const states: BrainConnectionState[] = [];
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith('/v1/brain/ticket')) return o.ticket ? o.ticket() : json({ ticket: 'tk', url: 'wss://b.example/v1/brain/socket', expiresAt: 1 });
    return json({}, 404);
  });
  const c = new BrainClient({
    baseUrl: 'https://b.example', token: 'tok', fetch: fetchFn as unknown as typeof fetch, lastSeq: o.lastSeq ?? 0,
    backoff: { baseMs: 10, maxMs: 40 }, readyTimeoutMs: 500,
    openSocket: (url) => { const s = new FakeSocket(url); sockets.push(s); queueMicrotask(() => s.onopen?.({})); return s; },
  });
  c.on('state', (s) => states.push(s));
  return { c, sockets, states, calls, fetchFn };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('BrainClient socket', () => {
  test('opens with a ticket and says hello with the newest seq it holds', async () => {
    const { c, sockets, calls } = setup({ lastSeq: 7 });
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls[0]!.url).toBe('https://b.example/v1/brain/ticket');
    expect(new Headers(calls[0]!.init?.headers).get('authorization')).toBe('Bearer tok');
    expect(sockets[0]!.url).toBe('wss://b.example/v1/brain/socket?ticket=tk');
    expect(sockets[0]!.frames()).toEqual([{ t: 'hello', v: BRAIN_PROTOCOL, lastSeq: 7 }]);
  });

  test('ready hands over what the brain holds; entries move lastSeq and repeats are dropped', async () => {
    const { c, sockets, states } = setup();
    const ready = vi.fn();
    const entries: number[] = [];
    c.on('ready', ready);
    c.on('entry', (e) => entries.push(e.seq));
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    sockets[0]!.ready(3, { chats: [{ id: 'c1', title: 'Hi', createdAt: 1, updatedAt: 1, lastSeq: 3, botId: 'b1' }] });
    expect(ready).toHaveBeenCalledWith(expect.objectContaining({ seq: 3, chats: [expect.objectContaining({ id: 'c1', botId: 'b1' })] }));
    expect(states.at(-1)).toBe('open');
    sockets[0]!.frame({ t: 'entry', entry: entry(1) });
    sockets[0]!.frame({ t: 'entry', entry: entry(2) });
    sockets[0]!.frame({ t: 'entry', entry: entry(2) });
    expect(entries).toEqual([1, 2]);
    expect(c.lastSeq).toBe(2);
  });

  test('a drop reconnects with a fresh ticket and resumes from the last seq', async () => {
    const { c, sockets, calls } = setup();
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    sockets[0]!.ready(0);
    sockets[0]!.frame({ t: 'entry', entry: entry(5) });
    sockets[0]!.close();
    await vi.advanceTimersByTimeAsync(10);
    expect(calls.filter((x) => x.url.endsWith('/ticket'))).toHaveLength(2);
    expect(sockets[1]!.frames()[0]).toEqual({ t: 'hello', v: BRAIN_PROTOCOL, lastSeq: 5 });
  });

  test('a message sent while down waits and goes once the socket is back; accepted resolves it once', async () => {
    const { c, sockets } = setup();
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    const sent = c.send('hello', { botId: 'b1', clientId: 'm1' });
    expect(sockets[0]!.frames()).toHaveLength(1);
    sockets[0]!.ready(0);
    expect(sockets[0]!.frames()[1]).toEqual({ t: 'send', clientId: 'm1', text: 'hello', botId: 'b1' });
    sockets[0]!.close();
    await vi.advanceTimersByTimeAsync(10);
    sockets[1]!.ready(0);
    expect(sockets[1]!.frames()[1]).toEqual({ t: 'send', clientId: 'm1', text: 'hello', botId: 'b1' });
    sockets[1]!.frame({ t: 'accepted', clientId: 'm1', chatId: 'c9', turnId: 'u1' });
    await expect(sent).resolves.toEqual({ chatId: 'c9', turnId: 'u1' });
    expect(c.waiting).toBe(0);
  });

  test('a send needs a chat or a bot, and an error frame for it refuses it', async () => {
    const { c, sockets } = setup();
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    await expect(c.send('x', {})).rejects.toBeInstanceOf(BrainApiError);
    sockets[0]!.ready(0);
    const p = c.send('x', { chatId: 'c1', clientId: 'm2' });
    sockets[0]!.frame({ t: 'error', code: 'limit', message: 'Daily messages used', clientId: 'm2' });
    await expect(p).rejects.toMatchObject({ code: 'limit' });
  });

  test('pings while open and drops a socket that stays quiet', async () => {
    const { c, sockets } = setup();
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    sockets[0]!.ready(0);
    await vi.advanceTimersByTimeAsync(BRAIN_PING_EVERY_MS);
    expect(sockets[0]!.sent.filter((s) => s === 'ping')).toHaveLength(1);
    sockets[0]!.onmessage?.({ data: 'pong' });
    await vi.advanceTimersByTimeAsync(BRAIN_PING_EVERY_MS * 3);
    expect(sockets[0]!.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(50);
    expect(sockets.length).toBeGreaterThan(1);
  });

  test('a socket with no ready in time is dropped and opened again', async () => {
    const { c, sockets } = setup();
    c.start();
    await vi.advanceTimersByTimeAsync(500);
    expect(sockets[0]!.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(20);
    expect(sockets).toHaveLength(2);
  });

  test('brain_off from the ticket stops it for good', async () => {
    const { c, sockets, states } = setup({ ticket: () => json({ error: { code: 'brain_off', message: 'off' } }, 403) });
    const errors: string[] = [];
    c.on('error', (e) => errors.push(e.code));
    c.start();
    await vi.advanceTimersByTimeAsync(100);
    expect(errors).toEqual(['brain_off']);
    expect(states.at(-1)).toBe('stopped');
    expect(sockets).toHaveLength(0);
  });

  test('a network failure on the ticket retries with backoff', async () => {
    let n = 0;
    const { c, sockets } = setup({ ticket: () => { n++; if (n < 3) throw new Error('offline'); return json({ ticket: 'tk', url: 'wss://b.example/s', expiresAt: 1 }); } });
    c.start();
    await vi.advanceTimersByTimeAsync(100);
    expect(n).toBe(3);
    expect(sockets).toHaveLength(1);
  });

  test('resync moves lastSeq to the brain\'s and says so', async () => {
    const { c, sockets } = setup({ lastSeq: 2 });
    const resync = vi.fn();
    c.on('resync', resync);
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    sockets[0]!.ready(900);
    sockets[0]!.frame({ t: 'resync', seq: 900 });
    expect(resync).toHaveBeenCalledWith(900);
    expect(c.lastSeq).toBe(900);
  });

  test('stop refuses what waits and closes the socket', async () => {
    const { c, sockets, states } = setup();
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    const p = c.send('x', { chatId: 'c1' });
    c.stop();
    await expect(p).rejects.toMatchObject({ code: 'stopped' });
    expect(sockets[0]!.closed).toBe(true);
    expect(states.at(-1)).toBe('stopped');
  });

  test('task frames go only while open', async () => {
    const { c, sockets } = setup();
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(c.cancelTask('k1')).toBe(false);
    sockets[0]!.ready(0);
    expect(c.cancelTask('k1')).toBe(true);
    expect(c.messageTask('k1', 'yes')).toBe(true);
    expect(sockets[0]!.frames().slice(1)).toEqual([{ t: 'task.cancel', taskId: 'k1' }, { t: 'task.message', taskId: 'k1', text: 'yes' }]);
  });
});

describe('BrainClient REST', () => {
  test('files and readFile', async () => {
    const fetchFn = vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes('/files/read')) return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'text/plain' } });
      if (u.includes('/files')) return json({ path: '/docs', version: 2, savedAt: 5, files: [{ name: 'a.txt', kind: 'file', size: 3, mtime: 1 }] });
      return json({}, 404);
    });
    const c = new BrainClient({ baseUrl: 'https://b.example/', token: () => 'tok', fetch: fetchFn as unknown as typeof fetch });
    await expect(c.files('/docs')).resolves.toMatchObject({ files: [{ name: 'a.txt' }] });
    expect(String(fetchFn.mock.calls[0]![0])).toBe('https://b.example/v1/brain/files?path=%2Fdocs');
    const r = await c.readFile('/docs/a.txt');
    expect(new Uint8Array(r.bytes)).toEqual(new Uint8Array([1, 2, 3]));
    expect(r.type).toBe('text/plain');
  });

  test('an error answer keeps the backend\'s code; no token is refused before any request', async () => {
    const fetchFn = vi.fn(async () => json({ error: { code: 'too_large', message: 'big' } }, 413));
    const c = new BrainClient({ baseUrl: 'https://b.example', token: 'tok', fetch: fetchFn as unknown as typeof fetch });
    await expect(c.readFile('/x')).rejects.toMatchObject({ code: 'too_large', status: 413 });
    const none = new BrainClient({ baseUrl: 'https://b.example', token: () => null, fetch: fetchFn as unknown as typeof fetch });
    await expect(none.status()).rejects.toMatchObject({ code: 'unauthorized' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  test('a rename sends its title as JSON', async () => {
    const fetchFn = vi.fn(async () => json({ id: 'c1', title: 'New', createdAt: 1, updatedAt: 2, lastSeq: 3, botId: 'b1' }));
    const c = new BrainClient({ baseUrl: 'https://b.example', token: 'tok', fetch: fetchFn as unknown as typeof fetch });
    await expect(c.renameChat('c1', 'New')).resolves.toMatchObject({ title: 'New' });
    const init = (fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.method).toBe('PATCH');
    expect(init.body).toBe(JSON.stringify({ title: 'New' }));
  });
});
