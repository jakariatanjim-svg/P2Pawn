// What the app saw, kept so a problem on a phone can be read afterwards.
//
// Nothing here is sent anywhere. The lines live in this phone's own storage,
// capped and pushed out oldest-first, and the Log screen shows them and copies
// them when the player asks. Two kinds of line matter most: a script that threw,
// and an engine that never answered — both used to leave nothing behind.
import { APP_COMMIT, APP_VERSION, isApp, onNative } from './platform.ts';

/** Where the lines are kept between runs. */
const KEY = 'p2pawn.log';
/**
 * About twenty runs' worth. A run that goes well writes eight or ten lines, so
 * this holds every start, every error and the beginnings of many games — while
 * staying small enough to write to storage without being felt.
 */
export const KEPT = 200;
const MAX = KEPT;

interface Line {
  at: number;
  area: string;
  text: string;
}

let lines: Line[] = [];
let ready = false;

function stamp(at: number): string {
  const date = new Date(at);
  const pad = (value: number, size: number) => ('000' + value).slice(-size);
  return (
    pad(date.getHours(), 2) +
    ':' +
    pad(date.getMinutes(), 2) +
    ':' +
    pad(date.getSeconds(), 2) +
    '.' +
    pad(date.getMilliseconds(), 3)
  );
}

function load(): void {
  if (ready) return;
  ready = true;
  try {
    const stored = window.localStorage.getItem(KEY);
    if (stored) lines = JSON.parse(stored) as Line[];
    if (!Array.isArray(lines)) lines = [];
  } catch (error) {
    // An unreadable log is not worth failing the app over.
    lines = [];
  }
}

function save(): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(lines));
  } catch (error) {
    // Full or blocked storage: the lines stay in memory for this run.
  }
}

/**
 * Writing on every line would write hundreds of times while an engine talks to
 * the console; the lines are gathered for a moment first and written once.
 */
let saving = 0;
function saveSoon(): void {
  if (saving) return;
  saving = window.setTimeout(() => {
    saving = 0;
    save();
  }, 500);
}

/** Adds one line: the area it came from, and what happened. */
export function record(area: string, message: string): void {
  load();
  const whole = String(message === undefined || message === null ? '' : message).replace(/\s+/g, ' ').trim();
  if (!whole) return;
  // One run-away line must not push everything else out of the log.
  const text = whole.length > 300 ? whole.slice(0, 300) + '…' : whole;
  lines.push({ at: Date.now(), area, text });
  if (lines.length > MAX) lines = lines.slice(lines.length - MAX);
  saveSoon();
}

/** The log as plain text, oldest line first — what Copy hands over. */
export function logText(): string {
  load();
  if (!lines.length) return 'Nothing recorded yet.';
  return lines.map((line) => stamp(line.at) + '  ' + line.area + '  ' + line.text).join('\n');
}

/** How many lines are being kept right now. */
export function logCount(): number {
  load();
  return lines.length;
}

export function clearLog(): void {
  load();
  lines = [];
  if (saving) {
    window.clearTimeout(saving);
    saving = 0;
  }
  save();
}

/** A short reason from anything that was thrown. */
export function reason(error: any): string {
  if (!error) return 'unknown';
  if (typeof error === 'string') return error;
  if (error.message) return String(error.message);
  try {
    return JSON.stringify(error);
  } catch (failed) {
    return String(error);
  }
}

/**
 * Starts the log for this run: what the app is, on which page, and every script
 * error or failed promise after that. Called first, so anything that goes wrong
 * later is written down.
 */
export function installLog(): void {
  load();
  const where = typeof location === 'undefined' ? '' : location.href.split('?')[0];
  // Read before this run writes a line of its own: whether the run before it
  // ended by itself is only visible in the last line it left behind.
  const previous = lines.length ? lines[lines.length - 1] : null;
  const ended = !previous || (previous.area === 'app' && previous.text === 'closed');
  record('app', 'started ' + APP_VERSION + ' (' + APP_COMMIT + ')' + (isApp ? ' in the app' : ' in a browser') + ' at ' + where);
  record('app', 'previous run ' + (ended ? 'closed cleanly' : 'did not close cleanly'));
  // The Android version and the WebView engine tell apart the phones that
  // sound different, so both are written once at every start.
  const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent || '';
  const android = /Android [\d.]+/.exec(agent);
  const engine = /Chrome\/[\d.]+/.exec(agent);
  record('app', 'phone ' + (android ? android[0] : 'not Android') + ', web engine ' + (engine ? engine[0] : 'unknown'));

  (window as any).__p2pawnLog = record;

  window.addEventListener('error', (event: any) => {
    const target = event && event.target;
    const tag = target && target.tagName ? String(target.tagName).toLowerCase() : '';
    if (tag) {
      const src = String(target.src || target.href || '').replace(/^.*\//, '');
      record('failed to load', tag + ' ' + src);
      return;
    }
    const at = event && event.filename ? ' (' + String(event.filename).replace(/^.*\//, '') + ':' + event.lineno + ')' : '';
    record('error', String((event && event.message) || 'a script failed') + at);
  }, true);

  window.addEventListener('unhandledrejection', (event: any) => {
    const failed = event && event.reason;
    record('error', 'promise ' + reason(failed));
  });

  // The engine and the network speak through the console; keep their warnings.
  const warn = console.warn.bind(console);
  const error = console.error.bind(console);
  console.warn = (...args: any[]) => {
    record('console', args.map(reason).join(' '));
    warn(...args);
  };
  console.error = (...args: any[]) => {
    record('error', args.map(reason).join(' '));
    error(...args);
  };

  // The app's own side of the page — a console line, a page that had to fall
  // back to the copy inside the APK — writes here too, so one page holds both.
  onNative('log', (message: any) => {
    if (message && message.text) record(String(message.area || 'app'), String(message.text));
  });

  window.addEventListener('pagehide', () => {
    record('app', 'closed');
    if (saving) {
      window.clearTimeout(saving);
      saving = 0;
    }
    save();
  });
}
