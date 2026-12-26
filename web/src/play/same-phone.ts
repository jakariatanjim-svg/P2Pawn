// Two players sharing one phone. The game is saved after every move.
import type { PieceSymbol, Square } from 'chess.js';
import { Emitter, type Controller, type Notice, type Player } from './controller.ts';
import { Game, other, type Color, type Result, type SavedGame, type TimeControl } from '../chess/game.ts';
import { readJson, removeKey, writeJson } from '../app/store.ts';
import { confirmDialog } from '../ui/widgets.ts';

export interface SameSetup {
  white: string;
  black: string;
  tc: TimeControl | null;
}

export interface SavedSameGame extends SameSetup {
  game: SavedGame;
  /** Comments for the movetext, such as a take-back, keyed by ply. */
  notes?: { [ply: number]: string };
}

const KEY = 'p2pawn.same-phone';

export function savedSameGame(): SavedSameGame | null {
  return readJson<SavedSameGame | null>(KEY, null);
}

export class SamePhoneController extends Emitter implements Controller {
  readonly title = 'Same phone';
  readonly kind = 'local' as const;
  readonly me = null;
  readonly canRematch = true;
  game: Game;
  private setup: SameSetup;
  private notes: { [ply: number]: string } = {};

  constructor(setup: SameSetup, saved?: SavedGame) {
    super();
    this.setup = { white: setup.white, black: setup.black, tc: setup.tc };
    this.game = saved ? Game.restore(saved) : new Game(setup.tc);
    if (saved) {
      const stored = savedSameGame();
      this.notes = stored && stored.notes ? stored.notes : {};
    }
    if (saved && !saved.result && this.game.ply() > 0 && setup.tc) this.game.startClock(this.game.turn());
  }

  player(color: Color): Player {
    return { name: color === 'w' ? this.setup.white : this.setup.black };
  }

  canMove(color: Color): boolean {
    return !this.game.result && this.game.turn() === color;
  }

  move(from: Square, to: Square, promotion?: PieceSymbol): void {
    if (this.game.play(from, to, promotion)) this.changed();
  }

  resignLabel(): string {
    return 'Resign';
  }

  resign(): void {
    if (this.game.result) return;
    const side = this.game.turn();
    const winner = other(side);
    confirmDialog(this.player(side).name + ' resigns?', this.player(winner).name + ' wins the game.', 'Resign', true).then(
      (ok) => {
        if (ok) this.end({ winner, reason: 'resignation' });
      },
    );
  }

  draw(): void {
    if (this.game.result) return;
    confirmDialog('Agree to a draw?', 'Both players need to agree.', 'Draw').then((ok) => {
      if (ok) this.end({ winner: null, reason: 'agreement' });
    });
  }

  status(): string {
    if (this.game.result) return '';
    const turn = this.player(this.game.turn()).name + ' to move';
    return this.game.checkSquare() ? 'Check · ' + turn : turn;
  }

  notice(): Notice | null {
    return null;
  }

  tick(): void {
    const running = this.game.runningColor();
    if (running && this.game.timeLeft(running) <= 0) this.end(this.game.timeoutResult(running));
  }

  rematch(): void {
    this.setup = { white: this.setup.black, black: this.setup.white, tc: this.setup.tc };
    this.game = new Game(this.setup.tc);
    this.changed();
  }

  canUndo(): boolean {
    return this.game.ply() > 0;
  }

  undo(): void {
    if (!this.game.undo()) return;
    // The saved score says what happened: a move came back off the board.
    this.note('take-back: 1 move undone');
    this.changed();
  }

  /** Comments to place in the movetext, keyed by ply. */
  pgnNotes(): { [ply: number]: string } {
    return this.notes;
  }

  private note(text: string): void {
    const ply = this.game.ply();
    this.notes[ply] = this.notes[ply] ? this.notes[ply] + '; ' + text : text;
  }

  /** One move back, and only after the table agrees — never two. */
  requestUndo(): void {
    if (!this.canUndo()) return;
    const side = this.game.turn();
    const mover = this.player(other(side)).name;
    confirmDialog('Take back ' + mover + "'s last move?", 'Both players keep the clock.', 'Take back').then(
      (ok) => {
        // Re-check: someone may have moved while the question was open.
        if (ok && this.canUndo()) this.undo();
      },
    );
  }

  leaveWarning(): string | null {
    return null; // the game is saved and can be resumed
  }

  visibility(visible: boolean): void {
    if (visible) this.game.resume();
    else {
      this.game.pause();
      this.save();
    }
  }

  close(): void {
    this.game.pause();
    this.save();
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
    const saved: SavedSameGame = {
      white: this.setup.white,
      black: this.setup.black,
      tc: this.setup.tc,
      game: this.game.snapshot(),
      notes: Object.keys(this.notes).length ? this.notes : undefined,
    };
    writeJson(KEY, saved);
  }
}
