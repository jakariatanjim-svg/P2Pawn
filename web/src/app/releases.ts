// Reading a GitHub release without the REST API.
//
// The REST API is the convenient way to list a release's files, but its 60
// requests an hour are counted against the public IP, and one router or one
// carrier NAT shares an IP with many people, so the quota is usually spent
// before the app asks. Nothing here calls it. The release feed gives the newest
// tag, the small file list the release page loads itself gives the files, and a
// download link is a fixed shape that can be built from those two. Both pages
// are ordinary github.com pages and cost no quota.
import { http } from './platform.ts';

const GITHUB = 'https://github.com';

export interface Asset {
  name: string;
  url: string;
  /** Rounded to the unit GitHub shows, so a progress bar can start from it. */
  size: number;
}

/** The tag of the newest release in a feed, exactly as GitHub writes it. */
export function newestTag(feed: string): string | null {
  const at = feed.indexOf('<entry>');
  if (at < 0) return null;
  const entry = feed.slice(at, at + 5000);
  const match = /\/releases\/tag\/([^"<\s]+)/.exec(entry);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch (error) {
    return match[1];
  }
}

/** The files of a release, read from the list page its own release page loads. */
export function parseAssets(html: string, repo: string): Asset[] {
  const prefix = '/' + repo + '/releases/download/';
  const assets: Asset[] = [];
  let at = html.indexOf(prefix);
  while (at >= 0) {
    const end = html.indexOf('"', at);
    if (end < 0) break;
    const path = html.slice(at, end);
    at = html.indexOf(prefix, end);
    const parts = path.slice(prefix.length).split('/');
    if (parts.length < 2) continue;
    let name = parts[1];
    try {
      name = decodeURIComponent(name);
    } catch (error) {
      // Keep the name as it appears.
    }
    if (assets.some((asset) => asset.name === name)) continue;
    // The size sits in a span on the same row, before the row closes.
    const rowEnd = html.indexOf('</li>', end);
    const row = html.slice(end, rowEnd < 0 ? end + 600 : rowEnd);
    assets.push({ name, url: GITHUB + path, size: rowSize(row) });
  }
  return assets;
}

function rowSize(row: string): number {
  const match = /([0-9]+(?:\.[0-9]+)?)\s*(Bytes|byte|KB|MB|GB)/.exec(row);
  if (!match) return 0;
  const value = parseFloat(match[1]);
  const scale = match[2] === 'GB' ? 1073741824 : match[2] === 'MB' ? 1048576 : match[2] === 'KB' ? 1024 : 1;
  return Math.round(value * scale);
}

/** The download link of one file on one release. */
export function downloadUrl(repo: string, tag: string, name: string): string {
  return GITHUB + '/' + repo + '/releases/download/' + tag + '/' + encodeURIComponent(name);
}

async function get(url: string, accept: string): Promise<string | null> {
  try {
    const response = await http(url, { headers: { Accept: accept } }).done;
    return response.status === 200 ? response.body : null;
  } catch (error) {
    // Offline, or GitHub refused: not an error to show, just nothing known.
    return null;
  }
}

/** The newest release's tag, or null when the feed cannot be read. */
export async function fetchTag(repo: string): Promise<string | null> {
  const body = await get(GITHUB + '/' + repo + '/releases.atom', 'application/atom+xml');
  return body === null ? null : newestTag(body);
}

/** One release's files, or null when its list cannot be read. */
export async function fetchAssets(repo: string, tag: string): Promise<Asset[] | null> {
  const body = await get(GITHUB + '/' + repo + '/releases/expanded_assets/' + tag, 'text/html');
  if (body === null) return null;
  const assets = parseAssets(body, repo);
  return assets.length ? assets : null;
}
