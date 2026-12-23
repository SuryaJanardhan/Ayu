import React, { useState } from 'react';
import { Edit3 } from 'lucide-react';
import { MealLog } from '../types';
import { getFoodImageFallback } from '../utils/imageOptimizer';
import { getTodayDateString, formatMealTime } from '../utils/date';
import { EditMealModal } from './EditMealModal';

const MEAL_SECTIONS: { key: MealLog['meal_type']; label: string }[] = [
  { key: 'snack', label: 'Snacks' },
  { key: 'dinner', label: 'Dinner' },
  { key: 'lunch', label: 'Lunch' },
  { key: 'breakfast', label: 'Breakfast' },
];

interface DailyMealsProps {
  currentDate: string;
  mealLogs: MealLog[];
  onOpenQuickSnap: () => void;
  onRefresh: () => void;
}

export const DailyMeals: React.FC<DailyMealsProps> = ({ currentDate, mealLogs, onOpenQuickSnap, onRefresh }) => {
  const [editingMeal, setEditingMeal] = useState<MealLog | null>(null);
  const isToday = currentDate === getTodayDateString();
  return <>
      {/* Today's Logged Meals Grouped by Meal Type */}
      <div>
        <div className="flex items-center justify-between mb-2 px-1">
          <h3 className="text-xs font-bold uppercase tracking-wider text-ink-mute">{isToday ? 'Today’s Meals' : 'Meals'}</h3>
          <span className="text-[10px] text-ink-mute font-medium">Tap meal to edit</span>
        </div>

        {mealLogs.length === 0 ? (
          <button
            onClick={onOpenQuickSnap}
            className="w-full bg-white border border-dashed border-cream-200 rounded-3xl p-6 text-center text-xs text-ink-mute hover:border-coral transition-colors"
          >
            No meals recorded for this day. Tap here or use + to snap a meal.
          </button>
        ) : (
          <div className="space-y-3.5">
            {MEAL_SECTIONS.map((sec) => {
              const items = mealLogs
                .filter((m) => (m.meal_type || 'lunch') === sec.key)
                .sort((a, b) => (b.logged_at || '').localeCompare(a.logged_at || ''));
              if (items.length === 0) return null;
              const secKcal = items.reduce((s, m) => s + m.calories, 0);

              return (
                <div key={sec.key} className="space-y-1.5">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">
                      {sec.label}
                    </span>
                    <span className="text-[11px] font-mono font-bold text-ink-mute">
                      {secKcal} kcal
                    </span>
                  </div>
                  <div className="space-y-2">
                    {items.map((log) => {
                      const displayImg = log.image_url || getFoodImageFallback(log.display_name);
                      const plateItems = log.items ?? [];
                      return (
                        <button
                          key={log.id}
                          onClick={() => setEditingMeal(log)}
                          className="w-full text-left bg-white border border-cream-200 hover:border-coral/50 rounded-2xl p-4 shadow-card transition-colors space-y-2.5"
                        >
                          <div className="flex items-start gap-3">
                            <div className="w-14 h-14 rounded-xl overflow-hidden bg-cream-100 border border-cream-200 flex-none shrink-0 flex items-center justify-center">
                              <img
                                src={displayImg}
                                alt={log.display_name}
                                className="w-full h-full object-cover"
                              />
                            </div>

                            <div className="flex-1 min-w-0">
                              <div className="flex items-start justify-between gap-2">
                                <b className="text-base font-bold text-ink leading-snug line-clamp-2">
                                  {log.display_name}
                                </b>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <b className="text-sm font-bold font-mono text-coral tabular-nums">
                                    {log.calories} kcal
                                  </b>
                                  <Edit3 size={15} className="text-ink-mute" />
                                </div>
                              </div>
                              <time dateTime={log.logged_at} className="block mt-0.5 text-xs text-ink-mute">
                                {log.quantity ? `${log.quantity} · ` : ''}Logged {formatMealTime(log.logged_at)}
                              </time>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-ink bg-cream-100/80 rounded-xl px-3 py-1.5">
                            <span className="text-ink-mute uppercase tracking-wide text-[11px]">Total</span>
                            <span>{log.protein_g}g Protein</span>
                            <span className="text-ink-mute">·</span>
                            <span>{log.carbs_g}g Carbs</span>
                            <span className="text-ink-mute">·</span>
                            <span>{log.fat_g}g Fat</span>
                          </div>

                          {plateItems.length > 0 && (
                            <div className="space-y-1.5 pt-1 border-t border-cream-200/80">
                              {plateItems.map((it, idx) => (
                                <div
                                  key={idx}
                                  className="flex flex-col gap-0.5 bg-cream-50 rounded-xl px-3 py-2 border border-cream-200/70"
                                >
                                  <div className="flex items-baseline justify-between gap-2">
                                    <span className="text-xs font-semibold text-ink">
                                      {it.name}
                                      {it.quantity ? <span className="font-normal text-ink-mute"> · {it.quantity}</span> : null}
                                    </span>
                                    <span className="text-xs font-bold font-mono text-ink shrink-0">
                                      {it.calories} kcal
                                    </span>
                                  </div>
                                  <span className="text-xs font-mono text-ink-mute">
                                    {it.protein_g}g P · {it.carbs_g}g C · {it.fat_g}g F
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

    {editingMeal && <EditMealModal meal={editingMeal} onClose={() => setEditingMeal(null)} onRefresh={onRefresh} />}
  </>;
};
