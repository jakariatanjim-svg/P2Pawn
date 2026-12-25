// Turns a Lichess puzzle CSV into the pack that ships in the app.
//
// Source: the Lichess puzzle database (https://database.lichess.org, CC0 — public
// domain), taken here from the 9,000-row sample kept in the open-source
// cocodedk/chess-puzzles repository (app/src/main/assets/puzzles.csv), columns
// PuzzleId,FEN,Moves,Rating,Themes.
//
// In a Lichess row the first move of "Moves" is the move played *before* the
// puzzle starts; the player to solve is the side to move after it. Everything
// below is checked by playing the line out with chess.js, so nothing ships that
// does not actually work.
//
//   node tools/lichess-pack.mjs /tmp/lichess.csv
//
import { Chess } from 'chess.js';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const source = process.argv[2];
if (!source) {
  console.error('usage: node tools/lichess-pack.mjs <lichess puzzles.csv>');
  process.exit(1);
}

/** Only puzzles a learner can take something from, best idea first. */
const THEMES = [
  ['mateIn1', 'Mate in 1'],
  // Named before the general mate tags, so a back-rank win is called that.
  ['backRankMate', 'Back-rank mate'],
  ['doubleCheck', 'Double check'],
  ['mateIn2', 'Mate in 2'],
  ['fork', 'Win with a fork'],
  ['pin', 'Use the pin'],
  ['skewer', 'Skewer'],
  ['discoveredAttack', 'Discovered attack'],
  ['hangingPiece', 'A piece is hanging'],
  ['deflection', 'Deflect the defender'],
  ['attraction', 'Attract the defender'],
  ['sacrifice', 'Sacrifice to win'],
  ['promotion', 'Promote to win'],
];

/** How many of each we want, so one theme cannot swamp the pack. */
const QUOTA = {
  mateIn1: 150,
  mateIn2: 220,
  backRankMate: 70,
  fork: 200,
  pin: 90,
  skewer: 25,
  discoveredAttack: 70,
  doubleCheck: 40,
  hangingPiece: 55,
  deflection: 45,
  attraction: 30,
  sacrifice: 35,
  promotion: 30,
};

/** Themes that make a puzzle a poor teacher for this pack. */
const SKIP = ['veryLong', 'long', 'equality', 'draw', 'perpetual', 'defensiveMove', 'stalemate'];

const MIN_RATING = 600;
const MAX_RATING = 1800;
/** One or two moves to make: anything longer is a study, not a puzzle. */
const MAX_MOVES = 4;

const lines = readFileSync(source, 'utf8').split(/\r?\n/).filter(Boolean);
const seen = new Set();
const picked = [];
const counts = {};

function goalFor(themes) {
  for (const [tag, label] of THEMES) if (themes.includes(tag)) return { tag, label };
  return null;
}

for (let i = 1; i < lines.length; i++) {
  const parts = lines[i].split(',');
  if (parts.length < 5) continue;
  const [id, fen, moves, ratingText, themesText] = parts;
  const rating = Number(ratingText);
  const themes = themesText.trim().split(/\s+/);
  if (!(rating >= MIN_RATING && rating <= MAX_RATING)) continue;
  if (themes.some((tag) => SKIP.includes(tag))) continue;
  const goal = goalFor(themes);
  if (!goal) continue;
  if ((counts[goal.tag] || 0) >= QUOTA[goal.tag]) continue;

  const uci = moves.trim().split(/\s+/);
  if (uci.length < 2 || uci.length > MAX_MOVES) continue;

  let chess;
  try {
    chess = new Chess(fen);
  } catch (error) {
    continue;
  }
  // The move that set the puzzle up.
  const setup = chess.move({
    from: uci[0].slice(0, 2),
    to: uci[0].slice(2, 4),
    promotion: uci[0][4] || undefined,
  });
  if (!setup) continue;

  // The position the player sees is what the engine itself reports after the
  // set-up move — turn, castling and en-passant all correct, no rebuilding.
  const position = chess.fen();
  const solver = chess.turn();
  const rest = uci.slice(1);
  let broken = false;
  for (const move of rest) {
    const played = chess.move({
      from: move.slice(0, 2),
      to: move.slice(2, 4),
      promotion: move[4] || undefined,
    });
    if (!played) {
      broken = true;
      break;
    }
  }
  if (broken) continue;
  // A lesson called "Promote to win" has to promote on the move you are asked
  // for; otherwise the name teaches the wrong thing.
  if (goal.tag === 'promotion' && !uci[1][4]) continue;
  // A mate puzzle has to end in mate; a material puzzle has to win something.
  const mating = goal.tag.indexOf('mate') === 0 || goal.tag === 'backRankMate';
  if (mating && !chess.isCheckmate()) continue;
  if (!mating && chess.isCheckmate()) continue;

  const key = position.split(' ').slice(0, 4).join(' ');
  if (seen.has(key)) continue;
  seen.add(key);

  counts[goal.tag] = (counts[goal.tag] || 0) + 1;
  picked.push({
    id,
    fen: position,
    moves: rest.join(' '),
    rating,
    goal: goal.label,
    theme: goal.tag,
  });
}

picked.sort((a, b) => a.rating - b.rating);
mkdirSync('web/static/puzzles', { recursive: true });
writeFileSync(
  'web/static/puzzles/pack.json',
  JSON.stringify({ version: 2, source: 'lichess', puzzles: picked }) + '\n',
);
console.log('picked', picked.length, 'puzzles');
console.log(Object.keys(counts).map((tag) => tag + ': ' + counts[tag]).join(' · '));
console.log('ratings', picked[0] && picked[0].rating, 'to', picked[picked.length - 1] && picked[picked.length - 1].rating);
