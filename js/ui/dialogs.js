// Modal dialogs on top of <dialog>: focus is trapped and Esc closes them.
import { S } from '../strings.js';
import { h, iconButton } from './dom.js';

/**
 * Opens a dialog. [actions] are `{ label, class, onClick(close) }`; returning false from onClick
 * keeps the dialog open. Returns `{ dialog, close }`.
 */
export function openDialog({ title, body, actions = [], wide = false, onClose }) {
  const dialog = h('dialog', { class: wide ? 'wide' : '', 'aria-label': title });
  const close = () => {
    if (!dialog.open) return;
    dialog.close();
  };
  dialog.addEventListener('close', () => {
    dialog.remove();
    onClose?.();
  });
  const foot = h('div', { class: 'dialog-foot' },
    actions.map((a) => h('button', {
      type: 'button',
      class: a.class ?? 'btn-secondary',
      onclick: async () => {
        const keep = await a.onClick?.(close);
        if (keep !== false) close();
      },
    }, a.label)));
  dialog.append(
    h('div', { class: 'dialog-head' }, h('h2', {}, title), iconButton('close', S.close, close)),
    h('div', { class: 'dialog-body stack' }, body),
    actions.length ? foot : null,
  );
  document.body.append(dialog);
  dialog.showModal();
  // Start on the first field rather than on the close button.
  dialog.querySelector('.dialog-body input:not([type="checkbox"]):not([type="radio"]), .dialog-body select')?.focus();
  return { dialog, close };
}

/** Resolves true when the user confirms. */
export function confirmDialog(message, { confirmLabel = S.confirm, danger = false } = {}) {
  return new Promise((resolve) => {
    let answer = false;
    openDialog({
      title: S.confirm,
      body: h('p', {}, message),
      actions: [
        { label: S.cancel, class: 'btn-ghost' },
        { label: confirmLabel, class: danger ? 'btn-danger' : 'btn-primary', onClick: () => { answer = true; } },
      ],
      onClose: () => resolve(answer),
    });
  });
}

/** An error box for a list of messages (or nothing when the list is empty). */
export function errorBox(messages, title) {
  if (!messages.length) return null;
  return h('div', { class: 'note error', role: 'alert' },
    title ? h('strong', {}, title) : null,
    h('ul', {}, messages.map((m) => h('li', {}, m))));
}
