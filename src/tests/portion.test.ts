import { describe, expect, it } from 'vitest';
import { portionAmount, scaleItemQuantity } from '../utils/portion';
describe('Portion amounts', () => {
  it('flattens legacy nested multipliers', () => {
    expect(portionAmount('1.5x (1.5x (1.5x (1 large)))')).toBe(3.375);
  });
  it('preserves decimal and plain amounts', () => {
    for (const quantity of ['1', '3.5', '2.5', '4']) expect(portionAmount(quantity)).toBe(Number(quantity));
    expect(portionAmount('2 eggs')).toBe(2);
    expect(portionAmount('1 serving')).toBe(1);
    expect(portionAmount()).toBe(1);
  });
  it('scales item quantities while preserving counts and weight units', () => {
    expect(scaleItemQuantity('2 boiled eggs (100g)', 1.5)).toBe('3 boiled eggs (150g)');
    expect(scaleItemQuantity('180g cooked rice', 0.5)).toBe('90g cooked rice');
    expect(scaleItemQuantity('1 serving', 1)).toBe('1 serving');
  });
});
