import assert from 'node:assert/strict';
import test from 'node:test';
import { seasonOn } from '../src/app/season.ts';

/** The phone's own clock decides the season; these are the boundaries the
 *  native splash in MainActivity.java also uses. */
const at = (month: number, day: number, year = 2026) => new Date(year, month - 1, day, 12, 0, 0);

test('each season begins on its own day and ends the day before the next', () => {
  assert.equal(seasonOn(at(12, 15)), 'late-autumn');
  assert.equal(seasonOn(at(12, 16)), 'winter');
  assert.equal(seasonOn(at(12, 25)), 'winter'); // the day the splash was wrong
  assert.equal(seasonOn(at(2, 13)), 'winter');
  assert.equal(seasonOn(at(2, 14)), 'spring');
  assert.equal(seasonOn(at(4, 13)), 'spring');
  assert.equal(seasonOn(at(4, 14)), 'summer');
  assert.equal(seasonOn(at(6, 14)), 'summer');
  assert.equal(seasonOn(at(6, 15)), 'monsoon');
  assert.equal(seasonOn(at(8, 15)), 'monsoon');
  assert.equal(seasonOn(at(8, 16)), 'autumn');
  assert.equal(seasonOn(at(10, 16)), 'autumn');
  assert.equal(seasonOn(at(10, 17)), 'late-autumn');
});

test('winter runs over the new year', () => {
  assert.equal(seasonOn(at(1, 1, 2027)), 'winter');
  assert.equal(seasonOn(at(1, 31, 2027)), 'winter');
  assert.equal(seasonOn(at(2, 1, 2027)), 'winter');
});
