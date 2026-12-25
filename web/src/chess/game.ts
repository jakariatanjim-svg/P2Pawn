// A game of chess with clocks. Move rules come from chess.js.
import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';

export type Color = 'w' | 'b';

export interface TimeControl {
  /** Seconds on each clock at the start. */
  base: number;
  /** Seconds added after each move. */
  inc: number;
}

export type Reason =
  | 'checkmate'
  | 'stalemate'
  | 'repetition'
  | 'fifty-move'
  | 'material'
  | 'resignation'
  | 'timeout'
  | 'agreement'
  | 'abandonment'
  | 'aborted'
  | 'other';

export interface Result {
  winner: Color | null;
  reason: Reason;
}

export interface Target {
  to: Square;
  capture: boolean;
  promotion: boolean;
}

export interface Clocks {
  w: number;
  b: number;
}

export const TIME_CONTROLS: Array<{ label: string; value: TimeControl | null }> = [
  { label: '1+0', value: { base: 60, inc: 0 } },
  { label: '3+2', value: { base: 180, inc: 2 } },
  { label: '5+0', value: { base: 300, inc: 0 } },
  { label: '10+0', value: { base: 600, inc: 0 } },
  { label: '15+10', value: { base: 900, inc: 10 } },
  { label: '30+0', value: { base: 1800, inc: 0 } },
  { label: 'No clock', value: null },
];

export function other(color: Color): Color {
  return color === 'w' ? 'b' : 'w';
}

export class Game {
  readonly tc: TimeControl | null;
  result: Result | null = null;
  private chess: Chess;
  // Kept here because chess.js rebuilds its history by replaying every move.
  private list: Move[] = [];
  private left: Clocks;
  private running: Color | null = null;
  private since = 0;
  private paused: Color | null = null;
  private snapshots: Clocks[] = [];

  constructor(tc: TimeControl | null, startFen?: string | null) {
    this.tc = tc;
    this.chess = startFen ? new Chess(startFen) : new Chess();
    const base = tc ? tc.base * 1000 : 0;
    this.left = { w: base, b: base };
  }

  turn(): Color {
    return this.chess.turn();
  }

  board() {
    return this.chess.board();
  }

  fen(): string {
    return this.chess.fen();
  }

  moves(): Move[] {
    return this.list;
  }

  ply(): number {
    return this.list.length;
  }

  uciList(): string[] {
    return this.moves().map((move) => move.from + move.to + (move.promotion || ''));
  }

  lastMove(): Move | null {
    return this.list.length ? this.list[this.list.length - 1] : null;
  }

  /** The square of a king in check, if any. */
  checkSquare(): Square | null {
    if (!this.chess.inCheck()) return null;
    const turn = this.turn();
    const rows = this.chess.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = rows[r][c];
        if (piece && piece.type === 'k' && piece.color === turn) return piece.square;
      }
    }
    return null;
  }

  pieceColor(square: Square): Color | null {
    const piece = this.chess.get(square);
    return piece ? piece.color : null;
  }

  targets(from: Square): Target[] {
    return this.chess.moves({ square: from, verbose: true }).map((move) => ({
      to: move.to,
      capture: !!move.captured,
      promotion: !!move.promotion,
    }));
  }

  /**
   * The squares a prepared move may be aimed at: the piece's own geometry,
   * with blockers, pins and check ignored — chess.com and Lichess both let a
   * premove be optimistic, and only the real rules decide it when the turn
   * actually arrives. Aiming at anything else is refused, so a premove can
   * never be nonsense.
   */
  premoveTargets(from: Square): Square[] {
    const piece = this.chess.get(from);
    // Asked about our own piece while the opponent is to move, so the side to
    // move says nothing about whether this square has a piece worth aiming.
    if (!piece) return [];
    const file = 'abcdefgh';
    const to = (f: number, r: number): Square | null =>
      f >= 0 && f < 8 && r >= 0 && r < 8 ? ((file[f] + (r + 1)) as Square) : null;
    const out: Square[] = [];
    const f0 = file.indexOf(from[0]);
    const r0 = Number(from[1]) - 1;
    const add = (f: number, r: number): void => {
      const at = to(f, r);
      if (!at) return;
      const owner = this.chess.get(at);
      if (!owner || owner.color !== piece.color) out.push(at);
    };
    const steps = (list: number[][]): void => {
      for (const [df, dr] of list) add(f0 + df, r0 + dr);
    };
    const ray = (df: number, dr: number): void => {
      let f = f0 + df;
      let r = r0 + dr;
      while (f >= 0 && f < 8 && r >= 0 && r < 8) {
        add(f, r);
        f += df;
        r += dr;
      }
    };
    switch (piece.type) {
      case 'p': {
        const up = piece.color === 'w' ? 1 : -1;
        add(f0, r0 + up);
        if (r0 === (piece.color === 'w' ? 1 : 6)) add(f0, r0 + 2 * up);
        // Diagonals onto an empty square are a bet — and a premove is a bet.
        add(f0 - 1, r0 + up);
        add(f0 + 1, r0 + up);
        break;
      }
      case 'n':
        steps([
          [1, 2],
          [2, 1],
          [2, -1],
          [1, -2],
          [-1, -2],
          [-2, -1],
          [-2, 1],
          [-1, 2],
        ]);
        break;
      case 'b':
        ray(1, 1);
        ray(1, -1);
        ray(-1, 1);
        ray(-1, -1);
        break;
      case 'r':
        ray(1, 0);
        ray(-1, 0);
        ray(0, 1);
        ray(0, -1);
        break;
      case 'q':
        ray(1, 0);
        ray(-1, 0);
        ray(0, 1);
        ray(0, -1);
        ray(1, 1);
        ray(1, -1);
        ray(-1, 1);
        ray(-1, -1);
        break;
      case 'k': {
        steps([
          [1, 0],
          [1, 1],
          [0, 1],
          [-1, 1],
          [-1, 0],
          [-1, -1],
          [0, -1],
          [1, -1],
        ]);
        // Castling is prepared as the king's two-square move, as both sites do.
        if (from[0] === 'e' && (from[1] === '1' || from[1] === '8')) {
          for (const df of [2, -2]) {
            const at = to(f0 + df, r0);
            if (at && !this.chess.get(at)) out.push(at);
          }
        }
        break;
      }
    }
    return out;
  }

  /** Plays a move and runs the clocks. Returns null if the move is illegal. */
  play(from: Square, to: Square, promotion?: PieceSymbol, now = Date.now()): Move | null {
    if (this.result) return null;
    const mover = this.turn();
    const remaining = this.timeLeft(mover, now);
    const before = { w: this.left.w, b: this.left.b };
    before[mover] = remaining;
    const move = this.apply(from, to, promotion);
    if (!move) return null;
    this.snapshots.push(before);
    if (this.tc) {
      // Clocks start once White has made the first move.
      if (this.running === mover) this.left[mover] = Math.max(0, remaining) + this.tc.inc * 1000;
      this.running = other(mover);
      this.since = now;
    }
    const result = this.positionResult();
    if (result) this.finish(result, now);
    return move;
  }

  /** Replays a move given as "e2e4" or "e7e8q", without touching the clocks. */
  replay(uci: string): Move | null {
    const from = uci.slice(0, 2) as Square;
    let to = uci.slice(2, 4) as Square;
    const piece = this.chess.get(from);
    const target = this.chess.get(to);
    // Some servers write castling as "king takes own rook".
    if (piece && target && piece.type === 'k' && target.type === 'r' && piece.color === target.color) {
      to = ((to > from ? 'g' : 'c') + from[1]) as Square;
    }
    return this.apply(from, to, (uci[4] as PieceSymbol) || undefined);
  }

  private apply(from: Square, to: Square, promotion?: PieceSymbol): Move | null {
    try {
      const move = this.chess.move({ from, to, promotion });
      this.list.push(move);
      return move;
    } catch (error) {
      return null;
    }
  }

  undo(now = Date.now()): boolean {
    if (!this.chess.undo()) return false;
    this.list.pop();
    this.result = null;
    const snapshot = this.snapshots.pop();
    if (snapshot) this.left = snapshot;
    this.paused = null;
    this.running = this.tc && this.ply() > 0 ? this.turn() : null;
    this.since = now;
    return true;
  }

  positionResult(): Result | null {
    if (this.chess.isCheckmate()) return { winner: other(this.turn()), reason: 'checkmate' };
    if (this.chess.isStalemate()) return { winner: null, reason: 'stalemate' };
    if (this.chess.isInsufficientMaterial()) return { winner: null, reason: 'material' };
    if (this.chess.isThreefoldRepetition()) return { winner: null, reason: 'repetition' };
    if (this.chess.isDraw()) return { winner: null, reason: 'fifty-move' };
    return null;
  }

  /** Running out of time loses, unless the other side could never give mate. */
  timeoutResult(flagged: Color): Result {
    const winner = other(flagged);
    const count: { [color: string]: string } = { w: '', b: '' };
    this.chess.board().forEach((row) =>
      row.forEach((piece) => {
        if (piece && piece.type !== 'k') count[piece.color] += piece.type;
      }),
    );
    const lone = count[winner] === '' || (/^[bn]$/.test(count[winner]) && count[flagged] === '');
    return { winner: lone ? null : winner, reason: 'timeout' };
  }

  finish(result: Result, now = Date.now()): void {
    if (this.result) return;
    this.stopClock(now);
    this.result = result;
  }

  // ---------------- clocks

  timeLeft(color: Color, now = Date.now()): number {
    return this.running === color ? this.left[color] - (now - this.since) : this.left[color];
  }

  clocks(now = Date.now()): Clocks {
    return { w: this.timeLeft('w', now), b: this.timeLeft('b', now) };
  }

  runningColor(): Color | null {
    return this.running;
  }

  setClock(color: Color, ms: number): void {
    this.left[color] = ms;
    if (this.running === color) this.since = Date.now();
  }

  startClock(color: Color, now = Date.now()): void {
    this.stopClock(now);
    this.running = color;
    this.since = now;
  }

  stopClock(now = Date.now()): void {
    if (this.running) {
      this.left[this.running] = this.timeLeft(this.running, now);
      this.running = null;
    }
  }

  pause(): void {
    if (this.running) {
      this.paused = this.running;
      this.stopClock();
    }
  }

  resume(): void {
    if (this.paused && !this.result) this.startClock(this.paused);
    this.paused = null;
  }

  /** The moves as PGN, with what shaped the game after the standard tags. */
  pgn(
    white: string,
    black: string,
    tags: { [name: string]: string } = {},
    notes: { [ply: number]: string } = {},
  ): string {
    const result = !this.result ? '*' : this.result.winner === 'w' ? '1-0' : this.result.winner === 'b' ? '0-1' : '1/2-1/2';
    const date = new Date().toISOString().slice(0, 10).replace(/-/g, '.');
    this.chess.setHeader('Event', 'P2Pawn game');
    this.chess.setHeader('Site', 'P2Pawn');
    this.chess.setHeader('Date', date);
    this.chess.setHeader('White', white);
    this.chess.setHeader('Black', black);
    this.chess.setHeader('Result', result);
    this.chess.setHeader('TimeControl', this.tc ? this.tc.base + '+' + this.tc.inc : '-');
    if (this.result) this.chess.setHeader('Termination', terminationTag(this.result));
    Object.keys(tags).forEach((name) => {
      const value = tags[name];
      if (value) this.chess.setHeader(name, value);
    });
    return withNotes(this.chess.pgn(), notes);
  }

  // ---------------- saving

  snapshot(): SavedGame {
    return {
      tc: this.tc,
      moves: this.uciList(),
      clocks: this.clocks(),
      result: this.result,
    };
  }

  /** Rebuilds a game from a saved or synchronised state. Clocks are left stopped. */
  static restore(saved: SavedGame): Game {
    const game = new Game(saved.tc);
    saved.moves.forEach((uci) => game.replay(uci));
    game.left = { w: saved.clocks.w, b: saved.clocks.b };
    if (saved.result) game.result = saved.result;
    return game;
  }
}

export interface SavedGame {
  tc: TimeControl | null;
  moves: string[];
  clocks: Clocks;
  result: Result | null;
}

/** How the game ended, in the words PGN uses. */
/** Appends {notes} to the movetext right after the move they belong to. */
function withNotes(pgn: string, notes: { [ply: number]: string }): string {
  const plies = Object.keys(notes).filter((key) => notes[Number(key)] && Number(key) > 0);
  if (!plies.length) return pgn;
  const lines = pgn.split('\n');
  let ply = 0;
  return lines
    .map((line) => {
      const trimmed = line.trim();
      if (trimmed === '' || line.startsWith('[')) return line;
      const out: string[] = [];
      trimmed.split(/\s+/).forEach((token) => {
        out.push(token);
        if (/^\d+\.+$/.test(token) || /^(1-0|0-1|1\/2-1\/2|\*)$/.test(token)) return;
        ply++;
        if (notes[ply]) out.push('{' + notes[ply] + '}');
      });
      return out.join(' ');
    })
    .join('\n');
}

function terminationTag(result: Result): string {
  if (result.reason === 'timeout') return 'time forfeit';
  if (result.reason === 'abandonment' || result.reason === 'aborted') return 'abandoned';
  return 'normal';
}

export function formatClock(ms: number): string {
  const clamped = Math.max(0, ms);
  if (clamped < 20000) {
    const tenths = Math.floor(clamped / 100);
    return '0:' + pad(Math.floor(tenths / 10)) + '.' + (tenths % 10);
  }
  const seconds = Math.ceil(clamped / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return (hours ? hours + ':' + pad(minutes) : String(minutes)) + ':' + pad(seconds % 60);
}

function pad(value: number): string {
  return (value < 10 ? '0' : '') + value;
}

export function resultText(result: Result, me: Color | null): { title: string; detail: string } {
  const reasons: { [reason in Reason]: string } = {
    checkmate: 'by checkmate',
    stalemate: 'by stalemate',
    repetition: 'by repetition',
    'fifty-move': 'by the fifty-move rule',
    material: 'not enough pieces to checkmate',
    resignation: 'by resignation',
    timeout: 'on time',
    agreement: 'by agreement',
    abandonment: 'opponent left the game',
    aborted: 'the game was called off',
    other: '',
  };
  let title: string;
  if (result.reason === 'aborted') title = 'Game aborted';
  else if (!result.winner) title = 'Draw';
  else if (me) title = result.winner === me ? 'You won' : 'You lost';
  else title = result.winner === 'w' ? 'White wins' : 'Black wins';
  return { title, detail: reasons[result.reason] };
}
