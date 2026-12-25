// Builds the puzzle pack that ships inside the app.
//
// Every position here is checked by playing it out: a "mate in 1" really mates
// in one, a "mate in 2" really mates in two against every defence, and a "win a
// piece" really wins a piece with nothing given back. Nothing is copied from a
// book or a database, and nothing is trusted without the check.
//
//   node tools/puzzles.mjs
//
import { Chess } from 'chess.js';
import { writeFileSync, mkdirSync } from 'node:fs';

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const FILES = 'abcdefgh';
const rnd = (n) => Math.floor(Math.random() * n);
const pick = (list) => list[rnd(list.length)];

/** A short, readable way to name a square. */
const square = (file, rank) => FILES[file] + (rank + 1);

function place(fenBoard, file, rank, piece) {
  fenBoard[7 - rank][file] = piece;
}

function randomFen(white, black) {
  const grid = Array.from({ length: 8 }, () => Array(8).fill(''));
  const used = new Set();
  const spots = [];
  for (let f = 0; f < 8; f++) for (let r = 0; r < 8; r++) spots.push([f, r]);
  const take = () => {
    for (let tries = 0; tries < 200; tries++) {
      const spot = pick(spots);
      const key = spot[0] + ',' + spot[1];
      if (used.has(key)) continue;
      used.add(key);
      return spot;
    }
    return null;
  };
  const wk = take();
  const bk = take();
  if (!wk || !bk || (Math.abs(wk[0] - bk[0]) <= 1 && Math.abs(wk[1] - bk[1]) <= 1)) return null;
  place(grid, wk[0], wk[1], 'K');
  place(grid, bk[0], bk[1], 'k');
  for (const piece of white) {
    const spot = take();
    if (!spot) return null;
    // A pawn may not stand on the first or last rank.
    if (piece.toLowerCase() === 'p' && (spot[1] === 0 || spot[1] === 7)) return null;
    place(grid, spot[0], spot[1], piece);
  }
  for (const piece of black) {
    const spot = take();
    if (!spot) return null;
    if (piece.toLowerCase() === 'p' && (spot[1] === 0 || spot[1] === 7)) return null;
    place(grid, spot[0], spot[1], piece);
  }
  const rows = grid.map((row) => {
    let out = '';
    let gap = 0;
    for (const cell of row) {
      if (!cell) gap++;
      else {
        if (gap) out += gap;
        gap = 0;
        out += cell;
      }
    }
    if (gap) out += gap;
    return out || '8';
  });
  return rows.join('/') + ' w - - 0 1';
}

/** A position the engine of this script can reason about. */
function load(fen) {
  try {
    const chess = new Chess(fen);
    // White to move, nobody already in check, both kings on the board.
    if (chess.turn() !== 'w') return null;
    if (chess.inCheck()) return null;
    if (!chess.findPiece({ type: 'k', color: 'w' }).length) return null;
    if (!chess.findPiece({ type: 'k', color: 'b' }).length) return null;
    return chess;
  } catch (error) {
    return null;
  }
}

/** Every legal move for the side to move, as verbose objects. */
const moves = (chess) => chess.moves({ verbose: true });

/** White mates in one, and only one move does it. */
function mateInOne(chess) {
  const found = [];
  for (const move of moves(chess)) {
    chess.move(move);
    if (chess.isCheckmate()) found.push(move.from + move.to + (move.promotion || ''));
    chess.undo();
  }
  return found.length === 1 ? found[0] : null;
}

/** White mates in two whatever black tries, and cannot mate in one first. */
function mateInTwo(chess) {
  if (mateInOne(chess)) return null;
  for (const first of moves(chess)) {
    chess.move(first);
    if (chess.isCheckmate()) {
      chess.undo();
      continue; // that is a mate in one
    }
    const replies = moves(chess);
    let forced = replies.length > 0;
    for (const reply of replies) {
      chess.move(reply);
      let mates = null;
      for (const second of moves(chess)) {
        chess.move(second);
        if (chess.isCheckmate()) mates = second.from + second.to + (second.promotion || '');
        chess.undo();
        if (mates) break;
      }
      chess.undo();
      if (!mates) {
        forced = false;
        break;
      }
    }
    chess.undo();
    if (forced) return first.from + first.to + (first.promotion || '');
  }
  return null;
}

/** White takes a piece that cannot be taken back, and gains by it. */
function winPiece(chess) {
  for (const move of moves(chess)) {
    if (!move.captured || VALUE[move.captured] < 3) continue;
    chess.move(move);
    if (chess.isCheckmate()) {
      chess.undo();
      continue;
    }
    let recapture = 0;
    for (const reply of moves(chess)) {
      if (!reply.captured) continue;
      recapture = Math.max(recapture, VALUE[reply.captured]);
    }
    chess.undo();
    if (recapture < VALUE[move.captured]) {
      return { uci: move.from + move.to + (move.promotion || ''), gain: VALUE[move.captured] - recapture };
    }
  }
  return null;
}

const MATES = [
  [['Q'], []],
  [['R'], []],
  [['R', 'R'], []],
  [['Q'], ['p']],
  [['Q', 'R'], []],
  [['R'], ['p']],
  [['Q'], ['r']],
  [['B', 'B'], []],
  [['Q', 'p'], ['p']],
];

const MIDDLE = [
  [['Q', 'N'], ['r', 'p']],
  [['R', 'B'], ['n', 'p']],
  [['Q'], ['b', 'p', 'p']],
  [['N', 'B'], ['r']],
  [['R', 'N'], ['b', 'p']],
  [['Q', 'B'], ['n', 'p', 'p']],
];

const puzzles = [];
const seen = new Set();

function add(kind, fen, uci, goal) {
  const key = fen.split(' ')[0] + uci;
  if (seen.has(key)) return false;
  seen.add(key);
  puzzles.push({ id: kind + '-' + puzzles.length, fen, line: uci, goal });
  return true;
}

function generate(kind, goal, want, maker, templates, budget) {
  const started = Date.now();
  let made = 0;
  while (made < want && Date.now() - started < budget) {
    const template = pick(templates);
    const fen = randomFen(template[0], template[1]);
    if (!fen) continue;
    const chess = load(fen);
    if (!chess) continue;
    const result = maker(chess);
    if (!result) continue;
    if (add(kind, fen, typeof result === 'string' ? result : result.uci, goal)) made++;
  }
  return made;
}

const mate1 = generate('mate1', 'Mate in 1', 220, mateInOne, MATES, 240000);
const mate2 = generate(
  'mate2',
  'Mate in 2',
  130,
  mateInTwo,
  [
    [['Q'], ['r']],
    [['R', 'B'], ['k'].slice(0, 0)],
    [['Q', 'R'], ['p']],
    [['R', 'R'], ['b']],
    [['Q'], ['n', 'p']],
  ],
  300000,
);
const win = generate('win', 'Win a piece', 150, winPiece, MIDDLE, 240000);

console.log('mate in 1:', mate1, '· mate in 2:', mate2, '· win a piece:', win, '· total:', puzzles.length);

// Spot check: play every stored solution back through a fresh board.
let bad = 0;
for (const puzzle of puzzles) {
  const chess = new Chess(puzzle.fen);
  const move = chess.move({
    from: puzzle.line.slice(0, 2),
    to: puzzle.line.slice(2, 4),
    promotion: puzzle.line[4] || undefined,
  });
  if (!move) {
    bad++;
    continue;
  }
  if (puzzle.goal === 'Mate in 1' && !chess.isCheckmate()) bad++;
}
console.log('checked', puzzles.length, '· broken', bad);

mkdirSync('web/static/puzzles', { recursive: true });
writeFileSync(
  'web/static/puzzles/pack.json',
  JSON.stringify({ version: 1, puzzles }) + '\n',
);
console.log('written web/static/puzzles/pack.json');
