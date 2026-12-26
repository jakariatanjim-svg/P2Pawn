// The app used to open its page from a file address and now opens it from its
// own https address, which is a different origin: everything saved under the
// old one — settings, saved games, history, friends, puzzle progress — is
// invisible from the new one. The old page copies the lot into the app's
// preferences on the first launch after the change, and this puts it back.
//
// Imported first in main.ts so it runs before any screen reads the store.
import { takeStorageImport } from './platform.ts';

const json = takeStorageImport();

if (json) {
  try {
    const saved = JSON.parse(json) as { [key: string]: unknown };
    Object.keys(saved).forEach((key) => {
      const value = saved[key];
      // Never overwrite something the new origin already has.
      if (typeof value === 'string' && window.localStorage.getItem(key) === null) {
        window.localStorage.setItem(key, value);
      }
    });
  } catch (error) {
    // An unreadable old store is not worth failing the app over.
  }
}
