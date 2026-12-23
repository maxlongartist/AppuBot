// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { copyUnder } from './glassCopy';

class Watch { observe(): void {} unobserve(): void {} disconnect(): void {} }
const frame = (over = ''): HTMLElement => {
  document.body.innerHTML = `<section class="frame"><div class="page-panel ${over}"><div class="chat-transcript"><div id="row" data-message-id="m1" class="row"><p>Hello <a href="/x">there</a></p><img src="/pic.png"><script>window.ran = 1</script><iframe></iframe><textarea>typed</textarea></div></div><div class="chat-top-fade"></div></div><span id="glass">Appu</span></section>`;
  return document.getElementById('glass')!;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', Watch);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 40));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('draws the chat inside the glass without anything that can be read, found, focused, run or loaded again', () => {
  const glass = frame();
  const drop = copyUnder(glass, '.frame');
  vi.runAllTimers();
  const copy = glass.querySelector<HTMLElement>('.liquid-glass-copy')!;
  expect(glass.dataset.copied).toBe('');
  expect(copy.getAttribute('aria-hidden')).toBe('true');
  expect(copy.inert).toBe(true);
  expect(copy.querySelector('p')).not.toBeNull();
  expect(copy.textContent!.trim()).toBe('');
  expect([...copy.querySelectorAll<HTMLElement>('ab-said')].map((e) => e.dataset.said)).toEqual(['Hello ', 'there']);
  expect(copy.querySelector('img, video, script, iframe, textarea, [id], [data-message-id]')).toBeNull();
  expect(copy.querySelectorAll('canvas')).toHaveLength(1);
  drop();
  expect(glass.querySelector('.liquid-glass-copy')).toBeNull();
  expect(glass.dataset.copied).toBeUndefined();
});

it('stays frosted with a picture behind the chat', () => {
  const glass = frame('chat-over-picture');
  copyUnder(glass, '.frame');
  vi.runAllTimers();
  expect(glass.dataset.copied).toBeUndefined();
});
