// The plan being edited, its totals, its validation and the export to the `.nutrilens` file
// (docs/formato-plano.md, format v1). Pure: no DOM, no storage.
import { isIsoDate } from './license.js';
import { slugify } from './text.js';

export const FORMAT = 'nutrilens-plan';
export const FORMAT_VERSION = 1;
export const DRAFT_FORMAT = 'nutrilens-draft';
export const TEMPLATES_FORMAT = 'nutrilens-templates';

/** Same limits as the app's MealPlanFileParser. */
export const LIMITS = Object.freeze({
  maxDays: 366,
  minDays: 1,
  maxMealsPerDay: 12,
  maxItemsPerMeal: 50,
  maxTitle: 80,
  maxClientLabel: 80,
  maxCustomName: 40,
  maxItemName: 120,
  maxBrand: 80,
  maxQuantity: 5000,
  maxKcalPer100: 900,
  maxMacroPer100: 100,
  macroSumTolerance: 0.5,
});

export const MEAL_TYPES = ['BREAKFAST', 'LUNCH', 'SNACK', 'DINNER', 'OTHER'];
export const UNITS = ['GRAM', 'MILLILITER'];
export const DURATION_PRESETS = [7, 14, 28, 30, 60, 90];

/** The four standard meals, in the order of the day. */
export function defaultSlots() {
  return [
    { id: 'BREAKFAST', type: 'BREAKFAST', customName: null },
    { id: 'LUNCH', type: 'LUNCH', customName: null },
    { id: 'SNACK', type: 'SNACK', customName: null },
    { id: 'DINNER', type: 'DINNER', customName: null },
  ];
}

export function newPlan({ title = '', clientLabel = '', startDate, durationDays = 7, planId = uuid(), now = new Date() } = {}) {
  return {
    planId,
    title,
    clientLabel,
    startDate,
    durationDays,
    slots: defaultSlots(),
    days: {},
    createdAt: now.toISOString(),
  };
}

export function uuid() {
  return crypto.randomUUID();
}

// Slots (rows of the grid) -------------------------------------------------------------------

/** `afterSlotId` for {@link addCustomSlot}: before every other meal. */
export const AT_START = ':start';

/**
 * Adds an "other" meal with its own name (e.g. "Meio da manhã", "Ceia"): the app's "Outra", shown
 * with this name in this place. It goes after `afterSlotId`, first with {@link AT_START}, or last.
 * Returns the slot, or null if full.
 */
export function addCustomSlot(plan, customName, afterSlotId = null) {
  if (plan.slots.length >= LIMITS.maxMealsPerDay) return null;
  const slot = { id: `o-${Math.random().toString(36).slice(2, 10)}`, type: 'OTHER', customName: customName.trim() };
  const index = afterSlotId === AT_START ? -1 : afterSlotId ? plan.slots.findIndex((s) => s.id === afterSlotId) : plan.slots.length - 1;
  plan.slots.splice(index + 1, 0, slot);
  return slot;
}

/** Adds back a standard meal that was removed. */
export function addStandardSlot(plan, type) {
  if (plan.slots.length >= LIMITS.maxMealsPerDay || plan.slots.some((s) => s.id === type)) return null;
  const slot = { id: type, type, customName: null };
  const order = defaultSlots().map((s) => s.id);
  const next = plan.slots.findIndex((s) => order.indexOf(s.id) > order.indexOf(type));
  if (next >= 0) plan.slots.splice(next, 0, slot);
  else plan.slots.push(slot);
  return slot;
}

export function removeSlot(plan, slotId) {
  plan.slots = plan.slots.filter((s) => s.id !== slotId);
  for (const day of Object.values(plan.days)) delete day[slotId];
}

/**
 * Whether the meal can move one row up (-1) or down (+1). Two standard meals never swap: the app
 * always shows them in type order (breakfast → lunch → snack → dinner); "other" meals move freely.
 */
export function canMoveSlot(plan, slotId, delta) {
  const i = plan.slots.findIndex((s) => s.id === slotId);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= plan.slots.length) return false;
  return plan.slots[i].type === 'OTHER' || plan.slots[j].type === 'OTHER';
}

export function moveSlot(plan, slotId, delta) {
  if (!canMoveSlot(plan, slotId, delta)) return false;
  const i = plan.slots.findIndex((s) => s.id === slotId);
  const j = i + delta;
  [plan.slots[i], plan.slots[j]] = [plan.slots[j], plan.slots[i]];
  return true;
}

/** Number of items in a slot across the whole plan. */
export function slotItemCount(plan, slotId) {
  return Object.values(plan.days).reduce((n, day) => n + (day[slotId]?.length ?? 0), 0);
}

// Items ---------------------------------------------------------------------------------------

export function getItems(plan, offset, slotId) {
  return plan.days[offset]?.[slotId] ?? [];
}

export function setItems(plan, offset, slotId, items) {
  if (!items.length) {
    if (plan.days[offset]) {
      delete plan.days[offset][slotId];
      if (!Object.keys(plan.days[offset]).length) delete plan.days[offset];
    }
    return;
  }
  plan.days[offset] ??= {};
  plan.days[offset][slotId] = items;
}

/** A plan item from a food (reference or own): a snapshot, so later food edits never change it. */
export function itemFromFood(food, quantity) {
  return {
    name: food.name,
    brand: food.brand ?? null,
    unit: food.unit ?? 'GRAM',
    quantity,
    kcalPer100: food.kcal,
    proteinPer100: food.protein,
    carbsPer100: food.carbs,
    fatPer100: food.fat,
  };
}

export function cloneItems(items) {
  return items.map((i) => ({ ...i }));
}

// Totals --------------------------------------------------------------------------------------

const ZERO = Object.freeze({ kcal: 0, protein: 0, carbs: 0, fat: 0 });

/** value = per100 × quantity / 100 (the app's formula). */
export function itemTotals(item) {
  const q = Number.isFinite(item.quantity) ? item.quantity : 0;
  return {
    kcal: (item.kcalPer100 * q) / 100,
    protein: (item.proteinPer100 * q) / 100,
    carbs: (item.carbsPer100 * q) / 100,
    fat: (item.fatPer100 * q) / 100,
  };
}

export function sumTotals(list) {
  return list.reduce(
    (acc, t) => ({ kcal: acc.kcal + t.kcal, protein: acc.protein + t.protein, carbs: acc.carbs + t.carbs, fat: acc.fat + t.fat }),
    { ...ZERO },
  );
}

export function mealTotals(items) {
  return sumTotals(items.map(itemTotals));
}

export function dayTotals(plan, offset) {
  const day = plan.days[offset];
  if (!day) return { ...ZERO };
  return sumTotals(plan.slots.map((s) => mealTotals(day[s.id] ?? [])));
}

/** Offsets (within the duration) that have at least one item. */
export function filledOffsets(plan) {
  return Object.keys(plan.days)
    .map(Number)
    .filter((o) => o < plan.durationDays && plan.slots.some((s) => plan.days[o]?.[s.id]?.length))
    .sort((a, b) => a - b);
}

/** Average of the filled days. */
export function planAverage(plan) {
  const offsets = filledOffsets(plan);
  if (!offsets.length) return { ...ZERO };
  const total = sumTotals(offsets.map((o) => dayTotals(plan, o)));
  const n = offsets.length;
  return { kcal: total.kcal / n, protein: total.protein / n, carbs: total.carbs / n, fat: total.fat / n };
}

// Dates and duration --------------------------------------------------------------------------

export function addDays(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

/** Day of the week (0 = Sunday) of an ISO date. */
export function weekday(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function weekCount(plan) {
  return Math.ceil(plan.durationDays / 7);
}

/** Days with foods that a shorter duration would delete. */
export function daysLostBy(plan, newDuration) {
  return filledOffsets(plan).filter((o) => o >= newDuration).length;
}

export function setDuration(plan, newDuration) {
  plan.durationDays = newDuration;
  for (const key of Object.keys(plan.days)) if (Number(key) >= newDuration) delete plan.days[key];
}

// Validation ----------------------------------------------------------------------------------

/**
 * Problems that stop the export, in plain terms. Each is `{ code, day?, slotId?, item? }`, where
 * `day` is 1-based for the user. The codes map to `strings.validation`.
 */
export function validatePlan(plan) {
  const errors = [];
  const title = (plan.title ?? '').trim();
  if (!title) errors.push({ code: 'titleMissing' });
  else if (title.length > LIMITS.maxTitle) errors.push({ code: 'titleTooLong' });
  if ((plan.clientLabel ?? '').trim().length > LIMITS.maxClientLabel) errors.push({ code: 'clientTooLong' });
  if (!isIsoDate(plan.startDate)) errors.push({ code: 'startDate' });
  if (!Number.isInteger(plan.durationDays) || plan.durationDays < LIMITS.minDays || plan.durationDays > LIMITS.maxDays) {
    errors.push({ code: 'duration' });
  }
  if (plan.slots.length > LIMITS.maxMealsPerDay) errors.push({ code: 'tooManyMeals' });
  for (const slot of plan.slots) {
    if (slot.type === 'OTHER' && !(slot.customName ?? '').trim()) errors.push({ code: 'mealNameMissing', slotId: slot.id });
    if ((slot.customName ?? '').trim().length > LIMITS.maxCustomName) errors.push({ code: 'mealNameTooLong', slotId: slot.id });
  }
  for (const offset of filledOffsets(plan)) {
    for (const slot of plan.slots) {
      const items = getItems(plan, offset, slot.id);
      if (!items.length) continue;
      const where = { day: offset + 1, slotId: slot.id };
      if (items.length > LIMITS.maxItemsPerMeal) errors.push({ code: 'tooManyItems', ...where });
      for (const item of items) {
        const code = itemProblem(item);
        if (code) errors.push({ code, ...where, item: item.name });
      }
    }
  }
  if (!filledOffsets(plan).length) errors.push({ code: 'empty' });
  return errors;
}

/** The first problem of an item (or of an own food, which has the same fields), or null. */
export function itemProblem(item) {
  const name = (item.name ?? '').trim();
  if (!name || name.length > LIMITS.maxItemName) return 'itemName';
  if ((item.brand ?? '').trim().length > LIMITS.maxBrand) return 'itemBrand';
  if (!UNITS.includes(item.unit)) return 'itemUnit';
  if ('quantity' in item) {
    if (!Number.isFinite(item.quantity) || item.quantity <= 0) return 'quantityMissing';
    if (item.quantity > LIMITS.maxQuantity) return 'quantityTooLarge';
  }
  return nutritionProblem(item.kcalPer100, item.proteinPer100, item.carbsPer100, item.fatPer100);
}

/** Problems with values per 100 g/ml (kcal ≤ 900, each macro ≤ 100, sum ≤ 100 + margin). */
export function nutritionProblem(kcal, protein, carbs, fat) {
  if (!Number.isFinite(kcal) || kcal < 0 || kcal > LIMITS.maxKcalPer100) return 'kcalRange';
  for (const v of [protein, carbs, fat]) {
    if (!Number.isFinite(v) || v < 0 || v > LIMITS.maxMacroPer100) return 'macroRange';
  }
  if (protein + carbs + fat > LIMITS.maxMacroPer100 + LIMITS.macroSumTolerance) return 'macroSum';
  return null;
}

// Export --------------------------------------------------------------------------------------

const round = (value, digits) => {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
};

/** The `.nutrilens` file object (format v1) for a valid plan and a licence file object. */
export function buildPlanFile(plan, license, now = new Date()) {
  const days = [];
  for (const offset of filledOffsets(plan)) {
    const meals = [];
    for (const slot of plan.slots) {
      const items = getItems(plan, offset, slot.id);
      if (!items.length) continue;
      meals.push({
        type: slot.type,
        customName: slot.customName?.trim() || null,
        items: items.map((i) => ({
          name: i.name.trim(),
          brand: i.brand?.trim() || null,
          unit: i.unit,
          quantity: round(i.quantity, 1),
          kcalPer100: round(i.kcalPer100, 1),
          proteinPer100: round(i.proteinPer100, 2),
          carbsPer100: round(i.carbsPer100, 2),
          fatPer100: round(i.fatPer100, 2),
        })),
      });
    }
    days.push({ dayOffset: offset, meals });
  }
  return {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    license: { payload: license.payload, signature: license.signature },
    plan: {
      planId: plan.planId.toLowerCase(),
      title: plan.title.trim(),
      clientLabel: plan.clientLabel?.trim() || null,
      startDate: plan.startDate,
      createdAt: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
      days,
    },
  };
}

export function planFileText(plan, license, now = new Date()) {
  return JSON.stringify(buildPlanFile(plan, license, now));
}

/** `plano-<cliente>-<data>.nutrilens` (the title when there is no client). */
export function planFileName(plan) {
  const who = slugify(plan.clientLabel || plan.title, 'cliente');
  return `plano-${who}-${plan.startDate}.nutrilens`;
}

// Drafts and templates -----------------------------------------------------------------------

/** A draft keeps everything, including the planId, so a later export updates the same plan. */
export function draftText(plan) {
  return JSON.stringify({ format: DRAFT_FORMAT, version: 1, plan });
}

export function readDraft(text) {
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    return null;
  }
  if (obj?.format !== DRAFT_FORMAT || obj.version !== 1) return null;
  return sanitizePlan(obj.plan);
}

/** Checks the shape of a stored or loaded plan, or returns null. */
export function sanitizePlan(p) {
  if (!p || typeof p !== 'object') return null;
  if (typeof p.planId !== 'string' || !Array.isArray(p.slots) || typeof p.days !== 'object' || p.days === null) return null;
  if (!Number.isInteger(p.durationDays)) return null;
  const slots = p.slots.filter((s) => s && typeof s.id === 'string' && MEAL_TYPES.includes(s.type));
  const ids = new Set(slots.map((s) => s.id));
  const days = {};
  for (const [key, day] of Object.entries(p.days)) {
    const offset = Number(key);
    if (!Number.isInteger(offset) || offset < 0 || offset >= LIMITS.maxDays || !day || typeof day !== 'object') continue;
    for (const [slotId, items] of Object.entries(day)) {
      if (!ids.has(slotId) || !Array.isArray(items)) continue;
      const clean = items.filter((i) => i && typeof i.name === 'string').map((i) => ({
        name: i.name,
        brand: typeof i.brand === 'string' ? i.brand : null,
        unit: UNITS.includes(i.unit) ? i.unit : 'GRAM',
        quantity: Number(i.quantity),
        kcalPer100: Number(i.kcalPer100),
        proteinPer100: Number(i.proteinPer100),
        carbsPer100: Number(i.carbsPer100),
        fatPer100: Number(i.fatPer100),
      }));
      if (clean.length) (days[offset] ??= {})[slotId] = clean;
    }
  }
  return {
    planId: p.planId,
    title: typeof p.title === 'string' ? p.title : '',
    clientLabel: typeof p.clientLabel === 'string' ? p.clientLabel : '',
    startDate: typeof p.startDate === 'string' ? p.startDate : '',
    durationDays: Math.min(Math.max(p.durationDays, LIMITS.minDays), LIMITS.maxDays),
    slots: slots.map((s) => ({ id: s.id, type: s.type, customName: s.type === 'OTHER' ? String(s.customName ?? '') : null })),
    days,
    createdAt: typeof p.createdAt === 'string' ? p.createdAt : new Date().toISOString(),
  };
}

/** A template: the meals and days of a plan, without the client, the dates or the planId. */
export function toTemplate(plan, name, now = new Date()) {
  return {
    id: uuid(),
    name: name.trim(),
    durationDays: plan.durationDays,
    slots: plan.slots.map((s) => ({ ...s })),
    days: structuredClone(plan.days),
    savedAt: now.toISOString(),
  };
}

/**
 * A new plan (new planId) from a template. When the plan is longer than the template, the
 * template's days repeat in a cycle (a 7-day template fills a 30-day plan week after week).
 */
export function planFromTemplate(template, { title, clientLabel, startDate, durationDays }) {
  const plan = newPlan({ title: title ?? template.name, clientLabel, startDate, durationDays });
  plan.slots = template.slots.map((s) => ({ ...s }));
  const cycle = Math.max(1, template.durationDays);
  for (let offset = 0; offset < durationDays; offset++) {
    const source = template.days[offset % cycle];
    if (source) plan.days[offset] = structuredClone(source);
  }
  return plan;
}

export function templatesText(templates) {
  return JSON.stringify({ format: TEMPLATES_FORMAT, version: 1, templates });
}

/** Templates from a `.nutrilens-templates` file, or null. */
export function readTemplates(text) {
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    return null;
  }
  if (obj?.format !== TEMPLATES_FORMAT || obj.version !== 1 || !Array.isArray(obj.templates)) return null;
  return obj.templates
    .map((t) => {
      const asPlan = sanitizePlan({ planId: 'x', durationDays: t?.durationDays, slots: t?.slots, days: t?.days });
      if (!asPlan || typeof t.name !== 'string' || !t.name.trim()) return null;
      return {
        id: typeof t.id === 'string' ? t.id : uuid(),
        name: t.name.trim(),
        durationDays: asPlan.durationDays,
        slots: asPlan.slots,
        days: asPlan.days,
        savedAt: typeof t.savedAt === 'string' ? t.savedAt : new Date().toISOString(),
      };
    })
    .filter(Boolean);
}

/** Merges imported templates: same id → replaced, otherwise added. */
export function mergeTemplates(current, imported) {
  const byId = new Map(current.map((t) => [t.id, t]));
  for (const t of imported) byId.set(t.id, t);
  return [...byId.values()];
}
