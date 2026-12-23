import { filterMealHistory } from '../utils/mealHistory';
import { formatMealTime } from '../utils/date';
import React, { useState, useEffect, useCallback } from 'react';
import { RefreshCw, Trash2, Edit3, Clock, AlertTriangle, Loader2 } from 'lucide-react';
import { DailyTargets, MealCacheItem, MealLog, PendingMealSync } from '../types';
import { db } from '../db';
import { getFoodImageFallback } from '../utils/imageOptimizer';
import {
  notifyMealQueueChanged,
  processMealQueue,
  retryQueuedMealTask,
  subscribeMealQueue,
} from '../utils/mealQueue';
import { EditMealModal } from './EditMealModal';

interface MealsScreenProps {
  currentDate: string;
  targets?: DailyTargets;
  mealLogs: MealLog[];
  onOpenQuickSnap: () => void;
  onRefresh: () => void;
}

export const MealsScreen: React.FC<MealsScreenProps> = ({
  currentDate,
  targets,
  mealLogs,
  onOpenQuickSnap,
  onRefresh,
}) => {
  const [history, setHistory] = useState<MealLog[]>([]);
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyFrom, setHistoryFrom] = useState('');
  const [historyTo, setHistoryTo] = useState('');
  const [historyLimit, setHistoryLimit] = useState(30);
  const filteredHistory = filterMealHistory(history, historyQuery, historyFrom, historyTo);
  const [cachedMeals, setCachedMeals] = useState<MealCacheItem[]>([]);
  const [pendingSyncs, setPendingSyncs] = useState<PendingMealSync[]>([]);
  const [isQueueDraining, setIsQueueDraining] = useState(false);
  const [editingMeal, setEditingMeal] = useState<MealLog | null>(null);

  const totalCalories = mealLogs.reduce((sum, m) => sum + m.calories, 0);
  const totalProtein = mealLogs.reduce((sum, m) => sum + m.protein_g, 0);
  const remCalories = (targets?.target_calories || 2200) - totalCalories;
  const remProtein = (targets?.target_protein_g || 160) - totalProtein;

  const loadMealsExtras = useCallback(async () => {
    const [cacheList, pendingList, allMeals] = await Promise.all([
      db.meal_cache.orderBy('hit_count').reverse().limit(10).toArray(),
      db.pending_meal_syncs.orderBy('created_at').reverse().toArray(),
      db.meal_logs.toArray(),
    ]);
    setHistory(allMeals);
    setCachedMeals(cacheList);
    setPendingSyncs(pendingList);
  }, []);

  useEffect(() => {
    loadMealsExtras();
  }, [mealLogs, loadMealsExtras]);

  useEffect(() => {
    return subscribeMealQueue(({ items, isDraining }) => {
      setPendingSyncs(items);
      setIsQueueDraining(isDraining);
    });
  }, []);

  const handleQuickAdd = async (item: MealCacheItem) => {
    const imageUrl = item.image_url || getFoodImageFallback(item.display_name);

    await db.meal_logs.add({
      ai_model: item.ai_model,
      date: currentDate,
      meal_type: 'lunch',
      raw_phrase: item.display_name,
      display_name: item.display_name,
      quantity: item.quantity || '1 serving',
      items: item.items,
      calories: item.calories,
      protein_g: item.protein_g,
      carbs_g: item.carbs_g,
      fat_g: item.fat_g,
      logged_at: new Date().toISOString(),
      was_cached: true,
      image_url: imageUrl,
    });

    await db.meal_cache.update(item.normalized_phrase, {
      hit_count: (item.hit_count || 1) + 1,
      last_used_at: new Date().toISOString(),
    });
    onRefresh();
  };

  const handleRetrySync = async (syncItem: PendingMealSync) => {
    if (!syncItem.id) return;
    await retryQueuedMealTask(syncItem.id);
    await loadMealsExtras();
    onRefresh();
  };

  const handlePushAll = useCallback(async () => {
    await processMealQueue({ force: true });
    await loadMealsExtras();
    onRefresh();
  }, [loadMealsExtras, onRefresh]);

  const handleConvertSyncToManual = async (syncItem: PendingMealSync) => {
    if (!syncItem.id) return;
    const newId = await db.meal_logs.add({
      date: syncItem.date || currentDate,
      meal_type: syncItem.meal_type,
      raw_phrase: syncItem.raw_phrase,
      display_name: syncItem.raw_phrase || 'Manual Meal',
      quantity: '1 serving',
      calories: 0,
      protein_g: 0,
      carbs_g: 0,
      fat_g: 0,
      logged_at: new Date().toISOString(),
      was_cached: false,
      image_url: syncItem.image_url,
    });
    await db.pending_meal_syncs.delete(syncItem.id);
    await notifyMealQueueChanged();
    const created = await db.meal_logs.get(newId);
    await loadMealsExtras();
    onRefresh();
    if (created) {
      setEditingMeal(created);
    }
  };

  const handleDeleteSync = async (id?: number) => {
    if (!id) return;
    await db.pending_meal_syncs.delete(id);
    await notifyMealQueueChanged();
    await loadMealsExtras();
  };

  return (
    <div className="flex flex-col gap-4 pb-2">
      {/* Header with Remaining Macro Pill */}
      <div className="flex justify-between items-center px-1 gap-2">
        <div>
          <b className="text-xl font-bold tracking-tight text-ink block">Meals</b>
          <span className="text-[11px] font-semibold text-ink-mute font-mono">
            {remCalories >= 0 ? `${remCalories} kcal left` : `${Math.abs(remCalories)} kcal over`} ·{' '}
            {remProtein >= 0 ? `${remProtein}g P left` : `${Math.abs(remProtein)}g P over`}
          </span>
        </div>
        <div className="text-base font-extrabold text-coral font-mono tabular-nums">
          {totalCalories} kcal
        </div>
      </div>


      {/* Background Local AI Queue */}
      {pendingSyncs.length > 0 && (
        <div className="bg-sun-light/70 border border-sun/40 rounded-3xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Clock size={14} className="text-coral" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-ink">
                Background AI Queue ({pendingSyncs.length})
              </h3>
            </div>
            <button
              onClick={handlePushAll}
              disabled={isQueueDraining}
              className="px-2.5 py-1 bg-coral hover:bg-coral-hover text-white rounded-xl text-[11px] font-bold flex items-center gap-1 disabled:opacity-50"
            >
              {isQueueDraining ? (
                <Loader2 size={11} className="animate-spin" />
              ) : (
                <RefreshCw size={11} />
              )}
              <span>{isQueueDraining ? 'Analyzing...' : 'Sync Now'}</span>
            </button>
          </div>

          <div className="space-y-2">
            {pendingSyncs.map((item) => {
              const isBusy = item.status === 'processing';
              const badgeLabel =
                item.status === 'processing'
                  ? 'Analyzing'
                  : item.status === 'queued'
                    ? 'Queued'
                    : item.status === 'pending_offline'
                      ? 'Offline'
                      : item.status === 'failed_parse'
                        ? 'Parse Err'
                        : 'Auto-retry';
              const statusHint =
                item.error_message ||
                (item.status === 'processing'
                  ? 'Running AI analysis in background...'
                  : item.status === 'queued'
                    ? 'Waiting in background queue...'
                    : 'Pending sync');
              const retryHint = item.next_retry_at ? ` Next check ${new Date(item.next_retry_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : '';
              return (
                <div
                  key={item.id}
                  className="bg-white border border-cream-200 rounded-2xl p-2.5 flex items-center gap-2.5"
                >
                  <img
                    src={item.image_url || getFoodImageFallback(item.raw_phrase)}
                    alt={item.raw_phrase}
                    className="w-11 h-11 rounded-xl object-cover flex-none border border-cream-200"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1">
                      <b className="text-xs font-bold text-ink truncate">{item.raw_phrase}</b>
                      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-sun-light text-ink flex-none">
                        {badgeLabel}
                      </span>
                    </div>
                    <p className="text-[10px] text-ink-mute truncate flex items-center gap-1">
                      <AlertTriangle size={10} className="text-sun flex-none" />
                      <span className="truncate">{statusHint}{retryHint}</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleRetrySync(item)}
                      disabled={isBusy || isQueueDraining}
                      title="Analyze now"
                      className="p-2 rounded-xl bg-coral text-white hover:bg-coral-hover disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <RefreshCw size={13} />
                      )}
                    </button>
                    <button
                      onClick={() => handleConvertSyncToManual(item)}
                      disabled={isBusy}
                      title="Enter manually"
                      className="p-2 rounded-xl bg-cream-100 text-ink border border-cream-200 disabled:opacity-50"
                    >
                      <Edit3 size={13} />
                    </button>
                    <button
                      onClick={() => handleDeleteSync(item.id)}
                      disabled={isBusy}
                      title="Delete queued item"
                      className="p-2 rounded-xl bg-rose-light text-rose disabled:opacity-50"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 1-Tap Saved Meals Carousel */}
      <div>
        <h3 className="text-xs font-bold uppercase tracking-wider text-ink-mute mb-2 px-1">
          1-Tap Saved Meals
        </h3>
        <div className="flex gap-2.5 overflow-x-auto pb-1 scrollbar-none">
          {cachedMeals.map((m) => (
            <button
              key={m.normalized_phrase}
              onClick={() => handleQuickAdd(m)}
              className="flex-none w-24 bg-white border border-cream-200 rounded-2xl p-2 text-center flex flex-col items-center hover:border-coral transition-colors shadow-xs active:scale-95"
            >
              <img
                src={m.image_url || getFoodImageFallback(m.display_name)}
                alt={m.display_name}
                className="w-14 h-12 rounded-xl object-cover mb-1.5 border border-cream-200"
              />
              <span className="text-xs font-bold text-ink leading-tight line-clamp-1 w-full">
                {m.display_name}
              </span>
              <span className="text-xs text-ink-mute font-mono">{m.calories} kcal</span>
            </button>
          ))}
        </div>
      </div>

      <section className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-sm font-bold text-ink">All Meals</h3>
          <span className="text-xs text-ink-mute">{filteredHistory.length} · Newest first</span>
        </div>
        <details className="bg-white border border-cream-200 rounded-2xl p-3">
          <summary className="text-xs font-bold text-coral cursor-pointer">Filter meals</summary>
          <div className="mt-3 space-y-2">
            <input aria-label="Search meal history" placeholder="Search meals" value={historyQuery}
              onChange={(event) => { setHistoryQuery(event.target.value); setHistoryLimit(30); }}
              className="w-full bg-cream-100 rounded-xl px-3 py-2 text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-ink-mute min-w-0">From<input type="date" value={historyFrom}
                onChange={(event) => { setHistoryFrom(event.target.value); setHistoryLimit(30); }}
                className="block w-full min-w-0 bg-cream-100 rounded-xl p-2 mt-1 text-xs" /></label>
              <label className="text-xs text-ink-mute min-w-0">To<input type="date" value={historyTo}
                onChange={(event) => { setHistoryTo(event.target.value); setHistoryLimit(30); }}
                className="block w-full min-w-0 bg-cream-100 rounded-xl p-2 mt-1 text-xs" /></label>
            </div>
            <button className="text-xs font-bold text-coral" onClick={() => { setHistoryQuery(''); setHistoryFrom(''); setHistoryTo(''); setHistoryLimit(30); }}>Clear filters</button>
          </div>
        </details>
        {filteredHistory.slice(0, historyLimit).map((meal) => {
          const plateItems = meal.items ?? [];
          return (
            <button key={meal.id} onClick={() => setEditingMeal(meal)}
              className="w-full bg-white border border-cream-200 hover:border-coral/50 rounded-2xl p-4 text-left shadow-card space-y-2.5 transition-colors">
              <div className="flex items-start gap-3">
                <img src={meal.image_url || getFoodImageFallback(meal.display_name)} alt="" className="w-14 h-14 rounded-xl object-cover flex-none shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <b className="text-base font-bold text-ink leading-snug line-clamp-2">{meal.display_name}</b>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <b className="text-sm font-bold font-mono text-coral tabular-nums">{meal.calories} kcal</b>
                      <Edit3 size={15} className="text-ink-mute" />
                    </div>
                  </div>
                  <p className="text-xs text-ink-mute capitalize mt-0.5">
                    {meal.meal_type}{meal.quantity ? ` · ${meal.quantity}` : ''} · {new Date(`${meal.date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} · {formatMealTime(meal.logged_at)}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-ink bg-cream-100/80 rounded-xl px-3 py-1.5">
                <span className="text-ink-mute uppercase tracking-wide text-[11px]">Total</span>
                <span>{meal.protein_g}g Protein</span>
                <span className="text-ink-mute">·</span>
                <span>{meal.carbs_g}g Carbs</span>
                <span className="text-ink-mute">·</span>
                <span>{meal.fat_g}g Fat</span>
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
        {!filteredHistory.length && <p className="text-sm text-ink-mute p-4 text-center">{history.length ? 'No meals match these filters.' : 'Your logged meals will appear here.'}</p>}
        {filteredHistory.length > historyLimit && <button onClick={() => setHistoryLimit((count) => count + 30)} className="w-full py-3 text-sm font-bold text-coral">Show more meals</button>}
      </section>

      {editingMeal && (
        <EditMealModal
          meal={editingMeal}
          onClose={() => setEditingMeal(null)}
          onRefresh={() => {
            loadMealsExtras();
            onRefresh();
          }}
        />
      )}
    </div>
  );
};
