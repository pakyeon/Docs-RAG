import { describe, expect, it } from 'vitest';
import { decideQueryRouting } from '../query-routing';

describe('decideQueryRouting', () => {
  it('skips decomposition for short single-intent questions', () => {
    const decision = decideQueryRouting('How do I install Vite?');

    expect(decision.shouldDecompose).toBe(false);
    expect(decision.reason).toContain('single-intent');
  });

  it('decomposes compound questions joined by conjunctions', () => {
    const decision = decideQueryRouting('How do I set up auth and deploy to Vercel in this framework?');

    expect(decision.shouldDecompose).toBe(true);
    expect(decision.reason).toContain('compound');
  });

  it('decomposes comparison-style questions', () => {
    const decision = decideQueryRouting('Compare server components vs client components in Next.js');

    expect(decision.shouldDecompose).toBe(true);
  });
});
