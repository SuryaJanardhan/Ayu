import { MealLog } from '../types';
export function filterMealHistory(meals: MealLog[], query = '', from = '', to = ''): MealLog[] {
  const term = query.trim().toLowerCase();
  return meals.filter((meal) => (!term || `${meal.display_name} ${meal.raw_phrase}`.toLowerCase().includes(term))
    && (!from || meal.date >= from) && (!to || meal.date <= to))
    .sort((a, b) => b.date.localeCompare(a.date) || Date.parse(b.logged_at) - Date.parse(a.logged_at) || (b.id || 0) - (a.id || 0));
}
