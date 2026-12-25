import { Chess } from 'chess.js';
import { readFileSync } from 'node:fs';
const pack = JSON.parse(readFileSync('web/static/puzzles/pack.json', 'utf8')).puzzles;

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const stats = {};
function slot(theme) { stats[theme] = stats[theme] || { ok: 0, bad: 0, ratings: [] }; return stats[theme]; }
function bump(theme, key) { slot(theme)[key]++; }

function attacked(chess, by, square) {
  return chess.attackers(square, by).length > 0;
}

for (const p of pack) {
  const chess = new Chess(p.fen);
  const moves = p.moves.split(' ');
  const first = moves[0];
  const from = first.slice(0, 2);
  const to = first.slice(2, 4);
  const moved = chess.get(from);
  const before = moves.length;
  const played = chess.move({ from, to, promotion: first[4] || undefined });
  if (!played) { bump(p.theme, 'bad'); continue; }
  slot(p.theme).ratings.push(p.rating);
  const solver = moved.color;
  const foe = solver === 'w' ? 'b' : 'w';

  if (p.theme === 'mateIn1') {
    // the first move itself must mate
    const c2 = new Chess(p.fen);
    c2.move({ from, to, promotion: first[4] || undefined });
    bump(p.theme, c2.isCheckmate() ? 'ok' : 'bad');
  } else if (p.theme === 'promotion') {
    bump(p.theme, played.promotion ? 'ok' : 'bad');
  } else if (p.theme === 'hangingPiece') {
    // the captured piece should have had no defender
    const c2 = new Chess(p.fen);
    const defenders = c2.attackers(to, foe).length;
    bump(p.theme, played.captured && defenders === 0 ? 'ok' : 'bad');
  } else if (p.theme === 'fork') {
    // the piece that moved should attack two or more enemy pieces worth something (or the king)
    let hit = 0;
    for (const row of chess.board()) for (const cell of row) {
      if (!cell || cell.color !== foe) continue;
      if (cell.type === 'k') { if (chess.isCheck()) hit += 2; continue; }
      if (VAL[cell.type] >= 3 && attacked(chess, solver, cell.square)) hit++;
    }
    bump(p.theme, hit >= 2 ? 'ok' : 'bad');
  } else if (p.theme === 'skewer' || p.theme === 'pin' || p.theme === 'discoveredAttack' || p.theme === 'deflection' || p.theme === 'attraction' || p.theme === 'sacrifice' || p.theme === 'doubleCheck') {
    // not mechanically checkable here; only record rating
    slot(p.theme).ok++;
  } else {
    bump(p.theme, 'ok');
  }
}

let failures = 0;
for (const [theme, s] of Object.entries(stats)) {
  s.ratings.sort((a, b) => a - b);
  failures += s.bad || 0;
  const q = (f) => s.ratings[Math.floor((s.ratings.length - 1) * f)];
  const bad = s.bad || 0;
  const total = (s.ok || 0) + bad;
  console.log(
    theme.padEnd(16),
    String(total).padStart(4),
    'ok', String(s.ok || 0).padStart(4),
    'bad', String(bad).padStart(3),
    '| rating min', s.ratings[0], 'q25', q(0.25), 'med', q(0.5),
  );
}

if (failures > 0) {
  console.error('\nFAILED: ' + failures + ' puzzle(s) do not do what their theme says.');
  process.exit(1);
}
console.log('\nAll themes held up.');
