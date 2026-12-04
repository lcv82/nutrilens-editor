// The editor features behind the toolbar and the grid menus.
import { S } from '../strings.js';
import { TRUSTED_KEYS } from '../keys.js';
import { todayIso, verifyLicense } from '../license.js';
import {
  addCustomSlot, addDays, addStandardSlot, AT_START, dayTotals, defaultSlots, draftText, DURATION_PRESETS, filledOffsets, LIMITS,
  mergeTemplates, newPlan, planAverage, planFileName, planFileText, planFromTemplate, readDraft, readTemplates,
  templatesText, toTemplate, validatePlan, weekday,
} from '../plan-model.js';
import { copyDay, copyMeal, filledDaysAfterWeek, repeatWeek } from '../copy.js';
import { scaleDay, scalePlan } from '../scale.js';
import { applyCsv, csvTemplate, readPlanCsv, unresolvedFoods } from '../csv.js';
import { findExactFood, newOwnFood, sanitizeOwnFoods, searchFoods, searchKey, validateOwnFood } from '../foods.js';
import { format, slugify } from '../text.js';
import { confirmDialog, errorBox, openDialog } from './dialogs.js';
import { download, h, iconButton, pickTextFile, toast } from './dom.js';
import {
  addFoodTo, commit, dateOf, dayLabel, fmt, licenseCanExport, macrosLine, saveCsvAliases, saveOwnFoods, saveTemplates,
  setPlan, slotName, state,
} from './app.js';

const JSON_MIME = 'application/json';

// New plan, drafts ----------------------------------------------------------------------------

export function newPlanDialog() {
  const title = h('input', { id: 'np-title', value: S.newPlan.defaultTitle, maxlength: LIMITS.maxTitle, autocomplete: 'off' });
  const client = h('input', { id: 'np-client', maxlength: LIMITS.maxClientLabel, placeholder: S.plan.clientPlaceholder, autocomplete: 'off' });
  const start = h('input', { id: 'np-start', type: 'date', value: addDays(todayIso(), 1) });
  const duration = h('select', { id: 'np-duration' },
    DURATION_PRESETS.map((n) => h('option', { value: String(n), selected: n === 30 }, format(S.plan.durationDays, { n }))));
  const source = h('select', { id: 'np-source' },
    h('option', { value: '' }, S.newPlan.blank),
    state.templates.map((t) => h('option', { value: t.id }, format(S.newPlan.template, { name: t.name, n: t.durationDays }))));
  const errors = h('div');
  openDialog({
    title: S.newPlan.title,
    body: [
      h('div', { class: 'note warn' }, S.newPlan.replaceWarning, ' ',
        h('button', { type: 'button', class: 'btn-ghost btn-small', onclick: saveDraft }, S.newPlan.saveDraftFirst)),
      h('label', { class: 'field', for: 'np-source' }, S.newPlan.from, source),
      state.templates.length ? h('p', { class: 'small muted' }, S.newPlan.templateHint) : null,
      h('div', { class: 'row' },
        h('label', { class: 'field grow', for: 'np-title' }, S.plan.title, title),
        h('label', { class: 'field grow', for: 'np-client' }, S.plan.client, client)),
      h('div', { class: 'row' },
        h('label', { class: 'field', for: 'np-start' }, S.plan.startDate, start),
        h('label', { class: 'field', for: 'np-duration' }, S.plan.duration, duration)),
      errors,
    ],
    actions: [
      { label: S.cancel, class: 'btn-ghost' },
      {
        label: S.newPlan.create,
        class: 'btn-primary',
        onClick: () => {
          if (!start.value) {
            errors.replaceChildren(errorBox([S.validation.startDate]));
            return false;
          }
          const fields = {
            title: title.value.trim() || S.newPlan.defaultTitle,
            clientLabel: client.value.trim(),
            startDate: start.value,
            durationDays: Number(duration.value),
          };
          const template = state.templates.find((t) => t.id === source.value);
          setPlan(template ? planFromTemplate(template, fields) : newPlan(fields));
          return true;
        },
      },
    ],
  });
  // Choosing a template suggests its name as the title.
  source.addEventListener('change', () => {
    const template = state.templates.find((t) => t.id === source.value);
    if (template) title.value = template.name;
  });
}

export function saveDraft() {
  const plan = state.plan;
  const file = `rascunho-${slugify(plan.clientLabel || plan.title)}-${plan.startDate}.nutrilens-draft`;
  download(file, draftText(plan), JSON_MIME);
  toast(format(S.drafts.saved, { file }));
}

export async function openDraft() {
  const file = await pickTextFile('.nutrilens-draft,application/json');
  if (!file) return;
  const plan = file.size < 8 * 1024 * 1024 ? readDraft(file.text) : null;
  if (!plan) {
    toast(S.drafts.invalidFile);
    return;
  }
  if (filledOffsets(state.plan).length && !(await confirmDialog(S.drafts.openConfirm))) return;
  setPlan(plan);
  toast(format(S.drafts.opened, { title: plan.title }));
}

// Meals (rows) --------------------------------------------------------------------------------

export function addMealDialog() {
  const missing = defaultSlots().filter((d) => !state.plan.slots.some((s) => s.id === d.id));
  const name = h('input', { id: 'meal-name', maxlength: LIMITS.maxCustomName, placeholder: S.addMeal.customPlaceholder, autocomplete: 'off' });
  const last = state.plan.slots.at(-1)?.id ?? AT_START;
  const position = h('select', { id: 'meal-position' },
    h('option', { value: AT_START }, S.addMeal.atStart),
    state.plan.slots.map((s) => h('option', { value: s.id, selected: s.id === last }, format(S.addMeal.after, { meal: slotName(s) }))));
  const errors = h('div');
  openDialog({
    title: S.addMeal.title,
    body: [
      missing.length ? h('div', { class: 'stack' },
        h('strong', {}, S.addMeal.standard),
        h('div', { class: 'toolbar' }, missing.map((m) => h('button', {
          type: 'button', class: 'btn-secondary',
          onclick: (e) => {
            addStandardSlot(state.plan, m.type);
            commit();
            e.target.closest('dialog').close();
          },
        }, S.meals[m.type])))) : null,
      h('strong', {}, S.addMeal.custom),
      h('p', { class: 'small muted' }, S.addMeal.customHint),
      h('label', { class: 'field', for: 'meal-name' }, S.addMeal.nameLabel, name),
      h('label', { class: 'field', for: 'meal-position' }, S.addMeal.positionLabel, position),
      errors,
    ],
    actions: [
      { label: S.cancel, class: 'btn-ghost' },
      {
        label: S.add,
        class: 'btn-primary',
        onClick: () => {
          const value = name.value.trim();
          const problem = !value ? S.addMeal.nameMissing : value.length > LIMITS.maxCustomName ? S.addMeal.nameTooLong : null;
          if (problem) {
            errors.replaceChildren(errorBox([problem]));
            return false;
          }
          if (!addCustomSlot(state.plan, value, position.value)) {
            errors.replaceChildren(errorBox([S.addMeal.full]));
            return false;
          }
          commit();
          return true;
        },
      },
    ],
  });
  name.focus();
}

export function renameSlotDialog(slot) {
  const name = h('input', { id: 'meal-rename', value: slot.customName ?? '', maxlength: LIMITS.maxCustomName, autocomplete: 'off' });
  const errors = h('div');
  openDialog({
    title: S.addMeal.renameTitle,
    body: [h('label', { class: 'field', for: 'meal-rename' }, S.addMeal.nameLabel, name), errors],
    actions: [
      { label: S.cancel, class: 'btn-ghost' },
      {
        label: S.save,
        class: 'btn-primary',
        onClick: () => {
          const value = name.value.trim();
          if (!value) {
            errors.replaceChildren(errorBox([S.addMeal.nameMissing]));
            return false;
          }
          slot.customName = value;
          commit();
          return true;
        },
      },
    ],
  });
  name.select();
}

// Copy, repeat, scale -------------------------------------------------------------------------

/**
 * Dialog to choose the days of the plan (except [from]) with shortcut buttons. [shortcuts] are
 * `[label, (offset) => checked]` pairs shown before "Todos"/"Nenhum"; [onApply] gets the offsets.
 */
function dayPickerDialog({ title, intro, from, shortcuts, onApply }) {
  const plan = state.plan;
  const boxes = [];
  const picker = h('div', { class: 'day-picker' });
  for (let o = 0; o < plan.durationDays; o++) {
    if (o === from) continue;
    const box = h('input', { type: 'checkbox', value: String(o), id: `copy-${o}` });
    boxes.push(box);
    picker.append(h('label', { class: 'checkbox', for: `copy-${o}` }, box, `${dayLabel(o)} · ${fmt.dayHeader(dateOf(o))}`));
  }
  const set = (predicate) => boxes.forEach((b) => { b.checked = predicate(Number(b.value)); });
  const errors = h('div');
  openDialog({
    title,
    wide: true,
    body: [
      h('p', {}, intro),
      h('div', { class: 'toolbar' },
        shortcuts.map(([label, predicate]) => h('button', { type: 'button', class: 'btn-secondary btn-small', onclick: () => set(predicate) }, label)),
        h('button', { type: 'button', class: 'btn-secondary btn-small', onclick: () => set(() => true) }, S.copyDay.all),
        h('button', { type: 'button', class: 'btn-ghost btn-small', onclick: () => set(() => false) }, S.copyDay.none)),
      picker,
      errors,
    ],
    actions: [
      { label: S.cancel, class: 'btn-ghost' },
      {
        label: S.apply,
        class: 'btn-primary',
        onClick: () => {
          const targets = boxes.filter((b) => b.checked).map((b) => Number(b.value));
          if (!targets.length) {
            errors.replaceChildren(errorBox([S.copyDay.nothing]));
            return false;
          }
          onApply(targets);
          return true;
        },
      },
    ],
  });
}

const sameWeekdayAs = (from) => (o) => weekday(dateOf(o)) === weekday(dateOf(from));

export function copyDayDialog(from) {
  dayPickerDialog({
    title: format(S.copyDay.title, { n: from + 1 }),
    intro: format(S.copyDay.intro, { n: from + 1 }),
    from,
    shortcuts: [[S.copyDay.sameWeekday, sameWeekdayAs(from)]],
    onApply: (targets) => {
      const n = copyDay(state.plan, from, targets);
      commit();
      toast(format(S.copyDay.copied, { n }));
    },
  });
}

/** Copies one meal of day [from] to other days (e.g. only Monday to Friday). */
export function copyMealDialog(from, slotId) {
  const slot = state.plan.slots.find((s) => s.id === slotId);
  if (!slot) return;
  const meal = slotName(slot);
  const isWeekend = (o) => [0, 6].includes(weekday(dateOf(o)));
  dayPickerDialog({
    title: format(S.copyMeal.title, { meal, n: from + 1 }),
    intro: format(S.copyMeal.intro, { meal, n: from + 1 }),
    from,
    shortcuts: [
      [S.copyMeal.weekdays, (o) => !isWeekend(o)],
      [S.copyMeal.weekend, isWeekend],
      [S.copyDay.sameWeekday, sameWeekdayAs(from)],
    ],
    onApply: (targets) => {
      const n = copyMeal(state.plan, from, slotId, targets);
      commit();
      toast(format(S.copyMeal.copied, { meal, n }));
    },
  });
}

export async function repeatWeekAction(weekIndex) {
  const filled = filledDaysAfterWeek(state.plan, weekIndex);
  if (!(await confirmDialog(format(S.grid.repeatConfirm, { filled }), { danger: filled > 0 }))) return;
  const written = repeatWeek(state.plan, weekIndex);
  commit();
  toast(format(S.grid.repeated, { n: written.length }));
}

/** [offset] null = the whole plan. */
export function scaleDialog(offset) {
  const plan = state.plan;
  const avg = planAverage(plan).kcal;
  const dayKcal = offset === null ? 0 : dayTotals(plan, offset).kcal;
  const target = h('input', { id: 'scale-target', type: 'number', min: 500, max: 6000, step: 10, value: String(Math.round((offset === null ? avg : dayKcal) || 2000)) });
  const scopeDay = h('input', { type: 'radio', name: 'scale-scope', id: 'scope-day', checked: offset !== null, disabled: offset === null });
  const scopePlan = h('input', { type: 'radio', name: 'scale-scope', id: 'scope-plan', checked: offset === null });
  const errors = h('div');
  openDialog({
    title: S.scale.title,
    body: [
      h('p', { class: 'small muted' }, S.scale.intro),
      h('label', { class: 'field', for: 'scale-target' }, S.scale.target, target),
      offset !== null ? h('label', { class: 'checkbox', for: 'scope-day' }, scopeDay, format(S.scale.scopeDay, { n: offset + 1, kcal: fmt.kcal(dayKcal) })) : null,
      h('label', { class: 'checkbox', for: 'scope-plan' }, scopePlan, format(S.scale.scopePlan, { kcal: fmt.kcal(avg) })),
      errors,
    ],
    actions: [
      { label: S.cancel, class: 'btn-ghost' },
      {
        label: S.apply,
        class: 'btn-primary',
        onClick: () => {
          const kcal = Number(target.value);
          if (!(kcal >= 500 && kcal <= 6000)) {
            errors.replaceChildren(errorBox([S.scale.invalid]));
            return false;
          }
          if (scopeDay.checked && offset !== null) {
            if (!scaleDay(plan, offset, kcal)) {
              errors.replaceChildren(errorBox([S.scale.emptyDay]));
              return false;
            }
            commit();
            toast(format(S.scale.doneDay, { kcal: fmt.kcal(dayTotals(plan, offset).kcal) }));
          } else {
            const result = scalePlan(plan, kcal);
            commit();
            toast(format(S.scale.donePlan, { n: result.days, min: fmt.kcal(result.min), max: fmt.kcal(result.max) }));
          }
          return true;
        },
      },
    ],
  });
  target.select();
}

// Templates -----------------------------------------------------------------------------------

export function templatesDialog() {
  const list = h('div');
  const name = h('input', { id: 'tpl-name', placeholder: S.templates.namePlaceholder, maxlength: LIMITS.maxTitle, autocomplete: 'off' });
  const errors = h('div');
  const renderList = () => {
    if (!state.templates.length) {
      list.replaceChildren(h('p', { class: 'muted' }, S.templates.empty));
      return;
    }
    list.replaceChildren(h('table', { class: 'list' }, h('tbody', {},
      [...state.templates].sort((a, b) => a.name.localeCompare(b.name)).map((t) => h('tr', {},
        h('td', {}, h('strong', {}, t.name), h('div', { class: 'small muted' },
          `${format(S.templates.days, { n: t.durationDays })} · ${format(S.templates.savedAt, { date: fmt.longDate(t.savedAt.slice(0, 10)) })}`)),
        h('td', { class: 'num' }, iconButton('trash', `${S.delete} ${t.name}`, async () => {
          if (!(await confirmDialog(format(S.templates.deleteConfirm, { name: t.name }), { danger: true }))) return;
          saveTemplates(state.templates.filter((x) => x.id !== t.id));
          renderList();
        })))))));
  };
  renderList();
  const saveCurrent = async () => {
    const value = name.value.trim();
    if (!value) {
      errors.replaceChildren(errorBox([S.templates.nameMissing]));
      return;
    }
    errors.replaceChildren();
    const existing = state.templates.find((t) => searchKey(t.name) === searchKey(value));
    if (existing && !(await confirmDialog(format(S.templates.replaceConfirm, { name: existing.name })))) return;
    const template = toTemplate(state.plan, value);
    if (existing) template.id = existing.id;
    if (saveTemplates([...state.templates.filter((t) => t.id !== template.id), template])) {
      toast(format(S.templates.saved, { name: value }));
      name.value = '';
      renderList();
    }
  };
  const exportAll = () => download(`modelos-nutrilens-${todayIso()}.nutrilens-templates`, templatesText(state.templates), JSON_MIME);
  const importFile = async () => {
    const file = await pickTextFile('.nutrilens-templates,application/json');
    if (!file) return;
    const imported = readTemplates(file.text);
    if (!imported) {
      toast(S.templates.invalidFile);
      return;
    }
    if (saveTemplates(mergeTemplates(state.templates, imported))) {
      toast(format(S.templates.imported, { n: imported.length }));
      renderList();
    }
  };
  openDialog({
    title: S.templates.title,
    wide: true,
    body: [
      h('p', { class: 'small muted' }, S.templates.intro),
      h('div', { class: 'row' },
        h('label', { class: 'field grow', for: 'tpl-name' }, S.templates.nameLabel, name),
        h('button', { type: 'button', class: 'btn-primary', onclick: saveCurrent }, S.templates.saveCurrent)),
      errors,
      list,
    ],
    actions: [
      { label: S.templates.import, onClick: () => { importFile(); return false; } },
      { label: S.templates.exportAll, onClick: () => { exportAll(); return false; } },
      { label: S.close, class: 'btn-ghost' },
    ],
  });
}

// Own foods -----------------------------------------------------------------------------------

/** [options.addTo] = `{ offset, slotId }`: a food created here is also added to that cell. */
export function ownFoodsDialog(options = {}) {
  let query = '';
  const list = h('div');
  const formHost = h('div');
  const renderList = () => {
    const foods = query.trim() ? searchFoods(query, state.ownIndex, [], 500, state.synonyms) : [...state.ownFoods].sort((a, b) => a.name.localeCompare(b.name));
    if (!state.ownFoods.length) {
      list.replaceChildren(h('p', { class: 'muted' }, S.foods.empty));
      return;
    }
    list.replaceChildren(h('table', { class: 'list' }, h('tbody', {}, foods.map((f) => h('tr', {},
      h('td', {}, h('strong', {}, f.name), f.brand ? h('span', { class: 'muted' }, ` · ${f.brand}`) : null,
        h('div', { class: 'small muted' }, format(S.panel.per100, { unit: fmt.unit(f.unit), kcal: fmt.kcal(f.kcal) }), ' · ',
          format(S.macroLine, { p: fmt.grams(f.protein), c: fmt.grams(f.carbs), f: fmt.grams(f.fat) }))),
      h('td', { class: 'num' },
        iconButton('edit', `${S.edit} ${f.name}`, () => showForm(f)),
        iconButton('trash', `${S.delete} ${f.name}`, async () => {
          if (!(await confirmDialog(format(S.foods.deleteConfirm, { name: f.name }), { danger: true }))) return;
          saveOwnFoods(state.ownFoods.filter((x) => x.id !== f.id));
          renderList();
        })))))));
  };

  const showForm = (food = null) => {
    const v = food ?? { name: options.name ?? '', brand: '', unit: 'GRAM', kcal: '', protein: '', carbs: '', fat: '' };
    const field = (id, label, input) => h('label', { class: 'field', for: id }, label, input);
    const num = (id, value) => h('input', { id, type: 'text', inputmode: 'decimal', value: value === '' ? '' : fmt.grams(value), style: 'width:120px' });
    const name = h('input', { id: 'of-name', value: v.name, maxlength: LIMITS.maxItemName, autocomplete: 'off' });
    const brand = h('input', { id: 'of-brand', value: v.brand ?? '', maxlength: LIMITS.maxBrand, autocomplete: 'off' });
    const unit = h('select', { id: 'of-unit' },
      h('option', { value: 'GRAM', selected: v.unit === 'GRAM' }, S.foods.unitGram),
      h('option', { value: 'MILLILITER', selected: v.unit === 'MILLILITER' }, S.foods.unitMilliliter));
    const kcal = num('of-kcal', v.kcal);
    const protein = num('of-protein', v.protein);
    const carbs = num('of-carbs', v.carbs);
    const fat = num('of-fat', v.fat);
    const errors = h('div');
    const parse = (input) => (input.value.trim() === '' ? NaN : Number(input.value.replace(/\s/g, '').replace(',', '.')));
    const submit = () => {
      const fields = { name: name.value, brand: brand.value, unit: unit.value, kcal: parse(kcal), protein: parse(protein), carbs: parse(carbs), fat: parse(fat) };
      const problems = validateOwnFood(fields);
      if (problems.length) {
        errors.replaceChildren(errorBox(problems.map((p) => S.foodErrors[p])));
        return;
      }
      const saved = food ? { ...newOwnFood(fields), id: food.id } : newOwnFood(fields);
      saveOwnFoods([...state.ownFoods.filter((f) => f.id !== saved.id), saved]);
      toast(S.foods.saved);
      formHost.replaceChildren();
      renderList();
      if (!food && options.addTo) {
        addFoodTo(options.addTo, saved);
        formHost.closest('dialog')?.close();
      }
    };
    // The "per 100 g/ml" legend follows the unit chosen in the form.
    const per100 = h('strong', { class: 'small', 'aria-live': 'polite' }, format(S.foods.per100, { unit: fmt.unit(unit.value) }));
    unit.addEventListener('change', () => {
      per100.textContent = format(S.foods.per100, { unit: fmt.unit(unit.value) });
    });
    formHost.replaceChildren(h('div', { class: 'card stack', style: 'box-shadow:none;border:1.5px solid var(--line)' },
      h('h3', {}, food ? S.foods.editFood : S.foods.newFood),
      h('div', { class: 'row' }, field('of-name', S.foods.name, name), field('of-brand', S.foods.brand, brand), field('of-unit', S.foods.unit, unit)),
      per100,
      h('div', { class: 'row' }, field('of-kcal', S.foods.kcal, kcal), field('of-protein', S.foods.protein, protein), field('of-carbs', S.foods.carbs, carbs), field('of-fat', S.foods.fat, fat)),
      errors,
      h('div', { class: 'toolbar' },
        h('button', { type: 'button', class: 'btn-primary', onclick: submit }, S.save),
        h('button', { type: 'button', class: 'btn-ghost', onclick: () => formHost.replaceChildren() }, S.cancel))));
    name.focus();
  };

  const exportFoods = () => download(`alimentos-nutrilens-${todayIso()}.nutrilens-foods`, JSON.stringify({ format: 'nutrilens-foods', version: 1, foods: state.ownFoods }), JSON_MIME);
  const importFoods = async () => {
    const file = await pickTextFile('.nutrilens-foods,application/json');
    if (!file) return;
    let foods = null;
    try {
      const obj = JSON.parse(file.text);
      if (obj?.format === 'nutrilens-foods') foods = sanitizeOwnFoods(obj.foods);
    } catch {
      foods = null;
    }
    if (!foods) {
      toast(S.foods.invalidFile);
      return;
    }
    const byId = new Map(state.ownFoods.map((f) => [f.id, f]));
    foods.forEach((f) => byId.set(f.id, f));
    saveOwnFoods([...byId.values()]);
    toast(format(S.foods.imported, { n: foods.length }));
    renderList();
  };

  renderList();
  openDialog({
    title: S.foods.title,
    wide: true,
    body: [
      h('p', { class: 'small muted' }, S.foods.intro),
      h('div', { class: 'toolbar' },
        h('input', { type: 'search', 'aria-label': S.foods.search, placeholder: S.foods.search, oninput: (e) => { query = e.target.value; renderList(); } }),
        h('span', { class: 'spacer' }),
        h('button', { type: 'button', class: 'btn-primary', onclick: () => showForm() }, S.foods.newFood)),
      formHost,
      list,
    ],
    actions: [
      { label: S.foods.import, onClick: () => { importFoods(); return false; } },
      { label: S.foods.export, onClick: () => { exportFoods(); return false; } },
      { label: S.close, class: 'btn-ghost' },
    ],
  });
  if (options.addTo) showForm();
}

// CSV -----------------------------------------------------------------------------------------

export function csvDialog() {
  const report = h('div', { class: 'stack' });
  const choose = async () => {
    const file = await pickTextFile('.csv,text/csv,text/plain');
    if (!file) return;
    const { lines, errors } = readPlanCsv(file.text);
    report.replaceChildren(errorBox(errors.map((e) => format(S.csv.errors[e.code], { row: e.row })), S.csv.errorsTitle) ?? '');
    if (!lines.length) {
      report.append(errorBox([S.csv.nothing]));
      return;
    }
    resolveAndImport(lines, close);
  };
  const { close } = openDialog({
    title: S.csv.title,
    body: [
      h('p', {}, S.csv.intro),
      h('pre', {}, csvTemplate(S.csv.header).replace(/^﻿/, '').split('\r\n').slice(0, 4).join('\n')),
      h('div', { class: 'toolbar' },
        h('button', { type: 'button', class: 'btn-primary', onclick: choose }, S.csv.choose),
        h('button', { type: 'button', class: 'btn-secondary', onclick: () => download('modelo-plano.csv', csvTemplate(S.csv.header), 'text/csv;charset=utf-8') }, S.csv.example)),
      report,
    ],
    actions: [{ label: S.close, class: 'btn-ghost' }],
  });
}

function resolveAndImport(lines, closeCsvDialog) {
  const chosen = new Map(); // searchKey(name) → food
  const resolve = (name) => {
    const key = searchKey(name);
    if (chosen.has(key)) return chosen.get(key);
    const alias = state.csvAliases[key];
    const fromAlias = alias && (state.ownFoods.find((f) => f.id === alias) ?? state.reference.find((f) => f.id === alias));
    return fromAlias ?? findExactFood(name, state.ownFoods, state.reference);
  };
  const missing = unresolvedFoods(lines, resolve);
  const finish = () => {
    const aliases = { ...state.csvAliases };
    chosen.forEach((food, key) => { aliases[key] = food.id; });
    saveCsvAliases(aliases);
    const added = applyCsv(state.plan, lines, resolve);
    const days = new Set(lines.filter((l) => resolve(l.food)).map((l) => l.day)).size;
    state.week = 0;
    commit({ form: true });
    toast(format(S.csv.done, { n: added, days }));
  };
  if (!missing.length) {
    closeCsvDialog();
    finish();
    return;
  }

  const rows = missing.map((name) => {
    const status = h('span', { class: 'small muted' }, S.csv.resolveNone);
    const results = h('ul', { class: 'results' });
    const search = h('input', {
      type: 'search', value: name, 'aria-label': name,
      oninput: (e) => renderResults(e.target.value),
    });
    const renderResults = (q) => {
      results.replaceChildren(...searchFoods(q, state.ownIndex, state.referenceIndex, 8, state.synonyms).map((food) => h('li', {}, h('button', {
        type: 'button',
        onclick: () => {
          chosen.set(searchKey(name), food);
          status.textContent = format(S.csv.chosen, { name: food.name });
          status.className = 'tag';
          results.replaceChildren();
        },
      }, h('span', { class: 'r-name' }, food.name, food.brand ? ` · ${food.brand}` : ''),
      h('span', { class: 'r-meta' }, format(S.panel.per100, { unit: fmt.unit(food.unit), kcal: fmt.kcal(food.kcal) }))))));
    };
    renderResults(name);
    return h('div', { class: 'card stack', style: 'box-shadow:none;border:1.5px solid var(--line);margin:0 0 10px' },
      h('div', { class: 'row' }, h('strong', { class: 'grow' }, `"${name}"`), status), search, results);
  });

  closeCsvDialog();
  openDialog({
    title: S.csv.resolveTitle,
    wide: true,
    body: [h('p', {}, S.csv.resolveIntro), h('p', { class: 'small muted' }, S.csv.resolveSkip), rows],
    actions: [
      { label: S.cancel, class: 'btn-ghost' },
      { label: format(S.csv.import, { n: lines.length }), class: 'btn-primary', onClick: finish },
    ],
  });
}

// Export --------------------------------------------------------------------------------------

function validationMessages(plan) {
  return validatePlan(plan).map((e) => {
    const slot = plan.slots.find((s) => s.id === e.slotId);
    return format(S.validation[e.code], { day: e.day, meal: slot ? slotName(slot) : '', item: e.item ?? '' });
  });
}

export async function exportDialog() {
  const plan = state.plan;
  // The licence date is checked again now: the page may have been open since yesterday.
  if (state.license) Object.assign(state.license, await verifyLicense(state.license.license, TRUSTED_KEYS, todayIso()));
  const l = state.license;
  const blockers = [];
  if (!l) blockers.push(S.export.noLicense);
  else if (l.status === 'expired') blockers.push(format(S.export.expired, { date: fmt.longDate(l.info.validUntil) }));
  else if (l.status === 'not-yet-valid') blockers.push(format(S.export.notYetValid, { date: fmt.longDate(l.info.validFrom) }));
  const problems = validationMessages(plan);

  if (blockers.length || problems.length || !licenseCanExport()) {
    openDialog({
      title: S.export.blockedTitle,
      body: [
        blockers.length ? h('div', { class: 'note warn' }, blockers.map((b) => h('p', {}, b)), h('p', {}, S.license.contact)) : null,
        errorBox(problems, S.validation.title),
      ],
      actions: [{ label: S.close, class: 'btn-ghost' }],
    });
    return;
  }

  const offsets = filledOffsets(plan);
  const avg = planAverage(plan);
  const today = todayIso();
  const notes = [];
  if (plan.startDate < today) notes.push(S.export.pastDays);
  const lastDay = dateOf(plan.durationDays - 1);
  if (l.info.validUntil < lastDay) notes.push(format(S.export.licenseEndsSoon, { date: fmt.longDate(l.info.validUntil) }));

  const done = h('div');
  const doExport = () => {
    const file = planFileName(plan);
    download(file, planFileText(plan, l.license), 'application/vnd.nutrilens.plan+json');
    done.replaceChildren(
      h('div', { class: 'note' }, format(S.export.done, { file })),
      h('h3', {}, S.export.sendTitle),
      h('ol', {}, S.export.sendSteps.map((s) => h('li', {}, s))),
      h('p', { class: 'small muted' }, S.export.updateHint));
    return false;
  };
  openDialog({
    title: S.export.title,
    body: [
      h('p', {}, format(S.export.summary, {
        days: offsets.length,
        start: fmt.longDate(plan.startDate),
        end: fmt.longDate(lastDay),
        kcal: fmt.kcal(avg.kcal),
      })),
      macrosLine(avg),
      notes.length ? h('div', { class: 'note warn' }, h('ul', {}, notes.map((n) => h('li', {}, n)))) : null,
      done,
    ],
    actions: [
      { label: S.close, class: 'btn-ghost' },
      { label: S.export.download, class: 'btn-primary', onClick: doExport },
    ],
  });
}
