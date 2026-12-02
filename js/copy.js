// Copying days and meals, and repeating weeks. Pure: works on the plan object.
import { cloneItems, getItems, setItems } from './plan-model.js';

function cloneDay(day) {
  if (!day) return null;
  return Object.fromEntries(Object.entries(day).map(([slotId, items]) => [slotId, cloneItems(items)]));
}

/** Copies day [from] over each day in [targets] (replacing what they had). Returns how many were changed. */
export function copyDay(plan, from, targets) {
  let changed = 0;
  for (const to of targets) {
    if (to === from || to < 0 || to >= plan.durationDays) continue;
    const copy = cloneDay(plan.days[from]);
    if (copy) plan.days[to] = copy;
    else delete plan.days[to];
    changed++;
  }
  return changed;
}

/**
 * Copies one meal (cell [from] × [slotId]) to each day in [targets], replacing that meal there.
 * The other meals of the target days are untouched; an empty source empties the targets' meal.
 * Returns how many days were changed.
 */
export function copyMeal(plan, from, slotId, targets) {
  const source = getItems(plan, from, slotId);
  let changed = 0;
  for (const to of targets) {
    if (to === from || to < 0 || to >= plan.durationDays) continue;
    setItems(plan, to, slotId, cloneItems(source));
    changed++;
  }
  return changed;
}

/**
 * Repeats the week [weekIndex] (days 7w … 7w+6) over every later day of the plan, keeping the
 * weekday pattern: day 7w+k+7n gets day 7w+k. Returns the offsets that were overwritten.
 */
export function repeatWeek(plan, weekIndex) {
  const first = weekIndex * 7;
  const written = [];
  for (let offset = first + 7; offset < plan.durationDays; offset++) {
    const source = first + ((offset - first) % 7);
    if (source >= plan.durationDays) continue;
    copyDay(plan, source, [offset]);
    written.push(offset);
  }
  return written;
}

/** Days after the week [weekIndex] that already have foods (to warn before repeating). */
export function filledDaysAfterWeek(plan, weekIndex) {
  const last = weekIndex * 7 + 6;
  return Object.keys(plan.days).map(Number).filter((o) => o > last && o < plan.durationDays).length;
}

export function clearDay(plan, offset) {
  delete plan.days[offset];
}
