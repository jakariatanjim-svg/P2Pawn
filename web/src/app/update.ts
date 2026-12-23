// In-app updates from this project's GitHub releases. Android only installs an
// update signed with the same key, so a tampered download is refused.
import { APP_VERSION, http, installUpdate, isApp, onNative } from './platform.ts';
import { fill, h, setText } from '../ui/dom.ts';
import { button } from '../ui/widgets.ts';

const LATEST = 'https://api.github.com/repos/jakariatanjim-svg/P2Pawn/releases/latest';

export interface Release {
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

let check: Promise<Release | null> | null = null;

function fetchLatest(): Promise<Release | null> {
  return http(LATEST, { headers: { Accept: 'application/vnd.github+json' } }).done.then((response) => {
    if (response.status === 404) return null; // nothing released yet
    if (response.status !== 200) throw new Error('GitHub did not answer');
    const data = JSON.parse(response.body);
    const version = String(data.tag_name).replace(/^v/, '');
    const apk = (data.assets || []).filter((asset: any) => /\.apk$/.test(asset.name))[0];
    return apk && isNewer(version, APP_VERSION) ? { version, apk: apk.browser_download_url } : null;
  });
}

/** Asks GitHub once per run unless `again` is set. Resolves to null when up to date. */
export function findUpdate(again = false): Promise<Release | null> {
  if (!isApp) return Promise.resolve(null);
  if (!check || again) {
    check = fetchLatest();
    check.catch(() => {
      check = null;
    });
  }
  return check;
}

export function updateCard(release: Release): HTMLElement {
  const text = h('span', null, 'Version ' + release.version + ' is ready');
  const action = h('div', null);
  const offer = (label: string) =>
    fill(
      action,
      button(
        label,
        () => {
          setText(text, 'Downloading…');
          fill(action);
          installUpdate(release.apk);
        },
        'primary',
        'download',
      ),
    );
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
