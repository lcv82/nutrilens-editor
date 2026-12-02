// "Ajustar a X kcal": scales quantities with sensible rounding. Pure.
import { dayTotals, filledOffsets, LIMITS, mealTotals } from './plan-model.js';

/** < 20 → whole grams; < 100 → steps of 5; otherwise steps of 10. At least 1, at most 5000. */
export function roundQuantity(quantity) {
  if (!Number.isFinite(quantity) || quantity <= 0) return 1;
  let rounded;
  if (quantity < 20) rounded = Math.round(quantity);
  else if (quantity < 100) rounded = Math.round(quantity / 5) * 5;
  else rounded = Math.round(quantity / 10) * 10;
  return Math.min(Math.max(rounded, 1), LIMITS.maxQuantity);
}

/** Scales one day so its kcal get close to [targetKcal]. Returns false if the day has no kcal. */
export function scaleDay(plan, offset, targetKcal) {
  const current = dayTotals(plan, offset).kcal;
  const day = plan.days[offset];
  if (!day || current <= 0 || !(targetKcal > 0)) return false;
  const factor = targetKcal / current;
  for (const items of Object.values(day)) {
    for (const item of items) item.quantity = roundQuantity(item.quantity * factor);
  }
  return true;
}

/** Scales every filled day to [targetKcal]. Returns `{ days, min, max }` of the result (kcal after rounding). */
export function scalePlan(plan, targetKcal) {
  const offsets = filledOffsets(plan).filter((o) => scaleDay(plan, o, targetKcal));
  const results = offsets.map((o) => dayTotals(plan, o).kcal);
  return {
    days: offsets.length,
    min: results.length ? Math.min(...results) : 0,
    max: results.length ? Math.max(...results) : 0,
  };
}

/** Kcal of a list of items, for previews. */
export const kcalOf = (items) => mealTotals(items).kcal;
