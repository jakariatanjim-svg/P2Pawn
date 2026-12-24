// Playing against the computer on this phone. Two Levi personas: the chill
// coach, who plays human-strength chess and talks you through the game, and
// Evil Levi, the laser-mode meme come to life — deeper search, fewer
// mistakes, and no chill at all. The engine is a small alpha-beta search
// with capture extensions, tuned per persona.
import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';
import { Emitter, type Controller, type Notice, type Player } from './controller.ts';
import { Game, other, type Color, type Result, type SavedGame, type TimeControl } from '../chess/game.ts';
import { readJson, removeKey, writeJson } from '../app/store.ts';
import { confirmDialog } from '../ui/widgets.ts';

export type BotId = 'levi' | 'evil-levi';

export interface BotSetup {
  bot: BotId;
  name: string;
  me: Color;
  tc: TimeControl | null;
}

export interface SavedBotGame extends BotSetup {
  game: SavedGame;
}

export interface Persona {
  id: BotId;
  name: string;
  subtitle: string;
  rating: number;
  avatar: string;
  blurb: string;
  catchphrase: string;
  evil: boolean;
  depth: number;
  budgetMs: number;
  blunderChance: number;
  windowCp: number;
  bestChance: number;
  delayMin: number;
  delayMax: number;
  aggression: number;
  resignAt: number;
  drawAt: number;
  greeting: string[];
  thinking: string[];
  generic: string[];
  win: string[];
  lose: string[];
  draw: string[];
  resign: string[];
  drawYes: string[];
  drawNo: string[];
}

export const BOT_PERSONAS: Persona[] = [
  {
    id: 'levi',
    name: 'Levi',
    subtitle: 'The chill coach',
    rating: 1600,
    avatar: 'bots/levi.jpg',
    blurb: 'A friendly coach who plays human-strength chess, forgives small mistakes, and keeps the game fun.',
    catchphrase: "I'm just a chill guy who can improve your chess game. Pick me.",
    evil: false,
    depth: 2,
    budgetMs: 450,
    blunderChance: 0.1,
    windowCp: 70,
    bestChance: 0.6,
    delayMin: 450,
    delayMax: 1000,
    aggression: 4,
    resignAt: -750,
    drawAt: 150,
    greeting: [
      "Hey! I'm Levi. Play calm, think one move deeper, and we'll have a good game.",
      'Levi here. No pressure — just good chess and small lessons along the way.',
    ],
    thinking: ['Levi is thinking…', 'Hmm, let me look at that again…', 'One moment — calculating quietly…'],
    generic: [
      'Interesting. Very interesting.',
      "A solid move. Let's see where it leads.",
      'Noted. Now my turn to learn something.',
    ],
    win: ['Checkmate — good game! That finish was well earned.', 'Mate! Thanks for playing. Rematch?'],
    lose: ['You got me — beautifully played. Take the win, you earned it.', 'Checkmate against me? I will happily learn from that one.'],
    draw: ['A draw feels fair. Good fight.', "Half a point each — I'll take it."],
    resign: ["I'm lost here — I resign. Well played!"],
    drawYes: ['Deal — a draw sounds fair from here.'],
    drawNo: ["Not yet — there's still chess left in this position."],
  },
  {
    id: 'evil-levi',
    name: 'Evil Levi',
    subtitle: 'Laser mode',
    rating: 2500,
    avatar: 'bots/evil-levi.jpg',
    blurb: 'The meme, armed. Deeper calculation, almost no mistakes, and extremely proud of every rook.',
    catchphrase: 'Laser mode activated.',
    evil: true,
    depth: 3,
    budgetMs: 800,
    blunderChance: 0.015,
    windowCp: 18,
    bestChance: 0.85,
    delayMin: 280,
    delayMax: 750,
    aggression: 14,
    resignAt: -1400,
    drawAt: -100,
    greeting: ["Levi is… unavailable. Evil Levi is here now. Don't blunder."],
    thinking: ['Evil Levi is scanning the board…', 'Target locked… calculating…', 'Lasers warming up…'],
    generic: [
      'I saw that. I saw ALL of that.',
      'Your move has been… noted. Forever.',
      'Interesting little move. It changes nothing.',
    ],
    win: ['CHECKMATE. ROOK ROOK ROOK.', 'Mate. The lasers never miss.'],
    lose: ['WHAT. Impossible. My lasers—', 'You… beat the laser? ROOK. Angry ROOK.'],
    draw: ['A DRAW?! ROOK. …Fine. This time.'],
    resign: ['Enough. I resign — but the lasers remember this.'],
    drawYes: ["Fine. A draw. Don't let it happen again."],
    drawNo: ['Draw? NO. We play until someone falls. ROOK.'],
  },
];

export function botPersona(id: BotId): Persona {
  return id === 'evil-levi' ? BOT_PERSONAS[1] : BOT_PERSONAS[0];
}

const KEY = 'p2pawn.bot-game';

export function savedBotGame(): SavedBotGame | null {
  return readJson<SavedBotGame | null>(KEY, null);
}

// ---------------- the engine ----------------

const VALUES: { [type: string]: number } = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const MATE = 100000;
const TIMEOUT = { timeout: true };

const PST: { [type: string]: number[] } = {
  p: [
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
    5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0,
    5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0,
  ],
  n: [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -30, 0, 10, 15, 15, 10, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30,
    -30, 5, 10, 15, 15, 10, 5, -30,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50,
  ],
  b: [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 10, 10, 5, 0, -10,
    -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20,
  ],
  r: [
    0, 0, 0, 0, 0, 0, 0, 0,
    5, 10, 10, 10, 10, 10, 10, 5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    0, 0, 0, 5, 5, 0, 0, 0,
  ],
  q: [
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 5, 5, 5, 0, -10,
    -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5,
    -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20,
  ],
  k: [
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -10, -20, -20, -20, -20, -20, -20, -10,
    20, 20, 0, 0, 0, 0, 20, 20,
    20, 30, 10, 0, 0, 10, 30, 20,
  ],
};

const KING_END = [
  -50, -40, -30, -20, -20, -30, -40, -50,
  -30, -20, -10, 0, 0, -10, -20, -30,
  -30, -10, 20, 30, 30, 20, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30,
  -30, -10, 20, 30, 30, 20, -10, -30,
  -30, -30, 0, 0, 0, 0, -30, -30,
  -50, -30, -30, -30, -30, -30, -30, -50,
];

interface SearchCtx {
  nodes: number;
  deadline: number;
}

interface Scored {
  move: Move;
  score: number;
}

function evaluateWhite(chess: Chess): number {
  const rows = chess.board();
  let queens = 0;
  for (let r = 0; r < 8; r++)
    for (let c = 0; c < 8; c++) {
      const piece = rows[r][c];
      if (piece && piece.type === 'q') queens++;
    }
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = rows[r][c];
      if (!piece) continue;
      const at = r * 8 + c;
      const mirror = (7 - r) * 8 + c;
      const table = piece.type === 'k' && queens === 0 ? KING_END : PST[piece.type];
      const value = VALUES[piece.type] + (piece.color === 'w' ? table[at] : table[mirror]);
      score += piece.color === 'w' ? value : -value;
    }
  }
  return score;
}

function sideScore(chess: Chess): number {
  const score = evaluateWhite(chess);
  return chess.turn() === 'w' ? score : -score;
}

function orderScore(move: Move): number {
  let score = 0;
  if (move.captured) score += VALUES[move.captured] * 10 - VALUES[move.piece] / 10;
  if (move.promotion) score += 900;
  return score;
}

function orderedMoves(chess: Chess, capturesOnly: boolean): Move[] {
  const moves = chess.moves({ verbose: true }).filter((move) => !capturesOnly || move.captured || move.promotion);
  moves.sort((a, b) => orderScore(b) - orderScore(a));
  return moves;
}

function applyMove(chess: Chess, move: Move): void {
  chess.move({ from: move.from, to: move.to, promotion: move.promotion });
}

function checkClock(ctx: SearchCtx): void {
  ctx.nodes++;
  if (ctx.nodes % 1024 === 0 && Date.now() > ctx.deadline) throw TIMEOUT;
}

function qsearch(chess: Chess, alpha: number, beta: number, ctx: SearchCtx, ply: number): number {
  checkClock(ctx);
  if (chess.isCheckmate()) return -MATE + ply;
  if (chess.isStalemate() || chess.isDraw()) return 0;
  const stand = sideScore(chess);
  if (ply >= 8) return stand;
  const inCheck = chess.inCheck();
  if (!inCheck && stand >= beta) return stand;
  if (!inCheck && stand > alpha) alpha = stand;
  const moves = orderedMoves(chess, !inCheck);
  for (let i = 0; i < moves.length; i++) {
    applyMove(chess, moves[i]);
    const score = -qsearch(chess, -beta, -alpha, ctx, ply + 1);
    chess.undo();
    if (score >= beta) return score;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

function negamax(chess: Chess, depth: number, alpha: number, beta: number, ctx: SearchCtx, ply: number): number {
  checkClock(ctx);
  if (chess.isCheckmate()) return -MATE + ply;
  if (chess.isStalemate() || chess.isDraw()) return 0;
  if (depth === 0) return qsearch(chess, alpha, beta, ctx, ply);
  const moves = orderedMoves(chess, false);
  let best = -Infinity;
  for (let i = 0; i < moves.length; i++) {
    applyMove(chess, moves[i]);
    const score = -negamax(chess, depth - 1, -beta, -alpha, ctx, ply + 1);
    chess.undo();
    if (score > best) best = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }
  return best;
}

function rootSearch(chess: Chess, depth: number, ctx: SearchCtx, hint: string): Scored[] {
  const moves = orderedMoves(chess, false);
  if (hint) {
    const at = moves.findIndex((move) => move.from + move.to + (move.promotion || '') === hint);
    if (at > 0) moves.unshift(moves.splice(at, 1)[0]);
  }
  const scored: Scored[] = [];
  for (let i = 0; i < moves.length; i++) {
    applyMove(chess, moves[i]);
    const score = -negamax(chess, depth - 1, -Infinity, Infinity, ctx, 1);
    chess.undo();
    scored.push({ move: moves[i], score });
  }
  scored.sort((a, b) => b.score - a.score || orderScore(b.move) - orderScore(a.move));
  return scored;
}

export interface BotChoice {
  move: Move | null;
  resign: boolean;
  /** The bot's own score for the position, in centipawns. */
  score: number;
}

/** Picks the bot's move for a position. Human-feeling randomness comes from
 *  the persona: Levi picks among near-best moves and slips sometimes;
 *  Evil Levi almost always takes the engine's choice. */
export function botChoice(fen: string, persona: Persona, ply: number): BotChoice {
  const chess = new Chess(fen);
  const legal = orderedMoves(chess, false);
  if (!legal.length) return { move: null, resign: false, score: 0 };
  const ctx: SearchCtx = { nodes: 0, deadline: Date.now() + persona.budgetMs };
  let best: Scored[] = legal.map((move) => ({ move, score: orderScore(move) }));
  let hint = '';
  for (let depth = 1; depth <= persona.depth; depth++) {
    try {
      best = rootSearch(chess, depth, ctx, hint);
      hint = best.length ? best[0].move.from + best[0].move.to + (best[0].move.promotion || '') : '';
    } catch (error) {
      if (error !== TIMEOUT) throw error;
      break;
    }
    if (Date.now() >= ctx.deadline) break;
  }
  // Persona flavour: captures and checks get a small push, bigger for Evil Levi.
  const me = chess.turn();
  best.forEach((item) => {
    const move = item.move;
    let bonus = 0;
    if (move.captured) bonus += persona.aggression + VALUES[move.captured] / 10;
    if (move.promotion) bonus += persona.aggression;
    if (ply < 14 && (move.piece === 'n' || move.piece === 'b')) {
      const home = me === 'w' ? '1' : '8';
      if (move.from[1] === home) bonus += 8;
    }
    const probe = new Chess(fen);
    applyMove(probe, move);
    if (probe.inCheck()) bonus += persona.aggression * 2;
    item.score += bonus;
  });
  best.sort((a, b) => b.score - a.score);
  const top = best[0];
  if (ply >= 36 && top.score < persona.resignAt) return { move: null, resign: true, score: top.score };

  let pool: Scored[];
  if (Math.random() < persona.blunderChance) {
    pool = best.slice(0, Math.min(6, best.length));
    return { move: pool[Math.floor(Math.random() * pool.length)].move, resign: false, score: top.score };
  }
  pool = best.filter((item) => item.score >= top.score - persona.windowCp);
  if (!pool.length) pool = [top];
  const chosen = Math.random() < persona.bestChance ? top : pool[Math.floor(Math.random() * pool.length)];
  return { move: chosen.move, resign: false, score: top.score };
}

// ---------------- the controller ----------------

const PIECE_NAMES: { [type: string]: string } = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

export class BotController extends Emitter implements Controller {
  readonly title: string;
  me: Color;
  readonly canRematch = true;
  game: Game;
  private setup: BotSetup;
  private persona: Persona;
  private botColor: Color;
  private timer = 0;
  private thinking = false;
  private closed = false;
  private line = '';
  private lineAt = 0;
  private lastLine = '';
  private thinkText = '';
  private activated = false;

  constructor(setup: BotSetup, saved?: SavedGame) {
    super();
    this.setup = { bot: setup.bot, name: setup.name.trim() || 'You', me: setup.me, tc: setup.tc };
    this.persona = botPersona(setup.bot);
    this.title = this.persona.name;
    this.me = setup.me;
    this.botColor = other(setup.me);
    this.game = saved ? Game.restore(saved) : new Game(setup.tc);
    if (saved && !saved.result && this.game.ply() > 0 && setup.tc) this.game.startClock(this.game.turn());
    if (!saved) this.say(this.pickLine(this.persona.greeting));
  }

  player(color: Color): Player {
    if (color === this.me) return { name: this.setup.name };
    return { name: this.persona.name, rating: this.persona.rating, avatar: this.persona.avatar };
  }

  canMove(color: Color): boolean {
    return !this.game.result && !this.thinking && color === this.me && this.game.turn() === color;
  }

  move(from: Square, to: Square, promotion?: PieceSymbol): void {
    if (!this.canMove(this.me)) return;
    if (this.game.play(from, to, promotion)) {
      this.line = '';
      this.lineAt = 0;
      this.changed();
    }
  }

  resignLabel(): string {
    return 'Resign';
  }

  resign(): void {
    if (this.game.result) return;
    confirmDialog('Resign?', this.persona.name + ' wins the game.', 'Resign', true).then((ok) => {
      if (ok && !this.game.result) this.end({ winner: this.botColor, reason: 'resignation' });
    });
  }

  draw(): void {
    if (this.game.result || this.game.turn() !== this.me) return;
    confirmDialog('Offer a draw?', this.persona.name + ' will decide.', 'Offer draw').then((ok) => {
      if (!ok || this.game.result) return;
      const choice = botChoice(this.game.fen(), this.persona, this.game.ply());
      if (choice.score <= this.persona.drawAt) {
        this.say(this.pickLine(this.persona.drawYes));
        this.end({ winner: null, reason: 'agreement' });
      } else {
        this.say(this.pickLine(this.persona.drawNo));
        this.emit();
      }
    });
  }

  status(): string {
    if (this.game.result) return '';
    if (this.game.turn() === this.botColor && this.thinking) return this.thinkText;
    if (this.line && Date.now() - this.lineAt < 8000) return this.line;
    const turn = this.player(this.game.turn()).name + ' to move';
    return this.game.checkSquare() ? 'Check · ' + turn : turn;
  }

  notice(): Notice | null {
    return null;
  }

  tick(): void {
    if (this.closed || this.thinking || this.game.result) return;
    if (this.game.turn() !== this.botColor) return;
    this.thinking = true;
    this.thinkText =
      this.persona.evil && !this.activated ? 'Laser mode activated.' : this.pickLine(this.persona.thinking);
    this.emit();
    const wait = this.persona.delayMin + Math.random() * (this.persona.delayMax - this.persona.delayMin);
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      this.thinking = false;
      if (!this.closed && !this.game.result && this.game.turn() === this.botColor) this.botMove();
    }, wait);
  }

  rematch(): void {
    this.cancelTimer();
    this.setup.me = other(this.setup.me);
    this.me = this.setup.me;
    this.botColor = other(this.setup.me);
    this.game = new Game(this.setup.tc);
    this.activated = false;
    this.line = '';
    this.say(this.pickLine(this.persona.greeting));
    this.changed();
  }

  canUndo(): boolean {
    return this.game.ply() > 0 && !this.thinking;
  }

  undo(): void {
    if (this.thinking || this.game.ply() === 0) return;
    this.cancelTimer();
    const moves = this.game.moves();
    const last = moves.length ? moves[moves.length - 1] : null;
    let steps = 1;
    if (this.game.turn() === this.me && last && last.color === this.botColor) steps = 2;
    steps = Math.min(steps, this.game.ply());
    for (let i = 0; i < steps; i++) this.game.undo();
    this.line = '';
    this.lineAt = 0;
    this.changed();
  }

  leaveWarning(): string | null {
    return null; // the game is saved and can be resumed
  }

  visibility(visible: boolean): void {
    if (visible) this.game.resume();
    else {
      this.cancelTimer();
      this.game.pause();
      this.save();
    }
  }

  close(): void {
    this.closed = true;
    this.cancelTimer();
    this.game.pause();
    this.save();
  }

  private botMove(): void {
    const choice = botChoice(this.game.fen(), this.persona, this.game.ply());
    if (choice.resign) {
      this.say(this.pickLine(this.persona.resign));
      this.end({ winner: this.me, reason: 'resignation' });
      return;
    }
    let played = choice.move ? this.game.play(choice.move.from, choice.move.to, choice.move.promotion) : null;
    if (!played) {
      const legal = new Chess(this.game.fen()).moves({ verbose: true });
      if (legal.length) played = this.game.play(legal[0].from, legal[0].to, legal[0].promotion);
    }
    if (!played) return;
    this.activated = true;
    this.say(this.reaction(played));
    this.changed();
  }

  private reaction(move: Move): string {
    const result = this.game.result;
    if (result) {
      if (result.winner === this.botColor) return this.pickLine(this.persona.win);
      if (result.winner === this.me) return this.pickLine(this.persona.lose);
      return this.pickLine(this.persona.draw);
    }
    if (this.game.checkSquare()) {
      return this.persona.evil
        ? 'Check. Your king is in my sights.'
        : 'Check — watch that king!';
    }
    if (move.captured) {
      if (this.persona.evil) {
        if (move.captured === 'r') return 'ROOK! Yes. Mine now. ROOK.';
        if (move.captured === 'q') return 'Your queen is gone. The lasers feed.';
        return 'Target captured. ' + PIECE_NAMES[move.captured] + '.';
      }
      if (move.captured === 'q') return "Ouch, I'll happily take that queen.";
      if (move.captured === 'r') return 'Thank you — a rook is a lovely gift.';
      return 'Got it — thank you.';
    }
    if (move.promotion) return this.persona.evil ? 'A new queen joins the lasers.' : 'Promotion — nicely timed.';
    return Math.random() < 0.22 ? this.pickLine(this.persona.generic) : '';
  }

  private pickLine(lines: string[]): string {
    const choices = lines.filter((line) => line !== this.lastLine);
    const pool = choices.length ? choices : lines;
    const line = pool[Math.floor(Math.random() * pool.length)] || lines[0];
    this.lastLine = line;
    return line;
  }

  private say(text: string): void {
    this.line = text;
    this.lastLine = text;
    this.lineAt = Date.now();
  }

  private cancelTimer(): void {
    if (this.timer) window.clearTimeout(this.timer);
    this.timer = 0;
    this.thinking = false;
  }

  private end(result: Result): void {
    this.game.finish(result);
    this.changed();
  }

  private changed(): void {
    this.save();
    this.emit();
  }

  private save(): void {
    if (this.game.result || this.game.ply() === 0) {
      removeKey(KEY);
      return;
    }
    const saved: SavedBotGame = {
      bot: this.setup.bot,
      name: this.setup.name,
      me: this.setup.me,
      tc: this.setup.tc,
      game: this.game.snapshot(),
    };
    writeJson(KEY, saved);
  }
}
