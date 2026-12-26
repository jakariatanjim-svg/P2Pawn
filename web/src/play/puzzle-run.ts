// One puzzle being worked on, with the rules every screen shares: the line
// that ships with the puzzle is the line that gets played, a move that is not
// the answer is never taken, and the defence answers on its own. The screens
// own the board and the words; this owns the position.
import { Chess, type PieceSymbol, type Square } from 'chess.js';

export interface PuzzleData {
  id: string;
  fen: string;
  /** Our move, the answer to it, our move again. */
  moves: string;
  rating: number;
  goal: string;
  theme: string;
}

export type Attempt = 'wrong' | 'played' | 'solved';

export class PuzzleRun {
  chess: Chess = new Chess();
  line: string[] = [];
  step = 0;
  done = false;
  puzzle: PuzzleData | null = null;
  /** The side being taught, fixed when the position loads: the board is seen
   *  from here to the end, mate or not. */
  solver: 'w' | 'b' = 'w';
  pending = 0;
  private changed: () => void;

  constructor(changed: () => void) {
    this.changed = changed;
  }

  load(puzzle: PuzzleData): void {
    window.clearTimeout(this.pending);
    this.pending = 0;
    this.puzzle = puzzle;
    this.chess = new Chess(puzzle.fen);
    this.solver = this.chess.turn();
    this.line = puzzle.moves.split(' ');
    this.step = 0;
    this.done = false;
    this.changed();
  }

  /** What to look at, in plain words, without giving the whole move away. */
  hint(): string {
    const first = this.line[0] || '';
    const piece = this.chess.get(first.slice(0, 2) as Square);
    const names: { [key: string]: string } = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
    if (!piece) return 'The first move is the one that ends it.';
    return 'Start with the ' + (names[piece.type] || 'piece') + ' on ' + first.slice(0, 2) + '.';
  }

  canPick(square: Square): boolean {
    if (this.done || this.pending) return false;
    const piece = this.chess.get(square);
    return !!piece && piece.color === this.chess.turn();
  }

  attempt(from: Square, to: Square, promotion?: PieceSymbol): Attempt {
    if (this.done || this.pending || !this.line.length) return 'wrong';
    const uci = from + to + (promotion || '');
    if (uci !== this.line[this.step]) return 'wrong';
    this.play(uci);
    this.step++;
    this.changed();
    if (this.step >= this.line.length || this.chess.isGameOver()) {
      this.done = true;
      this.changed();
      return 'solved';
    }
    // The defence the puzzle ships with, played after a beat so it is seen.
    this.pending = window.setTimeout(() => {
      this.pending = 0;
      this.play(this.line[this.step]);
      this.step++;
      if (this.step >= this.line.length || this.chess.isGameOver()) this.done = true;
      this.changed();
    }, 420);
    return 'played';
  }

  /** Plays one stored move by itself, for a lesson step the learner drives. */
  playNext(): boolean {
    if (this.done || this.step >= this.line.length) return false;
    this.play(this.line[this.step]);
    this.step++;
    if (this.step >= this.line.length || this.chess.isGameOver()) this.done = true;
    this.changed();
    return true;
  }

  /** The move the line expects next, as [from, to], or null at the end. */
  nextMove(): { from: Square; to: Square } | null {
    const uci = this.line[this.step];
    if (!uci || this.done) return null;
    return { from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square };
  }

  /** Plays the rest of the stored line, slowly, as a demonstration. */
  showSolution(): void {
    const stepOnce = () => {
      if (this.done || this.step >= this.line.length) {
        this.done = true;
        this.changed();
        return;
      }
      this.play(this.line[this.step]);
      this.step++;
      this.changed();
      if (this.step >= this.line.length || this.chess.isGameOver()) {
        this.done = true;
        this.changed();
        return;
      }
      this.pending = window.setTimeout(stepOnce, 900);
    };
    window.clearTimeout(this.pending);
    this.pending = window.setTimeout(stepOnce, 250);
  }

  stop(): void {
    window.clearTimeout(this.pending);
    this.pending = 0;
  }

  private play(uci: string): void {
    this.chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: (uci[4] as PieceSymbol) || undefined });
  }
}
