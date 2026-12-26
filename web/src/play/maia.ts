// MAIA (Maia-3 5M via the maia3-web browser worker) — an optional engine
// downloaded on request from Settings, never built into the app. It lives
// in this app's own storage and is served by the app from loopback, exactly
// as the built-in Rodent worker is. The worker runs the model through
// ONNX Runtime Web and answers with a probability for every legal move:
// the chance that a human of the chosen rating would play it. A move is
// sampled from those probabilities, so MAIA plays like a person at that
// rating — mistakes included — instead of searching for the best move.
//
// Releases come from GuilhemAI/maia3-web. Update in Settings simply
// downloads the newest release's file set and replaces the old one.
import { Chess } from 'chess.js';
import { busy } from '../app/busy.ts';
import { record } from '../app/log.ts';
import { engineBase } from '../app/platform.ts';
import { fetchAssets, fetchTag } from '../app/releases.ts';
import type { EngineResult, ResolvedLevel } from './levels.ts';

/** Files the worker needs beside it, all served from the same folder. */
export const MAIA_FILES = [
  'maia-worker.mjs',
  'encoding.mjs',
  'maia3-5m.onnx',
  'ort.wasm.min.mjs',
  'ort-wasm-simd-threaded.mjs',
  'ort-wasm-simd-threaded.wasm',
];
const MAIA_RATING_MIN = 600;
const MAIA_RATING_MAX = 2600;

export interface MaiaFile {
  name: string;
  url: string;
  size: number;
}

export interface MaiaRelease {
  version: string;
  files: MaiaFile[];
  size: number;
}

/** Compares release tags like v1 / v2 / 1.0, ignoring a leading v. */
export function compareMaiaVersions(a: string, b: string): number {
  const parse = (s: string) =>
    s
      .replace(/^v/i, '')
      .split('.')
      .map((part) => {
        const n = parseInt(part, 10);
        return isNaN(n) ? 0 : n;
      });
  const left = parse(a);
  const right = parse(b);
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i++) {
    const diff = (left[i] || 0) - (right[i] || 0);
    if (diff !== 0) return diff;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The rating MAIA is asked to play at, worked out from the chosen level. */
export function maiaRating(level: ResolvedLevel): number {
  const elo = level.elo === null ? MAIA_RATING_MAX : level.elo;
  return Math.max(MAIA_RATING_MIN, Math.min(MAIA_RATING_MAX, elo));
}

/** The repo MAIA comes from, and the files the worker needs beside it. */
const MAIA_REPO = 'GuilhemAI/maia3-web';

/** Picks the worker file set out of a release's file list. */
export function parseMaiaAssets(
  version: string,
  assets: Array<{ name: string; url: string; size: number }>,
): MaiaRelease | null {
  const byName: { [name: string]: MaiaFile } = {};
  const wanted = new Set<string>([...MAIA_FILES, 'LICENSE']);
  for (let i = 0; i < assets.length; i++) {
    const asset = assets[i];
    if (wanted.has(asset.name) && asset.url) byName[asset.name] = { name: asset.name, url: asset.url, size: asset.size };
  }
  for (let i = 0; i < MAIA_FILES.length; i++) {
    if (!byName[MAIA_FILES[i]]) return null;
  }
  const files = MAIA_FILES.map((name) => byName[name]);
  if (byName['LICENSE']) files.push(byName['LICENSE']);
  return { version, files, size: files.reduce((sum, file) => sum + file.size, 0) };
}

/**
 * Asks GitHub for the newest maia3-web release, without the REST API. Called
 * only on demand, when the player asks for MAIA in Settings.
 */
export async function fetchMaiaRelease(): Promise<MaiaRelease | null> {
  const tag = await fetchTag(MAIA_REPO);
  if (!tag) return null;
  const assets = await fetchAssets(MAIA_REPO, tag);
  if (!assets) return null;
  return parseMaiaAssets(tag, assets);
}

interface Pending {
  resolve: (probs: number[], wdl: number[]) => void;
  reject: (error: any) => void;
  timer: number;
}

function workerUrl(): string {
  const base = engineBase();
  return base ? base + 'maia/maia-worker.mjs' : 'maia/maia-worker.mjs';
}

/** The last few positions of the game, oldest first, for the worker. */
function recentFens(fen: string, history: string[]): string[] {
  try {
    const chess = new Chess();
    const fens = [chess.fen()];
    for (let i = 0; i < history.length; i++) {
      const uci = history[i];
      chess.move({ from: uci.slice(0, 2) as any, to: uci.slice(2, 4) as any, promotion: (uci[4] as any) || undefined });
      fens.push(chess.fen());
    }
    if (fens[fens.length - 1] !== fen) return [fen];
    return fens.slice(-8);
  } catch (error) {
    return [fen];
  }
}

export class MaiaEngine {
  private worker: Worker | null = null;
  private readyPromise: Promise<void> | null = null;
  private readyWaiter: { resolve: () => void; reject: (error: any) => void; timer: number } | null = null;
  private failed = false;
  private run = 0;
  private nextId = 1;
  private pending: { [id: number]: Pending } = {};
  /** After the first few answers a move per line would only fill the log. */
  private answers = 0;

  /** Asks MAIA for a move. Rejects if MAIA cannot run here. */
  choose(fen: string, history: string[], level: ResolvedLevel): Promise<EngineResult> {
    const chess = new Chess(fen);
    const legal = chess.moves({ verbose: true }).map((move) => move.from + move.to + (move.promotion || ''));
    if (!legal.length) return Promise.reject(new Error('no legal moves'));
    const rating = maiaRating(level);
    return this.start().then(
      () =>
        new Promise<EngineResult>((resolve, reject) => {
          const id = this.nextId++;
          // A model that has not answered by now is not going to: the board is
          // held the whole time the answer is awaited, so the wait stays short.
          const timer = window.setTimeout(() => {
            record('engine', 'MAIA did not answer within 15 s');
            delete this.pending[id];
            this.killWorker();
            reject(new Error('engine timeout'));
          }, 15000);
          this.pending[id] = {
            resolve: (probs, wdl) => {
              // Only the moves MAIA was actually asked about: a list that came
              // back short or long must not shift which move a probability names.
              const count = Math.min(probs.length, legal.length);
              let uci = legal[0];
              let total = 0;
              for (let i = 0; i < count; i++) total += Math.max(0, probs[i] || 0);
              if (total > 0) {
                let ticket = Math.random() * total;
                for (let i = 0; i < count; i++) {
                  ticket -= Math.max(0, probs[i] || 0);
                  if (ticket <= 0) {
                    uci = legal[i];
                    break;
                  }
                }
              } else {
                let best = -1;
                for (let i = 0; i < count; i++) {
                  if ((probs[i] || 0) > best) {
                    best = probs[i] || 0;
                    uci = legal[i];
                  }
                }
              }
              const win = wdl[0] || 0;
              const loss = wdl[2] || 0;
              const score = Math.max(-1500, Math.min(1500, Math.round(300 * Math.log((win + 0.02) / (loss + 0.02)))));
              resolve({ uci, score });
            },
            reject,
            timer,
          };
          this.send({ type: 'predict', id, fens: recentFens(fen, history), legalUcis: legal, selfElo: rating, oppoElo: rating });
        }),
    );
  }

  /** Stops any running prediction by ending the worker; the next move restarts it. */
  stop(): void {
    this.killWorker();
  }

  terminate(): void {
    this.killWorker();
    this.failed = false;
  }

  private start(): Promise<void> {
    if (this.readyPromise) return this.readyPromise;
    if (this.failed) return Promise.reject(new Error('engine unavailable'));
    let worker: Worker;
    try {
      worker = new Worker(workerUrl(), { type: 'module' } as WorkerOptions);
      record('engine', 'MAIA worker started from ' + workerUrl());
      // Compiling an engine costs seconds of frames; the watcher must not read it.
      busy(4000);
    } catch (error) {
      this.failed = true;
      record('engine', 'MAIA worker refused: ' + String((error && (error as any).message) || error));
      return Promise.reject(error);
    }
    this.worker = worker;
    const run = ++this.run;
    worker.onmessage = (event: any) => this.onMessage(event.data);
    worker.onerror = () => this.fail(new Error('engine worker failed'));
    this.readyPromise = new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.readyWaiter = null;
        reject(new Error('engine timeout'));
      }, 120000);
      this.readyWaiter = { resolve, reject, timer };
    });
    this.send({ type: 'init' });
    this.readyPromise.catch(() => {
      if (this.run !== run) return;
      this.failed = true;
      this.killWorker();
    });
    return this.readyPromise;
  }

  private onMessage(message: any): void {
    if (!message || typeof message !== 'object') return;
    if (message.type === 'ready') {
      record('engine', 'MAIA answered ready');
      const waiter = this.readyWaiter;
      this.readyWaiter = null;
      if (waiter) {
        window.clearTimeout(waiter.timer);
        waiter.resolve();
      }
      return;
    }
    if (message.type === 'prediction') {
      this.answers += 1;
      if (this.answers <= 3) {
        record('engine', 'MAIA answered a prediction with ' + String((message.probs || []).length) + ' moves');
      }
      const pending = this.pending[message.id];
      if (!pending) return;
      delete this.pending[message.id];
      window.clearTimeout(pending.timer);
      pending.resolve(message.probs || [], message.wdl || []);
      return;
    }
    if (message.type === 'error') {
      record('engine', 'MAIA reported: ' + String(message.message || 'failed'));
      const error = new Error(String(message.message || 'MAIA failed'));
      if (message.id && this.pending[message.id]) {
        const pending = this.pending[message.id];
        delete this.pending[message.id];
        window.clearTimeout(pending.timer);
        pending.reject(error);
        return;
      }
      this.fail(error);
    }
  }

  private killWorker(): void {
    this.run++;
    this.answers = 0;
    const pending = this.pending;
    this.pending = {};
    Object.keys(pending).forEach((key) => {
      const item = pending[Number(key)];
      window.clearTimeout(item.timer);
      item.reject(new Error('engine cancelled'));
    });
    if (this.readyWaiter) {
      window.clearTimeout(this.readyWaiter.timer);
      this.readyWaiter.reject(new Error('engine cancelled'));
      this.readyWaiter = null;
    }
    if (this.worker) this.worker.terminate();
    this.worker = null;
    this.readyPromise = null;
  }

  private fail(error: any): void {
    record('engine', 'MAIA worker failed: ' + String((error && error.message) || error));
    this.failed = true;
    const pending = this.pending;
    this.pending = {};
    Object.keys(pending).forEach((key) => {
      const item = pending[Number(key)];
      window.clearTimeout(item.timer);
      item.reject(error);
    });
    if (this.readyWaiter) {
      window.clearTimeout(this.readyWaiter.timer);
      this.readyWaiter.reject(error);
      this.readyWaiter = null;
    }
    if (this.worker) this.worker.terminate();
    this.worker = null;
    this.readyPromise = null;
  }

  private send(message: any): void {
    if (this.worker) this.worker.postMessage(message);
  }
}
