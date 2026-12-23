import { db } from '../db';
import { MealCacheItem, MealLog, PendingMealSync } from '../types';
import { getCooldownRemainingMs } from './aiRateLimiter';
import { AnalyzedMealResult, analyzeMealWithCloudflare, MealAiError } from './cloudflareAi';
import { getFoodImageFallback } from './imageOptimizer';
import { normalizeMealPhrase } from './normalizer';

const BLOCKED_RECHECK_MS = 60_000;
const MAX_BACKOFF_MS = 300_000;
const BASE_BACKOFF_MS = 5000;

export type MealQueueListener = (snapshot: {
  items: PendingMealSync[];
  isDraining: boolean;
  completedCount: number;
}) => void;

export interface MealQueueStore {
  listPendingAsc: () => Promise<PendingMealSync[]>;
  listPendingDesc: () => Promise<PendingMealSync[]>;
  listProcessing: () => Promise<PendingMealSync[]>;
  addPending: (item: PendingMealSync) => Promise<number>;
  updatePending: (id: number, patch: Partial<PendingMealSync>) => Promise<void>;
  deletePending: (id: number) => Promise<void>;
  addMealLog: (log: MealLog) => Promise<number>;
  getMealCache: (normalizedPhrase: string) => Promise<MealCacheItem | undefined>;
  putMealCache: (item: MealCacheItem) => Promise<void>;
  updateMealCache: (normalizedPhrase: string, patch: Partial<MealCacheItem>) => Promise<void>;
}

const dexieStore: MealQueueStore = {
  listPendingAsc: () => db.pending_meal_syncs.orderBy('created_at').toArray(),
  listPendingDesc: () => db.pending_meal_syncs.orderBy('created_at').reverse().toArray(),
  listProcessing: () => db.pending_meal_syncs.where('status').equals('processing').toArray(),
  addPending: (item) => db.pending_meal_syncs.add(item),
  updatePending: async (id, patch) => {
    await db.pending_meal_syncs.update(id, patch);
  },
  deletePending: (id) => db.pending_meal_syncs.delete(id),
  addMealLog: (log) => db.meal_logs.add(log),
  getMealCache: (key) => db.meal_cache.get(key),
  putMealCache: async (item) => {
    await db.meal_cache.put(item);
  },
  updateMealCache: async (key, patch) => {
    await db.meal_cache.update(key, patch);
  },
};

export interface MealQueueWorkerDeps {
  store?: MealQueueStore;
  analyzer?: (params: {
    mode: 'photo' | 'label' | 'text';
    imageDataUrl?: string;
    phrase?: string;
  }) => Promise<AnalyzedMealResult>;
  isOnline?: () => boolean;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  cooldownRemainingMs?: () => number;
}

const listeners = new Set<MealQueueListener>();
let activeDrainPromise: Promise<number> | null = null;
let rerunRequested = false;
let rerunForce = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let staleRecovered = false;

function defaultSleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function defaultIsOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

async function emitQueueState(
  store: MealQueueStore,
  isDraining: boolean,
  completedCount = 0
): Promise<void> {
  const items = await store.listPendingDesc();
  for (const listener of listeners) {
    try {
      listener({ items, isDraining, completedCount });
    } catch {
      // Ignore subscriber UI errors
    }
  }
}

export function subscribeMealQueue(listener: MealQueueListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function notifyMealQueueChanged(store: MealQueueStore = dexieStore): Promise<void> {
  await emitQueueState(store, Boolean(activeDrainPromise), 0);
}

function clearRetryTimer(): void {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function scheduleNextRetry(items: PendingMealSync[], nowMs: number, deps?: MealQueueWorkerDeps): void {
  clearRetryTimer();
  let earliestMs: number | null = null;
  for (const item of items) {
    const t = nextAttemptAt(item, nowMs);
    if (Number.isFinite(t) && (earliestMs === null || t < earliestMs)) {
      earliestMs = t;
    }
  }
  if (earliestMs === null) return;
  const delayMs = Math.max(500, earliestMs - nowMs);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void processMealQueue({ force: false }, deps);
  }, delayMs);
}

/**
 * Resets any queue rows left in 'processing' if the app/WebView was killed mid-request.
 */
export async function recoverStaleProcessingTasks(
  store: MealQueueStore = dexieStore
): Promise<number> {
  const stale = await store.listProcessing();
  for (const item of stale) {
    if (item.id) {
      await store.updatePending(item.id, {
        status: 'queued',
        error_message: 'Resumed after app restart.',
      });
    }
  }
  return stale.length;
}

async function commitAnalyzedMeal(
  store: MealQueueStore,
  item: PendingMealSync,
  result: AnalyzedMealResult
): Promise<void> {
  const finalImg = item.image_url || getFoodImageFallback(result.display_name);
  const nowIso = new Date().toISOString();

  await store.addMealLog({
    ai_model: result.ai_model,
    date: item.date,
    meal_type: item.meal_type,
    raw_phrase: item.raw_phrase,
    display_name: result.display_name,
    quantity: result.quantity,
    items: result.items,
    calories: result.calories,
    protein_g: result.protein_g,
    carbs_g: result.carbs_g,
    fat_g: result.fat_g,
    logged_at: item.created_at,
    was_cached: false,
    image_url: finalImg,
  });

  const normalized = normalizeMealPhrase(result.display_name);
  if (normalized) {
    const existingCache = await store.getMealCache(normalized);
    await store.putMealCache({
      ai_model: result.ai_model,
      normalized_phrase: normalized,
      display_name: result.display_name,
      quantity: result.quantity,
      items: result.items,
      calories: result.calories,
      protein_g: result.protein_g,
      carbs_g: result.carbs_g,
      fat_g: result.fat_g,
      hit_count: (existingCache?.hit_count || 0) + 1,
      created_at: existingCache?.created_at || nowIso,
      last_used_at: nowIso,
      image_url: finalImg,
    });
  }

  if (item.id) {
    await store.deletePending(item.id);
  }
}

async function tryResolveFromLocalCache(
  store: MealQueueStore,
  item: PendingMealSync
): Promise<boolean> {
  if (item.mode !== 'text') return false;
  const normalized = normalizeMealPhrase(item.raw_phrase);
  if (!normalized) return false;
  const cached = await store.getMealCache(normalized);
  if (!cached) return false;

  const nowIso = new Date().toISOString();
  await store.addMealLog({
    ai_model: cached.ai_model,
    date: item.date,
    meal_type: item.meal_type,
    raw_phrase: item.raw_phrase,
    display_name: cached.display_name,
    quantity: cached.quantity || '1 serving',
    items: cached.items,
    calories: cached.calories,
    protein_g: cached.protein_g,
    carbs_g: cached.carbs_g,
    fat_g: cached.fat_g,
    logged_at: item.created_at,
    was_cached: true,
    image_url: item.image_url || cached.image_url || getFoodImageFallback(cached.display_name),
  });

  await store.updateMealCache(cached.normalized_phrase, {
    hit_count: (cached.hit_count || 1) + 1,
    last_used_at: nowIso,
  });

  if (item.id) {
    await store.deletePending(item.id);
  }
  return true;
}

function nextAttemptAt(item: PendingMealSync, nowMs: number): number {
  if (item.next_retry_at) {
    const retry = Date.parse(item.next_retry_at);
    if (Number.isFinite(retry)) return retry;
  }
  if (item.status === 'queued') return nowMs + 1000;
  if (item.status === 'pending_offline') return nowMs + 30_000;
  const attempted = Date.parse(item.last_attempt_at || item.created_at);
  return Number.isFinite(attempted) ? attempted + BLOCKED_RECHECK_MS : nowMs + BLOCKED_RECHECK_MS;
}

function isAutoRunnable(item: PendingMealSync, force: boolean, nowMs: number): boolean {
  if (force) return true;
  if (item.status === 'queued' || item.status === 'pending_offline') return true;
  return (item.status === 'failed_ai' || item.status === 'failed_parse') && nextAttemptAt(item, nowMs) <= nowMs;
}

/**
 * Enqueues a meal capture locally in IndexedDB and immediately fires background AI processing
 * without blocking the caller or UI.
 */
export async function enqueueMealTask(
  params: {
    date: string;
    meal_type: MealLog['meal_type'];
    mode: PendingMealSync['mode'];
    raw_phrase: string;
    image_url?: string;
  },
  deps: MealQueueWorkerDeps = {}
): Promise<PendingMealSync> {
  const store = deps.store ?? dexieStore;
  const isOnline = deps.isOnline ?? defaultIsOnline;
  const nowIso = new Date((deps.now ?? Date.now)()).toISOString();
  const online = isOnline();

  const record: PendingMealSync = {
    date: params.date,
    meal_type: params.meal_type,
    mode: params.mode,
    raw_phrase:
      params.raw_phrase.trim() ||
      (params.mode === 'label' ? 'Nutrition label' : params.mode === 'photo' ? 'Plate photo' : 'Meal'),
    image_url: params.image_url,
    status: online ? 'queued' : 'pending_offline',
    error_message: online ? undefined : 'Saved offline. Will analyze when online.',
    retry_count: 0,
    created_at: nowIso,
  };

  const id = await store.addPending(record);
  record.id = id;
  await emitQueueState(store, Boolean(activeDrainPromise), 0);
  void processMealQueue({ force: false }, deps);
  return record;
}

/**
 * Fires the background queue drain without awaiting network completion.
 */
export function triggerMealQueueSync(force = false, deps?: MealQueueWorkerDeps): void {
  void processMealQueue({ force }, deps);
}

/**
 * Single-flight sequential background queue processor.
 * Respects rate-limit cooldowns, offline status, and exponential retry backoff.
 */
export async function processMealQueue(
  options: { force?: boolean; targetId?: number } = {},
  deps: MealQueueWorkerDeps = {}
): Promise<number> {
  if (activeDrainPromise) {
    rerunRequested = true;
    if (options.targetId === undefined) {
      rerunForce = rerunForce || Boolean(options.force);
    }
    return activeDrainPromise;
  }

  const store = deps.store ?? dexieStore;
  const analyzer = deps.analyzer ?? analyzeMealWithCloudflare;
  const isOnline = deps.isOnline ?? defaultIsOnline;
  const sleep = deps.sleep ?? defaultSleep;
  const now = deps.now ?? Date.now;
  const cooldownRemainingMs = deps.cooldownRemainingMs ?? getCooldownRemainingMs;

  const run = async (): Promise<number> => {
    let completedCount = 0;
    clearRetryTimer();

    if (!staleRecovered) {
      staleRecovered = true;
      await recoverStaleProcessingTasks(store);
    }

    await emitQueueState(store, true, 0);

    try {
      const allItems = await store.listPendingAsc();
      const candidates = allItems.filter((item) => {
        if (options.targetId !== undefined) return item.id === options.targetId;
        return isAutoRunnable(item, Boolean(options.force), now());
      });

      for (const item of candidates) {
        if (!item.id) continue;

        // 0-token local cache short-circuit for text entries
        if (await tryResolveFromLocalCache(store, item)) {
          completedCount++;
          await emitQueueState(store, true, completedCount);
          continue;
        }

        if (!isOnline()) {
          await store.updatePending(item.id, {
            status: 'pending_offline',
            error_message: 'Waiting for internet connection.',
            next_retry_at: undefined,
          });
          await emitQueueState(store, true, completedCount);
          continue;
        }

        const cooldownMs = cooldownRemainingMs();
        if (cooldownMs > 0) {
          await sleep(cooldownMs + 100);
        }

        await store.updatePending(item.id, {
          status: 'processing',
          error_message: undefined,
          next_retry_at: undefined,
          last_attempt_at: new Date(now()).toISOString(),
        });
        await emitQueueState(store, true, completedCount);

        try {
          const result = await analyzer({
            mode: item.mode,
            imageDataUrl: item.image_url,
            phrase: item.raw_phrase,
          });
          await commitAnalyzedMeal(store, item, result);
          completedCount++;
          await emitQueueState(store, true, completedCount);
        } catch (err: unknown) {
          const retries = (item.retry_count || 0) + 1;
          const message = err instanceof Error ? err.message : 'Background AI failed.';
          const offline = err instanceof MealAiError && err.code === 'OFFLINE';
          const blocked = err instanceof MealAiError && !err.retryable;
          let delay = offline ? 30_000 : blocked ? BLOCKED_RECHECK_MS
            : Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(3, Math.min(retries - 1, 6)));
          if (message.includes('safety cap') && message.includes('reached')) {
            const tomorrow = new Date(now());
            tomorrow.setHours(24, 0, 1, 0);
            delay = tomorrow.getTime() - now();
          }
          await store.updatePending(item.id, {
            status: offline ? 'pending_offline' : err instanceof MealAiError && err.code === 'PARSE_ERROR' ? 'failed_parse' : 'failed_ai',
            error_message: `${message} Auto-retry scheduled.`,
            retry_count: retries,
            next_retry_at: new Date(now() + delay).toISOString(),
          });
          await emitQueueState(store, true, completedCount);
        }
      }
    } finally {
      activeDrainPromise = null;
      const remaining = await store.listPendingAsc();
      scheduleNextRetry(remaining, now(), deps);
      await emitQueueState(store, false, completedCount);

      if (rerunRequested) {
        const nextForce = rerunForce;
        rerunRequested = false;
        rerunForce = false;
        void processMealQueue({ force: nextForce }, deps);
      }
    }

    return completedCount;
  };

  activeDrainPromise = run();
  return activeDrainPromise;
}

export async function retryQueuedMealTask(id: number, deps: MealQueueWorkerDeps = {}): Promise<number> {
  const store = deps.store ?? dexieStore;
  await store.updatePending(id, {
    status: 'queued',
    error_message: undefined,
    next_retry_at: undefined,
  });
  await emitQueueState(store, Boolean(activeDrainPromise), 0);
  return processMealQueue({ targetId: id, force: true }, deps);
}

/**
 * Test helper to reset module-level queue state between isolated unit tests.
 */
export function __resetMealQueueStateForTests(): void {
  clearRetryTimer();
  activeDrainPromise = null;
  rerunRequested = false;
  rerunForce = false;
  staleRecovered = false;
}
