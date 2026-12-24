import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { personPicture } from './personPicture';

const mark = (email: string) => createHash('sha256').update(decodeURIComponent(personPicture(email))).digest('hex').slice(0, 16);

describe('personPicture', () => {
  it('is an SVG held in the address itself', () => {
    expect(personPicture('ada@example.com')).toMatch(/^data:image\/svg\+xml/);
  });

  it('is the same for one email however it is written, and another for another', () => {
    expect(personPicture(' Ada@Example.com ')).toBe(personPicture('ada@example.com'));
    expect(personPicture('ben@example.com')).not.toBe(personPicture('ada@example.com'));
  });

  it("stays what people already have (a change here changes everyone's picture)", () => {
    expect(mark('ada@example.com')).toBe('76fd730c90d541a3');
  });
});
