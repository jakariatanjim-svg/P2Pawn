// In-app updates from this project's GitHub releases. Nothing here touches the
// REST API: its 60 requests an hour are counted against the public IP, which one
// router or one carrier NAT shares with many people, so the quota is usually
// spent before the app asks. The feed gives the newest tag and the release's own
// file list gives the file, both without a quota. Android installs an update
// only when it is signed with the same key, so a tampered download is refused.
import { APP_VERSION, installUpdate, isApp, onNative } from './platform.ts';
import { readJson, removeKey, writeJson } from './store.ts';
import { downloadUrl, fetchAssets, fetchTag } from './releases.ts';
import { fill, h, setText } from '../ui/dom.ts';
import { button } from '../ui/widgets.ts';

const REPO = 'jakariatanjim-svg/P2Pawn';
const NAME = 'P2Pawn';
const KEY = 'p2pawn.update.v1';
const APK = /\.apk$/i;

/** How this project's release workflow names its own file. */
function apkName(version: string): string {
  return NAME + '-' + version + '.apk';
}

export interface Release {
  version: string;
  /** Null while the release has no APK yet. */
  apk: string | null;
}

interface Cached {
  version: string;
  apk: string;
}

export function isNewer(candidate: string, current: string): boolean {
  const a = candidate.split('.').map(Number);
  const b = current.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return false;
}

/**
 * A finished update kept on this device. A missing file is never kept, and an
 * older version of the app did keep them, so an entry without a file is dropped
 * rather than shown as preparing for ever.
 */
let cached: Cached | null = readJson<Cached | null>(KEY, null);
if (cached && typeof cached.apk !== 'string') cached = null;

function cachedRelease(): Release | null {
  if (!cached || !cached.apk) return null;
  return isNewer(cached.version, APP_VERSION) ? { version: cached.version, apk: cached.apk } : null;
}

function forget(): void {
  if (!cached) return;
  cached = null;
  removeKey(KEY);
}

function remember(version: string, apk: string): void {
  cached = { version, apk };
  writeJson(KEY, cached);
}

function versionOf(tag: string): string {
  return tag.replace(/^v/i, '');
}

/**
 * One check: the feed for the newest version, then that release's file list for
 * the download. Null means nothing known right now, which is what an automatic
 * check reports silently; only a release that really has no file is "preparing".
 */
async function readRelease(): Promise<Release | null> {
  const tag = await fetchTag(REPO);
  if (!tag) return cachedRelease();
  const version = versionOf(tag);
  if (!isNewer(version, APP_VERSION)) {
    forget();
    return null;
  }
  if (cached && cached.version === version && cached.apk) return { version, apk: cached.apk };
  const assets = await fetchAssets(REPO, tag);
  if (!assets) {
    // The list could not be read. This project's own file name is fixed by its
    // release workflow, so the link can still be built, and a download that is
    // not there yet says so plainly.
    return { version, apk: downloadUrl(REPO, tag, apkName(version)) };
  }
  const apk = assets.filter((asset) => APK.test(asset.name))[0];
  if (!apk) return { version, apk: null };
  remember(version, apk.url);
  return { version, apk: apk.url };
}

let check: Promise<Release | null> | null = null;
let lastCheckAt = 0;

/**
 * Asks GitHub at most once a minute in this run, unless `again` is set.
 * Resolves to null when up to date, or when nothing is known.
 */
export function findUpdate(again = false): Promise<Release | null> {
  if (!isApp) return Promise.resolve(null);
  const now = Date.now();
  if (!again && lastCheckAt > 0 && now - lastCheckAt < 60000) {
    return check || Promise.resolve(cachedRelease());
  }
  lastCheckAt = now;
  check = readRelease();
  check.catch(() => {
    check = null;
  });
  return check;
}

export function updateCard(release: Release): HTMLElement {
  if (!release.apk) {
    return h('div', { class: 'card update' }, h('span', null, 'Version ' + release.version + ' is almost ready'));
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
