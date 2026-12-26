// Just enough of a browser for the modules under test (see package.json).
const store = new Map<string, string>();

const define = (name: string, value: unknown) =>
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

define('window', globalThis);
define('__VERSION__', '1.2.3');
define('__COMMIT__', '');
define('localStorage', {
  getItem: (key: string) => (store.has(key) ? store.get(key) : null),
  setItem: (key: string, value: string) => void store.set(key, String(value)),
  removeItem: (key: string) => void store.delete(key),
});

// A small document, enough for the element builder and for a toast. Screens are
// not laid out in these tests; they are only built, read and clicked.
class FakeNode {
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  textContent = '';
  className = '';
  attributes: { [name: string]: string } = {};
  listeners: { [name: string]: Array<(...args: any[]) => void> } = {};

  get firstChild(): FakeNode | null {
    return this.childNodes.length ? this.childNodes[0] : null;
  }

  appendChild(child: FakeNode): FakeNode {
    child.parentNode = this;
    this.childNodes.push(child);
    this.notify();
    return child;
  }

  removeChild(child: FakeNode): FakeNode {
    const at = this.childNodes.indexOf(child);
    if (at >= 0) this.childNodes.splice(at, 1);
    child.parentNode = null;
    this.notify();
    return child;
  }

  addEventListener(name: string, listener: (...args: any[]) => void): void {
    (this.listeners[name] = this.listeners[name] || []).push(listener);
  }

  removeEventListener(name: string, listener: (...args: any[]) => void): void {
    this.listeners[name] = (this.listeners[name] || []).filter((item) => item !== listener);
  }

  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
    this.notify();
  }

  getAttribute(name: string): string | null {
    return name in this.attributes ? this.attributes[name] : null;
  }

  /** What a screen does when something changes. */
  notify(): void {}
}

class FakeDocument {
  body = new FakeNode();
  private query = new Map<string, FakeNode>();

  createElement(): FakeNode {
    return new FakeNode();
  }

  createTextNode(text: string): FakeNode {
    const node = new FakeNode();
    node.textContent = text;
    return node;
  }

  querySelector(): FakeNode | null {
    return this.query.get('.toast') || null;
  }
}

define('document', new FakeDocument());
define('requestAnimationFrame', (run: (time: number) => void) => setTimeout(() => run(0), 0));
define('cancelAnimationFrame', (id: number) => clearTimeout(id));
