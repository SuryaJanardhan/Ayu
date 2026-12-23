import React, { useEffect, useState } from 'react';
import { db } from '../db';
import { getAiUsageStats } from '../utils/aiRateLimiter';
import { subscribeMealQueue } from '../utils/mealQueue';

export const AiAllowance: React.FC = () => {
  const [usage, setUsage] = useState(getAiUsageStats);
  const [pending, setPending] = useState(0);
  useEffect(() => {
    let active = true;
    const refresh = () => setUsage(getAiUsageStats());
    void db.pending_meal_syncs.count().then((count) => { if (active) setPending(count); });
    const unsubscribe = subscribeMealQueue(({ items }) => { setPending(items.length); refresh(); });
    const interval = window.setInterval(refresh, 5000);
    return () => { active = false; unsubscribe(); window.clearInterval(interval); };
  }, []);
  return <div className="rounded-2xl bg-cream-100 border border-cream-200 p-3">
    <p className="text-xs font-bold text-ink">{usage.remainingCalls} AI attempts left today · {pending} queued</p>
  </div>;
};
