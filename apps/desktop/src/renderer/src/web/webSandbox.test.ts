/**
 * The web app's screen of a computer on demand that is still on its way: the backend's `not_ready` reaches the window
 * as itself, so the screen waits for the computer (brainSandbox.ts `sandboxLink`) instead of failing.
 */
import { describe, expect, it, vi } from 'vitest';

const g = globalThis as { window?: unknown; location?: unknown; document?: unknown };
g.location ??= { search: '', hash: '', pathname: '/', origin: 'https://web.test' };
g.window ??= { addEventListener() {}, removeEventListener() {}, location: g.location };
g.document ??= { visibilityState: 'visible', documentElement: { lang: '', dir: '' }, hasFocus: () => true, addEventListener() {}, removeEventListener() {} };

const { CloudApiError } = await import('@appubot/client');
const { createWebCore } = await import('./webCore');

describe('a computer on demand on the web', () => {
  it('one that isn’t ready says so by its code; any other refusal is the account’s', async () => {
    const core = createWebCore();
    let refusal = new CloudApiError('not_ready', 'The computer isn’t ready yet.', 409);
    Object.assign(core, { view: { signedIn: true, paired: false, brain: true, brainWire: true, account: { id: 'a' } }, api: { sandboxScreen: vi.fn(async () => { throw refusal; }) } });
    await expect(core.call('cloudAccount.sandboxScreen', { id: 'c1' })).rejects.toMatchObject({ code: 'not_ready', message: 'The computer isn’t ready yet.' });
    refusal = new CloudApiError('internal', 'The cloud is busy.', 500);
    await expect(core.call('cloudAccount.sandboxScreen', { id: 'c1' })).rejects.toMatchObject({ code: 'cloud_error' });
  });
});
