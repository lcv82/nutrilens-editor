// Small DOM helpers shared by the editor and the licence issuer.

/** Creates an element: h('button', { class: 'x', onclick }, 'text', child). */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key in el && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

/** Downloads [text] as a file. */
export function download(fileName, text, mime = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = h('a', { href: url, download: fileName });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Opens a file picker and resolves with the chosen file's text (or null if cancelled). */
export function pickTextFile(accept) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept });
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      resolve(file ? { name: file.name, size: file.size, text: await file.text() } : null);
    });
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

let toastTimer;
/** A short message at the bottom of the page. */
export function toast(message) {
  document.querySelector('.toast')?.remove();
  const el = h('div', { class: 'toast', role: 'status' }, message);
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 3500);
}

/** Number formatting with the browser locale (pt-PT by default). */
export const numberFormat = (maxDigits = 0) =>
  new Intl.NumberFormat(document.documentElement.lang || 'pt-PT', { maximumFractionDigits: maxDigits });

export const LOGO_SVG = '<svg width="40" height="40" viewBox="0 0 46 46" aria-hidden="true"><circle cx="21" cy="21" r="16" fill="rgba(255,255,255,.08)" stroke="#FFFFFF" stroke-width="3.5"/><path d="M13 27c0-8 6-13 15-13-1 9-6 14-13 14z" fill="#B5F04A"/><path d="M15 27.5c3-4 6-7 10-9" stroke="#0B6A34" stroke-width="1.8" fill="none" stroke-linecap="round"/><path d="M33 33l8 8" stroke="#FFFFFF" stroke-width="4.5" stroke-linecap="round"/></svg>';

const svg = (path) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;

/** Small line icons (decorative: buttons always carry an aria-label). */
export const ICONS = Object.freeze({
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  up: svg('<path d="M12 19V5M5 12l7-7 7 7"/>'),
  down: svg('<path d="M12 5v14M19 12l-7 7-7-7"/>'),
  left: svg('<path d="M15 18l-6-6 6-6"/>'),
  right: svg('<path d="M9 18l6-6-6-6"/>'),
  copy: svg('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/>'),
  scale: svg('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>'),
  trash: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
  edit: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/>'),
  repeat: svg('<path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12"/><path d="M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/>'),
});

/** A button with only an icon: always with an accessible name. */
export function iconButton(icon, label, onclick, extra = {}) {
  const b = h('button', { type: 'button', class: 'icon-btn', 'aria-label': label, title: label, onclick, ...extra });
  b.innerHTML = ICONS[icon];
  return b;
}
