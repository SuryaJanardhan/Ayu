import { db } from '../db';
import { MealLog, MealPlateItem } from '../types';
import { getAiUsageStats } from './aiRateLimiter';
import { analyzeMealWithCloudflare, AnalyzedMealResult, getCloudflareConfig } from './cloudflareAi';
import { getTodayDateString } from './date';
import { sendImmediateNotification } from './notifications';

const LAST_RUN_KEY = 'ayu_meal_audit_last_run_v1';
const UNDO_KEY = 'ayu_meal_audit_undo_v1';

export interface MealAuditSnapshot {
  display_name: string;
  quantity?: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  items?: MealPlateItem[];
}

export interface MealAuditUndoEntry {
  mealId: number;
  displayName: string;
  before: MealAuditSnapshot;
  after: MealAuditSnapshot;
}

export interface MealAuditUndoState {
  runAt: string;
  targetDate: string;
  entries: MealAuditUndoEntry[];
}

export interface MealAuditLastRun {
  runDate: string;
  targetDate: string;
  checkedCount: number;
  updatedCount: number;
  summary: string;
}

export interface MealAuditDeps {
  listMealsByDate: (date: string) => Promise<MealLog[]>;
  updateMeal: (id: number, patch: Partial<MealLog>) => Promise<unknown>;
  getMealById: (id: number) => Promise<MealLog | undefined>;
  analyze: (params: {
    mode: 'photo' | 'label' | 'text';
    imageDataUrl?: string;
    phrase?: string;
  }) => Promise<AnalyzedMealResult>;
  getUsage: () => { remainingCalls: number };
  hasCreds: () => boolean;
  notify: (title: string, body: string) => void;
  now: () => Date;
  delayMs: number;
}

const defaultDeps: MealAuditDeps = {
  listMealsByDate: (date) => db.meal_logs.where('date').equals(date).toArray(),
  updateMeal: (id, patch) => db.meal_logs.update(id, patch),
  getMealById: (id) => db.meal_logs.get(id),
  analyze: analyzeMealWithCloudflare,
  getUsage: () => getAiUsageStats(),
  hasCreds: () => {
    const cfg = getCloudflareConfig();
    return Boolean(cfg.accountId && cfg.apiToken);
  },
  notify: sendImmediateNotification,
  now: () => new Date(),
  delayMs: 2600,
};

let activeAuditPromise: Promise<MealAuditLastRun | null> | null = null;

/** Returns YYYY-MM-DD for yesterday relative to `now`. */
export function getYesterdayDateString(now = new Date()): string {
  const prev = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const y = prev.getFullYear();
  const m = String(prev.getMonth() + 1).padStart(2, '0');
  const d = String(prev.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Returns true when current IST time (UTC+5:30) is 04:30 or later. */
export function isAfterAuditTimeIst(now = new Date()): boolean {
  const istMs = now.getTime() + 330 * 60 * 1000;
  const ist = new Date(istMs);
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return minutes >= 4 * 60 + 30;
}

export function hasSignificantMacroDiff(
  current: Pick<MealLog, 'calories' | 'protein_g' | 'carbs_g' | 'fat_g'>,
  candidate: Pick<AnalyzedMealResult, 'calories' | 'protein_g' | 'carbs_g' | 'fat_g'>
): boolean {
  return (
    Math.abs(current.calories - candidate.calories) >= 15 ||
    Math.abs(current.protein_g - candidate.protein_g) >= 3 ||
    Math.abs(current.carbs_g - candidate.carbs_g) >= 4 ||
    Math.abs(current.fat_g - candidate.fat_g) >= 3
  );
}

export function getLastMealAuditState(): {
  lastRun: MealAuditLastRun | null;
  undoState: MealAuditUndoState | null;
} {
  if (typeof localStorage === 'undefined') return { lastRun: null, undoState: null };
  let lastRun: MealAuditLastRun | null = null;
  let undoState: MealAuditUndoState | null = null;
  try {
    const rawRun = localStorage.getItem(LAST_RUN_KEY);
    if (rawRun) lastRun = JSON.parse(rawRun) as MealAuditLastRun;
  } catch {
    lastRun = null;
  }
  try {
    const rawUndo = localStorage.getItem(UNDO_KEY);
    if (rawUndo) undoState = JSON.parse(rawUndo) as MealAuditUndoState;
  } catch {
    undoState = null;
  }
  return { lastRun, undoState };
}

function saveLastRun(run: MealAuditLastRun): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(LAST_RUN_KEY, JSON.stringify(run));
}

function saveUndoState(state: MealAuditUndoState): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(UNDO_KEY, JSON.stringify(state));
}

function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();
}

/**
 * Cross-checks all meals for `targetDate` (defaults to yesterday) against the AI + nutrition grounding pipeline.
 * Overrides only meals with significant differences, saves a 1-run Undo snapshot, and sends a detailed notification.
 */
export async function runMealAuditForDate(
  targetDate?: string,
  customDeps?: Partial<MealAuditDeps>
): Promise<MealAuditLastRun | null> {
  if (activeAuditPromise) return activeAuditPromise;

  const deps: MealAuditDeps = { ...defaultDeps, ...customDeps };
  const runDate = getTodayDateString();
  const dateToAudit = targetDate || getYesterdayDateString(deps.now());

  activeAuditPromise = (async () => {
    if (!deps.hasCreds()) return null;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
    if (deps.getUsage().remainingCalls <= 0) return null;

    const meals = await deps.listMealsByDate(dateToAudit);
    if (meals.length === 0) {
      const emptyRun: MealAuditLastRun = {
        runDate,
        targetDate: dateToAudit,
        checkedCount: 0,
        updatedCount: 0,
        summary: `No meals logged on ${dateToAudit}.`,
      };
      saveLastRun(emptyRun);
      return emptyRun;
    }

    const undoEntries: MealAuditUndoEntry[] = [];
    const changeLines: string[] = [];
    let checkedCount = 0;

    for (let i = 0; i < meals.length; i++) {
      const meal = meals[i];
      if (!meal.id) continue;
      if (deps.getUsage().remainingCalls <= 0) break;

      if (i > 0) await sleep(deps.delayMs);

      const hasRealPhoto = Boolean(meal.image_url && meal.image_url.startsWith('data:image/'));
      const phrase = meal.quantity
        ? `${meal.quantity} ${meal.display_name}`
        : meal.display_name;

      let result: AnalyzedMealResult;
      try {
        result = await deps.analyze(
          hasRealPhoto
            ? { mode: 'photo', imageDataUrl: meal.image_url, phrase }
            : { mode: 'text', phrase }
        );
      } catch {
        continue;
      }

      checkedCount += 1;
      if (!hasSignificantMacroDiff(meal, result)) continue;

      const before: MealAuditSnapshot = {
        display_name: meal.display_name,
        quantity: meal.quantity,
        calories: meal.calories,
        protein_g: meal.protein_g,
        carbs_g: meal.carbs_g,
        fat_g: meal.fat_g,
        items: meal.items,
      };
      const after: MealAuditSnapshot = {
        display_name: meal.display_name,
        quantity: meal.quantity || result.quantity,
        calories: result.calories,
        protein_g: result.protein_g,
        carbs_g: result.carbs_g,
        fat_g: result.fat_g,
        items: result.items.length > 0 ? result.items : meal.items,
      };

      await deps.updateMeal(meal.id, {
        calories: after.calories,
        protein_g: after.protein_g,
        carbs_g: after.carbs_g,
        fat_g: after.fat_g,
        items: after.items,
      });

      undoEntries.push({
        mealId: meal.id,
        displayName: meal.display_name,
        before,
        after,
      });

      changeLines.push(
        `${meal.display_name}: ${before.calories}→${after.calories} kcal, P ${before.protein_g}→${after.protein_g}g, C ${before.carbs_g}→${after.carbs_g}g, F ${before.fat_g}→${after.fat_g}g`
      );
    }

    // Replace previous day's undo state with only the overrides from this latest run
    saveUndoState({
      runAt: deps.now().toISOString(),
      targetDate: dateToAudit,
      entries: undoEntries,
    });

    const summary =
      undoEntries.length > 0
        ? `Updated ${undoEntries.length}/${checkedCount} meals (${dateToAudit}): ${changeLines.join('; ')}`
        : `Checked ${checkedCount} meals (${dateToAudit}): all accurate, no overrides.`;

    const runResult: MealAuditLastRun = {
      runDate,
      targetDate: dateToAudit,
      checkedCount,
      updatedCount: undoEntries.length,
      summary,
    };
    saveLastRun(runResult);

    deps.notify(
      undoEntries.length > 0
        ? `AI Cross-Check: ${undoEntries.length} meal${undoEntries.length > 1 ? 's' : ''} corrected`
        : 'AI Cross-Check: No changes needed',
      summary
    );

    return runResult;
  })().finally(() => {
    activeAuditPromise = null;
  });

  return activeAuditPromise;
}

/** Runs the once-daily cross-check for yesterday if it is >= 4:30 AM IST and hasn't run today. */
export async function maybeRunDailyMealAudit(
  customDeps?: Partial<MealAuditDeps>
): Promise<MealAuditLastRun | null> {
  const now = customDeps?.now ? customDeps.now() : new Date();
  if (!isAfterAuditTimeIst(now)) return null;

  const today = getTodayDateString();
  const { lastRun } = getLastMealAuditState();
  if (lastRun?.runDate === today) return null;

  return runMealAuditForDate(getYesterdayDateString(now), customDeps);
}

/** Restores only the meals overridden in the latest cross-check run back to their pre-override values. */
export async function undoLastMealAudit(
  customDeps?: Partial<Pick<MealAuditDeps, 'updateMeal' | 'getMealById'>>
): Promise<{ restoredCount: number; targetDate: string | null }> {
  const { undoState } = getLastMealAuditState();
  if (!undoState || undoState.entries.length === 0) {
    return { restoredCount: 0, targetDate: null };
  }

  const updateMeal = customDeps?.updateMeal ?? defaultDeps.updateMeal;
  const getMealById = customDeps?.getMealById ?? defaultDeps.getMealById;

  let restoredCount = 0;
  for (const entry of undoState.entries) {
    const existing = await getMealById(entry.mealId);
    if (!existing) continue;
    await updateMeal(entry.mealId, {
      display_name: entry.before.display_name,
      quantity: entry.before.quantity,
      calories: entry.before.calories,
      protein_g: entry.before.protein_g,
      carbs_g: entry.before.carbs_g,
      fat_g: entry.before.fat_g,
      items: entry.before.items,
    });
    restoredCount += 1;
  }

  saveUndoState({
    ...undoState,
    entries: [],
  });

  return { restoredCount, targetDate: undoState.targetDate };
}
