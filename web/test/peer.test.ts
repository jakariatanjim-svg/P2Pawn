// Two phones playing each other through an in-memory connection.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import type { Square } from 'chess.js';
import type { Link, LinkState } from '../src/net/link.ts';
import { PeerController, type PeerSession } from '../src/play/peer.ts';

const wire: Array<() => void> = [];

/** Delivers everything in flight, including replies. */
function flush(): void {
  while (wire.length) wire.shift()!();
}

class FakeLink implements Link {
  onMessage: (message: any) => void = () => {};
  onState: (state: LinkState) => void = () => {};
  peer!: FakeLink;
  lost = false;

  send(message: object): void {
    const copy = JSON.parse(JSON.stringify(message));
    if (!this.lost) wire.push(() => this.peer.onMessage(copy));
  }

  close(): void {
    this.onMessage = () => {};
  }
}

function connect(a: FakeLink, b: FakeLink): void {
  a.peer = b;
  b.peer = a;
  a.onState({ up: true, text: 'Connected' });
  b.onState({ up: true, text: 'Connected' });
}

function wait(ms: number): void {
  for (let passed = 0; passed < ms; passed += 1000) {
    mock.timers.tick(1000);
    flush();
  }
}

let saved: PeerSession | null = null;

function start(tc = { base: 300, inc: 0 }) {
  const links = [new FakeLink(), new FakeLink()];
  const host = new PeerController({
    link: links[0],
    title: 'Friend game',
    name: 'Tanjim',
    host: { tc, color: 'w' },
    save: (session) => (saved = session),
  });
  const guest = new PeerController({ link: links[1], title: 'Friend game', name: 'Rafi' });
  connect(links[0], links[1]);
  wait(2000);
  return { host, guest, hostLink: links[0], guestLink: links[1] };
}

function move(player: PeerController, from: string, to: string): void {
  player.move(from as Square, to as Square);
  flush();
}

beforeEach(() => mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 }));
afterEach(() => {
  mock.timers.reset();
  wire.length = 0;
  saved = null;
});

test('joining and moving', () => {
  const { host, guest } = start();
  assert.equal(guest.me, 'b');
  assert.equal(host.player('b').name, 'Rafi');
  assert.equal(guest.player('w').name, 'Tanjim');
  assert.equal(guest.canMove('b'), false);
  move(host, 'e2', 'e4');
  move(guest, 'e7', 'e5');
  assert.deepEqual(host.game.uciList(), ['e2e4', 'e7e5']);
  assert.deepEqual(guest.game.uciList(), ['e2e4', 'e7e5']);
});

test('a lost move is sent again', () => {
  const { host, guest, hostLink } = start();
  hostLink.lost = true;
  move(host, 'd2', 'd4');
  assert.equal(guest.game.ply(), 0);
  hostLink.lost = false;
  wait(10000);
  assert.deepEqual(guest.game.uciList(), ['d2d4']);
  assert.ok(guest.canMove('b'));
});

test('a host that restarts its app carries on the game', () => {
  const first = start();
  move(first.host, 'e2', 'e4');
  const session = saved!;
  first.hostLink.lost = true; // the app is gone
  wait(30000);
  assert.match(first.guest.status(), /offline/);

  const link = new FakeLink();
  const host = new PeerController({ link, title: 'Friend game', name: session.name, resume: session });
  connect(link, first.guestLink);
  wait(8000);
  assert.deepEqual(host.game.uciList(), ['e2e4']);
  move(first.guest, 'c7', 'c5');
  assert.deepEqual(host.game.uciList(), ['e2e4', 'c7c5']);
  assert.doesNotMatch(first.guest.status(), /offline/);
});

test('checkmate, then a rematch with colours swapped', () => {
  const { host, guest } = start();
  move(host, 'f2', 'f3');
  move(guest, 'e7', 'e5');
  move(host, 'g2', 'g4');
  move(guest, 'd8', 'h4');
  assert.deepEqual(host.game.result, { winner: 'b', reason: 'checkmate' });
  assert.equal(saved, null);
  guest.rematch();
  flush();
  assert.equal(host.notice()!.text, 'Rafi wants a rematch');
  host.notice()!.actions[0].run();
  flush();
  assert.equal(host.me, 'b');
  assert.equal(guest.me, 'w');
  assert.equal(guest.game.ply(), 0);
  move(guest, 'e2', 'e4');
  assert.deepEqual(host.game.uciList(), ['e2e4']);
});

test('running out of time', () => {
  const { host, guest } = start({ base: 60, inc: 0 });
  move(host, 'e2', 'e4');
  wait(61000);
  guest.tick();
  flush();
  assert.deepEqual(host.game.result, { winner: 'w', reason: 'timeout' });
  assert.deepEqual(guest.game.result, { winner: 'w', reason: 'timeout' });
});

test('an agreed take-back is written into the score on both phones', () => {
  const { host, guest } = start();
  move(host, 'e2', 'e4');
  move(guest, 'e7', 'e5');
  move(host, 'g1', 'f3');
  guest.requestUndo();
  flush();
  assert.match(host.notice()!.text, /asks to take back/);
  host.notice()!.actions[1].run(); // Accept
  flush();
  assert.deepEqual(host.game.uciList(), ['e2e4', 'e7e5']);
  assert.deepEqual(guest.game.uciList(), ['e2e4', 'e7e5']);
  const note = { 2: 'take-back: 1 move undone by agreement' };
  assert.deepEqual(host.pgnNotes(), note);
  assert.deepEqual(guest.pgnNotes(), note);
  assert.match(
    host.game.pgn('Tanjim', 'Rafi', {}, host.pgnNotes()),
    /\{take-back: 1 move undone by agreement\}/,
  );
});

test('a resumed game that has already ended keeps its clocks', () => {
  const session: PeerSession = {
    id: 'session',
    peerId: 'friend',
    peerName: 'Rafi',
    name: 'Tanjim',
    hosting: true,
    started: true,
    round: 1,
    me: 'w',
    // Saved ten minutes ago, with both clocks still on them.
    at: 1_000_000 - 600_000,
    game: {
      tc: { base: 60, inc: 0 },
      moves: ['e2e4', 'e7e5'],
      clocks: { w: 45000, b: 40000 },
      result: { winner: 'w', reason: 'resignation' },
    },
  };
  const host = new PeerController({ link: new FakeLink(), title: 'Friend game', name: 'Tanjim', resume: session });
  // A finished game has no running clock to charge for the time away.
  assert.equal(host.game.timeLeft('w'), 45000);
  assert.equal(host.game.timeLeft('b'), 40000);
});
