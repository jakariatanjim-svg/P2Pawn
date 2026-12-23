import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { base64url, queryParam, sha256, utf8Decode, utf8Encode } from '../src/app/util.ts';
import { isNewer } from '../src/app/update.ts';
import { newRoomCode, normalizeCode } from '../src/net/relay.ts';

test('SHA-256 matches Node', () => {
  for (const length of [0, 1, 55, 56, 63, 64, 65, 1000]) {
    const data = new Uint8Array(length).map((_, i) => (i * 31) & 255);
    assert.equal(Buffer.from(sha256(data)).toString('hex'), createHash('sha256').update(data).digest('hex'));
  }
  assert.equal(base64url(sha256(utf8Encode('abc'))), createHash('sha256').update('abc').digest('base64url'));
});

test('text survives the trip through bytes', () => {
  assert.equal(utf8Decode(utf8Encode('তানজিম ♞')), 'তানজিম ♞');
});

test('link parameters', () => {
  assert.equal(queryParam('p2pawn://oauth?code=a%2Bb&state=x+y#top', 'code'), 'a+b');
  assert.equal(queryParam('p2pawn://oauth?code=a%2Bb&state=x+y#top', 'state'), 'x y');
  assert.equal(queryParam('p2pawn://oauth', 'code'), null);
});

test('game codes forgive common typing mistakes', () => {
  const code = newRoomCode();
  assert.match(code, /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
  assert.equal(normalizeCode(' ' + code.toLowerCase().replace(/-/g, ' ')), code);
  assert.equal(normalizeCode('oooo-IIII-llll'), '0000-1111-1111');
  assert.equal(normalizeCode('0000-1111'), null);
  assert.equal(normalizeCode('0000-1111-UUUU'), null);
});

test('only higher versions count as updates', () => {
  assert.ok(isNewer('0.2.0', '0.1.9'));
  assert.ok(isNewer('1.0.0', '0.9.9'));
  assert.ok(!isNewer('0.1.0', '0.1.0'));
  assert.ok(!isNewer('0.1', '0.1.0'));
  assert.ok(!isNewer('0.0.9', '0.1.0'));
});
