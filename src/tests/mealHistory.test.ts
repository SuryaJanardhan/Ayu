import { describe, it, expect } from 'vitest';
import { filterMealHistory } from '../utils/mealHistory';
import { MealLog } from '../types';
const meals = [
  { id: 1, date: '2026-12-15', logged_at: '2026-12-15T12:00:00Z', display_name: 'Egg', raw_phrase: 'Boiled egg' },
  { id: 2, date: '2026-12-16', logged_at: '2026-12-16T08:00:00Z', display_name: 'Rice', raw_phrase: 'Lunch' },
  { id: 3, date: '2026-12-16', logged_at: '2026-12-16T10:00:00Z', display_name: 'Egg curry', raw_phrase: 'Dinner' },
] as MealLog[];
describe('All meal history', () => {
  it('orders all dates and times newest first without changing the source', () => {
    expect(filterMealHistory(meals).map((meal) => meal.id)).toEqual([3, 2, 1]);
    expect(meals[0].id).toBe(1);
  });
  it('combines case-insensitive search with an inclusive date range', () => {
    expect(filterMealHistory(meals, 'EGG', '2026-12-16', '2026-12-16').map((meal) => meal.id)).toEqual([3]);
    expect(filterMealHistory(meals, '', '2026-12-17')).toEqual([]);
  });
});
