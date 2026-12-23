import { describe, expect, it, vi } from 'vitest';
import { getNutritionHintsForPhrase } from '../utils/nutritionReference';
import {
  applyUserNoteOverrides,
  groundMealItemsWithNutrition,
  isCustomUserNote,
  matchLocalNutrition,
} from '../utils/nutritionLookup';

describe('Local nutrition reference dictionary & API grounding', () => {
  it('returns egg and omelette reference anchors so 2 eggs are not overestimated', () => {
    const hints = getNutritionHintsForPhrase('2 eggs omelet');
    expect(hints).toContain('6g P');
    expect(hints).toContain('whole egg');
  });

  it('returns banana and rice anchors when mentioned', () => {
    const hints = getNutritionHintsForPhrase('banana and cooked rice');
    expect(hints).toContain('banana');
    expect(hints).toContain('27g C');
    expect(hints).toContain('rice');
    expect(hints).toContain('28g C');
  });

  it('corrects hallucinated 2-egg omelette protein (24g -> 12g) using local dictionary', () => {
    const corrected = matchLocalNutrition({
      name: 'Egg Omelette',
      quantity: '2 eggs',
      calories: 320,
      protein_g: 24,
      carbs_g: 2,
      fat_g: 20,
    });
    expect(corrected).not.toBeNull();
    expect(corrected!.protein_g).toBe(12);
    expect(corrected!.calories).toBe(190);
  });

  it('grounds packaged snacks via Open Food Facts when not in local dictionary', async () => {
    const mockFetch = vi.fn(async (url: string) => {
      expect(url).toContain('openfoodfacts.org');
      return {
        ok: true,
        status: 200,
        text: JSON.stringify({
          products: [
            {
              product_name: 'Bingo Mad Angles',
              serving_size: '50g',
              nutriments: {
                'energy-kcal_100g': 520,
                proteins_100g: 6,
                carbohydrates_100g: 60,
                fat_100g: 28,
              },
            },
          ],
        }),
      };
    });

    const { items, groundedCount } = await groundMealItemsWithNutrition(
      [
        {
          name: 'Bingo Mad Angles',
          quantity: '50g pack',
          calories: 100,
          protein_g: 1,
          carbs_g: 10,
          fat_g: 5,
        },
      ],
      mockFetch
    );

    expect(groundedCount).toBe(1);
    expect(items[0].calories).toBe(260);
    expect(items[0].protein_g).toBe(3);
    expect(items[0].carbs_g).toBe(30);
    expect(items[0].fat_g).toBe(14);
  });

  it('overrides vision quantities with explicit user input note and leaves placeholder notes untouched', () => {
    expect(isCustomUserNote('Plate photo')).toBe(false);
    expect(isCustomUserNote('2 eggs omlet')).toBe(true);

    const visionResult = {
      quantity: '4 eggs',
      items: [
        { name: 'Egg Omelette', quantity: '4 eggs', calories: 380, protein_g: 24, carbs_g: 2, fat_g: 30 },
      ],
    };

    const untouched = applyUserNoteOverrides(visionResult, 'Plate photo');
    expect(untouched.items[0].quantity).toBe('4 eggs');

    const overridden = applyUserNoteOverrides(visionResult, '2 eggs omlet');
    expect(overridden.quantity).toBe('2 eggs omlet');
    expect(overridden.items[0].quantity).toBe('2 eggs');

    const grounded = matchLocalNutrition(overridden.items[0]);
    expect(grounded!.protein_g).toBe(12);
    expect(grounded!.calories).toBe(190);
  });
});
