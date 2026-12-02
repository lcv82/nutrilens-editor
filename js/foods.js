// Foods: the ANSES-CIQUAL reference table, the nutritionist's own foods and the search over both.
// Pure. The ranking follows the app's ReferenceFoodSearch.
import { LIMITS, nutritionProblem, UNITS } from './plan-model.js';

/** "Maçã, polpa (crua)" → "maca polpa crua" (as ReferenceFoodSearch.normalize). */
export function searchKey(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/\p{Mn}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{Nd}%]+/gu, ' ')
    .trim();
}

/** Parses `reference_foods.tsv` (id, group, name_pt, name_en, kcal, protein, carbs, fat). */
export function parseReferenceTsv(text) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  const header = lines.shift()?.split('\t') ?? [];
  const col = (name) => header.indexOf(name);
  const [iId, iPt, iEn, iK, iP, iC, iF] = ['id', 'name_pt', 'name_en', 'kcal', 'protein', 'carbs', 'fat'].map(col);
  const foods = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const c = line.split('\t');
    const food = {
      id: `ciqual:${c[iId]}`,
      source: 'ciqual',
      name: c[iPt],
      nameEn: c[iEn],
      brand: null,
      unit: 'GRAM',
      kcal: Number(c[iK]),
      protein: Number(c[iP]),
      carbs: Number(c[iC]),
      fat: Number(c[iF]),
    };
    if (food.name && !nutritionProblem(food.kcal, food.protein, food.carbs, food.fat)) foods.push(food);
  }
  return foods;
}

function words(key) {
  return key.split(' ').filter(Boolean);
}

/** Pre-computes search keys. Own foods match on name and brand. */
export function indexFoods(foods) {
  return foods.map((food) => {
    const pt = searchKey(food.brand ? `${food.name} ${food.brand}` : food.name);
    const en = food.nameEn ? searchKey(food.nameEn) : '';
    return { food, pt, ptWords: words(pt), en, enWords: words(en) };
  });
}

function rank(key, keyWords, queryWords, phrase) {
  if (!keyWords.length || !queryWords.every((w) => keyWords.some((k) => k.startsWith(w)))) return null;
  if (key.startsWith(phrase)) return 0;
  if (keyWords[0].startsWith(queryWords[0])) return 1;
  return 2;
}

/**
 * Every word of the query must start a word of the name. Own foods come first, then the
 * reference table; within each, the app's ranking (prefix, first word, other; raw first; shorter).
 */
export function searchFoods(query, ownIndex, referenceIndex, limit = 30) {
  const queryWords = words(searchKey(query));
  if (!queryWords.length) return [];
  const phrase = queryWords.join(' ');
  const run = (index) =>
    index
      .map((e) => {
        const ranks = [rank(e.pt, e.ptWords, queryWords, phrase), rank(e.en, e.enWords, queryWords, phrase)].filter((r) => r !== null);
        return ranks.length ? { e, r: Math.min(...ranks), len: Math.min(e.pt.length, e.en.length || Infinity) } : null;
      })
      .filter(Boolean)
      .sort((a, b) =>
        a.r - b.r ||
        (a.e.enWords.includes('raw') ? 0 : 1) - (b.e.enWords.includes('raw') ? 0 : 1) ||
        a.len - b.len ||
        a.e.pt.localeCompare(b.e.pt))
      .map((x) => x.e.food);
  return [...run(ownIndex), ...run(referenceIndex)].slice(0, limit);
}

/** Exact match by name (accents and case ignored): own foods first, then the table (PT, then EN). */
export function findExactFood(name, ownFoods, referenceFoods) {
  const key = searchKey(name);
  if (!key) return null;
  return (
    ownFoods.find((f) => searchKey(f.name) === key || (f.brand && searchKey(`${f.name} ${f.brand}`) === key)) ??
    referenceFoods.find((f) => searchKey(f.name) === key) ??
    referenceFoods.find((f) => f.nameEn && searchKey(f.nameEn) === key) ??
    null
  );
}

// Own foods -------------------------------------------------------------------------------

export function newOwnFood(fields) {
  return {
    id: `own:${crypto.randomUUID()}`,
    source: 'own',
    name: fields.name.trim(),
    brand: fields.brand?.trim() || null,
    unit: fields.unit,
    kcal: fields.kcal,
    protein: fields.protein,
    carbs: fields.carbs,
    fat: fields.fat,
  };
}

/** Problems with an own food (keys of `strings.foodErrors`). */
export function validateOwnFood({ name, brand, unit, kcal, protein, carbs, fat }) {
  const errors = [];
  const n = (name ?? '').trim();
  if (!n || n.length > LIMITS.maxItemName) errors.push('name');
  if ((brand ?? '').trim().length > LIMITS.maxBrand) errors.push('brand');
  if (!UNITS.includes(unit)) errors.push('unit');
  const problem = nutritionProblem(kcal, protein, carbs, fat);
  if (problem) errors.push(problem);
  return errors;
}

/** Own foods read back from storage (drops anything malformed). */
export function sanitizeOwnFoods(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((f) => f && typeof f.id === 'string' && typeof f.name === 'string')
    .map((f) => ({ ...f, source: 'own', brand: f.brand || null }))
    .filter((f) => validateOwnFood(f).length === 0);
}
