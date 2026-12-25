// A finished game, shown back on the board. The game screen drives it like any
// other controller, so the board, the scoresheet and the settings all work —
// only the playing is taken away.
import type { PieceSymbol, Square } from 'chess.js';
import { Emitter, type Controller, type Notice, type Player } from './controller.ts';
import { Game, type Color } from '../chess/game.ts';
import type { SavedMatch } from '../app/history.ts';

export class ReplayController extends Emitter implements Controller {
  readonly title: string;
  readonly kind = 'other' as const;
  readonly replay = true;
  readonly me = null;
  readonly canRematch = false;
  game: Game;
  private moves: string[];
  private sans: string[];
  private shown = 0;

  constructor(match: SavedMatch) {
    super();
    this.title = match.white + ' vs ' + match.black;
    // Records saved before the app kept uci can still be stepped through by
    // their PGN-less moves list; anything missing simply stops the replay.
    this.moves = match.moves.map((move) => move.uci || '').filter(Boolean);
    this.sans = match.moves.filter((move) => move.uci).map((move) => move.san);
    this.shown = this.moves.length;
    this.game = this.build(this.shown);
  }

  private build(plies: number): Game {
    const game = new Game(null);
    for (let i = 0; i < plies; i++) game.replay(this.moves[i]);
    return game;
  }

  total(): number {
    return this.moves.length;
  }

  at(): number {
    return this.shown;
  }

  /** Jump to a ply: 0 is the empty board, total() is the last move played. */
  goTo(plies: number): void {
    const next = Math.max(0, Math.min(this.moves.length, plies));
    if (next === this.shown) return;
    this.shown = next;
    this.game = this.build(next);
    this.emit();
  }

  step(delta: number): void {
    this.goTo(this.shown + delta);
  }

  // ---------------- Controller

  player(color: Color): Player {
    return { name: color === 'w' ? this.title.split(' vs ')[0] : this.title.split(' vs ')[1] };
  }

  canMove(): boolean {
    return false;
  }

  move(_from: Square, _to: Square, _promotion?: PieceSymbol): void {}

  resignLabel(): string {
    return 'Resign';
  }

  resign(): void {}

  draw(): void {}

  status(): string {
    if (!this.moves.length) return 'Nothing to replay';
    if (this.shown === 0) return 'Start of the game · ' + Math.ceil(this.moves.length / 2) + ' moves';
    const san = this.sans[this.shown - 1] || '';
    return 'Move ' + Math.ceil(this.shown / 2) + ' of ' + Math.ceil(this.moves.length / 2) + (san ? ' · ' + san : '');
  }

  notice(): Notice | null {
    return null;
  }

  tick(): void {}

  rematch(): void {}

  canUndo(): boolean {
    return false;
  }

  undo(): void {}

  leaveWarning(): string | null {
    return null;
  }

  visibility(): void {}

  close(): void {}
}
