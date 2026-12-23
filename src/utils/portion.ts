/** Convert saved serving descriptions and legacy nested multipliers to one amount. */
export function portionAmount(quantity?: string): number {
  const value = (quantity || '').trim();
  const multiplier = value.match(/^(\d+(?:\.\d+)?)\s*[x×]\s*\((.*)\)$/);
  if (multiplier) return Number(multiplier[1]) * portionAmount(multiplier[2]);
  const number = value.match(/^(\d+(?:\.\d+)?)/);
  const amount = number ? Number(number[1]) : 1;
  return Number.isFinite(amount) && amount > 0 ? amount : 1;
}

/** Scale numeric amounts inside an item quantity string while keeping units (e.g. "2 eggs (100g)" -> "3 eggs (150g)"). */
export function scaleItemQuantity(quantity: string | undefined, factor: number): string {
  const value = (quantity || '').trim();
  if (!value) return '1 serving';
  if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return value;

  let replaced = false;
  const scaled = value.replace(/\d+(?:\.\d+)?/g, (match) => {
    replaced = true;
    const next = Math.round(Number(match) * factor * 10) / 10;
    return Number.isInteger(next) ? String(next) : String(next);
  });
  return replaced ? scaled : value;
}
