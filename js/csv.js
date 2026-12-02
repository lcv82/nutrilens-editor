// CSV import from Excel: `dia;refeição;alimento;quantidade` (separator `;` or `,`). Pure.
import { addCustomSlot, addStandardSlot, AT_START, getItems, itemFromFood, LIMITS, setDuration, setItems } from './plan-model.js';
import { searchKey } from './foods.js';

/** Splits CSV text into rows of fields. Handles quotes, "" escapes, CRLF and the Excel BOM. */
export function parseCsv(text) {
  const clean = text.replace(/^﻿/, '');
  const separator = detectSeparator(clean);
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === '') {
      quoted = true;
    } else if (ch === separator) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.map((r) => r.map((f) => f.trim()));
}

/** `;` when the first line has one outside quotes (Excel in PT), otherwise `,`. */
export function detectSeparator(text) {
  let quoted = false;
  let semicolons = 0;
  let commas = 0;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === '\n' || ch === '\r')) break;
    else if (!quoted && ch === ';') semicolons++;
    else if (!quoted && ch === ',') commas++;
  }
  return semicolons > 0 || commas === 0 ? ';' : ',';
}

const MEAL_NAMES = {
  BREAKFAST: ['pequeno almoco', 'pequeno-almoco', 'peq almoco', 'pa', 'breakfast'],
  LUNCH: ['almoco', 'lunch'],
  SNACK: ['lanche', 'snack'],
  DINNER: ['jantar', 'dinner'],
};

/** A meal name → `{ type, customName }`. Unknown names become "other" meals with that name. */
export function mealFromName(name) {
  const key = searchKey(name);
  for (const [type, names] of Object.entries(MEAL_NAMES)) {
    if (names.some((n) => searchKey(n) === key)) return { type, customName: null };
  }
  return { type: 'OTHER', customName: name.trim() };
}

/** "40", "40,5", "40.5", "250 ml", "120g" → number, or NaN. */
export function parseQuantity(text) {
  const match = String(text ?? '').trim().match(/^(\d+(?:[.,]\d+)?)\s*(g|gr|ml|grs?)?\.?$/i);
  return match ? Number(match[1].replace(',', '.')) : NaN;
}

/**
 * The CSV rows as plan lines. A first row that is not data (e.g. the header) is skipped.
 * Returns `{ lines: [{ row, day, meal, food, quantity }], errors: [{ row, code }] }` with
 * 1-based row numbers, as Excel shows them.
 */
export function readPlanCsv(text) {
  const rows = parseCsv(text);
  const lines = [];
  const errors = [];
  rows.forEach((cells, index) => {
    const row = index + 1;
    if (cells.every((c) => c === '')) return;
    const [dayText = '', mealText = '', foodText = '', quantityText = ''] = cells;
    const day = Number(dayText);
    if (index === 0 && !/^\d+$/.test(dayText)) return; // header
    if (cells.length < 4) {
      errors.push({ row, code: 'columns' });
      return;
    }
    if (!/^\d+$/.test(dayText) || day < 1 || day > LIMITS.maxDays) {
      errors.push({ row, code: 'day' });
      return;
    }
    if (!mealText) {
      errors.push({ row, code: 'meal' });
      return;
    }
    const meal = mealFromName(mealText);
    if (meal.customName && meal.customName.length > LIMITS.maxCustomName) {
      errors.push({ row, code: 'mealName' });
      return;
    }
    if (!foodText) {
      errors.push({ row, code: 'food' });
      return;
    }
    const quantity = parseQuantity(quantityText);
    if (!(quantity > 0) || quantity > LIMITS.maxQuantity) {
      errors.push({ row, code: 'quantity' });
      return;
    }
    lines.push({ row, day, meal, food: foodText, quantity });
  });
  return { lines, errors };
}

/** Distinct food names (as written) that [resolve] cannot find. */
export function unresolvedFoods(lines, resolve) {
  const seen = new Map();
  for (const line of lines) {
    const key = searchKey(line.food);
    if (!seen.has(key) && !resolve(line.food)) seen.set(key, line.food);
  }
  return [...seen.values()];
}

/**
 * Puts the CSV lines into [plan]. Every day that appears in the CSV is replaced; the other days
 * are kept. The plan grows if the CSV has later days. "Other" meals are created by name, right
 * after the meal of the line before them on the same day (first, if they open the day).
 * [resolve] maps a food name to a food (own or reference). Returns the number of items added.
 */
export function applyCsv(plan, lines, resolve) {
  const maxDay = Math.max(0, ...lines.map((l) => l.day));
  if (maxDay > plan.durationDays) setDuration(plan, maxDay);
  for (const day of new Set(lines.map((l) => l.day - 1))) delete plan.days[day];
  let added = 0;
  let previous = null; // { day, slotId } of the line before
  for (const line of lines) {
    const food = resolve(line.food);
    if (!food) continue;
    const after = previous?.day === line.day ? previous.slotId : AT_START;
    const slot = slotFor(plan, line.meal, after);
    if (!slot) continue;
    previous = { day: line.day, slotId: slot.id };
    const offset = line.day - 1;
    setItems(plan, offset, slot.id, [...getItems(plan, offset, slot.id), itemFromFood(food, line.quantity)]);
    added++;
  }
  return added;
}

function slotFor(plan, meal, afterSlotId) {
  if (meal.type !== 'OTHER') {
    const found = plan.slots.find((s) => s.type === meal.type && !s.customName);
    return found ?? addStandardSlot(plan, meal.type);
  }
  const key = searchKey(meal.customName);
  return plan.slots.find((s) => s.type === 'OTHER' && searchKey(s.customName) === key) ?? addCustomSlot(plan, meal.customName, afterSlotId);
}

/** The downloadable example (UTF-8 with BOM, `;`, as Excel in Portugal saves it). */
export function csvTemplate(header) {
  const rows = [
    header,
    ['1', 'Pequeno-almoço', 'Flocos de aveia finos', '40'],
    ['1', 'Pequeno-almoço', 'Leite meio-gordo, UHT', '250'],
    ['1', 'Almoço', 'Frango, peito sem pele, cozinhado', '150'],
    ['1', 'Almoço', 'Arroz, cozido, sem sal', '150'],
    ['1', 'Almoço', 'Azeite virgem extra', '10'],
    ['1', 'Lanche', 'Iogurte natural (média)', '125'],
    ['1', 'Jantar', 'Pescada, estufada', '180'],
    ['1', 'Ceia', 'Maçã, polpa e casca, crua', '150'],
    ['2', 'Pequeno-almoço', 'Pão de forma integral', '50,5'],
  ];
  return '﻿' + rows.map((r) => r.join(';')).join('\r\n') + '\r\n';
}
