// What scrolls under a piece of glass, drawn again inside it, for browsers whose backdrop filters take no lens (Safari,
// Firefox): there an SVG filter does bend an ordinary element. The copy is of the few blocks near the glass only, each
// placed where it is on the page, moved with the scroll and built again when the chat changes or the scroll leaves what
// was copied. Nothing in it can be read out, focused, clicked or selected (inert, aria-hidden) or found (its words are
// drawn by CSS, as find in page looks through inert text too), and nothing loads or plays twice: pictures and video are
// painted from the ones on the page, and frames, scripts and fields are left out.

/** how far above and below the glass is copied, in CSS pixels: a scroll within it only moves the copy */
const REACH = 320;
/** the room kept at the glass's sides: the lens pulls inward, so little is needed */
const SIDE = 8;
/** how often the copy is built again while the chat keeps changing (a reply streaming in) */
const REBUILD_MS = 140;

const PAINTED = 'img, video, canvas';
const LEFT_OUT = 'script, style, link, iframe, object, embed, audio, input, textarea, select, noscript, template';
/** what a copied block takes from around the original, which the glass's own text would otherwise hand it */
const INHERITED = ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'word-spacing', 'white-space', 'text-align', 'text-indent', 'direction', 'word-break', 'overflow-wrap', 'tab-size', '-webkit-font-smoothing'];

interface Band { left: number; right: number; top: number; bottom: number }

/** The picture as it is on screen, painted into a canvas: a second <img> could fetch it again. */
function painted(from: Element, box: DOMRect): HTMLElement {
  const to = document.createElement('canvas');
  const scale = Math.min(2, window.devicePixelRatio || 1);
  to.width = Math.max(1, Math.min(2048, Math.round(box.width * scale)));
  to.height = Math.max(1, Math.min(2048, Math.round(box.height * scale)));
  const source = from as HTMLImageElement | HTMLVideoElement | HTMLCanvasElement;
  const [w, h] = source instanceof HTMLImageElement ? [source.naturalWidth, source.naturalHeight] : source instanceof HTMLVideoElement ? [source.videoWidth, source.videoHeight] : [source.width, source.height];
  if (!w || !h) return to;
  const fit = getComputedStyle(from).objectFit;
  const k = fit === 'cover' ? Math.max(to.width / w, to.height / h) : fit === 'contain' || fit === 'scale-down' ? Math.min(to.width / w, to.height / h) : 0;
  const [dw, dh] = k ? [w * k, h * k] : [to.width, to.height];
  try { to.getContext('2d')?.drawImage(source, (to.width - dw) / 2, (to.height - dh) / 2, dw, dh); } catch { /* not drawable yet: an empty box */ }
  to.className = from.getAttribute('class') ?? '';
  return to;
}

function clean(e: Element): void {
  for (const name of ['id', 'name', 'data-message-id', 'autofocus', 'tabindex']) e.removeAttribute(name);
}

/** The words under `e` moved out of its text into what its style draws (liquidGlass.css ab-said). */
function unsay(e: Element): void {
  const texts = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
  const all: Text[] = [];
  while (texts.nextNode()) all.push(texts.currentNode as Text);
  for (const t of all) {
    if (!t.data.trim() || t.parentElement instanceof SVGElement) continue;
    const said = document.createElement('ab-said');
    said.dataset.said = t.data;
    t.replaceWith(said);
  }
}

const inline = (cs: CSSStyleDeclaration): boolean => cs.display.startsWith('inline') || cs.display === 'ruby';

/** Copies the block `e` and what of it lies in the band, placed in its parent (whose box is `at`); null when none does. */
function copyOf(e: Element, at: { x: number; y: number }, band: Band): Element | null {
  if (e.matches(LEFT_OUT)) return null;
  const cs = getComputedStyle(e);
  if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return null;
  const contents = cs.display === 'contents';
  const box = e.getBoundingClientRect();
  if (!contents && (box.bottom < band.top || box.top > band.bottom || box.right < band.left || box.left > band.right || !box.width || !box.height)) return null;
  const kids = [...e.children];
  const words = !contents && ([...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.nodeValue!.trim()) || kids.some((c) => inline(getComputedStyle(c))));
  let to: HTMLElement;
  if (e.matches(PAINTED)) to = painted(e, box);
  else if (e instanceof SVGElement || words || (!kids.length && !contents)) {
    to = e.cloneNode(true) as HTMLElement;
    to.querySelectorAll(LEFT_OUT).forEach((x) => x.remove());
    const pictures = e.querySelectorAll(PAINTED);
    if (pictures.length) to.querySelectorAll(PAINTED).forEach((x, i) => { const from = pictures[i]; if (from) { const box = from.getBoundingClientRect(); const c = painted(from, box); c.style.cssText = `width:${box.width}px;height:${box.height}px`; x.replaceWith(c); } });
    to.querySelectorAll('*').forEach(clean);
    unsay(to);
  } else {
    to = e.cloneNode(false) as HTMLElement;
    const within = contents ? at : { x: box.left + e.clientLeft, y: box.top + e.clientTop };
    for (const c of kids) { const k = copyOf(c, within, band); if (k) to.appendChild(k); }
    if (contents && !to.childElementCount) return null;
  }
  clean(to);
  if (contents) { to.style.display = 'contents'; return to; }
  const set = (name: string, value: string): void => to.style.setProperty(name, value, 'important');
  set('position', 'absolute'); set('box-sizing', 'border-box'); set('margin', '0'); set('inset', 'auto');
  set('left', `${box.left - at.x}px`); set('top', `${box.top - at.y}px`);
  set('width', `${box.width + (words ? 0.1 : 0)}px`); set('height', `${box.height}px`);
  set('min-width', '0'); set('max-width', 'none'); set('min-height', '0'); set('max-height', 'none');
  set('transform', 'none'); set('translate', 'none'); set('scale', 'none'); set('animation', 'none'); set('transition', 'none');
  return to;
}

/** its width before any transform, to the fraction: rounded, a chat thousands of pixels long would sit pixels off */
const widthOf = (p: Pane): number => parseFloat(getComputedStyle(p.box).width) || 0;

interface Pane { glass: HTMLElement; box: HTMLElement; bent: HTMLElement; layer: HTMLElement; fade: HTMLElement }

/** The copy under one chat's glass: one observer for all its pieces (the bot's picture and its name). */
class Under {
  private panes: Pane[] = [];
  private content: HTMLElement | null = null;
  /** the band copied, in the content's own coordinates */
  private band: Band | null = null;
  /** a row near the glass and how far down the content it was: older messages coming in above move them both */
  private row: { is: Element; down: number } | null = null;
  private timer = 0;
  /** what changed since the last build; null: build whatever it was */
  private dirty: Node[] | null = [];
  private readonly changed = new MutationObserver((all) => {
    const ours = all.filter((m) => !this.panes.some((p) => p.glass.contains(m.target)));
    if (!ours.length) return;
    if (ours.some((m) => m.removedNodes.length)) this.dirty = null;
    else this.dirty?.push(...ours.flatMap((m) => (m.type === 'childList' ? [...m.addedNodes] : [m.target])));
    this.wake();
  });
  private readonly sized = new ResizeObserver(() => this.later());
  private readonly moved = (e: Event): void => { if (this.content && e.target instanceof Node && e.target.contains(this.content)) this.follow(); else this.later(); };
  private readonly loaded = (): void => this.later();

  constructor(private readonly frame: HTMLElement) {
    this.changed.observe(frame, { subtree: true, childList: true, characterData: true });
    this.sized.observe(frame);
    frame.addEventListener('scroll', this.moved, { capture: true, passive: true });
    frame.addEventListener('load', this.loaded, true);
  }

  add(glass: HTMLElement): void {
    const div = (css: string): HTMLElement => { const d = document.createElement('div'); d.style.cssText = css; return d; };
    // a layer of its own: moving the copy then paints this small box again, not the chat around it
    const box = div('position:absolute;inset:0;z-index:-2;overflow:hidden;border-radius:inherit;pointer-events:none;user-select:none;-webkit-user-select:none;contain:strict;will-change:transform');
    box.className = 'liquid-glass-copy';
    box.setAttribute('aria-hidden', 'true');
    box.inert = true;
    const bent = div('all:initial;position:absolute;inset:0;overflow:hidden;background:var(--ab-content);filter:var(--lg-copy-lens,) blur(var(--lg-blur)) saturate(var(--lg-saturate)) brightness(var(--lg-bright))');
    const layer = div('position:absolute;left:0;top:0;width:0;height:0;transform-origin:0 0');
    const fade = div('position:absolute');
    const tint = div('position:absolute;inset:0');
    tint.className = 'liquid-glass-tint';
    bent.append(layer, fade);
    box.append(bent, tint);
    glass.prepend(box);
    this.panes.push({ glass, box, bent, layer, fade });
    this.sized.observe(glass);
    this.later(0);
  }

  /** @returns whether any glass is left */
  drop(glass: HTMLElement): boolean {
    this.panes = this.panes.filter((p) => { if (p.glass !== glass) return true; p.box.remove(); this.sized.unobserve(glass); delete glass.dataset.copied; return false; });
    if (this.panes.length) return true;
    clearTimeout(this.timer);
    this.changed.disconnect();
    this.sized.disconnect();
    this.frame.removeEventListener('scroll', this.moved, true);
    this.frame.removeEventListener('load', this.loaded, true);
    return false;
  }

  private later(ms = REBUILD_MS): void { this.dirty = null; this.wake(ms); }

  private wake(ms = REBUILD_MS): void {
    if (this.timer) return;
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      if (!this.band || !this.dirty || this.dirty.some((n) => this.near(n))) this.build(); else { this.dirty = []; this.follow(); }
    }, ms);
  }

  /** whether a changed piece of the chat lies where the copy is */
  private near(n: Node): boolean {
    const e = n instanceof Element ? n : n.parentElement;
    const band = this.band;
    if (!e?.isConnected || !band) return false;
    const box = e.getBoundingClientRect(), top = this.top();
    return top === null || (box.bottom - top >= band.top && box.top - top <= band.bottom);
  }

  /** where the content's top would be if nothing had come in above since the copy; null once the row near it is gone */
  private top(): number | null {
    return this.row?.is.isConnected ? this.row.is.getBoundingClientRect().top - this.row.down : null;
  }

  private build(): void {
    const panel = this.frame.querySelector<HTMLElement>(':scope > .page-panel');
    const content = panel?.querySelector<HTMLElement>('.chat-transcript');
    const fade = panel?.querySelector<HTMLElement>('.chat-top-fade');
    // with a picture behind the chat the messages pass over it, not over one colour: the glass stays frosted
    const plain = !!content && !!fade && !!panel && !panel.matches('.chat-over-picture, [data-theme="messages"] *');
    this.content = plain ? content! : null;
    this.band = null;
    this.dirty = [];
    const first = this.panes.find((p) => p.glass.offsetWidth);
    if (!plain || !first) { for (const p of this.panes) { p.layer.replaceChildren(); if (!plain) delete p.glass.dataset.copied; } return; }
    const boxes = this.panes.map((p) => p.box.getBoundingClientRect());
    const from = content.getBoundingClientRect();
    const band: Band = {
      left: Math.min(...boxes.map((b) => b.left)) - SIDE, right: Math.max(...boxes.map((b) => b.right)) + SIDE,
      top: Math.min(...boxes.map((b) => b.top)) - REACH, bottom: Math.max(...boxes.map((b) => b.bottom)) + REACH,
    };
    const copy = copyOf(content, { x: from.left, y: from.top }, band);
    const cs = getComputedStyle(content);
    const text = INHERITED.map((k) => `${k}:${cs.getPropertyValue(k)}`).join(';');
    const shade = getComputedStyle(fade), over = fade.getBoundingClientRect();
    const shading = `background:${shade.backgroundImage};opacity:${shade.opacity}`;
    const middle = boxes[0]!.top;
    const row = [...content.children].find((c) => c.getBoundingClientRect().bottom > middle) ?? content;
    this.row = { is: row, down: row.getBoundingClientRect().top - from.top };
    const sizes = this.panes.map(widthOf);
    // everything is measured by now: from here on the page is only written to
    this.panes.forEach((p, i) => {
      const b = boxes[i]!;
      p.layer.style.cssText = `position:absolute;left:0;top:0;width:0;height:0;transform-origin:0 0;${text}`;
      // the chat's own colours (the bot's accent) are set on its panel
      const colours = panel.cloneNode(false) as HTMLElement;
      clean(colours);
      colours.style.display = 'contents';
      if (copy) colours.append(i ? copyAgain(copy) : copy);
      p.layer.replaceChildren(colours);
      this.place(p, b, sizes[i]!, from.left, from.top);
      p.fade.style.cssText = `position:absolute;left:0;right:0;top:${over.top - b.top}px;height:${over.height}px;${shading}`;
      p.glass.dataset.copied = '';
    });
    this.band = { left: band.left - from.left, right: band.right - from.left, top: band.top - from.top, bottom: band.bottom - from.top };
  }

  private place(p: Pane, b: DOMRect, width: number, left: number, top: number): void {
    // under the pointer or pressed, the glass is drawn a little larger or smaller, and the copy with it
    const k = b.width / (width || 1) || 1;
    p.layer.style.transform = `translate(${(left - b.left) / k}px, ${(top - b.top) / k}px)`;
  }

  /** The copy moved to where the chat is now (and built again past what was copied). */
  private follow(): void {
    const { content, band } = this;
    if (!content || !band) return;
    const top = this.top();
    if (top === null) { this.build(); return; }
    const left = content.getBoundingClientRect().left;
    const at = this.panes.map((p) => p.box.getBoundingClientRect());
    if (at.some((b) => b.width && (b.top - top < band.top || b.bottom - top > band.bottom))) { this.build(); return; }
    const sizes = this.panes.map(widthOf);
    this.panes.forEach((p, i) => this.place(p, at[i]!, sizes[i]!, left, top));
  }
}

/** a second copy of the copy, its painted pictures painted again (a cloned canvas is empty) */
function copyAgain(copy: Element): Element {
  const again = copy.cloneNode(true) as Element;
  const from = copy.querySelectorAll('canvas');
  again.querySelectorAll('canvas').forEach((c, i) => { const f = from[i]; if (f) c.getContext('2d')?.drawImage(f, 0, 0); });
  return again;
}

const unders = new Map<HTMLElement, Under>();

/** Draws the chat that scrolls under `glass` inside it, bent by its `--lg-lens`; returns what takes it away again. */
export function copyUnder(glass: HTMLElement, frameSelector: string): () => void {
  const frame = glass.closest<HTMLElement>(frameSelector);
  if (!frame) return () => undefined;
  let u = unders.get(frame);
  if (!u) { u = new Under(frame); unders.set(frame, u); }
  u.add(glass);
  return () => { if (!u.drop(glass)) unders.delete(frame); };
}
