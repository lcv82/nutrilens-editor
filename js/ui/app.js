// The plan editor: state, header (licence), plan form, week grid and the cell panel.
// The features behind the toolbar (templates, drafts, CSV, foods, scaling, export) are in actions.js.
import { LOCALE, S } from '../strings.js';
import { TEST_KEY_ID, TRUSTED_KEYS } from '../keys.js';
import { parseLicenseFile, todayIso, verifyLicense } from '../license.js';
import {
  addDays, canMoveSlot, dayTotals, DURATION_PRESETS, getItems, itemFromFood, itemTotals, LIMITS, mealTotals, moveSlot, newPlan,
  planAverage, removeSlot, sanitizePlan, setDuration, setItems, slotItemCount, daysLostBy, weekCount,
} from '../plan-model.js';
import { indexFoods, parseReferenceTsv, parseSynonymsTsv, sanitizeOwnFoods, searchFoods } from '../foods.js';
import { format } from '../text.js';
import { KEYS, load, save } from '../storage.js';
import { confirmDialog } from './dialogs.js';
import { h, iconButton, LOGO_SVG, pickTextFile, toast } from './dom.js';
import * as actions from './actions.js';

// State ---------------------------------------------------------------------------------------

export const state = {
  plan: null,
  license: null, // { license, status, info } — the stored licence, verified on every load
  ownFoods: [],
  ownIndex: [],
  reference: [],
  referenceIndex: [],
  synonyms: [], // search expansions (data/search_synonyms.tsv), as in the app
  templates: [],
  csvAliases: {},
  week: 0,
  selected: null, // { offset, slotId }
};

const nf0 = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 });
const dayHeaderFormat = new Intl.DateTimeFormat(LOCALE, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const shortDateFormat = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', timeZone: 'UTC' });
const longDateFormat = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const asDate = (iso) => new Date(`${iso}T00:00:00Z`);
export const fmt = {
  kcal: (v) => nf0.format(v),
  grams: (v) => nf1.format(v),
  quantity: (v) => nf1.format(v),
  dayHeader: (iso) => dayHeaderFormat.format(asDate(iso)),
  shortDate: (iso) => shortDateFormat.format(asDate(iso)),
  longDate: (iso) => longDateFormat.format(asDate(iso)),
  macros: (t) => format(S.macroLine, { p: nf0.format(t.protein), c: nf0.format(t.carbs), f: nf0.format(t.fat) }),
  unit: (unit) => (unit === 'MILLILITER' ? S.milliliter : S.gram),
};

export const slotName = (slot) => (slot.type === 'OTHER' ? slot.customName || S.meals.OTHER : S.meals[slot.type]);
export const dayLabel = (offset) => format(S.dayN, { n: offset + 1 });
export const dateOf = (offset) => addDays(state.plan.startDate, offset);

/** Saves the plan (autosave) and redraws the grid and the panel. */
export function commit({ form = false } = {}) {
  if (!save(KEYS.currentPlan, state.plan)) toast(S.saveFailed);
  if (form) renderForm();
  renderGrid();
  renderPanel();
}

/** Replaces the whole plan (new plan, draft, template). */
export function setPlan(plan) {
  state.plan = plan;
  state.week = 0;
  state.selected = null;
  commit({ form: true });
}

export function saveOwnFoods(list) {
  state.ownFoods = list;
  state.ownIndex = indexFoods(list);
  if (!save(KEYS.ownFoods, list)) toast(S.saveFailed);
}

export function saveTemplates(list) {
  state.templates = list;
  return save(KEYS.templates, list) || (toast(S.saveFailed), false);
}

export function saveCsvAliases(aliases) {
  state.csvAliases = aliases;
  save(KEYS.csvAliases, aliases);
}

// Licence -------------------------------------------------------------------------------------

export function licenseCanExport() {
  return state.license?.status === 'valid';
}

async function checkStoredLicense() {
  const stored = load(KEYS.license, null);
  if (!stored) {
    state.license = null;
    return;
  }
  const result = await verifyLicense(stored, TRUSTED_KEYS, todayIso());
  // Only licences that are genuine (even if expired) stay stored.
  state.license = ['valid', 'expired', 'not-yet-valid'].includes(result.status) ? { license: stored, ...result } : null;
}

async function loadLicenseFile() {
  const file = await pickTextFile('.nutrilens-license,application/json');
  if (!file) return;
  const license = file.size < 64 * 1024 ? parseLicenseFile(file.text) : null;
  if (!license) {
    toast(S.license.invalidFile);
    return;
  }
  const result = await verifyLicense(license, TRUSTED_KEYS, todayIso());
  if (result.status === 'bad-signature' || result.status === 'corrupt') {
    toast(S.license.badSignature);
    return;
  }
  if (result.status === 'unknown-key') {
    toast(S.license.unknownKey);
    return;
  }
  save(KEYS.license, license);
  state.license = { license, ...result };
  renderLicense();
  toast(format(S.license.loaded, { name: result.info.professionalName }));
}

function renderLicense() {
  const host = document.getElementById('license');
  const l = state.license;
  let line;
  if (!l) line = h('span', { class: 'state-bad' }, S.license.noneHint);
  else if (l.status === 'valid') line = h('span', { class: 'state-ok' }, format(S.license.validUntil, { date: fmt.longDate(l.info.validUntil) }));
  else if (l.status === 'expired') line = h('span', { class: 'state-bad' }, format(S.license.expired, { date: fmt.longDate(l.info.validUntil) }));
  else line = h('span', { class: 'state-bad' }, format(S.license.notYetValid, { date: fmt.longDate(l.info.validFrom) }));
  host.replaceChildren(h('div', { class: 'license-badge' },
    h('div', {},
      h('strong', {}, l ? `${l.info.professionalName} · ${l.info.professionalId}` : S.license.none),
      line,
      l?.info.keyId === TEST_KEY_ID ? h('span', { class: 'tag warn', style: 'margin-left:6px' }, S.license.test) : null),
    h('button', { type: 'button', class: 'btn-on-dark btn-small', onclick: loadLicenseFile }, l ? S.license.replace : S.license.load)));
}

// Plan form -----------------------------------------------------------------------------------

const formHost = h('section', { class: 'card' });

function renderForm() {
  const plan = state.plan;
  const title = h('input', {
    id: 'plan-title', value: plan.title, maxlength: LIMITS.maxTitle, placeholder: S.plan.titlePlaceholder, autocomplete: 'off',
    oninput: (e) => { plan.title = e.target.value; save(KEYS.currentPlan, plan); },
  });
  const client = h('input', {
    id: 'plan-client', value: plan.clientLabel ?? '', maxlength: LIMITS.maxClientLabel, placeholder: S.plan.clientPlaceholder,
    autocomplete: 'off', 'aria-describedby': 'client-hint',
    oninput: (e) => { plan.clientLabel = e.target.value; save(KEYS.currentPlan, plan); },
  });
  const start = h('input', {
    id: 'plan-start', type: 'date', value: plan.startDate,
    onchange: (e) => {
      if (!e.target.value) return;
      plan.startDate = e.target.value;
      commit();
    },
  });
  const presets = [...new Set([...DURATION_PRESETS, plan.durationDays])].sort((a, b) => a - b);
  const duration = h('select', { id: 'plan-duration', onchange: (e) => changeDuration(e.target) },
    presets.map((n) => h('option', { value: String(n), selected: n === plan.durationDays }, format(S.plan.durationDays, { n }))),
    h('option', { value: 'custom' }, S.plan.durationCustom));
  formHost.replaceChildren(h('div', { class: 'row' },
    h('label', { class: 'field grow', for: 'plan-title' }, S.plan.title, title),
    h('label', { class: 'field grow', for: 'plan-client' }, S.plan.client, client),
    h('label', { class: 'field', for: 'plan-start' }, S.plan.startDate, start),
    h('label', { class: 'field', for: 'plan-duration' }, S.plan.duration, duration)),
  h('p', { class: 'small muted', id: 'client-hint', style: 'margin:6px 0 0' }, S.plan.clientHint));
}

async function changeDuration(select) {
  let n = Number(select.value);
  if (select.value === 'custom') {
    const answer = prompt(S.plan.durationPrompt, String(state.plan.durationDays));
    n = Number(answer);
    if (answer === null || !Number.isInteger(n) || n < LIMITS.minDays || n > LIMITS.maxDays) {
      if (answer !== null) toast(S.plan.durationInvalid);
      renderForm();
      return;
    }
  }
  const lost = daysLostBy(state.plan, n);
  if (lost && !(await confirmDialog(format(S.plan.shortenConfirm, { n, lost }), { danger: true }))) {
    renderForm();
    return;
  }
  setDuration(state.plan, n);
  state.week = Math.min(state.week, weekCount(state.plan) - 1);
  if (state.selected && state.selected.offset >= n) state.selected = null;
  commit({ form: true });
}

// Toolbar -------------------------------------------------------------------------------------

function toolbar() {
  const b = (label, onclick, cls = 'btn-secondary') => h('button', { type: 'button', class: cls, onclick }, label);
  return h('div', { class: 'toolbar' },
    b(S.toolbar.newPlan, actions.newPlanDialog),
    b(S.toolbar.openDraft, actions.openDraft),
    b(S.toolbar.saveDraft, actions.saveDraft),
    b(S.toolbar.templates, actions.templatesDialog),
    b(S.toolbar.csv, actions.csvDialog),
    b(S.toolbar.myFoods, () => actions.ownFoodsDialog()),
    b(S.toolbar.scale, () => actions.scaleDialog(null)),
    h('span', { class: 'spacer' }),
    b(S.toolbar.export, actions.exportDialog, 'btn-primary'));
}

// Week grid -----------------------------------------------------------------------------------

const gridHost = h('section', {});

export function renderGrid() {
  const plan = state.plan;
  const weeks = weekCount(plan);
  state.week = Math.min(Math.max(state.week, 0), weeks - 1);
  const first = state.week * 7;
  const offsets = Array.from({ length: 7 }, (_, i) => first + i);
  const inside = (o) => o < plan.durationDays;

  const weekSelect = h('select', {
    'aria-label': S.grid.chooseWeek,
    onchange: (e) => { state.week = Number(e.target.value); renderGrid(); },
  }, Array.from({ length: weeks }, (_, w) => {
    const last = Math.min(w * 7 + 6, plan.durationDays - 1);
    return h('option', { value: String(w), selected: w === state.week },
      `${format(S.grid.week, { n: w + 1, total: weeks })} · ${fmt.shortDate(dateOf(w * 7))} – ${fmt.shortDate(dateOf(last))}`);
  }));

  const nav = h('div', { class: 'toolbar' },
    h('div', { class: 'week-nav' },
      iconButton('left', S.grid.previousWeek, () => { state.week--; renderGrid(); }, { disabled: state.week === 0 }),
      weekSelect,
      iconButton('right', S.grid.nextWeek, () => { state.week++; renderGrid(); }, { disabled: state.week >= weeks - 1 })),
    h('span', { class: 'spacer' }),
    averageLine(),
    weeks > 1 && state.week < weeks - 1
      ? h('button', { type: 'button', class: 'btn-secondary btn-small', onclick: () => actions.repeatWeekAction(state.week) }, S.grid.repeatWeek)
      : null);

  const head = h('tr', {},
    h('th', { class: 'meal-name', scope: 'col' }, S.grid.meal),
    offsets.map((o) => h('th', { scope: 'col', class: inside(o) ? '' : 'outside' },
      inside(o) ? [fmt.dayHeader(dateOf(o)), h('span', { class: 'day-num' }, dayLabel(o))] : S.grid.outside)));

  const rows = plan.slots.map((slot) => h('tr', {},
    h('th', { class: 'meal-name', scope: 'row' },
      slotName(slot),
      h('div', { class: 'meal-actions' },
        iconButton('up', format(S.grid.moveUp, { meal: slotName(slot) }), () => { moveSlot(plan, slot.id, -1); commit(); }, { disabled: !canMoveSlot(plan, slot.id, -1) }),
        iconButton('down', format(S.grid.moveDown, { meal: slotName(slot) }), () => { moveSlot(plan, slot.id, 1); commit(); }, { disabled: !canMoveSlot(plan, slot.id, 1) }),
        slot.type === 'OTHER' ? iconButton('edit', format(S.grid.renameMeal, { meal: slotName(slot) }), () => actions.renameSlotDialog(slot)) : null,
        iconButton('trash', format(S.grid.removeMeal, { meal: slotName(slot) }), () => removeSlotAction(slot)))),
    offsets.map((o) => (inside(o) ? h('td', {}, cell(o, slot)) : h('td', { class: 'outside' })))));

  const foot = h('tr', {},
    h('th', { class: 'meal-name', scope: 'row' }, S.grid.total),
    offsets.map((o) => {
      if (!inside(o)) return h('td', { class: 'outside' });
      const t = dayTotals(plan, o);
      return h('td', {},
        h('span', { class: 'day-kcal' }, `${fmt.kcal(t.kcal)} ${S.kcal}`),
        macrosLine(t),
        h('div', { class: 'day-menu' },
          iconButton('copy', `${S.grid.copyDay} ${o + 1}`, () => actions.copyDayDialog(o)),
          iconButton('scale', `${S.grid.scaleDay} ${o + 1}`, () => actions.scaleDialog(o)),
          iconButton('trash', `${S.grid.clearDay} ${o + 1}`, () => clearDayAction(o), { disabled: !plan.days[o] })));
    }));

  gridHost.replaceChildren(
    nav,
    h('div', { class: 'grid-wrap' }, h('table', { class: 'week' }, h('thead', {}, head), h('tbody', {}, rows), h('tfoot', {}, foot))),
    h('div', { class: 'toolbar', style: 'margin-top:12px' },
      h('button', { type: 'button', class: 'btn-secondary', onclick: actions.addMealDialog, disabled: plan.slots.length >= LIMITS.maxMealsPerDay }, S.grid.addMeal),
      h('span', { class: 'small muted' }, S.macroLegend)));
}

function averageLine() {
  const avg = planAverage(state.plan);
  return h('span', { class: 'small muted' }, `${S.plan.average}: `, h('strong', { style: 'color:var(--green-800)' }, `${fmt.kcal(avg.kcal)} ${S.kcal}`), ` · ${fmt.macros(avg)}`);
}

export function macrosLine(t) {
  return h('div', { class: 'macros' },
    h('span', { class: 'p' }, `P ${nf0.format(t.protein)}`),
    h('span', { class: 'c' }, `H ${nf0.format(t.carbs)}`),
    h('span', { class: 'f' }, `G ${nf0.format(t.fat)}`));
}

function cell(offset, slot) {
  const items = getItems(state.plan, offset, slot.id);
  const kcal = mealTotals(items).kcal;
  const selected = state.selected?.offset === offset && state.selected?.slotId === slot.id;
  return h('button', {
    type: 'button',
    class: `cell${selected ? ' selected' : ''}`,
    'aria-label': format(S.grid.cellLabel, { meal: slotName(slot), day: dayLabel(offset), count: items.length, kcal: fmt.kcal(kcal) }),
    onclick: () => openPanel(offset, slot.id),
  },
  items.length
    ? [h('ul', {}, items.map((i) => h('li', {}, `${i.name} `, h('span', { class: 'q' }, `${fmt.quantity(i.quantity)} ${fmt.unit(i.unit)}`)))),
      h('span', { class: 'cell-kcal' }, `${fmt.kcal(kcal)} ${S.kcal}`)]
    : h('span', { class: 'cell-add' }, S.grid.addFood));
}

async function removeSlotAction(slot) {
  const n = slotItemCount(state.plan, slot.id);
  if (n && !(await confirmDialog(format(S.grid.removeMealConfirm, { meal: slotName(slot), n }), { danger: true }))) return;
  removeSlot(state.plan, slot.id);
  if (state.selected?.slotId === slot.id) state.selected = null;
  commit();
}

async function clearDayAction(offset) {
  if (!(await confirmDialog(format(S.grid.clearConfirm, { n: offset + 1 }), { danger: true }))) return;
  delete state.plan.days[offset];
  commit();
}

// Cell panel ----------------------------------------------------------------------------------

let panelEl = null;
let panelQuery = '';
let focusAfterRender = null;

export function openPanel(offset, slotId) {
  state.selected = { offset, slotId };
  panelQuery = '';
  renderGrid();
  renderPanel();
  panelEl?.querySelector('input[type="search"]')?.focus();
}

export function closePanel() {
  const previous = state.selected;
  state.selected = null;
  panelEl?.remove();
  panelEl = null;
  renderGrid();
  if (previous) {
    // Back to the cell that was being edited.
    const label = gridHost.querySelectorAll('.cell');
    const index = state.plan.slots.findIndex((s) => s.id === previous.slotId) * 7 + (previous.offset - state.week * 7);
    label[index]?.focus();
  }
}

function renderPanel() {
  const sel = state.selected;
  const slot = sel && state.plan.slots.find((s) => s.id === sel.slotId);
  if (!sel || !slot || sel.offset >= state.plan.durationDays) {
    panelEl?.remove();
    panelEl = null;
    return;
  }
  const items = getItems(state.plan, sel.offset, slot.id);
  const totals = mealTotals(items);
  const setList = (list) => {
    setItems(state.plan, sel.offset, slot.id, list);
    commit();
  };

  const itemRows = items.map((item, i) => {
    const qty = h('input', {
      class: 'qty', type: 'text', inputmode: 'decimal', value: fmt.quantity(item.quantity),
      'aria-label': format(S.panel.quantity, { name: item.name }),
      dataset: { index: String(i) },
      onchange: (e) => {
        const value = Number(e.target.value.replace(/\s/g, '').replace(',', '.'));
        item.quantity = value;
        e.target.setAttribute('aria-invalid', String(!(value > 0 && value <= LIMITS.maxQuantity)));
        focusAfterRender = null;
        commit();
      },
    });
    return h('div', { class: 'item-row' },
      h('div', {},
        h('div', { class: 'name' }, item.name, item.brand ? h('span', { class: 'muted' }, ` · ${item.brand}`) : null),
        h('div', { class: 'meta' }, format(S.panel.per100, { unit: fmt.unit(item.unit), kcal: fmt.kcal(item.kcalPer100) }), ' · ',
          h('strong', {}, `${fmt.kcal(itemTotals(item).kcal)} ${S.kcal}`))),
      h('div', { class: 'qty-wrap' }, qty, fmt.unit(item.unit)),
      h('div', { class: 'btns' },
        iconButton('up', format(S.panel.moveUp, { name: item.name }), () => {
          const list = [...items];
          [list[i - 1], list[i]] = [list[i], list[i - 1]];
          setList(list);
        }, { disabled: i === 0 }),
        iconButton('down', format(S.panel.moveDown, { name: item.name }), () => {
          const list = [...items];
          [list[i + 1], list[i]] = [list[i], list[i + 1]];
          setList(list);
        }, { disabled: i === items.length - 1 }),
        iconButton('trash', format(S.panel.remove, { name: item.name }), () => setList(items.filter((_, j) => j !== i)))));
  });

  const results = h('ul', { class: 'results', id: 'food-results', role: 'listbox', 'aria-label': S.panel.search });
  const renderResults = () => {
    const found = searchFoods(panelQuery, state.ownIndex, state.referenceIndex, 40, state.synonyms);
    if (panelQuery.trim() && !found.length) {
      results.replaceChildren(h('li', { class: 'small muted', style: 'padding:10px 12px' }, S.panel.noResults));
      return;
    }
    results.replaceChildren(...found.map((food) => h('li', {}, h('button', {
      type: 'button',
      onclick: () => addFood(food),
    },
    h('span', { class: 'r-name' }, food.name, food.brand ? ` · ${food.brand}` : '', food.source === 'own' ? h('span', { class: 'tag', style: 'margin-left:6px' }, S.panel.own) : null),
    h('span', { class: 'r-meta' }, format(S.panel.per100, { unit: fmt.unit(food.unit), kcal: fmt.kcal(food.kcal) }), ' · ',
      format(S.macroLine, { p: nf1.format(food.protein), c: nf1.format(food.carbs), f: nf1.format(food.fat) }))))));
  };
  const search = h('input', {
    type: 'search', id: 'food-search', value: panelQuery, placeholder: S.panel.searchPlaceholder, autocomplete: 'off',
    'aria-controls': 'food-results',
    oninput: (e) => { panelQuery = e.target.value; renderResults(); },
  });
  renderResults();

  const addFood = (food) => {
    const list = [...items, itemFromFood(food, 100)];
    focusAfterRender = list.length - 1;
    panelQuery = '';
    setList(list);
  };

  const body = h('div', { class: 'panel-body stack' },
    items.length ? h('div', {}, itemRows) : h('p', { class: 'muted' }, S.panel.empty),
    items.length
      ? h('button', { type: 'button', class: 'btn-secondary btn-small', onclick: () => actions.copyMealDialog(sel.offset, slot.id) }, S.panel.copyMeal)
      : null,
    h('label', { class: 'field', for: 'food-search' }, S.panel.search, search),
    results,
    h('p', { class: 'attribution' }, S.panel.attribution),
    h('button', { type: 'button', class: 'btn-ghost btn-small', onclick: () => actions.ownFoodsDialog({ addTo: sel, name: panelQuery }) }, S.panel.newOwnFood));

  const panel = h('aside', { class: panelEl ? 'panel' : 'panel entering', role: 'dialog', 'aria-label': format(S.panel.title, { meal: slotName(slot), day: dayLabel(sel.offset) }) },
    h('div', { class: 'panel-head' },
      h('div', { class: 'grow' },
        h('h3', {}, format(S.panel.title, { meal: slotName(slot), day: dayLabel(sel.offset) })),
        h('div', { class: 'small muted' }, fmt.longDate(dateOf(sel.offset))),
        h('div', { style: 'margin-top:4px' }, h('strong', { style: 'color:var(--green-800)' }, `${fmt.kcal(totals.kcal)} ${S.kcal}`), macrosLine(totals))),
      iconButton('close', S.close, closePanel)),
    body);
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !document.querySelector('dialog[open]')) closePanel();
  });

  const hadSearchFocus = document.activeElement?.id === 'food-search';
  if (panelEl) panelEl.replaceWith(panel);
  else document.body.append(panel);
  panelEl = panel;
  if (focusAfterRender !== null) {
    const input = panel.querySelector(`input.qty[data-index="${focusAfterRender}"]`);
    input?.focus();
    input?.select();
    focusAfterRender = null;
  } else if (hadSearchFocus) {
    panel.querySelector('#food-search')?.focus();
  }
}

/** Adds a food to a cell (used after creating an own food from the panel). */
export function addFoodTo(target, food) {
  const list = [...getItems(state.plan, target.offset, target.slotId), itemFromFood(food, 100)];
  focusAfterRender = list.length - 1;
  setItems(state.plan, target.offset, target.slotId, list);
  commit();
}

// Start ---------------------------------------------------------------------------------------

function defaultPlan() {
  return newPlan({ title: S.newPlan.defaultTitle, startDate: addDays(todayIso(), 1), durationDays: 7 });
}

/** The search synonyms are optional: without them the search still works, only without expansions. */
async function loadSynonyms() {
  try {
    const response = await fetch('data/search_synonyms.tsv');
    if (response.ok) state.synonyms = parseSynonymsTsv(await response.text());
  } catch {
    state.synonyms = [];
  }
}

async function loadReference(app) {
  await loadSynonyms();
  try {
    const response = await fetch('data/reference_foods.tsv');
    if (!response.ok) throw new Error(String(response.status));
    state.reference = parseReferenceTsv(await response.text());
    state.referenceIndex = indexFoods(state.reference);
  } catch {
    app.prepend(h('div', { class: 'note error', role: 'alert', style: 'margin-bottom:16px' }, S.loadFailed));
  }
}

async function init() {
  document.title = `NutriLens · ${S.appTitle}`;
  document.documentElement.lang = LOCALE;
  document.getElementById('logo').innerHTML = LOGO_SVG;
  document.getElementById('tagline').textContent = `${S.appTitle} · ${S.tagline}`;
  document.getElementById('help-link').textContent = S.help;

  const app = document.getElementById('app');
  saveOwnFoods(sanitizeOwnFoods(load(KEYS.ownFoods, [])));
  state.templates = Array.isArray(load(KEYS.templates, [])) ? load(KEYS.templates, []) : [];
  state.csvAliases = load(KEYS.csvAliases, {}) ?? {};
  const restored = sanitizePlan(load(KEYS.currentPlan, null));
  state.plan = restored ?? defaultPlan();

  await checkStoredLicense();
  renderLicense();
  const loading = h('p', { class: 'muted' }, S.loading);
  app.append(loading);
  await loadReference(app);
  loading.remove();

  app.append(formHost, toolbar(), gridHost);
  renderForm();
  renderGrid();
  if (restored && Object.keys(restored.days).length) toast(S.drafts.restored);
}

init();
