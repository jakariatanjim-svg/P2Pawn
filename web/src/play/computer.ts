// A game against the computer on this phone. The default opponent is the
// built-in Rodent IV; if MAIA has been downloaded in Settings, it plays
// instead. The engine runs in a worker and is only loaded when the computer
// first has to move. If the engine cannot run on this device at all, the
// computer plays simple capturing-or-random moves instead of leaving the
// game stuck.
import { Chess, type PieceSymbol, type Square } from 'chess.js';
import { Emitter, type Controller, type Notice, type Player } from './controller.ts';
import { Game, other, type Color, type Result, type SavedGame, type TimeControl } from '../chess/game.ts';
import { readJson, removeKey, writeJson } from '../app/store.ts';
import { installedMaia } from '../app/platform.ts';
import { confirmDialog } from '../ui/widgets.ts';
import { randomLegalUci, type EngineResult, type ResolvedLevel } from './stockfish.ts';
import { RodentEngine } from './rodent.ts';
import { MaiaEngine } from './maia.ts';

interface ComputerEngine {
  choose(fen: string, history: string[], level: ResolvedLevel): Promise<EngineResult>;
  stop(): void;
  terminate(): void;
}

export interface ComputerSetup {
  level: ResolvedLevel;
  name: string;
  me: Color;
  tc: TimeControl | null;
}

export interface SavedComputerGame {
  levelPreset: string;
  customElo: number | null;
  name: string;
  me: Color;
  tc: TimeControl | null;
  game: SavedGame;
}

const KEY = 'p2pawn.computer-game';

export function savedComputerGame(): SavedComputerGame | null {
  return readJson<SavedComputerGame | null>(KEY, null);
}

const CAPTURE_VALUES: { [type: string]: number } = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** Simple fallback when the engine cannot start: prefer a capture, else random. */
function fallbackUci(fen: string): string | null {
  const moves = new Chess(fen).moves({ verbose: true });
  if (!moves.length) return null;
  const captures = moves.filter((move) => move.captured);
  if (captures.length && Math.random() < 0.7) {
    captures.sort((a, b) => (CAPTURE_VALUES[b.captured || 'p'] || 0) - (CAPTURE_VALUES[a.captured || 'p'] || 0));
    const move = captures[Math.floor(Math.random() * Math.min(3, captures.length))];
    return move.from + move.to + (move.promotion || '');
  }
  return randomLegalUci(fen, false);
}

export class ComputerController extends Emitter implements Controller {
  title: string;
  me: Color;
  readonly canRematch = true;
  game: Game;
  private foe: string;
  private setup: ComputerSetup;
  private botColor: Color;
  private engine: ComputerEngine;
  private maiaFailed = false;
  private timer = 0;
  private thinking = false;
  private closed = false;
  private engineFailed = false;
  private lastScore: number | null = null;
  private drawLine = '';
  private drawLineAt = 0;

  constructor(setup: ComputerSetup, saved?: SavedGame) {
    super();
    const maia = installedMaia();
    this.foe = maia ? 'MAIA' : 'Rodent IV';
    this.title = this.foe;
    this.engine = maia ? new MaiaEngine() : new RodentEngine();
    this.setup = { level: setup.level, name: setup.name.trim() || 'You', me: setup.me, tc: setup.tc };
    this.me = setup.me;
    this.botColor = other(setup.me);
    this.game = saved ? Game.restore(saved) : new Game(setup.tc);
    if (saved && !saved.result && this.game.ply() > 0 && setup.tc) this.game.startClock(this.game.turn());
  }

  player(color: Color): Player {
    if (color === this.me) return { name: this.setup.name };
    const rating = this.setup.level.rating;
    return rating === null ? { name: this.foe } : { name: this.foe, rating };
  }

  canMove(color: Color): boolean {
    return !this.game.result && !this.thinking && color === this.me && this.game.turn() === color;
  }

  move(from: Square, to: Square, promotion?: PieceSymbol): void {
    if (!this.canMove(this.me)) return;
    if (this.game.play(from, to, promotion)) this.changed();
  }

  resignLabel(): string {
    return 'Resign';
  }

  resign(): void {
    if (this.game.result) return;
    confirmDialog('Resign?', this.foe + ' wins the game.', 'Resign', true).then((ok) => {
      if (ok && !this.game.result) this.end({ winner: this.botColor, reason: 'resignation' });
    });
  }

  draw(): void {
    if (this.game.result || this.game.turn() !== this.me) return;
    confirmDialog('Offer a draw?', 'Stockfish will decide from its last evaluation.', 'Offer draw').then((ok) => {
      if (!ok || this.game.result) return;
      const elo = this.setup.level.elo;
      const threshold = elo === null ? -50 : elo >= 2000 ? 0 : elo >= 1400 ? 100 : 200;
      if (this.lastScore !== null && this.lastScore <= threshold) this.end({ winner: null, reason: 'agreement' });
      else {
        this.drawLine = this.foe + ' declined the draw.';
        this.drawLineAt = Date.now();
        this.emit();
      }
    });
  }

  status(): string {
    if (this.game.result) return '';
    if (this.game.turn() === this.botColor && this.thinking) return this.foe + ' is thinking…';
    if (this.drawLine && Date.now() - this.drawLineAt < 6000) return this.drawLine;
    const turn = this.player(this.game.turn()).name + ' to move';
    return this.game.checkSquare() ? 'Check · ' + turn : turn;
  }

  notice(): Notice | null {
    return null;
  }

  tick(): void {
    if (this.closed || this.thinking || this.game.result) return;
    if (this.game.turn() !== this.botColor) return;
    this.thinking = true;
    this.emit();
    const wait = 350 + Math.random() * 350;
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      this.thinking = false;
      if (!this.closed && !this.game.result && this.game.turn() === this.botColor) this.botMove();
    }, wait);
  }

  rematch(): void {
    this.cancelTimer();
    this.engine.stop();
    this.setup.me = other(this.setup.me);
    this.me = this.setup.me;
    this.botColor = other(this.setup.me);
    this.game = new Game(this.setup.tc);
    this.lastScore = null;
    this.changed();
  }

  canUndo(): boolean {
    return this.game.ply() > 0 && !this.thinking;
  }

  undo(): void {
    if (this.thinking || this.game.ply() === 0) return;
    this.cancelTimer();
    this.engine.stop();
    const moves = this.game.moves();
    const last = moves.length ? moves[moves.length - 1] : null;
    let steps = 1;
    if (this.game.turn() === this.me && last && last.color === this.botColor) steps = 2;
    steps = Math.min(steps, this.game.ply());
    for (let i = 0; i < steps; i++) this.game.undo();
    this.lastScore = null;
    this.changed();
  }

  leaveWarning(): string | null {
    return null; // the game is saved and can be resumed
  }

  visibility(visible: boolean): void {
    if (visible) this.game.resume();
    else {
      this.cancelTimer();
      this.engine.stop();
      this.game.pause();
      this.save();
    }
  }

  close(): void {
    this.closed = true;
    this.cancelTimer();
    this.engine.terminate();
    this.game.pause();
    this.save();
  }

  private botMove(): void {
    const fen = this.game.fen();
    const history = this.game.uciList();
    if (this.engineFailed) {
      this.applyUci(fallbackUci(fen), fen);
      return;
    }
    this.engine.choose(fen, history, this.setup.level).then(
      (result) => {
        if (this.closed || this.game.result || this.game.turn() !== this.botColor) return;
        this.lastScore = result.score;
        if (result.score !== null && result.score < this.resignAt() && this.game.ply() >= 36) {
          this.end({ winner: this.me, reason: 'resignation' });
          return;
        }
        this.applyUci(result.uci, fen);
      },
      (error) => {
        if (this.closed) return;
        if (error && error.message === 'engine cancelled') return;
        if (this.engine instanceof MaiaEngine && !this.maiaFailed) {
          // MAIA could not run on this phone; Rodent IV takes over for good.
          this.maiaFailed = true;
          this.engine = new RodentEngine();
          this.foe = 'Rodent IV';
          this.title = this.foe;
          this.botMove();
          return;
        }
        this.engineFailed = true;
        if (!this.game.result && this.game.turn() === this.botColor) this.applyUci(fallbackUci(fen), fen);
      },
    );
  }

  private resignAt(): number {
    const elo = this.setup.level.elo;
    if (elo === null) return -100001;
    if (elo >= 2000) return -1200;
    if (elo >= 1400) return -900;
    return -650;
  }

  private applyUci(uci: string | null, fen: string): void {
    if (this.closed || this.game.result || this.game.turn() !== this.botColor) return;
    let played = false;
    if (uci) {
      played = !!this.game.play(uci.slice(0, 2) as Square, uci.slice(2, 4) as Square, (uci[4] as PieceSymbol) || undefined);
    }
    if (!played) {
      const fallback = fallbackUci(fen);
      if (fallback) {
        played = !!this.game.play(
          fallback.slice(0, 2) as Square,
          fallback.slice(2, 4) as Square,
          (fallback[4] as PieceSymbol) || undefined,
        );
      }
    }
    if (played) this.changed();
  }

  private cancelTimer(): void {
    if (this.timer) window.clearTimeout(this.timer);
    this.timer = 0;
    this.thinking = false;
  }

  private end(result: Result): void {
    this.game.finish(result);
    this.changed();
  }

  private changed(): void {
    this.save();
    this.emit();
  }

  private save(): void {
    if (this.game.result || this.game.ply() === 0) {
      removeKey(KEY);
      return;
    }
    const saved: SavedComputerGame = {
      levelPreset: this.setup.level.presetId,
      customElo: this.setup.level.customElo,
      name: this.setup.name,
      me: this.setup.me,
      tc: this.setup.tc,
      game: this.game.snapshot(),
    };
    writeJson(KEY, saved);
  }
}
