import assert from 'node:assert/strict';
import test from 'node:test';
import { clearMatches, deleteMatches, findMatch, matchList, saveMatch } from '../src/app/history.ts';

const entry = (mode: string, result = '1-0') => ({
  mode,
  white: 'White',
  black: 'Black',
  result,
  detail: 'Checkmate',
  plies: 4,
  moves: [
    { san: 'e4', color: 'w' as const },
    { san: 'e5', color: 'b' as const },
  ],
  pgn: '[Event "P2Pawn"]\n1. e4 e5',
});

test('a finished match is kept with its moves and PGN', () => {
  clearMatches();
  const saved = saveMatch(entry('Same phone'));
  assert.equal(saved.result, '1-0');
  assert.equal(saved.moves.length, 2);
  assert.match(saved.pgn, /1\. e4 e5/);
  assert.equal(matchList().length, 1);
  assert.equal(matchList()[0].id, saved.id);
  assert.ok(findMatch(saved.id));
});

test('newest match comes first', () => {
  clearMatches();
  const first = saveMatch(entry('Same phone'));
  const second = saveMatch(entry('Play a friend', '0-1'));
  const list = matchList();
  assert.equal(list.length, 2);
  assert.equal(list[0].id, second.id);
  assert.equal(list[1].id, first.id);
});

test('matches can be deleted one at a time or in a batch', () => {
  clearMatches();
  const keep = saveMatch(entry('Same phone'));
  const a = saveMatch(entry('Play computer'));
  const b = saveMatch(entry('Nearby'));
  deleteMatches([a.id, b.id]);
  const left = matchList();
  assert.equal(left.length, 1);
  assert.equal(left[0].id, keep.id);
  deleteMatches([keep.id]);
  assert.equal(matchList().length, 0);
  assert.equal(findMatch(keep.id), null);
});

test('ids are matched whole, never as fragments of each other', () => {
  clearMatches();
  const one = saveMatch(entry('Same phone'));
  const two = saveMatch(entry('Nearby'));
  // Deleting `one` must not take `two` with it, even if one id sits inside the
  // other's string by accident.
  deleteMatches([one.id]);
  const left = matchList();
  assert.equal(left.length, 1);
  assert.equal(left[0].id, two.id);
});
