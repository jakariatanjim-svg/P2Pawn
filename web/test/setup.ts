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
