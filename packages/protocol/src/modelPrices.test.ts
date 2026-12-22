import { describe, expect, it } from 'vitest';
import { normalizeModel, priceOf, tokensCostUsd } from './modelPrices';

describe('model prices', () => {
  it('look a model up however its id is written', () => {
    expect(normalizeModel('anthropic/claude-sonnet-4-5-20250929')).toBe('claude-sonnet-4-5');
    expect(priceOf('claude-opus-5-5')).toEqual({ input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 });
    expect(priceOf('my-own-model')).toBeUndefined();
  });

  it('price a call from its tokens, cache reads and writes at their own rates', () => {
    // 1M uncached input at $2, 100K output at $10, 1M cache reads at $0.2, 1M cache writes at $2.5
    expect(tokensCostUsd('claude-sonnet-5-5', { input: 1_000_000, output: 100_000, cacheRead: 1_000_000, cacheWrite: 1_000_000 })).toBeCloseTo(2 + 1 + 0.2 + 2.5, 9);
    expect(tokensCostUsd('gpt-5', { input: 1_000_000, output: 0 })).toBeCloseTo(1.25, 9);
    expect(tokensCostUsd('my-own-model', { input: 1, output: 1 })).toBeUndefined();
  });
});
