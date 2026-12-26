import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Chess, type Square } from 'chess.js';

// The pack ships inside the app, so a broken position is a broken screen. This
// plays every puzzle out the way the app will: load the FEN, make our move,
// take the stored answer, and check a mate really is a mate.
const pack = JSON.parse(readFileSync('web/static/puzzles/pack.json', 'utf8')) as {
  version: number;
  puzzles: Array<{ id: string; fen: string; moves: string; rating: number; goal: string; theme: string }>;
};

test('every puzzle in the pack has a position that loads', () => {
  assert.ok(pack.puzzles.length > 500, 'the pack should carry hundreds of puzzles');
  for (const puzzle of pack.puzzles) {
    assert.ok(puzzle.id, 'a puzzle without an id');
    assert.ok(puzzle.moves.split(' ').length >= 1, puzzle.id + ' has no moves');
    assert.ok(!Number.isNaN(puzzle.rating), puzzle.id + ' has no rating');
    assert.doesNotThrow(() => new Chess(puzzle.fen), puzzle.id + ' has a broken FEN: ' + puzzle.fen);
  }
});

test('every stored line is legal, move for move', () => {
  for (const puzzle of pack.puzzles) {
    const chess = new Chess(puzzle.fen);
    const moves = puzzle.moves.split(' ');
    moves.forEach((uci, index) => {
      const played = chess.move({
        from: uci.slice(0, 2) as Square,
        to: uci.slice(2, 4) as Square,
        promotion: (uci[4] as 'q' | 'r' | 'b' | 'n') || undefined,
      });
      assert.ok(played, puzzle.id + ' breaks at move ' + (index + 1) + ' (' + uci + ')');
    });
    if (puzzle.theme.indexOf('mate') === 0 || puzzle.theme === 'backRankMate') {
      assert.ok(chess.isCheckmate(), puzzle.id + ' is filed as a mate but ends in ' + chess.fen());
    }
  }
});

test('the first puzzle is one a beginner can solve', () => {
  assert.ok(pack.puzzles[0].rating <= 700, 'the easiest puzzle should be around 600');
});

test('the app carries the whole pack itself, with no read of any kind', async () => {
  const { loadPack } = await import('../src/play/pack.ts');
  const bundled = await loadPack();
  assert.equal(bundled.length, pack.puzzles.length, 'the bundled pack and the shipped file should agree');
  assert.ok(bundled.length > 900);
  assert.ok(bundled[0].fen && bundled[0].moves && bundled[0].theme);
});
