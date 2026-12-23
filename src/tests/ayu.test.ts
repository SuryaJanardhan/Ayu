import { describe, it, expect, vi } from 'vitest';
import { normalizeMealPhrase } from '../utils/normalizer';
import { calculate7DayMovingAverage, calculateEnergyBalance } from '../utils/analytics';
import { shiftDate, getTodayDateString } from '../utils/date';
import { getFoodImageFallback } from '../utils/imageOptimizer';
import { compressSnapshotData, decompressSnapshotData } from '../utils/compression';
import { parseMealAiResponse, MealAiError } from '../utils/cloudflareAi';
import {
  __resetMealQueueStateForTests,
  enqueueMealTask,
  MealQueueStore,
  processMealQueue,
  recoverStaleProcessingTasks,
  retryQueuedMealTask,
} from '../utils/mealQueue';
import { MealCacheItem, MealLog, PendingMealSync } from '../types';

describe('Ayu Core Utilities & Telemetry Logic', () => {
  describe('Meal Phrase Normalization (Deterministic Cache Key)', () => {
    it('normalizes uppercase and mixed casing', () => {
      expect(normalizeMealPhrase('2 EGGS ON TOAST')).toBe('2 eggs on toast');
      expect(normalizeMealPhrase('Chicken Breast & Rice')).toBe('chicken breast rice');
    });

    it('strips redundant whitespace and edge spaces', () => {
      expect(normalizeMealPhrase('   oatmeal   with    almond   milk   ')).toBe('oatmeal with almond milk');
    });

    it('strips punctuation and special symbols', () => {
      expect(normalizeMealPhrase('Protein Shake (30g) + Banana!')).toBe('protein shake 30g banana');
    });

    it('produces identical normalized keys for repeated real-world entries', () => {
      const phrase1 = '2 eggs on sourdough toast!';
      const phrase2 = '  2  Eggs on Sourdough  Toast   ';
      expect(normalizeMealPhrase(phrase1)).toBe(normalizeMealPhrase(phrase2));
    });
  });

  describe('Image Optimization & Food Presets', () => {
    it('resolves correct default SVG illustrations for staple meals', () => {
      expect(getFoodImageFallback('2 eggs on sourdough toast')).toContain('data:image/svg+xml');
      expect(getFoodImageFallback('chicken breast with white rice')).toContain('data:image/svg+xml');
      expect(getFoodImageFallback('whey protein shake')).toContain('data:image/svg+xml');
      expect(getFoodImageFallback('greek yogurt and berries')).toContain('data:image/svg+xml');
      expect(getFoodImageFallback('unknown exotic meal')).toContain('data:image/svg+xml');
    });
  });

  describe('Two-Tier Storage Compression & Decompression', () => {
    it('compresses and safely reconstructs snapshot payloads without data loss', async () => {
      const mockVault = {
        version: 2,
        meals: [
          { id: 1, name: 'Eggs on toast', calories: 340, image: 'data:image/jpeg;base64,sample' },
          { id: 2, name: 'Chicken rice', calories: 520, image: 'data:image/jpeg;base64,sample2' },
        ],
        workouts: [{ id: 1, name: 'Push day', sets: 4 }],
        weights: [74.5, 74.2, 73.8],
      };

      const compressed = await compressSnapshotData(mockVault);
      expect(compressed.compressedData).toBeDefined();
      expect(compressed.compressedData.length).toBeGreaterThan(0);
      expect(compressed.originalBytes).toBeGreaterThan(0);

      const decompressed = await decompressSnapshotData(compressed.compressedData);
      expect(decompressed).toEqual(mockVault);
      expect(decompressed.meals.length).toBe(2);
      expect(decompressed.meals[0].calories).toBe(340);
    });
  });

  describe('7-Day Weight Moving Average (Noise Smoothing)', () => {
    it('returns empty array when input is empty', () => {
      expect(calculate7DayMovingAverage([])).toEqual([]);
    });

    it('computes rolling average correctly across single and multiple days', () => {
      const records = [
        { date: '2026-11-18', weight: 75.0 },
        { date: '2026-11-19', weight: 74.0 },
        { date: '2026-11-20', weight: 73.0 },
      ];
      const result = calculate7DayMovingAverage(records);
      expect(result.length).toBe(3);
      expect(result[0].moving_avg).toBe(75.0);
      expect(result[1].moving_avg).toBe(74.5);
      expect(result[2].moving_avg).toBe(74.0);
    });

    it('caps the rolling window at exactly 7 days', () => {
      const records = [
        { date: '2026-11-01', weight: 70 },
        { date: '2026-11-02', weight: 70 },
        { date: '2026-11-03', weight: 70 },
        { date: '2026-11-04', weight: 70 },
        { date: '2026-11-05', weight: 70 },
        { date: '2026-11-06', weight: 70 },
        { date: '2026-11-07', weight: 70 },
        { date: '2026-11-08', weight: 80 },
      ];
      const result = calculate7DayMovingAverage(records);
      expect(result[7].moving_avg).toBe(71.43);
    });
  });

  describe('Energy Balance and Targets', () => {
    it('identifies calorie deficit (under target)', () => {
      const res = calculateEnergyBalance(1800, 2200);
      expect(res.status).toBe('under');
      expect(res.diff).toBe(-400);
      expect(res.percentage).toBe(82);
    });

    it('identifies calorie surplus', () => {
      const res = calculateEnergyBalance(2500, 2200);
      expect(res.status).toBe('surplus');
      expect(res.diff).toBe(300);
    });

    it('identifies on-track maintenance range within +/- 150 kcal', () => {
      const res = calculateEnergyBalance(2150, 2200);
      expect(res.status).toBe('on_track');
    });
  });

  describe('Date Utilities', () => {
    it('shifts dates forwards and backwards accurately', () => {
      expect(shiftDate('2026-11-24', 1)).toBe('2026-11-25');
      expect(shiftDate('2026-11-24', -1)).toBe('2026-11-23');
      expect(shiftDate('2026-11-01', -1)).toBe('2026-10-31');
    });

    it('produces valid YYYY-MM-DD for today', () => {
      const today = getTodayDateString();
      expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
  });

  describe('Cloudflare AI Strict JSON Parser', () => {
    it('parses fenced markdown JSON from vision model output', () => {
      const raw =
        '```json\n{"display_name":"Idli & Sambar","quantity":"3 idlis, 1 bowl sambar","calories":320,"protein_g":11,"carbs_g":58,"fat_g":4,"items":[{"name":"Idli","quantity":"3 pcs","calories":210,"protein_g":7,"carbs_g":42,"fat_g":1}]}\n```';
      const parsed = parseMealAiResponse(raw);
      expect(parsed.display_name).toBe('Idli & Sambar');
      expect(parsed.quantity).toBe('3 idlis, 1 bowl sambar');
      expect(parsed.calories).toBe(320);
      expect(parsed.items.length).toBe(1);
    });

    it('throws PARSE_ERROR on invalid non-JSON text', () => {
      expect(() => parseMealAiResponse('Sorry, I cannot see the food.')).toThrow(MealAiError);
    });
  });

  describe('Async Background Local Meal Queue', () => {
    function createInMemoryQueueStore(): {
      store: MealQueueStore;
      pending: PendingMealSync[];
      logs: MealLog[];
      cache: Map<string, MealCacheItem>;
    } {
      let nextPendingId = 1;
      let nextLogId = 1;
      const pending: PendingMealSync[] = [];
      const logs: MealLog[] = [];
      const cache = new Map<string, MealCacheItem>();

      const store: MealQueueStore = {
        listPendingAsc: async () =>
          [...pending].sort((a, b) => a.created_at.localeCompare(b.created_at)),
        listPendingDesc: async () =>
          [...pending].sort((a, b) => b.created_at.localeCompare(a.created_at)),
        listProcessing: async () => pending.filter((p) => p.status === 'processing'),
        addPending: async (item) => {
          const id = nextPendingId++;
          pending.push({ ...item, id });
          return id;
        },
        updatePending: async (id, patch) => {
          const idx = pending.findIndex((p) => p.id === id);
          if (idx !== -1) pending[idx] = { ...pending[idx], ...patch };
        },
        deletePending: async (id) => {
          const idx = pending.findIndex((p) => p.id === id);
          if (idx !== -1) pending.splice(idx, 1);
        },
        addMealLog: async (log) => {
          const id = nextLogId++;
          logs.push({ ...log, id });
          return id;
        },
        getMealCache: async (key) => cache.get(key),
        putMealCache: async (item) => {
          cache.set(item.normalized_phrase, item);
        },
        updateMealCache: async (key, patch) => {
          const existing = cache.get(key);
          if (existing) cache.set(key, { ...existing, ...patch });
        },
      };

      return { store, pending, logs, cache };
    }

    it('queues photo locally when offline without making API calls, then syncs when online', async () => {
      __resetMealQueueStateForTests();
      const { store, pending, logs, cache } = createInMemoryQueueStore();
      let calls = 0;

      const offlineDeps = {
        store,
        isOnline: () => false,
        sleep: async () => {},
        cooldownRemainingMs: () => 0,
        analyzer: async () => {
          calls++;
          return {
            display_name: 'Idli & Sambar',
            quantity: '3 idlis',
            calories: 320,
            protein_g: 11,
            carbs_g: 58,
            fat_g: 4,
            items: [],
          };
        },
      };

      const queued = await enqueueMealTask(
        {
          date: '2026-12-13',
          meal_type: 'breakfast',
          mode: 'photo',
          raw_phrase: 'Morning plate',
          image_url: 'data:image/jpeg;base64,abc',
        },
        offlineDeps
      );
      await new Promise((r) => setTimeout(r, 10));

      expect(queued.status).toBe('pending_offline');
      expect(calls).toBe(0);
      expect(pending.length).toBe(1);
      expect(logs.length).toBe(0);

      // Connectivity returns -> background worker drains queue
      const onlineCount = await processMealQueue(
        { force: false },
        { ...offlineDeps, isOnline: () => true }
      );
      expect(onlineCount).toBe(1);
      expect(calls).toBe(1);
      expect(pending.length).toBe(0);
      expect(logs.length).toBe(1);
      expect(logs[0].display_name).toBe('Idli & Sambar');
      expect(logs[0].logged_at).toBe(queued.created_at);
      expect(cache.get('idli sambar')?.calories).toBe(320);
    });

    it('short-circuits queued text tasks via local meal_cache with zero API calls', async () => {
      __resetMealQueueStateForTests();
      const { store, pending, logs, cache } = createInMemoryQueueStore();
      cache.set('2 eggs on toast', {
        normalized_phrase: '2 eggs on toast',
        display_name: '2 Eggs on Toast',
        quantity: '2 slices',
        calories: 340,
        protein_g: 20,
        carbs_g: 28,
        fat_g: 14,
        hit_count: 2,
        created_at: '2026-12-01T00:00:00Z',
        last_used_at: '2026-12-01T00:00:00Z',
      });

      let apiCalls = 0;
      await store.addPending({
        date: '2026-12-13',
        meal_type: 'breakfast',
        mode: 'text',
        raw_phrase: '2 Eggs on Toast!',
        status: 'queued',
        created_at: '2026-12-13T08:00:00Z',
      });

      const completed = await processMealQueue(
        { force: false },
        {
          store,
          isOnline: () => true,
          sleep: async () => {},
          cooldownRemainingMs: () => 0,
          analyzer: async () => {
            apiCalls++;
            throw new Error('Should not be called on cache hit');
          },
        }
      );

      expect(completed).toBe(1);
      expect(apiCalls).toBe(0);
      expect(pending.length).toBe(0);
      expect(logs.length).toBe(1);
      expect(logs[0].was_cached).toBe(true);
      expect(cache.get('2 eggs on toast')?.hit_count).toBe(3);
    });

    it('applies exponential backoff on transient network failure and recovers on retry', async () => {
      __resetMealQueueStateForTests();
      const { store, pending, logs } = createInMemoryQueueStore();
      let nowMs = 1_700_000_000_000;
      let shouldFail = true;

      const id = await store.addPending({
        date: '2026-12-13',
        meal_type: 'lunch',
        mode: 'photo',
        raw_phrase: 'Lunch bowl',
        image_url: 'data:image/jpeg;base64,xyz',
        status: 'queued',
        retry_count: 0,
        created_at: '2026-12-13T12:00:00Z',
      });

      const deps = {
        store,
        isOnline: () => true,
        sleep: async () => {},
        now: () => nowMs,
        cooldownRemainingMs: () => 0,
        analyzer: async () => {
          if (shouldFail) {
            throw new MealAiError('NETWORK_ERROR', 'Timed out');
          }
          return {
            display_name: 'Chicken Rice Bowl',
            quantity: '1 bowl',
            calories: 560,
            protein_g: 42,
            carbs_g: 60,
            fat_g: 15,
            items: [],
          };
        },
      };

      const first = await processMealQueue({ force: false }, deps);
      expect(first).toBe(0);
      expect(pending[0].status).toBe('failed_ai');
      expect(pending[0].retry_count).toBe(1);
      expect(pending[0].next_retry_at).toBeDefined();

      // Clear timer before manual/scheduled check
      __resetMealQueueStateForTests();
      shouldFail = false;
      nowMs += 6000;

      const recovered = await retryQueuedMealTask(id, deps);
      expect(recovered).toBe(1);
      expect(pending.length).toBe(0);
      expect(logs[0].display_name).toBe('Chicken Rice Bowl');
    });

    it('automatically resumes old failed meals after an external blocker is cleared', async () => {
      __resetMealQueueStateForTests();
      const { store, pending, logs } = createInMemoryQueueStore();
      await store.addPending({ date: '2026-12-13', meal_type: 'lunch', mode: 'photo',
        raw_phrase: 'Lunch', status: 'failed_ai', retry_count: 4,
        last_attempt_at: '2026-12-13T12:00:00Z', created_at: '2026-12-13T12:00:00Z' });
      const done = await processMealQueue({}, { store, now: () => Date.parse('2026-12-14T12:00:00Z'),
        isOnline: () => true, cooldownRemainingMs: () => 0,
        analyzer: async () => ({ display_name: 'Lunch', quantity: '1 plate', calories: 500,
          protein_g: 20, carbs_g: 60, fat_g: 20, items: [] }) });
      expect(done).toBe(1);
      expect(pending).toHaveLength(0);
      expect(logs).toHaveLength(1);
      __resetMealQueueStateForTests();
    });

    it('keeps checking a blocked photo automatically instead of requiring Sync Now', async () => {
      __resetMealQueueStateForTests();
      const { store, pending } = createInMemoryQueueStore();
      await store.addPending({ date: '2026-12-13', meal_type: 'lunch', mode: 'photo',
        raw_phrase: 'Lunch', status: 'queued', created_at: '2026-12-13T12:00:00Z' });
      await processMealQueue({}, { store, isOnline: () => true, cooldownRemainingMs: () => 0,
        analyzer: async () => { throw new MealAiError('API_ERROR', 'Model agreement required', { status: 403 }); } });
      expect(pending[0].next_retry_at).toBeDefined();
      __resetMealQueueStateForTests();
    });

    it('drains a previously blocked meal when its retry timer fires, without a user action', async () => {
      vi.useFakeTimers();
      __resetMealQueueStateForTests();
      try {
        const { store, pending, logs } = createInMemoryQueueStore();
        await store.addPending({ date: '2026-12-13', meal_type: 'lunch', mode: 'photo',
          raw_phrase: 'Lunch', status: 'queued', created_at: new Date().toISOString() });
        let blocked = true;
        await processMealQueue({}, { store, isOnline: () => true, cooldownRemainingMs: () => 0,
          analyzer: async () => {
            if (blocked) throw new MealAiError('API_ERROR', 'Model agreement required', { status: 403 });
            return { display_name: 'Lunch', quantity: '1 plate', calories: 500,
              protein_g: 20, carbs_g: 60, fat_g: 20, items: [] };
          } });
        blocked = false;
        await vi.advanceTimersByTimeAsync(60_001);
        expect(pending).toHaveLength(0);
        expect(logs).toHaveLength(1);
      } finally {
        __resetMealQueueStateForTests();
        vi.useRealTimers();
      }
    });

    it('recovers stale processing tasks and enforces single-flight execution', async () => {
      __resetMealQueueStateForTests();
      const { store, pending, logs } = createInMemoryQueueStore();
      await store.addPending({
        date: '2026-12-13',
        meal_type: 'dinner',
        mode: 'photo',
        raw_phrase: 'Dinner',
        image_url: 'data:image/jpeg;base64,123',
        status: 'processing',
        created_at: '2026-12-13T20:00:00Z',
      });

      const recoveredCount = await recoverStaleProcessingTasks(store);
      expect(recoveredCount).toBe(1);
      expect(pending[0].status).toBe('queued');

      let analyzerCalls = 0;
      const deps = {
        store,
        isOnline: () => true,
        sleep: async () => {},
        cooldownRemainingMs: () => 0,
        analyzer: async () => {
          analyzerCalls++;
          await new Promise((r) => setTimeout(r, 15));
          return {
            display_name: 'Grilled Paneer',
            quantity: '200g',
            calories: 410,
            protein_g: 28,
            carbs_g: 12,
            fat_g: 26,
            items: [],
          };
        },
      };

      const [r1, r2] = await Promise.all([
        processMealQueue({ force: false }, deps),
        processMealQueue({ force: false }, deps),
      ]);
      await new Promise((r) => setTimeout(r, 25));

      expect(r1).toBe(1);
      expect(r2).toBe(1);
      expect(analyzerCalls).toBe(1);
      expect(logs.length).toBe(1);
      expect(pending.length).toBe(0);
    });
  });
});
