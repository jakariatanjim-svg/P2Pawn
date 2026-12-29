// A game against the computer on this phone. The opponent is chosen in the
// setup screen — Rodent IV (built in) or MAIA (downloaded in Settings) —
// and never picked automatically. The engine runs in a worker and is only
// loaded when the computer first has to move.
//
// The computer only ever plays moves the engine actually chose. If the engine
// cannot start, crashes, or sends something illegal, the match is paused and
// the reason is shown: a game against made-up moves would be a fake game.
import { type PieceSymbol, type Square } from 'chess.js';
import { Emitter, type Controller, type Notice, type Player } from './controller.ts';
import { Game, other, type Color, type Result, type SavedGame, type TimeControl } from '../chess/game.ts';
import { record } from '../app/log.ts';
import { readJson, removeKey, writeJson } from '../app/store.ts';
import { confirmDialog } from '../ui/widgets.ts';
import type { EngineResult, ResolvedLevel } from './levels.ts';
import { BUILT_IN_RODENT_VERSION, RodentEngine } from './rodent.ts';
import { maiaRating, MaiaEngine } from './maia.ts';
import { installedMaia } from '../app/platform.ts';

interface ComputerEngine {
  choose(fen: string, history: string[], level: ResolvedLevel): Promise<EngineResult>;
  stop(): void;
  terminate(): void;
}

/** The opponent chosen for a computer game. */
export type Opponent = 'rodent' | 'maia';

export interface ComputerSetup {
  opponent: Opponent;
  level: ResolvedLevel;
  name: string;
  me: Color;
  tc: TimeControl | null;
}

export interface SavedComputerGame {
  levelPreset: string;
  customElo: number | null;
  /** Missing in older saved games; those resume against Rodent IV. */
  opponent?: Opponent;
  name: string;
  me: Color;
  tc: TimeControl | null;
  /** Take-backs so far, so a resumed game still reports them. */
  takeBacks?: number;
  notes?: { [ply: number]: string };
  game: SavedGame;
}

const KEY = 'p2pawn.computer-game';

export function savedComputerGame(): SavedComputerGame | null {
  return readJson<SavedComputerGame | null>(KEY, null);
}

export class ComputerController extends Emitter implements Controller {
  readonly kind = 'bot' as const;
  title: string;
  me: Color;
  readonly canRematch = true;
  game: Game;
  private foe: string;
  private setup: ComputerSetup;
  private botColor: Color;
  private engine: ComputerEngine;
  private timer = 0;
  private thinking = false;
  /**
   * True from the moment the engine is asked until its answer arrives. Without
   * it the hundred-millisecond tick sees a bot turn that nobody seems to be
   * working on, asks again, and the new ask kills the search the old one had
   * just started — a loop no engine can ever answer out of.
   */
  private searching = false;
  private closed = false;
  private engineFailed = false;
  private failReason = '';
  private engineNote = '';
  private lastScore: number | null = null;
  private drawLine = '';
  private drawLineAt = 0;
  /** Take-backs and engine stops, kept as PGN comments at the ply they happened. */
  private notes: { [ply: number]: string } = {};
  private takeBacks = 0;

  constructor(setup: ComputerSetup, saved?: SavedGame) {
    super();
    this.foe = setup.opponent === 'maia' ? 'MAIA' : 'Rodent IV';
    this.title = this.foe;
    this.engine = setup.opponent === 'maia' ? new MaiaEngine() : new RodentEngine();
    this.setup = { opponent: setup.opponent, level: setup.level, name: setup.name.trim() || 'You', me: setup.me, tc: setup.tc };
    this.me = setup.me;
    this.botColor = other(setup.me);
    this.game = saved ? Game.restore(saved) : new Game(setup.tc);
    if (saved) {
      // A resumed game keeps the take-backs and stops already played.
      const stored = savedComputerGame();
      this.takeBacks = stored && stored.takeBacks ? stored.takeBacks : 0;
      this.notes = stored && stored.notes ? stored.notes : {};
    }
    if (saved && !saved.result && this.game.ply() > 0 && setup.tc) this.game.startClock(this.game.turn());
  }

  player(color: Color): Player {
    if (color === this.me) return { name: this.setup.name };
    const rating = this.setup.level.rating;
    // The engine wears its own picture and colours on its bar, like a person.
    const foe: Player = {
      name: this.foe,
      avatarUrl: this.setup.opponent === 'maia' ? 'engines/maia.webp' : 'engines/rodent.webp',
      banner: this.setup.opponent,
    };
    return rating === null ? foe : { ...foe, rating };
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
    confirmDialog('Offer a draw?', this.foe + ' decides from its own reading of the position.', 'Offer draw').then((ok) => {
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
    if (this.engineFailed) return this.foe + ' stopped — match paused';
    if (this.game.turn() === this.botColor && (this.thinking || this.searching)) {
      return this.foe + ' is thinking…';
    }
    if (this.drawLine && Date.now() - this.drawLineAt < 6000) return this.drawLine;
    const turn = this.player(this.game.turn()).name + ' to move';
    return this.game.checkSquare() ? 'Check · ' + turn : turn;
  }

  notice(): Notice | null {
    if (!this.engineNote) return null;
    return {
      text: this.engineNote,
      actions: [{ label: 'Try again', primary: true, run: () => this.retryEngine() }],
    };
  }

  /** The engine could not start: give it another go on the next move. */
  private retryEngine(): void {
    this.engineNote = '';
    this.failReason = '';
    this.engineFailed = false;
    this.engine.terminate();
    this.changed();
  }

  /** Take-backs and anything that stopped the engine, as movetext comments. */
  pgnNotes(): { [ply: number]: string } {
    return this.notes;
  }

  /** How strong the opponent was, in the saved PGN, so a score can be read. */
  pgnTags(): { [name: string]: string } {
    const level = this.setup.level;
    const maia = this.setup.opponent === 'maia';
    const tags: { [name: string]: string } = {
      Event: 'P2Pawn — against the computer',
      Engine: this.foe,
      EngineLevel: level.label,
    };
    const installed = maia ? installedMaia() : null;
    tags.EngineVersion = maia ? (installed ? installed.version : 'unknown') : BUILT_IN_RODENT_VERSION;
    if (level.elo === null) tags.EngineStrength = 'Maximum, with no limiting';
    else if (level.rating === null) tags.EngineStrength = 'Unrated';
    else tags.EngineStrength = level.rating + ' Elo';
    if (maia) tags.EngineRating = maiaRating(level) + ' (human-like)';
    else if (level.elo !== null) tags.EngineRating = Math.max(800, Math.min(2800, level.elo)) + ' (UCI_Elo)';
    if (!maia) {
      tags.EngineSkill = String(level.skill);
      tags.EngineThinkMs = String(level.movetime);
    }
    if (level.rating !== null) {
      if (this.botColor === 'w') tags.WhiteElo = String(level.rating);
      else tags.BlackElo = String(level.rating);
    }
    if (this.engineFailed) tags.EngineStopped = this.failReason || 'the engine stopped';
    if (this.takeBacks) tags.TakeBacks = String(this.takeBacks);
    return tags;
  }

  tick(): void {
    if (this.closed || this.game.result) return;
    // A clock runs against the computer the same way it runs against a person:
    // whoever's flag falls loses, and the engine is asked for nothing more.
    const running = this.game.runningColor();
    if (running && this.game.timeLeft(running) <= 0) {
      this.cancelTimer();
      this.engine.stop();
      this.end(this.game.timeoutResult(running));
      return;
    }
    if (this.thinking || this.searching || this.engineFailed) return;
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
    this.searching = false;
    this.engine.stop();
    // A rematch is a new game: an engine that failed last time gets a chance.
    this.engineFailed = false;
    this.failReason = '';
    this.engineNote = '';
    this.setup.me = other(this.setup.me);
    this.me = this.setup.me;
    this.botColor = other(this.setup.me);
    this.game = new Game(this.setup.tc);
    this.notes = {};
    this.takeBacks = 0;
    this.lastScore = null;
    this.changed();
  }

  canUndo(): boolean {
    return this.game.ply() > 0 && !this.thinking;
  }

  undo(): void {
    if (this.thinking || this.game.ply() === 0) return;
    this.cancelTimer();
    // Taking a move back while the engine is still thinking cancels its search:
    // the button stays usable, and nothing waits on an answer nobody needs.
    this.searching = false;
    this.engine.stop();
    const moves = this.game.moves();
    const last = moves.length ? moves[moves.length - 1] : null;
    let steps = 1;
    if (this.game.turn() === this.me && last && last.color === this.botColor) steps = 2;
    steps = Math.min(steps, this.game.ply());
    for (let i = 0; i < steps; i++) this.game.undo();
    this.takeBacks += 1;
    this.note(this.game.ply(), 'take-back: ' + (steps === 1 ? '1 move' : steps + ' moves') + ' undone');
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
    this.searching = true;
    this.emit();
    const arrived = (result: EngineResult) => {
      this.searching = false;
      if (this.closed || this.game.result || this.game.turn() !== this.botColor) return;
      if (this.engineNote) this.engineNote = '';
      this.lastScore = result.score;
      if (result.score !== null && result.score < this.resignAt() && this.game.ply() >= 36) {
        this.end({ winner: this.me, reason: 'resignation' });
        return;
      }
      this.applyUci(result.uci);
    };
    const wentWrong = (error: any) => {
      this.searching = false;
      if (this.closed) return;
      if (error && error.message === 'engine cancelled') return;
      this.pause(this.reasonFor(error));
    };
    try {
      this.engine.choose(fen, history, this.setup.level).then(arrived, wentWrong);
    } catch (error) {
      // An engine that throws before it even starts still ends the search,
      // or the turn would sit waiting on it for ever.
      this.searching = false;
      this.pause(this.reasonFor(error));
    }
  }

  private resignAt(): number {
    const elo = this.setup.level.elo;
    if (elo === null) return -100001;
    if (elo >= 2000) return -1200;
    if (elo >= 1400) return -900;
    return -650;
  }

  /** Holds the match where it stands; nothing invents a move in its place. */
  private pause(reason: string): void {
    record('game', this.foe + ' stopped the match: ' + reason);
    this.cancelTimer();
    this.engine.stop();
    this.engineFailed = true;
    this.failReason = reason;
    this.note(this.game.ply(), 'engine stopped: ' + reason);
    this.engineNote = this.foe + ' stopped: ' + reason + '. The match is paused — no made-up moves are played.';
    this.emit();
  }

  private note(ply: number, text: string): void {
    if (ply <= 0) return;
    this.notes[ply] = this.notes[ply] ? this.notes[ply] + '; ' + text : text;
  }

  private reasonFor(error: any): string {
    const message = error && error.message ? String(error.message) : '';
    if (message === 'engine timeout') return 'it took too long to answer';
    if (message === 'engine worker failed') return 'it crashed';
    if (message === 'engine unavailable') return 'it could not start on this phone';
    if (message === 'MAIA is not installed') return 'MAIA is no longer installed';
    return message ? 'it stopped (' + message + ')' : 'it stopped';
  }

  private applyUci(uci: string | null): void {
    if (this.closed || this.game.result || this.game.turn() !== this.botColor) return;
    const played = uci
      ? !!this.game.play(uci.slice(0, 2) as Square, uci.slice(2, 4) as Square, (uci[4] as PieceSymbol) || undefined)
      : false;
    if (!played) {
      this.pause(uci ? 'it sent a move that is not legal here' : 'it sent no move');
      return;
    }
    this.changed();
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
      opponent: this.setup.opponent,
      name: this.setup.name,
      me: this.setup.me,
      tc: this.setup.tc,
      takeBacks: this.takeBacks || undefined,
      notes: Object.keys(this.notes).length ? this.notes : undefined,
      game: this.game.snapshot(),
    };
    writeJson(KEY, saved);
  }
}
