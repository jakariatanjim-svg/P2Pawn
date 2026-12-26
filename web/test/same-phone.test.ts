// Two players on one phone: what the saved score says after a take-back.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { SamePhoneController, savedSameGame } from '../src/play/same-phone.ts';

beforeEach(() => {
  window.localStorage.removeItem('p2pawn.same-phone');
});

test('a take-back on a shared phone is written into the score', () => {
  const game = new SamePhoneController({ white: 'Tanjim', black: 'Rafi', tc: null });
  game.move('e2', 'e4');
  game.move('e7', 'e5');
  game.undo();
  assert.deepEqual(game.game.uciList(), ['e2e4']);
  const note = { 1: 'take-back: 1 move undone' };
  assert.deepEqual(game.pgnNotes(), note);
  assert.match(game.game.pgn('Tanjim', 'Rafi', {}, game.pgnNotes()), /1\. e4 \{take-back: 1 move undone\}/);
  // The saved game carries it, so a resumed score still says what happened.
  assert.deepEqual(savedSameGame()!.notes, note);
});
