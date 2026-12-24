// In-app updates from this project's GitHub releases. The routine check reads
// the release feed on github.com, so it never counts against the REST API
// limit. The API is called only when the feed shows a newer release, and its
// result is kept on this device. Android only installs an update signed with
// the same key, so a tampered download is refused.
import { APP_VERSION, http, installUpdate, isApp, onNative } from './platform.ts';
import { readJson, removeKey, writeJson } from './store.ts';
import { fill, h, setText } from '../ui/dom.ts';
import { button } from '../ui/widgets.ts';

const FEED = 'https://github.com/jakariatanjim-svg/P2Pawn/releases.atom';
const API = 'https://api.github.com/repos/jakariatanjim-svg/P2Pawn/releases/tags/';
const KEY = 'p2pawn.update.v1';

export interface Release {
  version: string;
  /** Null while the release has no APK yet. */
  apk: string | null;
}

interface Cached {
  version: string;
  apk: string | null;
}

export function isNewer(candidate: string, current: string): boolean {
  const a = candidate.split('.').map(Number);
  const b = current.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return false;
}

let cached: Cached | null = readJson<Cached | null>(KEY, null);

function cachedRelease(): Release | null {
  return cached && isNewer(cached.version, APP_VERSION) ? { version: cached.version, apk: cached.apk } : null;
}

/** The version of the newest entry in a releases.atom feed. */
function feedVersion(body: string): string | null {
  const at = body.indexOf('<entry>');
  if (at < 0) return null;
  const entry = body.slice(at);
  const match = /\/tag\/(v[0-9]+(?:\.[0-9]+){1,2})/.exec(entry);
  return match ? match[1].replace(/^v/, '') : null;
}

function fetchApiRelease(version: string): Promise<Release> {
  if (cached && cached.version === version) {
    return Promise.resolve({ version: cached.version, apk: cached.apk });
  }
  return http(API + 'v' + version, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'P2Pawn/' + APP_VERSION + ' (+https://github.com/jakariatanjim-svg/P2Pawn)',
    },
  }).done.then((response) => {
    cached = { version, apk: null };
    if (response.status === 200) {
      try {
        const data = JSON.parse(response.body);
        const apk = (data.assets || []).filter((asset: any) => /\.apk$/i.test(asset.name))[0];
        if (apk) cached.apk = apk.browser_download_url;
      } catch (error) {
        // Keep the version: it is simply not ready to download yet.
      }
    }
    writeJson(KEY, cached);
    return { version: cached.version, apk: cached.apk };
  });
}

function fetchLatest(): Promise<Release | null> {
  return http(FEED, { headers: { Accept: 'application/atom+xml' } }).done.then(
    (response) => {
      if (response.status !== 200) throw new Error('Feed did not answer');
      const version = feedVersion(response.body);
      if (!version) throw new Error('No version in feed');
      if (!isNewer(version, APP_VERSION)) {
        if (cached && !isNewer(cached.version, APP_VERSION)) {
          cached = null;
          removeKey(KEY);
        }
        return null;
      }
      return fetchApiRelease(version);
    },
    (error) => {
      const ready = cachedRelease();
      if (ready) return ready;
      throw error;
    },
  );
}

let check: Promise<Release | null> | null = null;
let lastCheckAt = 0;

/**
 * Asks the feed at most once a minute in this run, unless `again` is set.
 * Resolves to null when up to date.
 */
export function findUpdate(again = false): Promise<Release | null> {
  if (!isApp) return Promise.resolve(null);
  const now = Date.now();
  if (!again && lastCheckAt > 0 && now - lastCheckAt < 60000) {
    return check || Promise.resolve(cachedRelease());
  }
  lastCheckAt = now;
  check = fetchLatest();
  check.catch(() => {
    check = null;
  });
  return check;
}

export function updateCard(release: Release): HTMLElement {
  if (!release.apk) {
    return h(
      'div',
      { class: 'card update' },
      h('span', null, 'Version ' + release.version + ' is almost ready'),
    );
  }
  const apk = release.apk;
  const text = h('span', null, 'Version ' + release.version + ' is ready');
  const action = h('div', null);
  const offer = (label: string) => {
    fill(
      action,
      button(
        label,
        () => {
          setText(text, 'Downloading…');
          fill(action);
          installUpdate(apk);
        },
        'primary',
        'download',
      ),
    );
  };
  offer('Update');
  const card = h('div', { class: 'card update' }, text, action);
  const off = onNative('update', (event) => {
    if (!document.body.contains(card)) {
      off();
      return;
    }
    if (event.type === 'progress') setText(text, 'Downloading ' + event.percent + '%');
    else if (event.type === 'ready') {
      setText(text, 'Version ' + release.version + ' downloaded');
      offer('Install');
    } else if (event.type === 'permission') {
      setText(text, 'Allow P2Pawn to install apps, then try again');
      offer('Install');
    } else if (event.type === 'error') {
      setText(text, 'The download did not finish');
      offer('Try again');
    }
  });
  return card;
}
