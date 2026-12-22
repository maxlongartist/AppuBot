import { describe, expect, it } from 'vitest';
import { SKILL_PIECE_MAX, skillPiece } from './skills';

const read = (body: string) => {
  const pieces: string[] = [];
  let from: number | undefined = 0;
  while (from !== undefined) {
    const p: ReturnType<typeof skillPiece> = skillPiece(body, from);
    pieces.push(p.steps);
    from = p.next;
  }
  return pieces;
};

describe('a skill read in pieces', () => {
  it('gives a short skill whole', () => {
    expect(skillPiece('1. Reconcile\n2. Lock')).toEqual({ steps: '1. Reconcile\n2. Lock' });
    expect(skillPiece('')).toEqual({ steps: '' });
  });

  it('cuts a long one at a line, and the pieces make it again', () => {
    const body = Array.from({ length: 9000 }, (_, i) => `${i}. "Step"`).join('\n');
    const pieces = read(body);
    expect(pieces.length).toBeGreaterThan(2);
    expect(pieces.join('')).toBe(body);
    for (const p of pieces) expect(JSON.stringify(p).length).toBeLessThanOrEqual(SKILL_PIECE_MAX);
    for (const p of pieces.slice(0, -1)) expect(p.endsWith('\n')).toBe(true);
  });

  it('never cuts an emoji in two, nor grows past its size on text that JSON writes longer', () => {
    for (const body of ['a' + '📒'.repeat(60_000), '"'.repeat(200_000), '\u0001'.repeat(100_000)]) {
      const pieces = read(body);
      expect(pieces.join('')).toBe(body);
      for (const p of pieces) {
        expect(JSON.stringify(p).length).toBeLessThanOrEqual(SKILL_PIECE_MAX);
        expect(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/.test(p)).toBe(false);
      }
    }
  });
});
