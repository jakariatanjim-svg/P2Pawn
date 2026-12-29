// Rodent IV 0.33 (browser build, web/static/engine/rodent.js + .wasm) in a
// Web Worker, spoken to over the UCI protocol. This is the computer opponent
// built into the app and used by default.
//
// Rodent plays weaker by its own UCI_Elo limiting (800 to 2800), thinking
// more slowly and judging more blurry as the rating falls. It cannot go under
// 800, so a level below that folds into the weakest one it can really play —
// no random move ever stands in for a rating. Its built-in
// personalities change how it judges positions; the app leaves the default
// personality in place. It cannot hear a stop request while searching, so
// stopping it ends its worker and the next search starts a new one.
import { busy } from '../app/busy.ts';
import { record } from '../app/log.ts';
import { engineBase } from '../app/platform.ts';
import type { EngineResult, ResolvedLevel } from './levels.ts';

export const RODENT_FILE = 'rodent.js';
/** The Rodent IV version built into the app. */
export const BUILT_IN_RODENT_VERSION = '0.33';
const RODENT_ELO_MIN = 800;
const RODENT_ELO_MAX = 2800;

interface Waiter {
  test: (line: string) => boolean;
  resolve: () => void;
  reject: (error: any) => void;
  timer: number;
}

interface Search {
  resolve: (result: EngineResult) => void;
  reject: (error: any) => void;
  timer: number;
  score: number | null;
  level: ResolvedLevel;
  fen: string;
}

function workerUrl(): string {
  const base = engineBase();
  return base ? base + RODENT_FILE : 'engine/' + RODENT_FILE;
}

export class RodentEngine {
  private worker: Worker | null = null;
  private readyPromise: Promise<void> | null = null;
  private failed = false;
  private run = 0;
  private waiters: Waiter[] = [];
  private search: Search | null = null;
  /**
   * Moves seen since the worker started. The first few prove the pipe works;
   * after that a move per line would push everything worth reading out of the
   * log, so only anything out of the ordinary is written down.
   */
  private moves = 0;

  /** Asks the engine for a move. Rejects if the engine cannot run here. */
  choose(fen: string, history: string[], level: ResolvedLevel): Promise<EngineResult> {
    return this.start().then(
      () =>
        new Promise<EngineResult>((resolve, reject) => {
          if (this.search) this.stop();
          const timer = window.setTimeout(() => {
            record('engine', 'Rodent did not answer within ' + (level.movetime + 6000) + ' ms');
            const search = this.search;
            this.killWorker();
            if (search) search.reject(new Error('engine timeout'));
          }, level.movetime + 6000);
          this.search = { resolve, reject, timer, score: null, level, fen };
          const elo = level.elo;
          this.sendNow('setoption name UCI_LimitStrength value ' + (elo === null ? 'false' : 'true'));
          this.sendNow('setoption name SearchSkill value ' + level.searchSkill);
          if (elo !== null) {
            const uciElo = Math.max(RODENT_ELO_MIN, Math.min(RODENT_ELO_MAX, elo));
            this.sendNow('setoption name UCI_Elo value ' + uciElo);
          }
          this.sendNow('setoption name MultiPV value 1');
          this.sendNow(history.length ? 'position startpos moves ' + history.join(' ') : 'position fen ' + fen);
          if (this.moves < 3) {
            record('engine', 'Rodent asked for a move: ' + level.movetime + ' ms, elo ' + (elo === null ? 'its full strength' : String(elo)));
          }
          this.sendNow('go movetime ' + level.movetime);
        }),
    );
  }

  /** Stops any running search by ending the worker; the next search restarts it. */
  stop(): void {
    const search = this.search;
    this.killWorker();
    if (search) search.reject(new Error('engine cancelled'));
  }

  terminate(): void {
    this.stop();
    this.failed = false;
  }

  private start(): Promise<void> {
    if (this.readyPromise) return this.readyPromise;
    if (this.failed) return Promise.reject(new Error('engine unavailable'));
    let worker: Worker;
    try {
      worker = new Worker(workerUrl());
      record('engine', 'Rodent worker started from ' + workerUrl());
      // Compiling an engine costs seconds of frames; the watcher must not read it.
      busy(4000);
    } catch (error) {
      this.failed = true;
      record('engine', 'Rodent worker refused: ' + String((error && (error as any).message) || error));
      return Promise.reject(error);
    }
    this.worker = worker;
    const run = ++this.run;
    // One message may carry more than one line. Reading the whole message as a
    // single line would lose an answer that came behind another one, and a
    // bestmove that is never read is an engine that looks asleep.
    worker.onmessage = (event: any) =>
      String(event.data)
        .split(/\r?\n/)
        .forEach((line) => {
          const text = line.trim();
          if (text) this.onLine(text);
        });
    worker.onerror = () => this.fail(new Error('engine worker failed'));
    this.readyPromise = this.waitFor((line) => line === 'uciok', 15000)
      .then(() => {
        record('engine', 'Rodent answered uciok');
        this.sendNow('setoption name UseBook value false');
        this.sendNow('isready');
        return this.waitFor((line) => line === 'readyok', 15000);
      })
      .then(() => {
        record('engine', 'Rodent answered readyok');
      });
    this.sendNow('uci');
    this.readyPromise.catch((error) => {
      record('engine', 'Rodent did not start: ' + String((error && error.message) || error));
      if (this.run === run) this.failed = true;
    });
    return this.readyPromise;
  }

  private waitFor(test: (line: string) => boolean, ms: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const waiter: Waiter = { test, resolve, reject, timer: 0 };
      waiter.timer = window.setTimeout(() => {
        this.waiters = this.waiters.filter((item) => item !== waiter);
        reject(new Error('engine timeout'));
      }, ms);
      this.waiters.push(waiter);
    });
  }

  private onLine(line: string): void {
    const ready = this.waiters.filter((waiter) => waiter.test(line));
    if (ready.length) {
      this.waiters = this.waiters.filter((waiter) => ready.indexOf(waiter) < 0);
      ready.forEach((waiter) => {
        window.clearTimeout(waiter.timer);
        waiter.resolve();
      });
    }
    if (this.search && line.indexOf('info ') === 0) {
      const match = /\bscore (cp|mate) (-?\d+)/.exec(line);
      if (match) {
        const value = parseInt(match[2], 10);
        this.search.score =
          match[1] === 'cp' ? value : value > 0 ? 100000 - value * 100 : -100000 - value * 100;
      }
      return;
    }
    if (line.indexOf('bestmove') !== 0) return;
    const search = this.search;
    if (!search) return;
    this.search = null;
    window.clearTimeout(search.timer);
    const parts = line.split(/\s+/);
    let uci = parts.length > 1 ? parts[1] : '';
    this.moves += 1;
    if (this.moves <= 3) record('engine', 'Rodent answered ' + (uci || 'no move'));
    search.resolve({ uci, score: search.score });
  }

  /** Ends the worker and clears the search timers, without rejecting by itself. */
  private killWorker(): void {
    this.run++;
    // A fresh worker gets its first moves written down again: that is how a
    // restart in the middle of a game shows up in the log.
    this.moves = 0;
    if (this.search) {
      window.clearTimeout(this.search.timer);
      this.search = null;
    }
    this.waiters.forEach((waiter) => {
      window.clearTimeout(waiter.timer);
      waiter.reject(new Error('engine cancelled'));
    });
    this.waiters = [];
    if (this.worker) this.worker.terminate();
    this.worker = null;
    this.readyPromise = null;
  }

  private fail(error: any): void {
    record('engine', 'Rodent worker failed: ' + String((error && error.message) || error));
    this.failed = true;
    const search = this.search;
    this.killWorker();
    if (search) search.reject(error);
  }

  private sendNow(line: string): void {
    if (this.worker) this.worker.postMessage(line);
  }
}
