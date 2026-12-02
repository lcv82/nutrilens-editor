// Everything the editor keeps in this browser (localStorage). Nothing leaves the computer.
const PREFIX = 'nutrilens.editor.';
export const KEYS = Object.freeze({
  license: 'license',
  ownFoods: 'ownFoods',
  templates: 'templates',
  currentPlan: 'currentPlan',
  csvAliases: 'csvAliases',
});

export function load(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/** False when the browser refused (quota full or storage disabled). */
export function save(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function remove(key) {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    /* nothing to do */
  }
}
