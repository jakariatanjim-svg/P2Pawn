// Everything that differs between the Android app and a desktop browser.
// Inside the app, `P2PawnNative` is the Java bridge (see Bridge.java).

declare const __VERSION__: string;
declare const __COMMIT__: string;
export const APP_VERSION: string = __VERSION__;
/** The commit the app was built from; empty in local builds. */
export const APP_COMMIT: string = __COMMIT__;

interface NativeBridge {
  keepScreenOn(on: boolean): void;
  copy(text: string): void;
  share(text: string): void;
  openUrl(url: string): void;
  takeLaunchUrl(): string;
  httpRequest(id: number, method: string, url: string, headers: string, body: string, stream: boolean): void;
  httpCancel(id: number): void;
  localHost(kind: string, name: string): void;
  localScan(kind: string): void;
  localJoin(kind: string, id: string): void;
  localSend(line: string): void;
  localStop(): void;
  installUpdate(url: string): void;
  engineUrl(): string;
  installedEngine(): string;
  downloadEngine(jsUrl: string, wasmUrl: string, jsName: string, wasmName: string, version: string, total: number): void;
  deleteEngine(): void;
  installedMaia(): string;
  downloadMaia(filesJson: string, version: string, total: number): void;
  deleteMaia(): void;
  requestMicrophone(): void;
  setSeasonIcon(season: string): void;
  xOnlyPublicKey(secretHex: string): string;
}

const native: NativeBridge | null = (window as any).P2PawnNative || null;
export const isApp = native !== null;

type Listener = (message: any) => void;
const listeners: { [channel: string]: Listener[] } = {};

export function onNative(channel: string, listener: Listener): () => void {
  (listeners[channel] = listeners[channel] || []).push(listener);
  return () => {
    listeners[channel] = listeners[channel].filter((item) => item !== listener);
  };
}

(window as any).__p2pawnEvent = (channel: string, message: unknown) => {
  (listeners[channel] || []).slice().forEach((listener) => listener(message));
};

// ---------------------------------------------------------------- HTTP

export interface HttpOptions {
  method?: string;
  headers?: { [name: string]: string };
  body?: string;
  /** Set for NDJSON streams: called once per non-empty line. */
  onLine?: (line: string) => void;
}

export interface HttpResponse {
  status: number;
  body: string;
}

export interface HttpCall {
  done: Promise<HttpResponse>;
  cancel(): void;
}

interface Pending {
  onLine?: (line: string) => void;
  resolve: (response: HttpResponse) => void;
  reject: (error: Error) => void;
}

const pending: { [id: number]: Pending } = {};
let nextId = 1;

onNative('http', (message) => {
  const request = pending[message.id];
  if (!request) return;
  if (message.type === 'line') {
    if (request.onLine) request.onLine(message.data);
    return;
  }
  delete pending[message.id];
  if (message.type === 'done') request.resolve({ status: message.status, body: message.body });
  else request.reject(new Error('No connection'));
});

function nativeHttp(bridge: NativeBridge, url: string, options: HttpOptions): HttpCall {
  const id = nextId++;
  const done = new Promise<HttpResponse>((resolve, reject) => {
    pending[id] = { onLine: options.onLine, resolve, reject };
    bridge.httpRequest(
      id,
      options.method || 'GET',
      url,
      JSON.stringify(options.headers || {}),
      options.body || '',
      !!options.onLine,
    );
  });
  return {
    done,
    cancel() {
      const request = pending[id];
      if (!request) return;
      delete pending[id];
      bridge.httpCancel(id);
      request.reject(new Error('Cancelled'));
    },
  };
}

function browserHttp(url: string, options: HttpOptions): HttpCall {
  const controller = new AbortController();
  const run = async (): Promise<HttpResponse> => {
    const response = await fetch(url, {
      method: options.method || 'GET',
      headers: options.headers,
      body: options.body,
      signal: controller.signal,
    });
    const onLine = options.onLine;
    if (!onLine || !response.ok || !response.body) {
      return { status: response.status, body: await response.text() };
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      let end = buffer.indexOf('\n');
      while (end >= 0) {
        const line = buffer.slice(0, end).trim();
        buffer = buffer.slice(end + 1);
        if (line) onLine(line);
        end = buffer.indexOf('\n');
      }
    }
    if (buffer.trim()) onLine(buffer.trim());
    return { status: response.status, body: '' };
  };
  return { done: run(), cancel: () => controller.abort() };
}

export function http(url: string, options: HttpOptions = {}): HttpCall {
  return native ? nativeHttp(native, url, options) : browserHttp(url, options);
}

// ---------------------------------------------------------------- Device

export function keepScreenOn(on: boolean): void {
  if (native) native.keepScreenOn(on);
}

/**
 * The oldest WebViews have no clipboard API, so a hidden text field is selected
 * and copied the old way. Without this the Copy button did nothing there.
 */
function fieldCopy(text: string): void {
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    document.body.removeChild(area);
  } catch (error) {
    // Nothing else to try on this phone.
  }
}

export function copyText(text: string): void {
  if (native) {
    native.copy(text);
    return;
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(
      () => {},
      () => fieldCopy(text),
    );
    return;
  }
  fieldCopy(text);
}

export function shareText(text: string): void {
  if (native) native.share(text);
  else if ((navigator as any).share) (navigator as any).share({ text }).catch(() => {});
  else copyText(text);
}

export function openUrl(url: string): void {
  if (native) native.openUrl(url);
  else window.open(url, '_blank');
}

/**
 * The Android System WebView page in the Play Store. The friends library needs
 * a newer one than Android 5 and 6 shipped, and searching the store for it by
 * hand almost never finds it, so the button says where to go.
 */
export function openWebViewUpdate(): void {
  const page = 'https://play.google.com/store/apps/details?id=com.google.android.webview';
  // The app asks the store app first; the bridge falls back to the page itself
  // on phones where the store is missing.
  if (native) native.openUrl('market://details?id=com.google.android.webview');
  else window.open(page, '_blank');
}

export function takeLaunchUrl(): string {
  return native ? native.takeLaunchUrl() : '';
}

let micAnswer: ((granted: boolean) => void) | null = null;

onNative('mic', (event) => {
  const answer = micAnswer;
  micAnswer = null;
  if (answer) answer(!!event.granted);
});

/** Asks for the microphone. In a browser, getUserMedia asks itself. */
export function requestMicPermission(): Promise<boolean> {
  if (!native) return Promise.resolve(true);
  return new Promise((resolve) => {
    micAnswer = resolve;
    native.requestMicrophone();
  });
}

/**
 * The public key for a Nostr secret, worked out in the app. The WebView on
 * older phones cannot run the signing library, so the app does the maths; the
 * key is the same either way.
 */
export function nativePublicId(secretHex: string): string {
  if (!native || typeof native.xOnlyPublicKey !== 'function') return '';
  try {
    const key = String(native.xOnlyPublicKey(secretHex) || '').toLowerCase();
    return /^[0-9a-f]{64}$/.test(key) ? key : '';
  } catch (error) {
    return '';
  }
}

/** The launcher icon of a season. Only the app can change it. */
export function setSeasonIcon(season: string): void {
  if (native) native.setSeasonIcon(season);
}

export function installUpdate(url: string): void {
  if (native) native.installUpdate(url);
  else window.open(url, '_blank');
}

/**
 * Where the Stockfish worker files live. In a browser they sit beside the
 * page; in the Android app the app itself serves them from loopback,
 * because a worker cannot load from the file origin the page uses.
 */
export function engineBaseUrl(): string {
  if (native && typeof native.engineUrl === 'function') {
    try {
      return native.engineUrl() || '';
    } catch (error) {
      return '';
    }
  }
  return '';
}

export interface InstalledEngine {
  version: string;
  file: string;
}

/** The full Stockfish engine downloaded on this device, if any. */
export function installedEngine(): InstalledEngine | null {
  if (!native || typeof native.installedEngine !== 'function') return null;
  try {
    const parsed = JSON.parse(native.installedEngine() || '{}');
    return parsed && parsed.version && parsed.file ? { version: String(parsed.version), file: String(parsed.file) } : null;
  } catch (error) {
    return null;
  }
}

/** Downloads a full engine on the device, reporting progress on the engine channel. */
export function downloadEngine(jsUrl: string, wasmUrl: string, jsName: string, wasmName: string, version: string, total: number): void {
  if (native && typeof native.downloadEngine === 'function') native.downloadEngine(jsUrl, wasmUrl, jsName, wasmName, version, total);
}

/** Deletes only the downloaded full engine from this app's own storage. */
export function deleteEngine(): void {
  if (native && typeof native.deleteEngine === 'function') native.deleteEngine();
}

export interface InstalledMaia {
  version: string;
}

/** The MAIA engine downloaded on this device, if any. */
export function installedMaia(): InstalledMaia | null {
  if (!native || typeof native.installedMaia !== 'function') return null;
  try {
    const raw = String(native.installedMaia() || '');
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      return parsed && parsed.version ? { version: String(parsed.version) } : null;
    } catch (error) {
      return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(raw) ? { version: raw } : null;
    }
  } catch (error) {
    return null;
  }
}

/** Downloads (or updates) MAIA on the device: a set of files installed only when complete. */
export function downloadMaia(files: { name: string; url: string }[], version: string, total: number): void {
  if (native && typeof native.downloadMaia === 'function') native.downloadMaia(JSON.stringify(files), version, total);
}

/** Deletes only the downloaded MAIA engine from this app's own storage. */
export function deleteMaia(): void {
  if (native && typeof native.deleteMaia === 'function') native.deleteMaia();
}

export const localLink = {
  host(kind: string, name: string): void {
    if (native) native.localHost(kind, name);
  },
  scan(kind: string): void {
    if (native) native.localScan(kind);
  },
  join(kind: string, id: string): void {
    if (native) native.localJoin(kind, id);
  },
  send(line: string): void {
    if (native) native.localSend(line);
  },
  stop(): void {
    if (native) native.localStop();
  },
};
