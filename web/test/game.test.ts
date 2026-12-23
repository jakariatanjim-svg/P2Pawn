import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Square } from 'chess.js';
import { Game, formatClock } from '../src/chess/game.ts';

function play(game: Game, moves: string, now = 0): void {
  moves.split(' ').forEach((uci) => {
    const move = game.play(uci.slice(0, 2) as Square, uci.slice(2, 4) as Square, uci[4] as 'q', now);
    assert.ok(move, 'illegal ' + uci);
  });
}

test('castling, en passant and underpromotion', () => {
  const castle = new Game(null);
  play(castle, 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 e1g1');
  assert.equal(castle.pieceColor('f1'), 'w');

  const enPassant = new Game(null);
  play(enPassant, 'e2e4 a7a6 e4e5 d7d5');
  assert.ok(enPassant.targets('e5').some((target) => target.to === 'd6' && target.capture));
  play(enPassant, 'e5d6');
  assert.equal(enPassant.pieceColor('d5'), null);

  const promotion = new Game(null, '8/P6k/8/8/8/8/7K/8 w - - 0 1');
  assert.ok(promotion.targets('a7')[0].promotion);
  play(promotion, 'a7a8n');
  assert.equal(promotion.board()[0][0]!.type, 'n');
});

test('how games end', () => {
  const mate = new Game(null);
  play(mate, 'f2f3 e7e5 g2g4 d8h4');
  assert.deepEqual(mate.result, { winner: 'b', reason: 'checkmate' });
  assert.equal(mate.checkSquare(), 'e1');
  assert.equal(mate.play('a2', 'a3'), null);

  const stalemate = new Game(null, '7k/8/5Q2/8/8/8/8/K7 w - - 0 1');
  play(stalemate, 'f6g6');
  assert.equal(stalemate.result!.reason, 'stalemate');

  const bare = new Game(null, '7k/8/8/8/8/8/6q1/7K w - - 0 1');
  play(bare, 'h1g2');
  assert.equal(bare.result!.reason, 'material');

  const repeat = new Game(null);
  play(repeat, 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8');
  assert.equal(repeat.result!.reason, 'repetition');

  const fifty = new Game(null, '4k3/8/8/8/8/8/4R3/4K3 w - - 99 80');
  play(fifty, 'e2d2');
  assert.equal(fifty.result!.reason, 'fifty-move');
});

test('clocks start after the first move, add the increment and follow take-backs', () => {
  const game = new Game({ base: 60, inc: 2 });
  assert.equal(game.timeLeft('w', 5000), 60000);
  play(game, 'e2e4', 10000);
  assert.equal(game.timeLeft('w', 20000), 60000);
  assert.equal(game.timeLeft('b', 13000), 57000);
  play(game, 'e7e5', 13000);
  assert.equal(game.timeLeft('b', 20000), 59000);
  assert.ok(game.undo(30000));
  assert.equal(game.timeLeft('b', 31000), 59000 - 1000 - 2000);
  assert.equal(game.ply(), 1);
});

test('time running out only wins if mate is possible', () => {
  const lone = new Game(null, '4k3/8/8/8/8/8/8/QQ2K3 w - - 0 1');
  assert.deepEqual(lone.timeoutResult('w'), { winner: null, reason: 'timeout' });
  assert.deepEqual(lone.timeoutResult('b'), { winner: 'w', reason: 'timeout' });
});

test('saved games come back, including Lichess-style castling', () => {
  const game = new Game({ base: 300, inc: 0 });
  play(game, 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6', 1000);
  const copy = Game.restore(game.snapshot());
  assert.ok(copy.replay('e1h1'));
  assert.equal(copy.pieceColor('g1'), 'w');
  assert.equal(copy.pieceColor('f1'), 'w');
  assert.equal(copy.ply(), 7);
});

test('clock text', () => {
  assert.equal(formatClock(600000), '10:00');
  assert.equal(formatClock(3725000), '1:02:05');
  assert.equal(formatClock(9450), '0:09.4');
  assert.equal(formatClock(-1), '0:00.0');
});
