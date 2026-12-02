// Pure text helpers (no DOM).

/** Lower case, without accents or extra spaces: for search and matching names. */
export function normalize(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** A safe file-name fragment: "João M." → "joao-m". */
export function slugify(text, fallback = 'plano') {
  const slug = normalize(text).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return slug || fallback;
}

/** Fills `{name}` placeholders. */
export function format(template, values = {}) {
  return template.replace(/\{(\w+)\}/g, (m, key) => (key in values ? String(values[key]) : m));
}

/** A CSV cell for Excel (`;` separator). */
export function csvCell(value) {
  const text = String(value ?? '');
  return /[;"\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
