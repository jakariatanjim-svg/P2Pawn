// A game between two phones, over a relay, Wi-Fi or Bluetooth.
//
// The host picks the settings and colours. Each phone keeps its own copy of the
// game; moves carry the mover's remaining time, and periodic pings let a phone
// that missed something ask for the full state.
import type { PieceSymbol, Square } from 'chess.js';
import { Emitter, type Controller, type Notice, type Player } from './controller.ts';
import { Game, other, type Color, type Result, type SavedGame, type TimeControl } from '../chess/game.ts';
import type { Link, LinkState } from '../net/link.ts';
import { hex, randomBytes } from '../app/util.ts';
import { myIdentity } from '../net/friends.ts';
import { settings } from '../app/store.ts';
import { avatarUrl, hasBanner } from '../app/avatars.ts';
import { confirmDialog, toast } from '../ui/widgets.ts';

/** My public ID, sent so the other phone can ask to be friends. */
function myPub(): string {
  try {
    return validPub(myIdentity().nostrPub);
  } catch (error) {
    return '';
  }
}

/** Keeps only a well-formed public ID; anything else counts as none. */
function validPub(value: unknown): string {
  const text = String(value || '').toLowerCase();
  return /^[0-9a-f]{64}$/.test(text) ? text : '';
}

/** Keeps only a picture id from our own set; anything else counts as none. */
function validAvatar(value: unknown): string {
  const text = String(value || '');
  return avatarUrl(text) ? text : '';
}

/** Keeps only a banner id from our own set; anything else counts as none. */
function validBanner(value: unknown): string {
  const text = String(value || '');
  return hasBanner(text) ? text : '';
}

export interface PeerOptions {
  link: Link;
  title: string;
  name: string;
  /** Present on the host only. */
  host?: { tc: TimeControl | null; color: Color };
  /** Keeps the game across app restarts; called with null when there is nothing to keep. */
  save?: (session: PeerSession | null) => void;
  /** A saved game to carry on with. */
  resume?: PeerSession;
}

/** What one phone needs to rejoin a game under the same identity. */
export interface PeerSession {
  id: string;
  peerId: string;
  peerName: string;
  /** The other phone's chosen picture, when it sent one. */
  peerAvatar?: string;
  /** The other phone's chosen banner, when it sent one. */
  peerBanner?: string;
  /** The other phone's public ID, when it sent one. */
  peerPub?: string;
  name: string;
  hosting: boolean;
  started: boolean;
  round: number;
  me: Color;
  game: SavedGame;
  /** When this was saved, to charge the running clock for the time away. */
  at: number;
  /** Comments for the movetext, such as a take-back, keyed by ply. */
  notes?: { [ply: number]: string };
}

export class PeerController extends Emitter implements Controller {
  readonly title: string;
  readonly kind = 'friend' as const;
  readonly canRematch = true;
  game: Game;
  me: Color;
  /** Runs once, when both phones have the game. */
  onStart: () => void = () => {};
  /** A chat message from the other phone. */
  onChat: (text: string) => void = () => {};
  /** Voice signalling from the other phone. */
  onVoiceSignal: (data: any) => void = () => {};
  linkState: LinkState = { up: false, text: 'Connecting…' };
  private link: Link;
  private hosting: boolean;
  private tc: TimeControl | null;
  private name: string;
  private peerName = 'Friend';
  private peerAvatar = '';
  private peerBanner = '';
  private id = hex(randomBytes(6));
  private peerId = '';
  private peerPub = '';
  private round = 1;
  private started = false;
  private closed = false;
  private lastSeen = 0;
  private silent = false;
  private peerLeft = false;
  private drawIn = false;
  private drawOut = false;
  private takeIn = false;
  private takeOut = false;
  /** Comments for the movetext — a take-back, agreed by both phones. */
  private notes: { [ply: number]: string } = {};
  private rematchIn = false;
  private rematchOut = false;
  private timer = 0;
  private save: (session: PeerSession | null) => void;

  constructor(options: PeerOptions) {
    super();
    this.link = options.link;
    this.title = options.title;
    this.name = options.name;
    this.hosting = !!options.host;
    this.tc = options.host ? options.host.tc : null;
    this.me = options.host ? options.host.color : 'b';
    this.game = new Game(this.tc);
    this.save = options.save || (() => {});
    if (options.resume) this.restore(options.resume);
    this.link.onMessage = (message) => this.receive(message);
    this.link.onState = (state) => {
      this.linkState = state;
      this.emit();
    };
    this.timer = window.setInterval(() => this.heartbeat(), this.hosting || this.started ? 4000 : 2000);
    this.persist();
  }

  // ---------------- Controller

  /** The other phone's public ID, when it sent one; the key a friend request needs. */
  friendKey(): string {
    return this.peerPub;
  }

  player(color: Color): Player {
    if (color === this.me) {
      return { name: this.name, avatar: settings.avatar, banner: settings.banner };
    }
    return {
      name: this.peerName,
      avatar: this.peerAvatar || undefined,
      banner: this.peerBanner || undefined,
    };
  }

  canMove(color: Color): boolean {
    return this.started && !this.game.result && color === this.me && this.game.turn() === this.me;
  }

  move(from: Square, to: Square, promotion?: PieceSymbol): void {
    if (!this.canMove(this.me)) return;
    const ply = this.game.ply();
    if (!this.game.play(from, to, promotion)) return;
    this.drawIn = this.drawOut = false;
    this.post({ t: 'move', ply, uci: from + to + (promotion || ''), left: this.game.timeLeft(this.me) });
    this.emit();
  }

  resignLabel(): string {
    return 'Resign';
  }

  resign(): void {
    if (this.game.result) return;
    confirmDialog('Resign this game?', this.peerName + ' wins.', 'Resign', true).then((ok) => {
      if (!ok || this.game.result) return;
      this.post({ t: 'resign' });
      this.end({ winner: other(this.me), reason: 'resignation' });
    });
  }

  draw(): void {
    if (this.game.result) return;
    if (this.drawIn) {
      this.answerDraw(true);
      return;
    }
    if (this.drawOut) {
      toast('Draw offer already sent');
      return;
    }
    confirmDialog('Offer a draw?', 'Your opponent has to accept it.', 'Offer draw').then((ok) => {
      if (!ok || this.game.result) return;
      this.drawOut = true;
      this.post({ t: 'draw', a: 'offer' });
      this.emit();
    });
  }

  status(): string {
    if (!this.linkState.up) return this.linkState.text;
    if (this.peerLeft) return this.peerName + ' left the game';
    if (this.silent) return this.peerName + ' is offline · waiting';
    if (this.game.result) return this.rematchOut ? 'Rematch offer sent' : '';
    if (this.drawOut) return 'Draw offer sent';
    const check = this.game.checkSquare() ? 'Check · ' : '';
    return check + (this.game.turn() === this.me ? 'Your move' : this.peerName + ' to move');
  }

  notice(): Notice | null {
    if (this.takeIn && !this.game.result) {
      return {
        text: this.peerName + ' asks to take back their last move',
        actions: [
          { label: 'Decline', run: () => this.answerTakeBack(false) },
          { label: 'Accept', primary: true, run: () => this.answerTakeBack(true) },
        ],
      };
    }
    if (this.takeOut && !this.game.result) {
      return { text: 'Take-back asked · waiting for ' + this.peerName, actions: [] };
    }
    if (this.drawIn && !this.game.result) {
      return {
        text: this.peerName + ' offers a draw',
        actions: [
          { label: 'Decline', run: () => this.answerDraw(false) },
          { label: 'Accept', primary: true, run: () => this.answerDraw(true) },
        ],
      };
    }
    if (this.rematchIn && !this.rematchOut && this.game.result) {
      return {
        text: this.peerName + ' wants a rematch',
        actions: [{ label: 'Rematch', primary: true, run: () => this.rematch() }],
      };
    }
    return null;
  }

  tick(): void {
    const running = this.game.runningColor();
    if (!running || this.game.result) return;
    const left = this.game.timeLeft(running);
    if (running === this.me && left <= 0) {
      this.post({ t: 'flag' });
      this.end(this.game.timeoutResult(running));
    } else if (running !== this.me && left <= -10000) {
      // Their phone should have said so by now.
      this.end(this.game.timeoutResult(running));
      this.sendState();
    }
  }

  rematch(): void {
    if (!this.game.result) return;
    this.rematchOut = true;
    this.post({ t: 'rematch' });
    if (this.hosting && this.rematchIn) this.newRound();
    else this.emit();
  }

  sendChat(text: string): void {
    const clean = text.trim().slice(0, 500);
    if (!clean || !this.started || this.closed) return;
    this.post({ t: 'chat', text: clean });
  }

  sendVoiceSignal(data: unknown, options?: { qos?: 0 | 1 }): void {
    if (!this.started || this.closed) return;
    this.post({ t: 'voice', d: data }, options);
  }

  peerReady(): boolean {
    return this.started && !this.closed;
  }

  isHost(): boolean {
    return this.hosting;
  }

  /** A take-back is the opponent's to grant, so undo is never silent here. */
  canUndo(): boolean {
    return this.started && !this.game.result && this.game.ply() > 0 && !this.takeOut;
  }

  undo(): void {
    this.requestUndo();
  }

  /** Ask the other phone for one move back. Nothing moves until they agree. */
  requestUndo(): void {
    if (!this.started || this.game.result || this.takeOut) return;
    if (this.game.ply() < 1) return;
    this.takeOut = true;
    this.post({ t: 'takeback' });
    this.emit();
  }

  private answerTakeBack(accept: boolean): void {
    if (!this.takeIn) return;
    this.takeIn = false;
    this.post({ t: 'takeback', d: accept ? 'ok' : 'no' });
    if (accept && this.game.undo()) {
      this.note('take-back: 1 move undone by agreement');
      toast('Move taken back');
    }
    this.emit();
  }

  /** Comments to place in the movetext, keyed by ply. */
  pgnNotes(): { [ply: number]: string } {
    return this.notes;
  }

  private note(text: string): void {
    const ply = this.game.ply();
    this.notes[ply] = this.notes[ply] ? this.notes[ply] + '; ' + text : text;
  }

  leaveWarning(): string | null {
    return this.started && !this.game.result && !this.peerLeft ? 'Leaving resigns the game.' : null;
  }

  visibility(): void {}

  close(): void {
    if (this.closed) return;
    if (this.started) {
      if (!this.game.result) this.post({ t: 'resign' });
      this.post({ t: 'bye' });
    }
    this.closed = true;
    clearInterval(this.timer);
    this.link.close();
    this.save(null); // leaving on purpose ends it
  }

  // ---------------- saving

  protected emit(): void {
    if (!this.closed) this.persist();
    super.emit();
  }

  private persist(): void {
    if (this.game.result) {
      this.save(null);
      return;
    }
    this.save({
      id: this.id,
      peerId: this.peerId,
      peerName: this.peerName,
      peerAvatar: this.peerAvatar || undefined,
      peerBanner: this.peerBanner || undefined,
      peerPub: this.peerPub || undefined,
      name: this.name,
      hosting: this.hosting,
      started: this.started,
      round: this.round,
      me: this.me,
      game: this.game.snapshot(),
      at: Date.now(),
      notes: Object.keys(this.notes).length ? this.notes : undefined,
    });
  }

  private restore(saved: PeerSession): void {
    this.id = saved.id;
    this.peerId = saved.peerId;
    this.peerName = saved.peerName;
    this.peerAvatar = validAvatar(saved.peerAvatar);
    this.peerBanner = validBanner(saved.peerBanner);
    this.peerPub = saved.peerPub || '';
    this.hosting = saved.hosting;
    this.started = saved.started;
    this.load(saved.round, saved.me, saved.game);
    this.notes = saved.notes || {};
    const turn = this.game.turn();
    // A finished game has no clock to charge for the time away.
    if (!this.game.result && this.game.runningColor() === turn) {
      this.game.setClock(turn, saved.game.clocks[turn] - (Date.now() - saved.at));
    }
  }

  // ---------------- protocol

  private post(message: { t: string; [key: string]: unknown }, options?: { qos?: 0 | 1 }): void {
    this.link.send(Object.assign({ from: this.id, g: this.round }, message), options);
  }

  private heartbeat(): void {
    if (this.closed) return;
    if (!this.started) {
      if (!this.hosting) this.post({ t: 'join', name: this.name, avatar: settings.avatar, banner: settings.banner, pub: myPub() });
      return;
    }
    const silent = Date.now() - this.lastSeen > 13000;
    if (silent !== this.silent) {
      this.silent = silent;
      this.emit();
    }
    this.post({ t: 'ping', ply: this.game.ply(), over: !!this.game.result });
  }

  private receive(message: any): void {
    if (this.closed || !message || message.from === this.id) return;
    if (message.t === 'join') {
      if (this.hosting) this.admit(message);
      return;
    }
    if (message.t === 'start') {
      if (!this.hosting && message.to === this.id) this.begin(message);
      return;
    }
    if (!this.started || message.from !== this.peerId) return;
    this.lastSeen = Date.now();
    this.silent = false;
    this.peerLeft = false;

    if (message.t === 'voice') {
      this.onVoiceSignal(message.d);
    } else if (message.t === 'chat') {
      const text = String(message.text || '').trim().slice(0, 500);
      if (text) this.onChat(text);
    } else if (message.t === 'ping') this.onPing(message);
    else if (message.t === 'sync') this.sendState();
    else if (message.t === 'state') this.adopt(message);
    else if (message.t === 'bye') this.peerLeft = true;
    else if (message.g !== this.round) {
      if (message.g > this.round) this.post({ t: 'sync' });
    } else if (message.t === 'move') this.onMove(message);
    else if (message.t === 'resign') this.end({ winner: this.me, reason: 'resignation' });
    else if (message.t === 'flag') this.end(this.game.timeoutResult(other(this.me)));
    else if (message.t === 'draw') this.onDraw(message.a);
    else if (message.t === 'takeback') {
      if (!message.d) {
        // They want one move back: nothing happens unless I say yes.
        this.takeIn = true;
      } else if (message.d === 'ok' && this.takeOut) {
        this.takeOut = false;
        if (this.game.undo()) {
          this.note('take-back: 1 move undone by agreement');
          toast('Move taken back');
        }
      } else if (message.d === 'no') {
        this.takeOut = false;
        toast(this.peerName + ' said no to the take-back');
      }
    }
    else if (message.t === 'rematch') {
      this.rematchIn = true;
      if (this.hosting && this.rematchOut) this.newRound();
    }
    this.emit();
  }

  /** Host: a phone that knows the code wants to play. */
  private admit(message: any): void {
    if (this.peerId && message.from !== this.peerId) {
      // Only one opponent. A new id is accepted if the old one has gone quiet
      // (for example, their app was restarted).
      if (Date.now() - this.lastSeen < 10000) return;
    }
    const first = !this.started;
    this.peerId = message.from;
    this.peerName = String(message.name || 'Friend').slice(0, 24);
    this.peerAvatar = validAvatar(message.avatar);
    this.peerBanner = validBanner(message.banner);
    this.peerPub = validPub(message.pub);
    this.lastSeen = Date.now();
    this.started = true;
    this.sendStart();
    if (first) this.onStart();
    this.emit();
  }

  private sendStart(): void {
    this.post({
      t: 'start',
      to: this.peerId,
      host: this.name,
      avatar: settings.avatar,
      banner: settings.banner,
      pub: myPub(),
      color: other(this.me),
      state: this.game.snapshot(),
    });
  }

  /** Guest: the host accepted us, or began a new round. */
  private begin(message: any): void {
    const first = !this.started;
    this.peerId = message.from;
    this.peerName = String(message.host || 'Friend').slice(0, 24);
    this.peerAvatar = validAvatar(message.avatar);
    this.peerBanner = validBanner(message.banner);
    this.peerPub = validPub(message.pub);
    this.lastSeen = Date.now();
    if (first || message.g > this.round) this.load(message.g, message.color, message.state);
    this.started = true;
    if (first) {
      clearInterval(this.timer);
      this.timer = window.setInterval(() => this.heartbeat(), 4000);
      this.onStart();
    }
    this.emit();
  }

  private load(round: number, color: Color, state: SavedGame): void {
    // A new round is a new score, so last round's comments go with it.
    if (round !== this.round) this.notes = {};
    this.round = round;
    this.me = color;
    this.tc = state.tc;
    this.game = Game.restore(state);
    if (!this.game.result && this.game.ply() > 0 && state.tc) this.game.startClock(this.game.turn());
    this.drawIn = this.drawOut = this.rematchIn = this.rematchOut = false;
    this.takeIn = this.takeOut = false;
  }

  private sendState(): void {
    this.post({ t: 'state', color: other(this.me), state: this.game.snapshot() });
  }

  private adopt(message: any): void {
    const state: SavedGame = message.state;
    if (message.g < this.round) return;
    if (message.g === this.round) {
      // A decided game stays decided, and we never go back in moves.
      if (this.game.result && !state.result) return;
      if (state.moves.length < this.game.ply() && !state.result) return;
    }
    // Our colour is ours: it comes from the host's start message, never from
    // a state broadcast, so a reconnecting peer cannot turn the board around.
    this.load(message.g, this.me, state);
  }

  private onPing(message: any): void {
    if (message.g > this.round) this.post({ t: 'sync' });
    else if (message.g < this.round) this.sendState();
    else if (this.game.result && !message.over) this.sendState();
    else if (message.ply > this.game.ply() || (message.over && !this.game.result)) this.post({ t: 'sync' });
    else if (message.ply < this.game.ply()) this.sendState();
  }

  private onMove(message: any): void {
    if (message.ply === this.game.ply() && this.game.turn() !== this.me) {
      const uci = String(message.uci);
      const played = this.game.play(
        uci.slice(0, 2) as Square,
        uci.slice(2, 4) as Square,
        (uci.charAt(4) as PieceSymbol) || undefined,
      );
      if (played) {
        this.game.setClock(other(this.me), message.left);
        this.drawIn = this.drawOut = false;
      } else this.post({ t: 'sync' });
    } else if (message.ply > this.game.ply()) this.post({ t: 'sync' });
  }

  private onDraw(action: string): void {
    if (this.game.result) return;
    if (action === 'offer') this.drawIn = true;
    else if (action === 'accept' && this.drawOut) this.end({ winner: null, reason: 'agreement' });
    else if (action === 'decline') {
      this.drawOut = false;
      toast(this.peerName + ' declined the draw');
    }
  }

  private answerDraw(accept: boolean): void {
    this.drawIn = false;
    if (this.game.result) return;
    this.post({ t: 'draw', a: accept ? 'accept' : 'decline' });
    if (accept) this.end({ winner: null, reason: 'agreement' });
    else this.emit();
  }

  private newRound(): void {
    this.round += 1;
    this.me = other(this.me);
    this.game = new Game(this.tc);
    this.drawIn = this.drawOut = this.rematchIn = this.rematchOut = false;
    this.sendStart();
    this.emit();
  }

  private end(result: Result): void {
    this.game.finish(result);
    this.drawIn = this.drawOut = false;
    this.emit();
  }
}
