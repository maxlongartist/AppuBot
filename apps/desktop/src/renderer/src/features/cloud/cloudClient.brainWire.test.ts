/**
 * The account's brain over its gateway as the window's cloud computer (cloudClient.ts' third client, brain/brainWire.ts):
 * where the account says the gateway answers (`CloudAccountView.brainWire`), the cloud slot is the computer's own
 * gateway client over a plain socket opened with a ticket from the Mac's core; its hello fills the window like a
 * computer's, its files come back as blobs through the core, and its saved copy is kept as a computer's is. Without
 * the gateway, the brain's own frames go on as before and no ticket is asked for.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROTOCOL_VERSION } from '@appubot/protocol';

(globalThis as { document?: unknown }).document ??= { visibilityState: 'visible', hasFocus: () => true, addEventListener() {}, removeEventListener() {} };

const localCalls: { method: string; params: unknown }[] = [];
const wireAsks: Record<string, unknown>[] = [];
let ticketAnswer: Record<string, unknown> = { url: 'wss://appu.bot/app/v1/brain/gw/ws?ticket=bt1.a.b', expiresAt: 1, deviceId: 'dev_mac1' };

vi.mock('../../lib/native', () => ({
  native: () => ({
    version: '9.9.9',
    brainWire: async (req: Record<string, unknown>) => {
      wireAsks.push(req);
      if (req.op === 'ticket') return ticketAnswer;
      if (req.op === 'fetch') return { status: 200, type: 'image/png', bytes: new Uint8Array([137, 80, 78, 71]) };
      return { error: { code: 'bad_request', message: 'no' } };
    },
  }),
}));
vi.mock('../../lib/macName', () => ({ macName: () => 'Test Mac' }));
vi.mock('../../lib/gateway', async (orig) => {
  const real = await orig<typeof import('../../lib/gateway')>();
  return {
    ...real,
    localGateway: () => ({
      state: 'connected', snapshot: null,
      call: async (method: string, params: unknown) => {
        localCalls.push({ method, params });
        if (method === 'cloudAccount.cacheGet') return null;
        if (method === 'cloudAccount.cacheSet') return { ok: true };
        if (method === 'brain.view') return { on: false, link: 'idle', status: null, bots: [], chats: [], tasks: [], turns: {} };
        return {};
      },
      onAny: () => () => undefined, onState: () => () => undefined,
      close() {}, connect() {},
    }),
  };
});
vi.mock('./cloudAccount', async (orig) => {
  const real = await orig<typeof import('./cloudAccount')>();
  return { ...real, loadCloud: async () => real.useCloud.getState().view, cloudConnection: async () => null, pairCloud: async () => false };
});

/** the brain's socket, played by the test */
class FakeSocket {
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: Record<string, unknown>[] = [];
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  constructor(readonly url: string) { FakeSocket.all.push(this); queueMicrotask(() => { this.readyState = 1; this.onopen?.({}); }); }
  send(d: string) { this.sent.push(JSON.parse(d) as Record<string, unknown>); }
  close() { if (this.readyState === 3) return; this.readyState = 3; this.onclose?.({ code: 1000, reason: '' }); }
  hello() {
    this.onmessage?.({ data: JSON.stringify({
      type: 'hello', ok: true, serverVersion: 'cloud', protocolVersion: PROTOCOL_VERSION, deviceId: 'dev_mac1', role: 'owner', seq: 3, bootId: 'b', features: ['batch', 'brain'],
      snapshot: { bots: [{ id: 'b1', name: 'Ada', providerId: 'appubot', shape: 'circle', color: '#000', workspace: '', effort: 'medium', fast: false, computerUse: false, pinned: false, appsOff: [], autoApprove: false }], threads: [], providers: [], pendingPermissions: [], computer: { backend: 'none', available: false, permissions: { accessibility: false, screenRecording: false } }, settings: {}, system: { version: 'cloud', hostName: 'AppuBot Cloud' }, devices: [], routines: [], channels: [], skills: [] },
    }) });
  }
}
(globalThis as { WebSocket?: unknown }).WebSocket = FakeSocket;

import { getState, setState } from '../../lib/store';
import { activeComputer, gateway } from '../../lib/gateway';
import { cloudFileBlob, forgetCloud, switchComputer, useCloudLink } from './cloudClient';
import { useCloud } from './cloudAccount';

const tick = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  localCalls.length = 0;
  wireAsks.length = 0;
  FakeSocket.all.length = 0;
  setState({ hydrated: true, conn: 'connected', bots: [], threads: [], convo: {}, convoLru: [], selectedBotId: null, selectedThreadId: null, threadPick: {} });
});
afterEach(() => { forgetCloud(); });

describe('the brain over its gateway as the window’s cloud computer', () => {
  it('the gateway answering: the cloud slot is the gateway client on a plain socket with the core’s ticket, filled by its hello', async () => {
    useCloud.setState({ view: { signedIn: true, paired: false, brain: true, brainWire: true } as never, supported: true });
    await switchComputer('cloud');
    expect(activeComputer()).toBe('cloud');
    await tick();
    await tick();
    expect(wireAsks[0]).toEqual({ op: 'ticket' });
    const ws = FakeSocket.all.at(-1)!;
    expect(ws.url).toBe('wss://appu.bot/app/v1/brain/gw/ws?ticket=bt1.a.b');
    // the id the core pairs this Mac as, this computer's name, and the app's version
    expect(ws.sent[0]).toMatchObject({ type: 'connect', device: { id: 'dev_mac1', name: 'Test Mac', platform: 'desktop', appVersion: '9.9.9' } });
    ws.hello();
    await tick();
    expect(useCloudLink.getState()).toMatchObject({ computer: 'cloud', ready: true, conn: 'connected' });
    expect(getState().bots.map((b) => b.name)).toEqual(['Ada']);
    expect(gateway().serverFeatures).toContain('brain');
    // never the brain's own frames
    expect(localCalls.some((c) => c.method.startsWith('brain.'))).toBe(false);
  });

  it('its files come back as blobs through the core, never a URL with a session on it', async () => {
    useCloud.setState({ view: { signedIn: true, paired: false, brain: true, brainWire: true } as never, supported: true });
    await switchComputer('cloud');
    await tick(); await tick();
    FakeSocket.all.at(-1)!.hello();
    const g = gateway();
    expect(g.fileUrl('/files/f_1')).toBe('');
    await vi.waitFor(() => expect(g.fileUrl('/files/f_1')).toMatch(/^blob:/));
    expect(wireAsks).toContainEqual(expect.objectContaining({ op: 'fetch', path: '/files/f_1', method: 'GET' }));
    const blob = await cloudFileBlob(g, { id: 'f_2', name: 'a.png' });
    expect(blob.size).toBe(4);
    expect(wireAsks).toContainEqual(expect.objectContaining({ op: 'fetch', path: '/files/f_2?download=1' }));
  });

  it('its copy is saved as a computer’s is when the window leaves it', async () => {
    useCloud.setState({ view: { signedIn: true, paired: false, brain: true, brainWire: true } as never, supported: true });
    await switchComputer('cloud');
    expect(localCalls.some((c) => c.method === 'cloudAccount.cacheGet')).toBe(true);
    await tick(); await tick();
    FakeSocket.all.at(-1)!.hello();
    await tick();
    await switchComputer('local');
    expect(localCalls.some((c) => c.method === 'cloudAccount.cacheSet')).toBe(true);
  });

  it('a ticket refused (the free week over) stops the client with the backend’s words, not a retry loop', async () => {
    ticketAnswer = { error: { code: 'free_ended', message: 'Choose a plan to keep your bots running in the cloud.' } };
    useCloud.setState({ view: { signedIn: true, paired: false, brain: true, brainWire: true } as never, supported: true });
    await switchComputer('cloud');
    await tick(); await tick();
    expect(useCloudLink.getState().conn).toBe('unauthorized');
    expect(useCloudLink.getState().error).toBe('Choose a plan to keep your bots running in the cloud.');
    expect(FakeSocket.all).toHaveLength(0);
    ticketAnswer = { url: 'wss://appu.bot/app/v1/brain/gw/ws?ticket=bt1.a.b', expiresAt: 1, deviceId: 'dev_mac1' };
  });

  it('without the gateway, the brain’s own frames as before: no ticket is asked for', async () => {
    useCloud.setState({ view: { signedIn: true, paired: false, brain: true } as never, supported: true });
    await switchComputer('cloud');
    await tick(); await tick();
    expect(wireAsks).toHaveLength(0);
    expect(FakeSocket.all).toHaveLength(0);
  });
});
