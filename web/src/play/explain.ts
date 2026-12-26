// Words for a move, and for why a position is lost.
//
// A lesson is only a lesson if it says what happened: which piece, from which
// square, what it took, what it now attacks, and — when the game ends — why the
// king cannot get away. All of it is read off the position, not written by hand
// per puzzle, so it is right for every one of the nine hundred.
import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';

type Color = 'w' | 'b';

const NAMES: { [key: string]: string } = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

const FILES = 'abcdefgh';

export function pieceName(type: PieceSymbol | string): string {
  return NAMES[type] || 'piece';
}

function other(color: Color): Color {
  return color === 'w' ? 'b' : 'w';
}

/** The square of a colour's king, if it is still on the board. */
export function kingSquare(chess: Chess, color: Color): Square | null {
  for (const row of chess.board()) {
    for (const cell of row) {
      if (cell && cell.type === 'k' && cell.color === color) return cell.square as Square;
    }
  }
  return null;
}

/** "the knight on g5" — the piece standing there, said out loud. */
export function pieceAt(chess: Chess, square: Square): string {
  const piece = chess.get(square);
  return piece ? 'the ' + pieceName(piece.type) + ' on ' + square : 'the piece on ' + square;
}

/** "the knight on g5 to f7", for naming the move before it is played. */
export function moveWords(chess: Chess, from: Square, to: Square): string {
  return pieceAt(chess, from) + ' to ' + to;
}

function each(squares: string[]): string {
  if (squares.length < 2) return squares[0] || '';
  return squares.slice(0, -1).join(', ') + ' and ' + squares[squares.length - 1];
}

/** The enemy pieces the piece on this square is attacking, as words. */
export function attackedBy(chess: Chess, square: Square, color: Color): string[] {
  const out: string[] = [];
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || cell.color === color || cell.type === 'k') continue;
      const attackers = chess.attackers(cell.square as Square, color);
      if (attackers.indexOf(square) >= 0) out.push(pieceName(cell.type) + ' on ' + cell.square);
    }
  }
  return out;
}

/** The squares strictly between two squares on one line, or none. */
function between(a: Square, b: Square): Square[] {
  const fa = FILES.indexOf(a[0]);
  const ra = Number(a[1]) - 1;
  const fb = FILES.indexOf(b[0]);
  const rb = Number(b[1]) - 1;
  const df = Math.sign(fb - fa);
  const dr = Math.sign(rb - ra);
  const straight = fa === fb || ra === rb;
  const diagonal = Math.abs(fb - fa) === Math.abs(rb - ra);
  if (!straight && !diagonal) return [];
  const out: Square[] = [];
  let f = fa + df;
  let r = ra + dr;
  while (f !== fb || r !== rb) {
    out.push((FILES[f] + (r + 1)) as Square);
    f += df;
    r += dr;
  }
  return out;
}

/**
 * Why the king cannot get out. Read from the final position: who is giving
 * check, whether the king has a square, and whether the line could be blocked
 * or the checker taken.
 */
export function mateStory(chess: Chess): string {
  const turn = chess.turn();
  const king = kingSquare(chess, turn);
  if (!king) return 'That is mate: the king is gone.';
  const checkers = chess.attackers(king, other(turn));
  const names = checkers.map((square) => pieceAt(chess, square as Square));
  const kingMoves = chess
    .moves({ verbose: true })
    .filter((move) => move.piece === 'k').length;

  const parts: string[] = [];
  if (checkers.length > 1) {
    parts.push('Two pieces give check at once — ' + each(names) + ' — so nothing can block them both.');
  } else if (checkers.length === 1) {
    parts.push('The check comes from ' + names[0] + '.');
    const checker = chess.get(checkers[0] as Square);
    if (checker && (checker.type === 'n' || checker.type === 'p')) {
      // A knight or a pawn checks over the pieces, so there is no line to block.
      parts.push('A ' + pieceName(checker.type) + ' cannot be blocked, and nothing can take it.');
    } else if (between(king, checkers[0] as Square).length) {
      // A line check: a piece could in principle step in, but nothing can.
      parts.push('Nothing can step between it and the king, and nothing can take it.');
    } else {
      parts.push('It stands right beside the king, so there is nothing to block and nothing to take.');
    }
  }
  if (kingMoves === 0) parts.push('The king has no square left to run to.');
  parts.push('That is mate.');
  return parts.join(' ');
}

/**
 * What the move did: the piece, both squares, what it took, what it now attacks
 * — and, if the game ended there, why.
 */
export function describeMove(chess: Chess, move: Move): string {
  const mover = pieceName(move.piece);
  const parts: string[] = [];

  if (move.isKingsideCastle() || move.isQueensideCastle()) {
    parts.push('The king castles from ' + move.from + ' to ' + move.to + '.');
  } else if (move.captured) {
    parts.push(
      'The ' + mover + ' goes from ' + move.from + ' to ' + move.to + ' and takes the ' + pieceName(move.captured) + '.',
    );
  } else {
    parts.push('The ' + mover + ' goes from ' + move.from + ' to ' + move.to + '.');
  }
  if (move.promotion) parts.push('The pawn becomes a ' + pieceName(move.promotion) + '.');

  const hits = attackedBy(chess, move.to, move.color);
  const mate = chess.isCheckmate();
  const check = chess.inCheck();

  if (mate) {
    parts.push('That is mate.');
  } else if (check) {
    const king = kingSquare(chess, other(move.color));
    parts.push('That is check: the king' + (king ? ' on ' + king : '') + ' is attacked.');
    if (hits.length) parts.push('The ' + mover + ' also attacks the ' + each(hits) + '.');
  } else if (hits.length >= 2) {
    parts.push('It attacks the ' + each(hits) + ' at once — only one of them can be saved.');
  } else if (hits.length === 1) {
    const square = hits[0].slice(hits[0].lastIndexOf(' ') + 1) as Square;
    const defended = chess.attackers(square, other(move.color)).length > 0;
    parts.push('It attacks the ' + hits[0] + (defended ? ', though that one is defended.' : ', and nothing defends it.'));
  }

  return parts.join(' ');
}

/** The move just played, with the reason it ends the game if it does. */
export function explainLastMove(chess: Chess, move: Move): string {
  if (!chess.isCheckmate()) return describeMove(chess, move);
  return describeMove(chess, move) + ' ' + mateStory(chess);
}
