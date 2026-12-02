import { describe, it, expect } from 'vitest';
import {
  calculateStackedTotal,
  calculatePreciseTotal,
} from '../training/black-friday-incident/discount.js';

// Regression: Black Friday incident. Checkout rounded after every discount
// step while payment-gateway rounded once, so stacked discounts like [20, 5]
// drifted by a cent and the gateway declined with amount_mismatch.
describe('stacked discounts', () => {
  it('rounds once: 50.07 with [20, 5] is 38.05, not 38.06', () => {
    expect(calculateStackedTotal(50.07, [20, 5])).toBe(38.05);
  });

  it('handles none, single and stacked discounts', () => {
    expect(calculateStackedTotal(50, [])).toBe(50);
    expect(calculateStackedTotal(50, [10])).toBe(45);
    expect(calculateStackedTotal(50, [20])).toBe(40);
    expect(calculateStackedTotal(100, [20, 5])).toBe(76);
  });

  it('always matches the gateway check across subtotals and combinations', () => {
    const combos = [[20, 5], [10], [20], [], [10, 5], [20, 10, 5]];
    for (let cents = 100; cents <= 50000; cents++) {
      const amount = cents / 100;
      for (const d of combos) {
        expect(calculateStackedTotal(amount, d)).toBe(calculatePreciseTotal(amount, d));
      }
    }
  });
});
