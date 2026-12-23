import React, { useEffect, useState } from 'react';
import { Check, Droplets } from 'lucide-react';
import { db } from '../db';
import { DailyBiometrics, MealLog } from '../types';
import type { Transaction } from 'dexie';

export const ActivityToast: React.FC = () => {
  const [notice, setNotice] = useState<{ id: number; title: string; detail: string; water?: boolean } | null>(null);
  useEffect(() => {
    let active = true;
    const show = (title: string, detail: string, water = false) => {
      if (active) setNotice({ id: Date.now(), title, detail, water });
    };
    const onMeal = (_key: unknown, meal: MealLog, transaction: Transaction) => {
      transaction.on('complete', () => show('Meal added', meal.display_name));
    };
    const onMealDelete = (_key: unknown, meal: MealLog, transaction: Transaction) => {
      transaction.on('complete', () => show('Meal deleted', meal.display_name));
    };
    const onWaterUpdate = (changes: Partial<DailyBiometrics>, _key: unknown, previous: DailyBiometrics, transaction: Transaction) => {
      const total = changes.water_ml;
      if (typeof total === 'number' && total > (previous.water_ml || 0)) {
        transaction.on('complete', () => show(`+${total - (previous.water_ml || 0)} ml water`, `${(total / 1000).toFixed(2).replace(/0$/, '')} L today`, true));
      }
    };
    const onWaterCreate = (_key: unknown, record: DailyBiometrics, transaction: Transaction) => {
      if (record.water_ml > 0) transaction.on('complete', () => show(`+${record.water_ml} ml water`, `${record.water_ml / 1000} L today`, true));
    };
    db.meal_logs.hook('creating', onMeal);
    db.meal_logs.hook('deleting', onMealDelete);
    db.daily_biometrics.hook('updating', onWaterUpdate);
    db.daily_biometrics.hook('creating', onWaterCreate);
    return () => {
      active = false;
      db.meal_logs.hook('creating').unsubscribe(onMeal);
      db.meal_logs.hook('deleting').unsubscribe(onMealDelete);
      db.daily_biometrics.hook('updating').unsubscribe(onWaterUpdate);
      db.daily_biometrics.hook('creating').unsubscribe(onWaterCreate);
    };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 2300);
    return () => window.clearTimeout(timeout);
  }, [notice]);
  if (!notice) return null;
  return <div className="fixed top-3 inset-x-0 z-[80] flex justify-center px-5 pointer-events-none" role="status" aria-live="polite">
    <div key={notice.id} className="activity-island max-w-[350px] bg-cream-100 text-ink border border-coral/20 rounded-full shadow-lg px-5 py-3 flex items-center gap-3">
      <span className={notice.water ? 'text-sky' : 'text-coral'}>{notice.water ? <Droplets size={22} /> : <Check size={22} />}</span>
      <div className="min-w-0"><b className="block text-sm">{notice.title}</b><span className="block text-xs text-ink-mute truncate">{notice.detail}</span></div>
    </div>
  </div>;
};
