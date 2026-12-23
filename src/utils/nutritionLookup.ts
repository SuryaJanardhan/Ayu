import { MealPlateItem } from '../types';
import { NUTRITION_REFERENCE } from './nutritionReference';

export type FetchLike = (
  url: string,
  options: { method: string; headers: Record<string, string>; body?: string }
) => Promise<{ ok: boolean; status: number; text: string }>;

/** Extracts explicit weight/volume in grams or ml (e.g. "180g cooked rice" -> 180, "2 eggs (100g)" -> 100). */
export function extractGramsOrMl(quantity?: string): number | null {
  const match = (quantity || '').match(/(\d+(?:\.\d+)?)\s*(?:g|grams?|ml)\b/i);
  if (!match) return null;
  const val = Number(match[1]);
  return Number.isFinite(val) && val > 0 ? val : null;
}

/** Extracts leading item count (e.g. "2 boiled eggs" -> 2). Defaults to 1. */
export function extractCount(quantity?: string): number {
  const match = (quantity || '').trim().match(/^(\d+(?:\.\d+)?)/);
  if (!match) return 1;
  const val = Number(match[1]);
  return Number.isFinite(val) && val > 0 ? val : 1;
}

/** Matches an item against the local nutrition dictionary and scales macros accurately. */
export function matchLocalNutrition(item: MealPlateItem): MealPlateItem | null {
  const haystack = `${item.name} ${item.quantity}`.toLowerCase();
  const entry = NUTRITION_REFERENCE.find((ref) =>
    ref.keywords.some((kw) => haystack.includes(kw))
  );
  if (!entry) return null;

  const grams = extractGramsOrMl(item.quantity);
  let factor: number | null = null;
  if (grams !== null) {
    factor = grams / entry.baseGrams;
  } else if (entry.unitType === 'count') {
    factor = extractCount(item.quantity);
  }

  if (factor === null || !Number.isFinite(factor) || factor <= 0) return null;

  return {
    ...item,
    calories: Math.round(entry.calories * factor),
    protein_g: Math.round(entry.protein_g * factor),
    carbs_g: Math.round(entry.carbs_g * factor),
    fat_g: Math.round(entry.fat_g * factor),
  };
}

interface Per100gMacros {
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  servingGrams?: number | null;
}

async function fetchOpenFoodFacts(
  query: string,
  fetchFn: FetchLike
): Promise<Per100gMacros | null> {
  const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(
    query
  )}&search_simple=1&action=process&json=1&page_size=5&fields=product_name,serving_size,nutriments`;

  const res = await fetchFn(url, { method: 'GET', headers: {} });
  if (!res.ok) return null;
  const data = JSON.parse(res.text) as {
    products?: Array<{
      serving_size?: string;
      nutriments?: Record<string, unknown>;
    }>;
  };
  const products = Array.isArray(data?.products) ? data.products : [];
  for (const prod of products) {
    const n = prod?.nutriments;
    if (!n) continue;
    const cal = Number(n['energy-kcal_100g'] ?? n['energy-kcal']);
    const pro = Number(n['proteins_100g'] ?? 0);
    const carb = Number(n['carbohydrates_100g'] ?? 0);
    const fat = Number(n['fat_100g'] ?? 0);
    if (Number.isFinite(cal) && cal > 0) {
      return {
        calories: cal,
        protein_g: Number.isFinite(pro) && pro >= 0 ? pro : 0,
        carbs_g: Number.isFinite(carb) && carb >= 0 ? carb : 0,
        fat_g: Number.isFinite(fat) && fat >= 0 ? fat : 0,
        servingGrams: extractGramsOrMl(prod.serving_size),
      };
    }
  }
  return null;
}

async function fetchUsdaFoodData(
  query: string,
  fetchFn: FetchLike
): Promise<Per100gMacros | null> {
  const url = `https://api.nal.usda.gov/fdc/v1/foods/search?query=${encodeURIComponent(
    query
  )}&pageSize=3&api_key=DEMO_KEY`;

  const res = await fetchFn(url, { method: 'GET', headers: {} });
  if (!res.ok) return null;
  const data = JSON.parse(res.text) as {
    foods?: Array<{
      foodNutrients?: Array<{ nutrientName?: string; nutrientNumber?: string; value?: number }>;
    }>;
  };
  const food = data?.foods?.[0];
  if (!food?.foodNutrients) return null;

  const getNutrient = (num: string, fallbackName: string): number => {
    const found = food.foodNutrients!.find(
      (fn) => fn.nutrientNumber === num || (fn.nutrientName || '').toLowerCase().includes(fallbackName)
    );
    const val = Number(found?.value ?? 0);
    return Number.isFinite(val) && val >= 0 ? val : 0;
  };

  const calories = getNutrient('208', 'energy');
  if (calories <= 0) return null;

  return {
    calories,
    protein_g: getNutrient('203', 'protein'),
    carbs_g: getNutrient('205', 'carbohydrate'),
    fat_g: getNutrient('204', 'total lipid'),
  };
}

const PLACEHOLDER_NOTES = new Set(['plate photo', 'nutrition label', 'meal']);

/** Returns true only when the user actually typed a custom note/description. */
export function isCustomUserNote(phrase?: string): boolean {
  const trimmed = (phrase || '').trim();
  return Boolean(trimmed) && !PLACEHOLDER_NOTES.has(trimmed.toLowerCase());
}

/**
 * Overwrites AI-estimated item quantities (and adds missing explicitly-named items)
 * with the user's explicit note when provided, before nutrition grounding runs.
 */
export function applyUserNoteOverrides<
  T extends { quantity: string; items: MealPlateItem[] }
>(parsed: T, phrase?: string): T {
  if (!isCustomUserNote(phrase)) return parsed;
  const note = phrase!.trim();
  const segments = note
    .split(/\s*(?:,|\+|&|\band\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0) return parsed;

  const updatedItems = parsed.items.map((item) => ({ ...item }));
  let appliedOverride = false;

  for (const seg of segments) {
    const grams = extractGramsOrMl(seg);
    const hasLeadingCount = /^\d+(?:\.\d+)?\b/.test(seg);
    if (grams === null && !hasLeadingCount) continue;

    const explicitQtyMatch = seg.match(
      /^(\d+(?:\.\d+)?\s*(?:g|grams?|ml|pcs?|pieces?|slices?|cups?|bowls?|scoops?|tbsp|tsp|eggs?|rotis?|idlis?|dosas?|bananas?)?)/i
    );
    const explicitQty = grams !== null && !hasLeadingCount
      ? `${grams}${seg.match(/\d+(?:\.\d+)?\s*(g|grams?|ml)/i)?.[1] || 'g'}`
      : (explicitQtyMatch?.[1] || seg).trim();

    const foodTokens = seg
      .replace(/^\d+(?:\.\d+)?\s*(?:g|grams?|ml|pcs?|pieces?|slices?|cups?|bowls?|scoops?|tbsp|tsp)?\s*/i, '')
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 3);

    let targetIdx = updatedItems.findIndex((it) => {
      const nameLower = it.name.toLowerCase();
      return foodTokens.some((tok) => nameLower.includes(tok) || tok.includes(nameLower));
    });

    if (targetIdx === -1 && updatedItems.length === 1 && segments.length === 1) {
      targetIdx = 0;
    }

    if (targetIdx !== -1) {
      updatedItems[targetIdx] = {
        ...updatedItems[targetIdx],
        quantity: explicitQty,
      };
      appliedOverride = true;
    } else if (foodTokens.length > 0) {
      const cleanName = seg
        .replace(/^\d+(?:\.\d+)?\s*(?:g|grams?|ml|pcs?|pieces?|slices?|cups?|bowls?|scoops?|tbsp|tsp)?\s*/i, '')
        .trim();
      updatedItems.push({
        name: cleanName || seg,
        quantity: explicitQty,
        calories: 0,
        protein_g: 0,
        carbs_g: 0,
        fat_g: 0,
      });
      appliedOverride = true;
    }
  }

  return appliedOverride
    ? { ...parsed, quantity: note, items: updatedItems }
    : parsed;
}

/**
 * Grounds AI-identified meal items using the local nutrition dictionary first,
 * then Open Food Facts (no key, ideal for packaged snacks) and USDA FoodData Central.
 * Gracefully falls back to the AI item estimate if offline or if APIs return no match.
 */
export async function groundMealItemsWithNutrition(
  items: MealPlateItem[],
  fetchFn: FetchLike
): Promise<{ items: MealPlateItem[]; groundedCount: number }> {
  if (!items.length) return { items, groundedCount: 0 };

  let groundedCount = 0;
  const grounded = await Promise.all(
    items.map(async (item) => {
      const localMatch = matchLocalNutrition(item);
      if (localMatch) {
        groundedCount += 1;
        return localMatch;
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return item;
      }

      try {
        const lookupPromise = (async (): Promise<Per100gMacros | null> => {
          const off = await fetchOpenFoodFacts(item.name, fetchFn);
          if (off) return off;
          return await fetchUsdaFoodData(item.name, fetchFn);
        })();

        const timeoutPromise = new Promise<null>((resolve) =>
          setTimeout(() => resolve(null), 4500)
        );
        const per100g = await Promise.race([lookupPromise, timeoutPromise]);
        if (!per100g) return item;

        const grams = extractGramsOrMl(item.quantity);
        const targetGrams =
          grams ?? (per100g.servingGrams ? per100g.servingGrams * extractCount(item.quantity) : null);
        if (!targetGrams || targetGrams <= 0) return item;

        const factor = targetGrams / 100;
        groundedCount += 1;
        return {
          ...item,
          calories: Math.round(per100g.calories * factor),
          protein_g: Math.round(per100g.protein_g * factor),
          carbs_g: Math.round(per100g.carbs_g * factor),
          fat_g: Math.round(per100g.fat_g * factor),
        };
      } catch {
        return item;
      }
    })
  );

  return { items: grounded, groundedCount };
}
