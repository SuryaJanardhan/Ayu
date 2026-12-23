export interface NutritionReferenceEntry {
  key: string;
  keywords: string[];
  serving: string;
  baseGrams: number;
  unitType: 'count' | 'weight';
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

export const NUTRITION_REFERENCE: NutritionReferenceEntry[] = [
  { key: 'egg omelette', keywords: ['omelet', 'omelette', 'scrambled', 'bhurji'], serving: 'per 1 egg used (60g w/ light oil)', baseGrams: 60, unitType: 'count', calories: 95, protein_g: 6, carbs_g: 0.6, fat_g: 7.5 },
  { key: 'egg white', keywords: ['egg white', 'egg whites'], serving: '1 egg white (33g)', baseGrams: 33, unitType: 'count', calories: 17, protein_g: 3.6, carbs_g: 0.2, fat_g: 0 },
  { key: 'whole egg', keywords: ['egg', 'eggs', 'boiled egg'], serving: '1 large egg (50g)', baseGrams: 50, unitType: 'count', calories: 72, protein_g: 6, carbs_g: 0.4, fat_g: 5 },
  { key: 'banana', keywords: ['banana', 'bananas'], serving: '1 medium (118g)', baseGrams: 118, unitType: 'count', calories: 105, protein_g: 1.3, carbs_g: 27, fat_g: 0.4 },
  { key: 'apple', keywords: ['apple', 'apples'], serving: '1 medium (180g)', baseGrams: 180, unitType: 'count', calories: 95, protein_g: 0.5, carbs_g: 25, fat_g: 0.3 },
  { key: 'cooked white rice', keywords: ['rice', 'biryani', 'pulao'], serving: '100g cooked', baseGrams: 100, unitType: 'weight', calories: 130, protein_g: 2.7, carbs_g: 28, fat_g: 0.3 },
  { key: 'roti / chapati', keywords: ['roti', 'chapati', 'phulka'], serving: '1 medium (35g)', baseGrams: 35, unitType: 'count', calories: 95, protein_g: 3, carbs_g: 18, fat_g: 1 },
  { key: 'idli', keywords: ['idli', 'idlis'], serving: '1 piece (40g)', baseGrams: 40, unitType: 'count', calories: 60, protein_g: 2, carbs_g: 12, fat_g: 0.3 },
  { key: 'masala dosa', keywords: ['masala dosa'], serving: '1 medium (180g)', baseGrams: 180, unitType: 'count', calories: 350, protein_g: 7, carbs_g: 52, fat_g: 12 },
  { key: 'plain dosa', keywords: ['dosa'], serving: '1 medium (80g)', baseGrams: 80, unitType: 'count', calories: 165, protein_g: 4, carbs_g: 27, fat_g: 4.5 },
  { key: 'punugulu / bonda / pakoda', keywords: ['punugulu', 'bonda', 'vada', 'pakoda', 'bajji'], serving: '100g (~4-5 pcs)', baseGrams: 100, unitType: 'weight', calories: 280, protein_g: 6, carbs_g: 34, fat_g: 13 },
  { key: 'cooked dal', keywords: ['dal', 'lentil', 'pappu'], serving: '100g (~1/2 bowl)', baseGrams: 100, unitType: 'weight', calories: 105, protein_g: 6, carbs_g: 16, fat_g: 2 },
  { key: 'sambar', keywords: ['sambar'], serving: '100ml', baseGrams: 100, unitType: 'weight', calories: 55, protein_g: 2.5, carbs_g: 8, fat_g: 1.5 },
  { key: 'paneer', keywords: ['paneer'], serving: '100g', baseGrams: 100, unitType: 'weight', calories: 265, protein_g: 18, carbs_g: 3, fat_g: 20 },
  { key: 'soya chunks / meal maker curry', keywords: ['meal maker curry', 'mealmaker curry', 'soya curry', 'soya chunks curry'], serving: '100g cooked curry', baseGrams: 100, unitType: 'weight', calories: 140, protein_g: 13, carbs_g: 10, fat_g: 5 },
  { key: 'soya chunks / meal maker (cooked)', keywords: ['meal maker', 'mealmaker', 'soya chunk', 'soya chunks', 'soy chunks'], serving: '100g cooked/boiled', baseGrams: 100, unitType: 'weight', calories: 115, protein_g: 17, carbs_g: 11, fat_g: 0.2 },
  { key: 'chicken curry', keywords: ['chicken curry'], serving: '100g', baseGrams: 100, unitType: 'weight', calories: 175, protein_g: 16, carbs_g: 4, fat_g: 10 },
  { key: 'chicken breast (cooked)', keywords: ['chicken breast', 'grilled chicken', 'chicken'], serving: '100g cooked', baseGrams: 100, unitType: 'weight', calories: 165, protein_g: 31, carbs_g: 0, fat_g: 3.6 },
  { key: 'milk (toned/whole)', keywords: ['milk'], serving: '200ml', baseGrams: 200, unitType: 'weight', calories: 120, protein_g: 6, carbs_g: 10, fat_g: 6 },
  { key: 'curd / yogurt', keywords: ['curd', 'yogurt', 'dahi'], serving: '100g', baseGrams: 100, unitType: 'weight', calories: 60, protein_g: 3.5, carbs_g: 4.5, fat_g: 3 },
  { key: 'whey protein', keywords: ['whey', 'protein shake', 'scoop'], serving: '1 scoop (30g)', baseGrams: 30, unitType: 'count', calories: 120, protein_g: 24, carbs_g: 2, fat_g: 1.5 },
  { key: 'bread slice', keywords: ['bread', 'toast'], serving: '1 slice (30g)', baseGrams: 30, unitType: 'count', calories: 75, protein_g: 2.5, carbs_g: 14, fat_g: 1 },
  { key: 'oats (dry)', keywords: ['oats', 'oatmeal'], serving: '40g dry', baseGrams: 40, unitType: 'weight', calories: 150, protein_g: 5, carbs_g: 27, fat_g: 3 },
  { key: 'peanut butter', keywords: ['peanut butter'], serving: '1 tbsp (16g)', baseGrams: 16, unitType: 'count', calories: 95, protein_g: 4, carbs_g: 3, fat_g: 8 },
  { key: 'cooking oil / ghee', keywords: ['oil', 'ghee', 'butter'], serving: '1 tsp (5g)', baseGrams: 5, unitType: 'count', calories: 45, protein_g: 0, carbs_g: 0, fat_g: 5 },
];

export const CORE_NUTRITION_ANCHORS = [
  '1 large whole egg (50g): 72 kcal, 6g P, 0.4g C, 5g F (2 eggs = 12g P, NOT 24g P)',
  '1-egg omelette w/ light oil (60g): 95 kcal, 6g P, 0.6g C, 7.5g F (2-egg omelette = ~190 kcal, 12g P)',
  '1 medium banana (118g): 105 kcal, 1.3g P, 27g C, 0.4g F',
  '100g cooked white rice: 130 kcal, 2.7g P, 28g C, 0.3g F',
  '1 medium roti/chapati (35g): 95 kcal, 3g P, 18g C, 1g F',
  '1 idli (40g): 60 kcal, 2g P, 12g C, 0.3g F',
  '100g cooked chicken breast: 165 kcal, 31g P, 0g C, 3.6g F',
  '100g paneer: 265 kcal, 18g P, 3g C, 20g F',
].join('\n- ');

/** Returns matching local nutrition dictionary lines for a user note/phrase. */
export function getNutritionHintsForPhrase(phrase?: string): string {
  const lower = (phrase || '').toLowerCase().trim();
  if (!lower) return '';
  const matches = NUTRITION_REFERENCE.filter((entry) =>
    entry.keywords.some((kw) => lower.includes(kw))
  ).slice(0, 6);
  if (matches.length === 0) return '';
  return matches
    .map(
      (m) =>
        `${m.key} (${m.serving}): ${m.calories} kcal, ${m.protein_g}g P, ${m.carbs_g}g C, ${m.fat_g}g F`
    )
    .join('; ');
}
