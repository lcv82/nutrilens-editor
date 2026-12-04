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

/**
 * Linking words ignored by the search (normalized), as the app's SearchConnectors. Closed list,
 * checked against tools/reference-foods/search_cases.json. "sem"/"without" are left out on purpose.
 */
export const CONNECTORS = Object.freeze([
  'de', 'da', 'do', 'das', 'dos', 'd', 'e', 'com', 'a', 'o', 'as', 'os', 'ao', 'aos', 'na', 'no', 'nas', 'nos', 'em',
  'of', 'and', 'with', 'the', 'in',
]);
const CONNECTOR_SET = new Set(CONNECTORS);

/** The words without the linking words; all of them when nothing else is left. */
function meaningful(list) {
  const kept = list.filter((w) => !CONNECTOR_SET.has(w));
  return kept.length ? kept : list;
}

/**
 * Parses `search_synonyms.tsv` (`#` comments, a `from<TAB>to` header, one expansion per line),
 * as the app's SearchSynonymsTsv. Entries are normalized; empty ones and from = to are dropped.
 */
export function parseSynonymsTsv(text) {
  const entries = [];
  for (const raw of String(text ?? '').replace(/^﻿/, '').split(/\r?\n/)) {
    if (!raw.trim() || raw.startsWith('#') || raw === 'from\tto') continue;
    const cells = raw.split('\t');
    if (cells.length !== 2) continue;
    const from = searchKey(cells[0]);
    const to = searchKey(cells[1]);
    if (from && to && from !== to) entries.push({ from, to, fromWords: meaningful(words(from)) });
  }
  return entries;
}

/** Expansions of the normalized query words: one per synonym whose words appear in a row. */
export function expandQuery(queryWords, synonyms) {
  const list = meaningful(queryWords);
  const out = new Set();
  for (const { to, fromWords } of synonyms) {
    if (!fromWords.length || fromWords.length > list.length) continue;
    for (let i = 0; i + fromWords.length <= list.length; i++) {
      if (fromWords.every((w, j) => list[i + j] === w)) {
        out.add([...list.slice(0, i), to, ...list.slice(i + fromWords.length)].join(' '));
        break;
      }
    }
  }
  return [...out];
}

function variant(list) {
  const kept = meaningful(list);
  return { words: kept, phrase: list.join(' '), shortPhrase: kept.join(' ') };
}

/** The query as typed, then its synonym expansions, without repeats (as the app's SearchQuery). */
export function queryVariants(query, synonyms = []) {
  const list = words(searchKey(query));
  if (!list.length) return [];
  const seen = new Set();
  return [variant(list), ...expandQuery(list, synonyms).map((q) => variant(words(q)))].filter((v) => {
    const key = v.words.join(' ');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Pre-computes search keys. Own foods match on name and brand. */
export function indexFoods(foods) {
  return foods.map((food) => {
    const pt = searchKey(food.brand ? `${food.name} ${food.brand}` : food.name);
    const en = food.nameEn ? searchKey(food.nameEn) : '';
    return { food, pt, ptWords: words(pt), en, enWords: words(en) };
  });
}

function rank(key, keyWords, v) {
  if (!keyWords.length || !v.words.every((w) => keyWords.some((k) => k.startsWith(w)))) return null;
  if (key.startsWith(v.phrase) || key.startsWith(v.shortPhrase)) return 0;
  if (keyWords[0].startsWith(v.words[0])) return 1;
  return 2;
}

/** Code-unit order, as Kotlin's String.compareTo, so the app and the editor rank alike. */
function compareKeys(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Linking words are ignored and every other word of the query must start a word of the name.
 * Own foods come first, then the reference table; within each, the query as typed first and
 * the foods found only through a synonym after, each with the app's ranking (prefix, first
 * word, other; raw first; shorter; name). Same rule as the app's ReferenceFoodSearch.
 */
export function searchFoods(query, ownIndex, referenceIndex, limit = 30, synonyms = []) {
  const variants = queryVariants(query, synonyms);
  if (!variants.length) return [];
  const seen = new Set();
  const run = (index) =>
    variants.flatMap((v) =>
      index
        .map((e) => {
          if (seen.has(e.food)) return null;
          const ranks = [rank(e.pt, e.ptWords, v), rank(e.en, e.enWords, v)].filter((r) => r !== null);
          return ranks.length ? { e, r: Math.min(...ranks), len: Math.min(e.pt.length, e.en.length || Infinity) } : null;
        })
        .filter(Boolean)
        .sort((a, b) =>
          a.r - b.r ||
          (a.e.enWords.includes('raw') ? 0 : 1) - (b.e.enWords.includes('raw') ? 0 : 1) ||
          a.len - b.len ||
          compareKeys(a.e.pt, b.e.pt))
        .map((x) => {
          seen.add(x.e.food);
          return x.e.food;
        }));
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
