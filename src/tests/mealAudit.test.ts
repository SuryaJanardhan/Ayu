import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MealLog } from '../types';
import {
  getLastMealAuditState,
  isAfterAuditTimeIst,
  runMealAuditForDate,
  undoLastMealAudit,
} from '../utils/mealAudit';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => { store.clear(); },
  };
}

describe('Daily AI Cross-Check & 1-Run Undo', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  it('checks 4:30 AM IST cutoff accurately', () => {
    // 22:59 UTC = 04:29 IST -> false; 23:00 UTC = 04:30 IST -> true
    expect(isAfterAuditTimeIst(new Date('2026-12-21T22:59:00Z'))).toBe(false);
    expect(isAfterAuditTimeIst(new Date('2026-12-21T23:00:00Z'))).toBe(true);
  });

  it('overrides only inaccurate meals, notifies with details, and undoes only the latest run', async () => {
    const meals: MealLog[] = [
      {
        id: 1,
        date: '2026-12-21',
        meal_type: 'breakfast',
        raw_phrase: '2 eggs',
        display_name: 'Egg Omelette',
        quantity: '2 eggs',
        calories: 320,
        protein_g: 24,
        carbs_g: 2,
        fat_g: 20,
        logged_at: '2026-12-21T08:00:00Z',
        ai_model: 'test',
      },
      {
        id: 2,
        date: '2026-12-21',
        meal_type: 'lunch',
        raw_phrase: '100g rice',
        display_name: 'Cooked Rice',
        quantity: '100g',
        calories: 130,
        protein_g: 3,
        carbs_g: 28,
        fat_g: 0,
        logged_at: '2026-12-21T13:00:00Z',
        ai_model: 'test',
      },
    ];

    const notify = vi.fn();
    const res = await runMealAuditForDate('2026-12-21', {
      listMealsByDate: async () => meals,
      getMealById: async (id) => meals.find((m) => m.id === id),
      updateMeal: async (id, patch) => {
        const idx = meals.findIndex((m) => m.id === id);
        if (idx !== -1) meals[idx] = { ...meals[idx], ...patch };
      },
      analyze: async ({ phrase }) => {
        if (phrase?.includes('Egg')) {
          return { display_name: 'Egg Omelette', quantity: '2 eggs', calories: 190, protein_g: 12, carbs_g: 1, fat_g: 15, items: [] };
        }
        return { display_name: 'Cooked Rice', quantity: '100g', calories: 131, protein_g: 3, carbs_g: 28, fat_g: 0, items: [] };
      },
      getUsage: () => ({ remainingCalls: 10 }),
      hasCreds: () => true,
      notify,
      delayMs: 0,
    });

    expect(res?.updatedCount).toBe(1);
    expect(meals[0].calories).toBe(190);
    expect(meals[0].protein_g).toBe(12);
    expect(meals[1].calories).toBe(130); // untouched
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][1]).toContain('Egg Omelette: 320→190 kcal');

    const undo = await undoLastMealAudit({
      getMealById: async (id) => meals.find((m) => m.id === id),
      updateMeal: async (id, patch) => {
        const idx = meals.findIndex((m) => m.id === id);
        if (idx !== -1) meals[idx] = { ...meals[idx], ...patch };
      },
    });
    expect(undo.restoredCount).toBe(1);
    expect(meals[0].calories).toBe(320);
    expect(meals[0].protein_g).toBe(24);
    expect(getLastMealAuditState().undoState?.entries.length).toBe(0);
  });

  it('skips cleanly when no AI tokens remain', async () => {
    const res = await runMealAuditForDate('2026-12-21', {
      getUsage: () => ({ remainingCalls: 0 }),
      hasCreds: () => true,
    });
    expect(res).toBeNull();
  });
});
