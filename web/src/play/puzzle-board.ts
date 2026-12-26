// The board rules the two puzzle screens share: only the solver's own moves
// are taken, the stored answer is never picked by the player, and the
// position drawn is the run's own.
import type { PieceSymbol, Square } from 'chess.js';
import { BoardView } from '../ui/board.ts';
import type { PuzzleRun } from './puzzle-run.ts';

/** A board wired to a run, so tapping a piece shows only what the solver may do. */
export function puzzleBoard(
  run: PuzzleRun,
  move: (from: Square, to: Square, promotion?: PieceSymbol) => void,
  mayPick?: (square: Square) => boolean,
): BoardView {
  return new BoardView({
    canPick: (square) => (mayPick && !mayPick(square) ? false : run.canPick(square)),
    targets: (square) =>
      run.done || run.pending
        ? []
        : run.chess
            .moves({ square, verbose: true })
            .map((move) => ({ to: move.to as Square, capture: !!move.captured, promotion: !!move.promotion })),
    move,
  });
}

/** Draws the run's position, with the side to move at the bottom and its king marked in check. */
/** How a screen wants the position drawn: the move being taught, and the piece. */
export interface PuzzleView {
  guide?: { from: Square; to: Square } | null;
  spot?: Square | null;
}

/** Draws the run's position, optionally pointing at the move being taught. */
export function paintPuzzleBoard(board: BoardView, run: PuzzleRun, view: PuzzleView = {}): void {
  const rows = run.chess
    .board()
    .map((row) => row.map((cell) => (cell ? { type: cell.type, color: cell.color } : null)));
  const turn = run.chess.turn();
  let check: Square | null = null;
  if (run.chess.inCheck()) {
    for (const row of run.chess.board()) {
      for (const cell of row) {
        if (cell && cell.type === 'k' && cell.color === turn) check = cell.square as Square;
      }
    }
  }
  board.render({
    rows,
    ply: run.chess.history().length,
    // Never the side now to move: after mate that is the mated king, and the
    // board would turn over exactly as the win lands.
    orientation: run.solver,
    lastMove: null,
    check,
    turned: null,
    showTargets: true,
    guide: view.guide || null,
    spot: view.spot || null,
  });
}
