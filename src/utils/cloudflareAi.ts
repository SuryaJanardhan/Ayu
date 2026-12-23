import { MealPlateItem } from '../types';
import { canMakeAiCall, recordAiCall, getCooldownRemainingMs } from './aiRateLimiter';
import { CORE_NUTRITION_ANCHORS, getNutritionHintsForPhrase } from './nutritionReference';
import {
  applyUserNoteOverrides,
  groundMealItemsWithNutrition,
  isCustomUserNote,
} from './nutritionLookup';

export const DEFAULT_CF_VISION_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';
export const DEFAULT_CF_TEXT_MODEL = '@cf/meta/llama-3.1-8b-instruct-fast';

export interface CloudflareAiConfig {
  accountId: string;
  apiToken: string;
  visionModel: string;
  textModel: string;
}

export interface AnalyzedMealResult {
  ai_model?: string;
  display_name: string;
  quantity: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  items: MealPlateItem[];
}

export type MealAiErrorCode =
  | 'OFFLINE'
  | 'NETWORK_ERROR'
  | 'CONFIG_MISSING'
  | 'RATE_LIMIT'
  | 'API_ERROR'
  | 'PARSE_ERROR';

export class MealAiError extends Error {
  code: MealAiErrorCode;
  status?: number;
  retryable: boolean;

  constructor(
    code: MealAiErrorCode,
    message: string,
    options?: { status?: number; retryable?: boolean }
  ) {
    super(message);
    this.code = code;
    this.status = options?.status;
    this.retryable =
      options?.retryable ??
      (code === 'OFFLINE' ||
        code === 'NETWORK_ERROR' ||
        code === 'RATE_LIMIT' ||
        (code === 'API_ERROR' &&
          (options?.status === undefined ||
            options.status === 408 ||
            options.status === 429 ||
            options.status >= 500)));
    this.name = 'MealAiError';
  }
}

function getEnvVar(key: string): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string> })?.env;
    return env?.[key] || '';
  } catch {
    return '';
  }
}

export function getCloudflareConfig(): CloudflareAiConfig {
  const ls = typeof localStorage !== 'undefined' ? localStorage : null;
  const savedVision = (ls?.getItem('ayu_cf_vision_model') || '').trim();
  const visionModel =
    (!savedVision || savedVision === '@cf/meta/llama-3.2-11b-vision-instruct'
      ? getEnvVar('VITE_CF_VISION_MODEL').trim() || DEFAULT_CF_VISION_MODEL
      : savedVision);
  if (ls && savedVision === '@cf/meta/llama-3.2-11b-vision-instruct') {
    ls.setItem('ayu_cf_vision_model', visionModel);
  }
  return {
    accountId: (ls?.getItem('ayu_cf_account_id') || getEnvVar('VITE_CF_ACCOUNT_ID')).trim(),
    apiToken: (ls?.getItem('ayu_cf_api_token') || getEnvVar('VITE_CF_API_TOKEN')).trim(),
    visionModel,
    textModel:
      (ls?.getItem('ayu_cf_text_model') || getEnvVar('VITE_CF_TEXT_MODEL')).trim() ||
      DEFAULT_CF_TEXT_MODEL,
  };
}

export function saveCloudflareConfig(config: Partial<CloudflareAiConfig>): void {
  if (typeof localStorage === 'undefined') return;
  if (config.accountId !== undefined) {
    localStorage.setItem('ayu_cf_account_id', config.accountId.trim());
  }
  if (config.apiToken !== undefined) {
    localStorage.setItem('ayu_cf_api_token', config.apiToken.trim());
  }
  if (config.visionModel !== undefined) {
    localStorage.setItem(
      'ayu_cf_vision_model',
      config.visionModel.trim() || DEFAULT_CF_VISION_MODEL
    );
  }
  if (config.textModel !== undefined) {
    localStorage.setItem('ayu_cf_text_model', config.textModel.trim() || DEFAULT_CF_TEXT_MODEL);
  }
}

/**
 * Parses and validates strict JSON from Cloudflare Workers AI output.
 * Handles markdown code fences or stray wrapper text around the JSON object.
 */
export function parseMealAiResponse(rawText: string): AnalyzedMealResult {
  if (!rawText || typeof rawText !== 'string') {
    throw new MealAiError('PARSE_ERROR', 'Empty response from AI model.');
  }

  const cleaned = rawText
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new MealAiError('PARSE_ERROR', 'AI response did not contain a valid JSON object.');
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
  } catch {
    throw new MealAiError('PARSE_ERROR', 'Failed to parse JSON from AI response.');
  }

  const displayName = String(parsed.display_name || parsed.meal_name || '').trim();
  if (!displayName) {
    throw new MealAiError('PARSE_ERROR', 'AI JSON missing display_name.');
  }

  const toNum = (val: unknown): number => {
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
  };

  const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
  const items: MealPlateItem[] = rawItems
    .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
    .map((it) => ({
      name: String(it.name || 'Item').trim(),
      quantity: String(it.quantity || '1 serving').trim(),
      calories: toNum(it.calories),
      protein_g: toNum(it.protein_g),
      carbs_g: toNum(it.carbs_g),
      fat_g: toNum(it.fat_g),
    }));

  const sumFromItems = (key: keyof Pick<MealPlateItem, 'calories' | 'protein_g' | 'carbs_g' | 'fat_g'>) =>
    items.reduce((acc, item) => acc + item[key], 0);

  const calories = toNum(parsed.calories) || sumFromItems('calories');
  const protein_g = toNum(parsed.protein_g) || sumFromItems('protein_g');
  const carbs_g = toNum(parsed.carbs_g) || sumFromItems('carbs_g');
  const fat_g = toNum(parsed.fat_g) || sumFromItems('fat_g');

  if (calories <= 0 && items.length === 0) {
    throw new MealAiError('PARSE_ERROR', 'AI returned zero calories and no items.');
  }

  const quantity =
    String(parsed.quantity || '').trim() ||
    items.map((i) => `${i.quantity} ${i.name}`).join(', ') ||
    '1 serving';

  return {
    display_name: displayName,
    quantity,
    calories,
    protein_g,
    carbs_g,
    fat_g,
    items,
  };
}

/**
 * Executes HTTP fetch via React Native WebView bridge when available to avoid CORS,
 * falling back to standard window.fetch in browser/preview environments.
 */
async function bridgeFetch(
  url: string,
  options: { method: string; headers: Record<string, string>; body?: string }
): Promise<{ ok: boolean; status: number; text: string }> {
  const rnWebView = (
    window as unknown as { ReactNativeWebView?: { postMessage: (msg: string) => void } }
  )?.ReactNativeWebView;

  if (rnWebView && typeof rnWebView.postMessage === 'function') {
    const requestId = `cf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        window.removeEventListener('message', onMessage);
        reject(new Error('Native network bridge timed out after 35s.'));
      }, 35000);

      const onMessage = (event: MessageEvent) => {
        try {
          const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
          if (data?.type === 'AYU_NATIVE_FETCH_RESULT' && data.requestId === requestId) {
            clearTimeout(timeout);
            window.removeEventListener('message', onMessage);
            if (data.error) {
              reject(new Error(data.error));
            } else {
              resolve({ ok: Boolean(data.ok), status: Number(data.status || 0), text: String(data.text || '') });
            }
          }
        } catch {
          // Ignore unrelated messages
        }
      };

      window.addEventListener('message', onMessage);
      rnWebView.postMessage(
        JSON.stringify({
          type: 'AYU_NATIVE_FETCH',
          requestId,
          url,
          options,
        })
      );
    });
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeout = controller ? setTimeout(() => controller.abort(), 30000) : null;
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller?.signal,
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text };
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new MealAiError('NETWORK_ERROR', 'Network request timed out after 30s.');
    }
    throw err;
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

function extractCloudflareText(rawBody: string): string {
  const json = JSON.parse(rawBody);
  if (json?.success === false) {
    const msg = json?.errors?.[0]?.message || 'Cloudflare Workers AI returned an error.';
    throw new MealAiError('API_ERROR', msg);
  }
  const result = json?.result;
  if (typeof result?.response === 'string') return result.response;
  if (typeof result?.choices?.[0]?.message?.content === 'string') {
    return result.choices[0].message.content;
  }
  if (typeof result === 'string') return result;
  throw new MealAiError('PARSE_ERROR', 'Unexpected Cloudflare Workers AI response envelope.');
}

const MEAL_JSON_SYSTEM_PROMPT = `You are a precision nutritionist API. The image may contain 1 to 6 panels for ONE meal or snack.
First, categorize the input panels before estimating:
1. Full meal / plate (home-cooked or restaurant): Identify every main food item (including Indian/South Asian dishes like idli, dosa, rice, sambar, curry, roti, dal, paneer, soya chunks/meal maker, chicken, etc.). Do not confuse soya chunks (meal maker) with chicken when the user note or visual texture indicates soya chunks.
2. Packaged food front only (e.g., Bingo chips, biscuit packet, bar): Identify the exact brand, variant, and visible pack weight/size, and estimate its standard nutrition composition.
3. Packaged front + back (or multiple angles of the same item/dish): Combine details across panels (use front for product/pack size, back for Nutrition Facts, or extra angles for portion clarity) without double-counting the same item.
Honor explicit user quantities over visual estimates.
Follow this 3-step calculation for every meal:
Step 1 (Identify): Name each distinct food item on the plate or in the pack.
Step 2 (Quantity in count or grams):
- For countable items (eggs, rotis, idlis, dosas, biscuits, slices, fruits), give count + weight (e.g., "2 boiled eggs (100g)", "2 rotis (70g)", "4 biscuits (32g)").
- For plated/bulk/packaged items (rice, curry, dal, chips, meat, oats, liquids), give weight in grams or ml (e.g., "180g cooked rice", "150g chicken curry", "50g pack").
Step 3 (Multiply per-unit or per-100g nutrition): Start from the single-unit or 100g nutrition of each item and multiply by its count or weight (e.g., 1 egg = 6g P -> 2 eggs = 12g P; 100g rice = 130 kcal -> 150g = 195 kcal).
- Account for visible cooking oil/ghee, sauces, and protein/carb/fat density for each item (do not undercount fat from oil/butter/fried batter or overcount protein in carb-rich dishes).
- Ground your numbers in these real-world reference values (scale linearly by count/weight):
- ${CORE_NUTRITION_ANCHORS}
- Ensure macro-calorie math is consistent for every item: calories must closely match (4 * protein_g + 4 * carbs_g + 9 * fat_g).
Provide an accurate per-item breakdown (calories, protein_g, carbs_g, fat_g) in items[], and ensure top-level calories, protein_g, carbs_g, fat_g equal the sum of items[].
Return ONLY a valid JSON object (no markdown, no explanation) with exact keys:
{"display_name":"short meal title","quantity":"concise portion summary","calories":number,"protein_g":number,"carbs_g":number,"fat_g":number,"items":[{"name":"item","quantity":"count or weight","calories":number,"protein_g":number,"carbs_g":number,"fat_g":number}]}`;

const LABEL_JSON_SYSTEM_PROMPT = `You are a precision nutrition label OCR API. The image may contain 1 to 6 panels for ONE product or meal (such as a packet front + backside Nutrition Facts, or close-up angles of the same label).
First, categorize the panels: use front panels for product name and total pack weight, and use Nutrition Facts / composition panels for exact macros. Combine complementary panels without double-counting repeated labels. If only a front packet is shown without a nutrition table, identify the brand/variant/pack size and estimate its standard nutrition composition.
Extract product/food name, exact serving size with weight/volume (e.g., "1 scoop (30g)", "100g", "250ml") as quantity, and exact per-serving calories, protein_g, carbs_g, fat_g in both top-level fields and items[0].
Return ONLY a valid JSON object (no markdown, no explanation) with exact keys:
{"display_name":"product name","quantity":"serving size with weight/volume","calories":number,"protein_g":number,"carbs_g":number,"fat_g":number,"items":[{"name":"product","quantity":"serving size with weight/volume","calories":number,"protein_g":number,"carbs_g":number,"fat_g":number}]}`;

/**
 * Analyzes a food photo, nutrition label, or text meal phrase using Cloudflare Workers AI.
 * Throws MealAiError with a structured code so callers can queue failed/offline tasks.
 */
export async function analyzeMealWithCloudflare(params: {
  mode: 'photo' | 'label' | 'text';
  imageDataUrl?: string;
  phrase?: string;
}): Promise<AnalyzedMealResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new MealAiError('OFFLINE', 'Device is offline. Meal saved to sync queue.');
  }

  const config = getCloudflareConfig();
  if (!config.accountId || !config.apiToken) {
    throw new MealAiError(
      'CONFIG_MISSING',
      'Cloudflare Account ID or API Token is not configured in Settings.'
    );
  }

  const rateCheck = canMakeAiCall();
  if (!rateCheck.allowed) {
    throw new MealAiError('RATE_LIMIT', rateCheck.reason || 'Rate limit reached.');
  }

  const isVision = (params.mode === 'photo' || params.mode === 'label') && Boolean(params.imageDataUrl);
  const model = isVision ? config.visionModel : config.textModel;
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${config.accountId}/ai/run/${model}`;
  const isLabel = params.mode === 'label';
  const hasCustomNote = isCustomUserNote(params.phrase);
  const customNote = hasCustomNote ? params.phrase!.trim() : '';
  const refHints = hasCustomNote ? getNutritionHintsForPhrase(customNote) : '';
  const hintSuffix = refHints ? ` Reference anchors: [${refHints}].` : '';

  const payload = isVision
    ? {
        messages: [
          {
            role: 'system',
            content: isLabel ? LABEL_JSON_SYSTEM_PROMPT : MEAL_JSON_SYSTEM_PROMPT,
          },
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: isLabel
                  ? hasCustomNote
                    ? `Read this nutrition label. Product hint: "${customNote}". Output strict JSON only.`
                    : 'Read this Nutrition Facts label and extract exact per-serving macros. Output strict JSON only.'
                  : hasCustomNote
                    ? `Analyze this plate. CRITICAL: The user's note "${customNote}" is the ground truth for food items, counts, and weights—use these exact quantities over any visual guess.${hintSuffix} Give item-by-item quantity/weight and calories, protein, carbs, fat breakdown. Output strict JSON only.`
                    : 'Analyze this food plate. Identify each item with count/weight quantity and calories, protein, carbs, fat breakdown. Output strict JSON only.',
              },
              {
                type: 'image_url',
                image_url: { url: params.imageDataUrl! },
              },
            ],
          },
        ],
        max_tokens: 650,
        temperature: 0.1,
      }
    : {
        messages: [
          { role: 'system', content: MEAL_JSON_SYSTEM_PROMPT },
          {
            role: 'user',
            content: `Estimate nutrition with item-by-item quantity/weight and protein, carbs, fat breakdown for: "${customNote || '1 balanced meal'}".${hintSuffix} Output strict JSON only.`,
          },
        ],
        max_tokens: 550,
        temperature: 0.1,
      };

  recordAiCall();

  let response: { ok: boolean; status: number; text: string };
  try {
    response = await bridgeFetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch (err: unknown) {
    if (err instanceof MealAiError) throw err;
    const msg = err instanceof Error ? err.message : 'Network request failed.';
    throw new MealAiError('NETWORK_ERROR', msg);
  }

  if (!response.ok) {
    const status = response.status;
    if (status === 429) {
      throw new MealAiError('RATE_LIMIT', 'Cloudflare AI rate limit reached (429). Will retry.', {
        status,
        retryable: true,
      });
    }
    throw new MealAiError(
      'API_ERROR',
      `Cloudflare AI HTTP ${status}: ${response.text.slice(0, 140)}`,
      {
        status,
        retryable: status === 408 || status >= 500 || status === 0,
      }
    );
  }

  const rawText = extractCloudflareText(response.text);
  const parsed = parseMealAiResponse(rawText);
  const overridden = !isLabel ? applyUserNoteOverrides(parsed, params.phrase) : parsed;

  if (!isLabel && overridden.items.length > 0) {
    const { items: groundedItems, groundedCount } = await groundMealItemsWithNutrition(
      overridden.items,
      bridgeFetch
    );
    if (groundedCount > 0) {
      const sum = (key: 'calories' | 'protein_g' | 'carbs_g' | 'fat_g') =>
        groundedItems.reduce((acc, item) => acc + item[key], 0);
      return {
        ...overridden,
        items: groundedItems,
        calories: sum('calories'),
        protein_g: sum('protein_g'),
        carbs_g: sum('carbs_g'),
        fat_g: sum('fat_g'),
        ai_model: model,
      };
    }
  }

  return { ...overridden, ai_model: model };
}


/** Tests actual inference with the supplied model, including the vision payload format. */
export async function checkCloudflareModel(config: CloudflareAiConfig, vision: boolean): Promise<string> {
  if (!config.accountId.trim() || !config.apiToken.trim()) throw new Error('Enter Account ID and API token first.');
  await new Promise((resolve) => setTimeout(resolve, getCooldownRemainingMs() + 100));
  const allowed = canMakeAiCall();
  if (!allowed.allowed) throw new Error(allowed.reason);
  const model = (vision ? config.visionModel : config.textModel).trim();
  const content: unknown = vision ? (() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Cannot create test image.');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 64, 64);
    return [{ type: 'text', text: 'Describe this image briefly.' },
      { type: 'image_url', image_url: { url: canvas.toDataURL('image/png') } }];
  })() : 'Reply with OK.';
  recordAiCall();
  const response = await bridgeFetch(`https://api.cloudflare.com/client/v4/accounts/${config.accountId.trim()}/ai/run/${model}`, {
    method: 'POST', headers: { Authorization: `Bearer ${config.apiToken.trim()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content }], max_tokens: 40, temperature: 0.1 }),
  });
  if (!response.ok) {
    let message = `HTTP ${response.status}`;
    try { message += `: ${JSON.parse(response.text)?.errors?.[0]?.message || 'Request rejected'}`; } catch { /* Keep HTTP status. */ }
    throw new Error(message);
  }
  extractCloudflareText(response.text);
  return `${model}: connected${vision ? ' · image input accepted' : ''}`;
}
