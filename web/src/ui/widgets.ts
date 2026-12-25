// Dialogs, bottom sheets, toasts and form controls.
import { h, type Child } from './dom.ts';
import { icon, type IconName } from './icons.ts';

export interface Layer {
  close(): void;
}

/** A breathing knight over three patient dots, for waits with no end in sight. */
export function waitingMark(): HTMLElement {
  return h(
    'div',
    { class: 'wait-ind', 'aria-hidden': 'true' },
    h('img', { class: 'wait-knight', src: 'pieces/tatiana/wN.svg', alt: '' }),
    h('span', { class: 'wait-dots' }, h('i'), h('i'), h('i')),
  );
}

const layers: Layer[] = [];

/** Android's back button closes the topmost dialog or sheet first. */
export function closeTopLayer(): boolean {
  const top = layers[layers.length - 1];
  if (!top) return false;
  top.close();
  return true;
}

export function closeAllLayers(): void {
  while (closeTopLayer()) {
    // each close() removes itself
  }
}

export function openLayer(kind: 'dialog' | 'sheet', content: Child[], onClose?: () => void): Layer {
  const panel = h('div', { class: kind, role: 'dialog' }, content);
  const backdrop = h('div', { class: 'backdrop backdrop-' + kind }, panel);
  let open = true;
  const layer: Layer = {
    close() {
      if (!open) return;
      open = false;
      layers.splice(layers.indexOf(layer), 1);
      document.body.removeChild(backdrop);
      if (onClose) onClose();
    },
  };
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) layer.close();
  });
  layers.push(layer);
  hideToast(); // an earlier message must not cover the new window
  document.body.appendChild(backdrop);
  return layer;
}

export function confirmDialog(title: string, message: string, ok: string, danger = false): Promise<boolean> {
  return new Promise((resolve) => {
    let answer = false;
    const layer = openLayer(
      'dialog',
      [
        h('h2', null, title),
        message ? h('p', { class: 'muted' }, message) : null,
        h(
          'div',
          { class: 'row end' },
          button('Cancel', () => layer.close(), 'ghost'),
          button(
            ok,
            () => {
              answer = true;
              layer.close();
            },
            danger ? 'danger' : 'primary',
          ),
        ),
      ],
      () => resolve(answer),
    );
  });
}

let toastTimer = 0;

function hideToast(): void {
  const old = document.querySelector('.toast');
  if (old && old.parentNode) old.parentNode.removeChild(old);
}

export function toast(message: string): void {
  hideToast();
  const el = h('div', { class: 'toast', role: 'status' }, message);
  document.body.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    if (el.parentNode) el.parentNode.removeChild(el);
  }, 3500);
}

/** A toast with a button on it, for when the message itself leads somewhere. */
export function toastAction(message: string, label: string, run: () => void): void {
  hideToast();
  const el = h(
    'div',
    { class: 'toast', role: 'status' },
    h('span', null, message),
    h(
      'button',
      {
        class: 'toast-btn',
        type: 'button',
        onclick: () => {
          hideToast();
          clearTimeout(toastTimer);
          run();
        },
      },
      label,
    ),
  );
  document.body.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    if (el.parentNode) el.parentNode.removeChild(el);
  }, 8000);
}

export type ButtonStyle = 'primary' | 'secondary' | 'ghost' | 'danger';

export function button(
  label: string,
  onClick: () => void,
  style: ButtonStyle = 'secondary',
  iconName?: IconName,
): HTMLButtonElement {
  return h(
    'button',
    { class: 'btn btn-' + style, type: 'button', onclick: onClick },
    iconName ? icon(iconName, 20) : null,
    h('span', null, label),
  );
}

export function iconButton(name: IconName, label: string, onClick: () => void): HTMLButtonElement {
  return h('button', { class: 'icon-btn', type: 'button', 'aria-label': label, onclick: onClick }, icon(name));
}

/** A row of choices. Pass `undefined` as `selected` for one-tap action chips. */
export function chips<T>(
  options: Array<{ label: string | Node; value: T }>,
  selected: T | undefined,
  onSelect: (value: T) => void,
): HTMLDivElement {
  const row = h('div', { class: 'chips' });
  options.forEach((option) => {
    const on = selected !== undefined && JSON.stringify(option.value) === JSON.stringify(selected);
    const chip = h('button', { class: 'chip' + (on ? ' on' : ''), type: 'button' }, option.label);
    chip.addEventListener('click', () => {
      if (selected !== undefined) {
        const all = row.querySelectorAll('.chip');
        for (let i = 0; i < all.length; i++) all[i].classList.remove('on');
        chip.classList.add('on');
      }
      onSelect(option.value);
    });
    row.appendChild(chip);
  });
  return row;
}

/** A switch. The note is a second, quieter line for one that needs saying. */
export function toggle(
  label: string,
  checked: boolean,
  onChange: (value: boolean) => void,
  note?: string,
): HTMLLabelElement {
  const input = h('input', { type: 'checkbox', checked });
  input.addEventListener('change', () => onChange(input.checked));
  return h(
    'label',
    { class: 'toggle' },
    h('span', { class: 'toggle-text' }, h('span', null, label), note ? h('small', null, note) : null),
    input,
    h('i', null),
  );
}

export function field(label: string, input: HTMLInputElement): HTMLLabelElement {
  return h('label', { class: 'field' }, h('span', null, label), input);
}

export function textInput(value: string, placeholder: string, maxLength = 24): HTMLInputElement {
  return h('input', {
    type: 'text',
    value,
    placeholder,
    maxlength: maxLength,
    autocomplete: 'off',
    autocorrect: 'off',
    spellcheck: 'false',
  });
}

export function header(title: string, onBack: () => void, right?: Child): HTMLElement {
  return h(
    'header',
    { class: 'bar' },
    iconButton('back', 'Back', onBack),
    h('h1', null, title),
    h('div', { class: 'bar-right' }, right || null),
  );
}

export function section(title: string, ...content: Child[]): HTMLElement {
  return h('section', { class: 'section' }, h('h2', null, title), content);
}

/** Settings of one kind inside a section, named in a quiet line. */
export function group(name: string, ...content: Child[]): HTMLElement {
  return h('div', { class: 'group' }, h('h3', { class: 'group-name' }, name), content);
}
