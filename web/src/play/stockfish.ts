// Stockfish 19 (lite, single-threaded) in a Web Worker, spoken to over UCI.
// The engine files live in web/static/engine and are copied into the app by
// the web build; on Android the app serves them to the worker itself (see
// EngineServer.java), in a browser they are plain static files.
//
// Strength works in two bands. From 1350 up, the engine's own UCI_Elo
// limiting does the work. Below that it cannot be limited enough, so a low
// Skill Level is combined with deliberate random replacement moves in this
// file — that is what keeps Newbie genuinely easy instead of merely shallow.
// The built-in Rodent stops at 800, so nothing under that is given a rating.
import { Chess } from 'chess.js';
import { APP_VERSION, engineBaseUrl, http, installedEngine } from '../app/platform.ts';

export const ENGINE_FILE = 'stockfish-19-lite-single.js';
/** The version built into the app; downloaded full engines can be newer. */
export const BUILT_IN_ENGINE_VERSION = '19.0.2';
export const ENGINE_ELO_MIN = 200;
/** The highest the built-in engine can be told to play; it clamps above this. */
export const ENGINE_ELO_MAX = 2800;
const UCI_ELO_MIN = 1350;
/** The built-in Rodent cannot be limited under this, whatever a preset says. */
const RODENT_ELO_MIN = 800;

export interface LevelPreset {
  id: string;
  label: string;
  /** Null only for the unrated maximum preset. */
  elo: number | null;
  blurb: string;
}

export const LEVEL_PRESETS: LevelPreset[] = [
  { id: 'newbie', label: 'Newbie', elo: 200, blurb: 'Extra easy — poor moves on purpose, made to learn against.' },
  { id: 'beginner', label: 'Beginner', elo: 400, blurb: 'Very easy, with frequent weak moves.' },
  { id: 'novice', label: 'Novice', elo: 600, blurb: 'Still learning the basics, with fewer free pieces.' },
  { id: 'improving', label: 'Improving', elo: 800, blurb: 'A casual game that punishes bigger mistakes.' },
  { id: 'intermediate', label: 'Intermediate', elo: 1000, blurb: 'Solid club-night chess without deep calculation.' },
  { id: 'club', label: 'Club Player', elo: 1200, blurb: 'Careful moves, and real tactics start to appear.' },
  { id: 'advanced', label: 'Advanced', elo: 1400, blurb: 'Strong amateur chess.' },
  { id: 'expert', label: 'Expert', elo: 1600, blurb: 'Sharp tactics and few free gifts.' },
  { id: 'master', label: 'Master', elo: 1800, blurb: 'Expert-level pressure for most club players.' },
  { id: 'national', label: 'National Master', elo: 2000, blurb: 'Deep, accurate, unforgiving chess.' },
  { id: 'candidate', label: 'Candidate Master', elo: 2200, blurb: 'Tournament master strength.' },
  { id: 'fide-master', label: 'FIDE Master', elo: 2300, blurb: 'FIDE-title strength.' },
  { id: 'international', label: 'International Master', elo: 2400, blurb: 'Near-grandmaster calculation.' },
  { id: 'grandmaster', label: 'Grandmaster', elo: 2500, blurb: 'Grandmaster-level chess.' },
  { id: 'super-gm', label: 'Super Grandmaster', elo: 2700, blurb: 'Elite human level.' },
  { id: 'maximum', label: 'Maximum', elo: null, blurb: 'Full strength, with no limiting at all.' },
];

/** The chess title that belongs to a rating, from Newbie up to Grandmaster. */
export function titleForElo(elo: number): string {
  if (elo < 400) return 'Newbie';
  if (elo < 600) return 'Beginner';
  if (elo < 800) return 'Novice';
  if (elo < 1000) return 'Improving';
  if (elo < 1200) return 'Intermediate';
  if (elo < 1400) return 'Club Player';
  if (elo < 1600) return 'Advanced';
  if (elo < 1800) return 'Expert';
  if (elo < 2000) return 'Master';
  if (elo < 2200) return 'National Master';
  if (elo < 2300) return 'Candidate Master';
  if (elo < 2400) return 'FIDE Master';
  if (elo < 2500) return 'International Master';
  if (elo < 2700) return 'Grandmaster';
  return 'Super Grandmaster';
}

export function clampElo(value: number): number {
  if (!isFinite(value)) return 1200;
  return Math.max(ENGINE_ELO_MIN, Math.min(ENGINE_ELO_MAX, Math.round(value / 10) * 10));
}

export interface ResolvedLevel {
  presetId: string;
  customElo: number | null;
  label: string;
  title: string;
  /** The rating shown to the player; null at maximum strength. */
  rating: number | null;
  elo: number | null;
  uciElo: number | null;
  skill: number;
  movetime: number;
  /** Chance that a low-level engine move is replaced by a random legal one. */
  randomChance: number;
  blurb: string;
}

function resolve(presetId: string, customElo: number | null, elo: number | null, label: string, blurb: string): ResolvedLevel {
  const title = elo === null ? 'Super Grandmaster' : titleForElo(elo);
  if (elo === null) {
    return {
      presetId, customElo, label, title, rating: null, elo: null,
      uciElo: null, skill: 20, movetime: 1800, randomChance: 0, blurb,
    };
  }
  if (elo >= UCI_ELO_MIN) {
    const movetime = elo >= 2500 ? 1500 : elo >= 2000 ? 1000 : 700;
    return {
      presetId, customElo, label, title, rating: elo, elo,
      uciElo: elo, skill: 20, movetime, randomChance: 0, blurb,
    };
  }
  const t = Math.max(0, Math.min(1, (elo - ENGINE_ELO_MIN) / (UCI_ELO_MIN - ENGINE_ELO_MIN)));
  return {
    presetId, customElo, label, title,
    // Rodent's own limiting stops at 800, so no rating is claimed below it:
    // the rest of the weakness is deliberate poor moves, not a rating.
    rating: elo >= RODENT_ELO_MIN ? elo : null,
    elo,
    uciElo: null,
    skill: Math.round(t * 10),
    movetime: 120 + Math.round(t * 480),
    // A low skill level alone is not enough: the built-in Rodent cannot go
    // under 800 Elo, so the bottom of the range leans on random replacements.
    // Without them Newbie would play like a club player.
    randomChance: Math.round(Math.pow(1 - t, 1.6) * 55) / 100,
    blurb,
  };
}

/** Turns a preset id, or a custom Elo, into the settings the engine uses. */
export function resolveLevel(presetId: string, customElo: number | null): ResolvedLevel {
  if (presetId === 'custom') {
    const elo = clampElo(customElo === null ? 1200 : customElo);
    return resolve('custom', elo, elo, 'Custom', 'Your own strength, from Newbie easy to Super Grandmaster hard.');
  }
  for (let i = 0; i < LEVEL_PRESETS.length; i++) {
    const preset = LEVEL_PRESETS[i];
    if (preset.id === presetId) return resolve(preset.id, null, preset.elo, preset.label, preset.blurb);
  }
  const first = LEVEL_PRESETS[0];
  return resolve(first.id, null, first.elo, first.label, first.blurb);
}

export interface EngineResult {
  uci: string;
  /** Score for the side to move, in centipawns; mate scores are huge. */
  score: number | null;
}

function engineWorkerUrl(): string {
  const base = engineBaseUrl();
  if (base) {
    const installed = installedEngine();
    return base + (installed ? installed.file : ENGINE_FILE);
  }
  return 'engine/' + ENGINE_FILE;
}

export interface FullEngineRelease {
  version: string;
  jsUrl: string;
  wasmUrl: string;
  jsName: string;
  wasmName: string;
  size: number;
}

/** Compares dotted versions as numbers, segment by segment. */
export function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i++) {
    const diff = (left[i] || 0) - (right[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** Finds the full single-threaded js+wasm pair in a GitHub release payload. */
export function parseFullRelease(body: string): FullEngineRelease | null {
  let data: any;
  try {
    data = JSON.parse(body);
  } catch (error) {
    return null;
  }
  const version = String(data.tag_name || '').replace(/^v/, '');
  if (!version) return null;
  let js: any = null;
  let wasm: any = null;
  const assets = data.assets || [];
  for (let i = 0; i < assets.length; i++) {
    const name = String(assets[i].name || '');
    if (/^stockfish-[0-9.]+-single\.js$/.test(name)) js = assets[i];
    if (/^stockfish-[0-9.]+-single\.wasm$/.test(name)) wasm = assets[i];
  }
  if (!js || !wasm) return null;
  return {
    version,
    jsUrl: String(js.browser_download_url || ''),
    wasmUrl: String(wasm.browser_download_url || ''),
    jsName: String(js.name),
    wasmName: String(wasm.name),
    size: (Number(js.size) || 0) + (Number(wasm.size) || 0),
  };
}

/** Asks GitHub for the newest Stockfish.js release. Called only on demand. */
export function fetchFullRelease(): Promise<FullEngineRelease | null> {
  return http('https://api.github.com/repos/nmrugg/stockfish.js/releases/latest', {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'P2Pawn/' + APP_VERSION + ' (+https://github.com/jakariatanjim-svg/P2Pawn)',
    },
  }).done.then((response) => (response.status === 200 ? parseFullRelease(response.body) : null));
}

/** A random legal move from a position, optionally avoiding immediate mate. */
export function randomLegalUci(fen: string, avoidMate: boolean): string | null {
  const chess = new Chess(fen);
  let moves = chess.moves({ verbose: true });
  if (moves.length < 2) return moves.length ? moves[0].from + moves[0].to + (moves[0].promotion || '') : null;
  if (avoidMate) {
    const safe = moves.filter((move) => {
      const probe = new Chess(fen);
      probe.move({ from: move.from, to: move.to, promotion: move.promotion });
      return !probe.isCheckmate();
    });
    if (safe.length) moves = safe;
  }
  const move = moves[Math.floor(Math.random() * moves.length)];
  return move.from + move.to + (move.promotion || '');
}

interface Waiter {
  test: (line: string) => boolean;
  resolve: () => void;
  reject: (error: any) => void;
  timer: number;
}

interface Search {
  token: number;
  resolve: (result: EngineResult) => void;
  reject: (error: any) => void;
  timer: number;
  score: number | null;
  level: ResolvedLevel;
  fen: string;
}

export class StockfishEngine {
  private worker: Worker | null = null;
  private readyPromise: Promise<void> | null = null;
  private failed = false;
  private waiters: Waiter[] = [];
  private search: Search | null = null;
  private token = 0;
  private discardBestmove = false;

  /** Asks the engine for a move. Rejects if the engine cannot run here. */
  choose(fen: string, history: string[], level: ResolvedLevel): Promise<EngineResult> {
    return this.start().then(
      () =>
        new Promise<EngineResult>((resolve, reject) => {
          if (this.search) this.stopSearch();
          const token = ++this.token;
          const timer = window.setTimeout(() => {
            if (this.search && this.search.token === token) {
              this.stopSearch();
              reject(new Error('engine timeout'));
            }
          }, level.movetime + 6000);
          this.search = { token, resolve, reject, timer, score: null, level, fen };
          this.sendNow('setoption name UCI_LimitStrength value ' + (level.uciElo === null ? 'false' : 'true'));
          if (level.uciElo !== null) this.sendNow('setoption name UCI_Elo value ' + level.uciElo);
          this.sendNow('setoption name Skill Level value ' + level.skill);
          this.sendNow('setoption name MultiPV value 1');
          this.sendNow(history.length ? 'position startpos moves ' + history.join(' ') : 'position fen ' + fen);
          this.sendNow('go movetime ' + level.movetime);
        }),
    );
  }

  /** Stops any running search; a late bestmove from it is discarded. */
  stop(): void {
    this.stopSearch();
  }

  terminate(): void {
    this.token++;
    if (this.search) {
      window.clearTimeout(this.search.timer);
      this.search.reject(new Error('engine cancelled'));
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

  private start(): Promise<void> {
    if (this.readyPromise) return this.readyPromise;
    if (this.failed) return Promise.reject(new Error('engine unavailable'));
    let worker: Worker;
    try {
      worker = new Worker(engineWorkerUrl());
    } catch (error) {
      this.failed = true;
      return Promise.reject(error);
    }
    this.worker = worker;
    worker.onmessage = (event: any) => this.onLine(String(event.data));
    worker.onerror = () => this.fail(new Error('engine worker failed'));
    this.readyPromise = this.waitFor((line) => line === 'uciok', 15000)
      .then(() => {
        this.sendNow('setoption name Threads value 1');
        this.sendNow('setoption name Hash value 16');
        this.sendNow('isready');
        return this.waitFor((line) => line === 'readyok', 15000);
      })
      .then(() => undefined);
    this.sendNow('uci');
    this.readyPromise.catch(() => {
      this.failed = true;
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
    if (this.discardBestmove) {
      this.discardBestmove = false;
      return;
    }
    const search = this.search;
    if (!search) return;
    this.search = null;
    window.clearTimeout(search.timer);
    const parts = line.split(/\s+/);
    let uci = parts.length > 1 ? parts[1] : '';
    const level = search.level;
    if (level.randomChance > 0 && Math.random() < level.randomChance) {
      const avoidMate = level.elo !== null && level.elo < 600;
      const random = randomLegalUci(search.fen, avoidMate);
      if (random) uci = random;
    }
    search.resolve({ uci, score: search.score });
  }

  private stopSearch(): void {
    if (!this.search) return;
    const search = this.search;
    this.search = null;
    window.clearTimeout(search.timer);
    this.discardBestmove = true;
    this.sendNow('stop');
    search.reject(new Error('engine cancelled'));
  }

  private fail(error: any): void {
    this.failed = true;
    if (this.search) {
      const search = this.search;
      this.search = null;
      window.clearTimeout(search.timer);
      search.reject(error);
    }
    this.waiters.forEach((waiter) => {
      window.clearTimeout(waiter.timer);
      waiter.reject(error);
    });
    this.waiters = [];
    if (this.worker) this.worker.terminate();
    this.worker = null;
    this.readyPromise = null;
  }

  private sendNow(line: string): void {
    if (this.worker) this.worker.postMessage(line);
  }
}
