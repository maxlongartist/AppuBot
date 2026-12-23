// @vitest-environment happy-dom
/** The web app's page when its files don't load (recover-v1.js), and an open tab with a part that doesn't (missingPart.ts). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCALES } from '@appubot/chat-core';

const toasts = vi.hoisted(() => [] as { id?: string; sticky?: boolean; title: string; actions?: { onClick: () => void }[] }[]);
vi.mock('../lib/store', () => ({ pushToast: (t: (typeof toasts)[number]) => { toasts.push(t); return ''; } }));
vi.mock('../lib/i18n', () => ({ t: (k: string) => k }));
const { watchMissingParts } = await import('./missingPart');

const SCRIPT = readFileSync(join(import.meta.dirname, 'recover-v1.js'), 'utf8');
const ORIGIN = 'https://appu.bot';
const store = new Map<string, string>();
const storage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
};
const reload = vi.fn();
let online = true;
let languages = ['en-US'];
let session: typeof storage = storage;
let listening: [string, EventListener, boolean | undefined][] = [];

/** the page loaded afresh: an empty root and the script run in it */
function load(): void {
  leave();
  document.body.innerHTML = '<div id="root"></div>';
  const page = {
    addEventListener: (type: string, fn: EventListener, capture?: boolean) => { listening.push([type, fn, capture]); window.addEventListener(type, fn, capture); },
  };
  new Function('window', 'location', 'navigator', 'sessionStorage', 'localStorage', SCRIPT)(page, { origin: ORIGIN, reload }, { get onLine() { return online; }, languages, language: languages[0] }, session, storage);
}
function leave(): void {
  for (const [type, fn, capture] of listening) window.removeEventListener(type, fn, capture);
  listening = [];
  vi.clearAllTimers();
}
function scriptFails(src = `${ORIGIN}/app/web/assets/web-abc.js`): void {
  const el = document.createElement('script');
  Object.defineProperty(el, 'src', { value: src });
  document.head.appendChild(el);
  el.dispatchEvent(new Event('error'));
  el.remove();
}
const partFails = () => window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
const drawn = () => { document.getElementById('root')!.innerHTML = '<main></main>'; };
const said = () => document.getElementById('recover');

beforeEach(() => { vi.useFakeTimers(); store.clear(); toasts.length = 0; reload.mockClear(); online = true; languages = ['en-US']; session = storage; });
afterEach(() => { leave(); vi.useRealTimers(); });

describe('a page left blank', () => {
  it('waits two seconds, then reloads once, however many of its files fail', () => {
    load();
    scriptFails();
    partFails();
    vi.advanceTimersByTime(1999);
    expect(reload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(said()).toBeNull();
  });

  it('reloads three times at most, then says so with a Reload button', () => {
    for (let i = 0; i < 6; i++) { load(); scriptFails(); vi.advanceTimersByTime(5000); }
    expect(reload).toHaveBeenCalledTimes(3);
    expect(said()?.querySelector('p')?.textContent).toBe('AppuBot didn’t load');
    said()!.querySelector('button')!.click();
    expect(reload).toHaveBeenCalledTimes(4);
  });

  it('counts from the start once the app has stood for a minute, not before', () => {
    load(); scriptFails(); vi.advanceTimersByTime(2000);
    load(); drawn(); vi.advanceTimersByTime(59_000);
    expect(store.get('appubot:recover')).toBe('1');
    vi.advanceTimersByTime(1000);
    expect(store.has('appubot:recover')).toBe(false);
  });

  it('never reloads offline, or where nothing can be counted', () => {
    online = false;
    load(); scriptFails(); vi.advanceTimersByTime(5000);
    expect(said()).not.toBeNull();
    online = true;
    session = { ...storage, getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    load(); scriptFails(); vi.advanceTimersByTime(5000);
    expect(said()).not.toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it('leaves alone a file that isn’t the app’s, and a page that is fine', () => {
    load();
    scriptFails('https://example.com/x.js');
    vi.advanceTimersByTime(5000);
    expect(reload).not.toHaveBeenCalled();
    expect(said()).toBeNull();
  });

  it('says it in every language the app has, the one picked in Settings first', () => {
    for (const { code } of LOCALES) expect(SCRIPT).toMatch(new RegExp(`^    '?${code}'?: \\[`, 'm'));
    online = false;
    languages = ['pt-PT', 'en'];
    load(); scriptFails(); vi.advanceTimersByTime(2000);
    expect(said()?.lang).toBe('pt-BR');
    store.set('appubot:language', 'ar');
    load(); scriptFails(); vi.advanceTimersByTime(2000);
    expect(said()?.dir).toBe('rtl');
  });
});

describe('an open tab with a part that doesn’t load', () => {
  let stop: () => void;
  beforeEach(() => { stop = watchMissingParts(); });
  afterEach(() => { stop(); vi.unstubAllGlobals(); });

  it('shows one notice with Reload and is never reloaded by itself', () => {
    vi.stubGlobal('location', { reload });
    load();
    drawn();
    partFails();
    vi.advanceTimersByTime(120_000);
    expect(reload).not.toHaveBeenCalled();
    expect(said()).toBeNull();
    expect(toasts).toMatchObject([{ id: 'missing-part', sticky: true, title: 'app.partFailed' }]);
    toasts[0]!.actions![0]!.onClick();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('says nothing offline', () => {
    vi.stubGlobal('navigator', { onLine: false });
    partFails();
    expect(toasts).toEqual([]);
  });
});
