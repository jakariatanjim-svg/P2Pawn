// A tiny element builder. Uses only DOM calls that old WebViews have.

export type Child = Node | string | null | undefined | false;
export type Children = Array<Child | Child[]>;

export function add(parent: Node, children: Children): void {
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (Array.isArray(child)) add(parent, child);
    else if (typeof child === 'string') parent.appendChild(document.createTextNode(child));
    else if (child) parent.appendChild(child);
  }
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: { [key: string]: any } | null,
  ...children: Children
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    Object.keys(attrs).forEach((key) => {
      const value = attrs[key];
      if (value === null || value === undefined || value === false) return;
      if (key.indexOf('on') === 0) el.addEventListener(key.slice(2), value);
      else if (key === 'class') el.className = value;
      else if (key === 'value' || key === 'checked' || key === 'disabled') (el as any)[key] = value;
      else el.setAttribute(key, value === true ? '' : String(value));
    });
  }
  add(el, children);
  return el;
}

export function clear(el: Node): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

export function fill(el: Node, ...children: Children): void {
  clear(el);
  add(el, children);
}

export function setText(el: Node, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}
