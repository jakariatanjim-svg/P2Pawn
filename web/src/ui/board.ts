// The board: draws a position and turns taps and drags into moves.
import type { PieceSymbol, Square } from 'chess.js';
import { h } from './dom.ts';
import { settings, type PieceSet } from '../app/store.ts';
import { motionAllowed as motionOn } from './weather.ts';
import { playSound } from './sound.ts';
import type { SeasonId } from '../app/season.ts';
import type { Color, Target } from '../chess/game.ts';

export interface Piece {
  type: PieceSymbol;
  color: Color;
}

/** The last move, as chess.js reports it. */
export interface LastMove {
  from: Square;
  to: Square;
  color?: Color;
  captured?: PieceSymbol;
  flags?: string;
  promotion?: PieceSymbol;
}

export interface BoardState {
  /** Rank 8 first, as chess.js returns it. */
  rows: Array<Array<Piece | null>>;
  ply: number;
  orientation: Color;
  lastMove: LastMove | null;
  check: Square | null;
  /** Pieces of this colour are drawn upside down, for the player sitting opposite. */
  turned: Color | null;
  showTargets: boolean;
  /** A move queued for the player's next turn, marked on the board. */
  premove?: { from: Square; to: Square } | null;
  /** A move the coach is pointing at: the square to lift from and the one to
   *  land on. Only a lesson uses it, and it never answers a puzzle on its own. */
  guide?: { from: Square; to: Square } | null;
  /** The square whose piece is being pointed out, glowing under it. */
  spot?: Square | null;
}

export interface BoardActions {
  canPick(square: Square): boolean;
  targets(square: Square): Target[];
  move(from: Square, to: Square, promotion?: PieceSymbol): void;
  /** True while the opponent is to move and this is one of our own pieces. */
  canPrePick?(square: Square): boolean;
  /** Where that piece may be aimed while the opponent moves, geometry only. */
  preTargets?(square: Square): Square[];
  /** Queues a move for our next turn; the game screen plays or drops it. */
  premove?(from: Square, to: Square): void;
  clearPremove?(): void;
}

export function pieceUrl(color: Color, type: PieceSymbol, set: PieceSet = settings.pieces): string {
  return 'pieces/' + set + '/' + color + type.toUpperCase() + '.svg';
}

const FILES = 'abcdefgh';

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

/** Frost grown from the four corners: a few branches each, with twigs. */
function frostSvg(): string {
  const corners: Array<[number, number, number]> = [[0, 0, 0], [100, 0, 90], [100, 100, 180], [0, 100, 270]];
  let lines = '';
  corners.forEach(([x, y, turn]) => {
    for (let b = 0; b < 5; b++) {
      const angle = ((turn + 8 + b * 20 + rand(-6, 6)) * Math.PI) / 180;
      const length = rand(16, 34);
      const mx = x + Math.cos(angle) * length * 0.5;
      const my = y + Math.sin(angle) * length * 0.5;
      const ex = x + Math.cos(angle) * length;
      const ey = y + Math.sin(angle) * length;
      lines += '<polyline points="' + x + ',' + y + ' ' + mx + ',' + my + ' ' + ex + ',' + ey + '"/>';
      const twig = angle + (rand(0, 1) < 0.5 ? -0.5 : 0.5);
      lines += '<polyline points="' + mx + ',' + my + ' ' + (mx + Math.cos(twig) * length * 0.35) + ',' + (my + Math.sin(twig) * length * 0.35) + '"/>';
    }
  });
  return '<svg viewBox="0 0 100 100" preserveAspectRatio="none" class="frost">' + lines + '</svg>';
}

/** How long a piece takes to slide, by set: Tatiana is soft and slow, Caliente snappy. */
const SLIDE_MS: { [set: string]: number } = { tatiana: 200, caliente: 120, modern: 140, chessnut: 170 };

interface Cell {
  el: HTMLDivElement;
  img: HTMLImageElement;
  rank: HTMLSpanElement | null;
  file: HTMLSpanElement | null;
  /** The square's own name (d4), shown on every square when the player asks. */
  name: HTMLSpanElement;
}

interface Drag {
  from: Square;
  x: number;
  y: number;
  moved: boolean;
  wasSelected: boolean;
}

export class BoardView {
  readonly el: HTMLDivElement;
  private grid: HTMLDivElement;
  private ghost: HTMLImageElement;
  private cells: Cell[] = [];
  private actions: BoardActions;
  private state: BoardState | null = null;
  private selected: Square | null = null;
  private targets: Target[] = [];
  /** The current selection is a queued move, not a move that can be played yet. */
  private pre = false;
  /** Squares the prepared move may be aimed at, while a piece is picked. */
  private preList: Square[] = [];
  private drag: Drag | null = null;
  private picker: HTMLDivElement | null = null;
  private size = 0;
  private shownPly = -1;
  private skipAnimation = false;
  /** The king that was checkmated and has tipped over, until the next game. */
  private fallen: Square | null = null;
  /** The picture after a checkmate, until the next game. */
  private finaleEl: HTMLElement | null = null;

  constructor(actions: BoardActions) {
    this.actions = actions;
    this.grid = h('div', { class: 'grid', role: 'group', 'aria-label': 'Chess board' });
    this.ghost = h('img', { class: 'ghost', alt: '' });
    this.ghost.style.display = 'none';
    this.el = h('div', { class: 'board' + (settings.coordsEverywhere ? ' all-coords' : '') }, this.grid, this.ghost);
    for (let i = 0; i < 64; i++) {
      const row = Math.floor(i / 8);
      const col = i % 8;
      const img = h('img', { class: 'piece', alt: '', draggable: 'false' });
      img.style.display = 'none';
      const rank = col === 0 ? h('span', { class: 'coord rank' }) : null;
      const file = row === 7 ? h('span', { class: 'coord file' }) : null;
      const name = h('span', { class: 'coord name' });
      const el = h('div', { class: 'sq' }, h('div', { class: 'mark' }), name, rank, file, img, h('div', { class: 'dot' }));
      el.style.left = col * 12.5 + '%';
      el.style.top = row * 12.5 + '%';
      this.cells.push({ el, img, rank, file, name });
      this.grid.appendChild(el);
    }
    this.listen();
  }

  /** The middle of a square in window coordinates, for effects over the board. */
  centerOf(square: Square): { x: number; y: number } {
    const box = this.cells[this.indexOf(square)].el.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  }

  setSize(px: number): void {
    this.size = Math.floor(px / 8) * 8;
    this.el.style.width = this.size + 'px';
    this.el.style.height = this.size + 'px';
    this.el.style.fontSize = Math.max(9, Math.floor(this.size / 36)) + 'px';
  }

  /** When a game starts, the pieces settle in one by one, nearest row first. */
  enter(): void {
    if (!motionOn() || !settings.moveAnim) return;
    this.el.classList.add('enter');
    for (let i = 0; i < 64; i++) {
      const cell = this.cells[i];
      if (cell.img.style.display === 'none') continue;
      const row = Math.floor(i / 8);
      const col = i % 8;
      cell.img.style.animationDelay = Math.min(320, (7 - row) * 24 + col * 10) + 'ms';
    }
    window.setTimeout(() => {
      this.el.classList.remove('enter');
      for (let i = 0; i < 64; i++) this.cells[i].img.style.animationDelay = '';
    }, 950);
  }

  render(state: BoardState): void {
    const previous = this.state;
    this.state = state;
    if (previous && previous.ply !== state.ply) this.closePicker();
    if (this.selected) {
      if (this.pre) this.targets = [];
      else if (this.actions.canPick(this.selected)) this.targets = this.actions.targets(this.selected);
      else this.clearSelection();
    }
    this.paint();
    if (state.ply === this.shownPly + 1 && state.lastMove) {
      if (!this.skipAnimation && settings.moveAnim) this.slide(state.lastMove.from, state.lastMove.to);
      if (state.lastMove.captured) this.vanish(state.lastMove);
      if (state.lastMove.promotion) this.ring(state.lastMove.to);
    }
    if (state.ply === 0) {
      this.fallen = null;
      this.clearFinale();
    }
    if (state.ply !== this.shownPly) this.skipAnimation = false;
    this.shownPly = state.ply;
    if (state.check && (!previous || previous.check !== state.check)) this.nudge(state.check);
  }

  /** After a checkmate, the season's own picture covers the board: frost, drops, a sweep of sun, falling leaves, petals or fog. */
  finale(season: SeasonId): void {
    this.clearFinale();
    const el = h('div', { class: 'finale finale-' + season, 'aria-hidden': 'true' });
    if (season === 'winter') {
      el.innerHTML = frostSvg();
    } else if (season === 'monsoon') {
      for (let i = 0; i < 14; i++) {
        el.appendChild(h('span', { class: 'finale-drop', style: 'left:' + rand(4, 92) + '%;top:' + rand(4, 92) + '%;width:' + rand(4, 9) + 'px;height:' + rand(4, 9) + 'px' }));
      }
    } else if (season === 'summer') {
      el.appendChild(h('span', { class: 'finale-sweep' }));
    } else if (season === 'autumn' || season === 'spring') {
      const colors = season === 'autumn' ? ['#c7682a', '#d9a22a', '#9c3f1d'] : ['#f4b6c8', '#ffd6e0', '#e88aa6'];
      for (let i = 0; i < 12; i++) {
        el.appendChild(
          h('span', {
            class: 'finale-fall',
            style: 'left:' + rand(2, 96) + '%;animation-delay:' + rand(0, 1.6).toFixed(2) + 's;background:' + colors[Math.floor(rand(0, colors.length))],
          }),
        );
      }
    } else {
      el.appendChild(h('span', { class: 'finale-fog' }));
    }
    this.el.appendChild(el);
    this.finaleEl = el;
  }

  private clearFinale(): void {
    if (this.finaleEl && this.finaleEl.parentNode) this.finaleEl.parentNode.removeChild(this.finaleEl);
    this.finaleEl = null;
  }

  /** The captured piece shrinks away on its square. En passant takes a pawn from beside the target. */
  private vanish(move: LastMove): void {
    if (!move.captured) return;
    const enPassant = !!move.flags && move.flags.indexOf('e') >= 0;
    const at = (enPassant ? move.to[0] + move.from[1] : move.to) as Square;
    const color: Color = move.color === 'w' ? 'b' : 'w';
    const img = h('img', { src: pieceUrl(color, move.captured), alt: '' });
    if (this.state && this.state.turned === color) img.style.transform = 'rotate(180deg)';
    // The piece does not blink out: it is cut, tips over and comes apart, so
    // the eye follows it off the square instead of just missing it.
    const ghost = h('div', { class: 'vanish' }, img, h('span', { class: 'slash' }));
    for (let i = 0; i < 3; i++) ghost.appendChild(h('span', { class: 'shard s' + i }));
    this.cells[this.indexOf(at)].el.appendChild(ghost);
    window.setTimeout(() => {
      if (ghost.parentNode) ghost.parentNode.removeChild(ghost);
    }, 460);
  }

  /** A promoted pawn gets one ring around its new square. */
  private ring(square: Square): void {
    const el = this.cells[this.indexOf(square)].el;
    el.className = el.className + ' promoted';
  }

  /** The losing king tips over onto its side after checkmate. */
  tipOver(color: Color): void {
    const state = this.state;
    if (!state) return;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = state.rows[r][c];
        if (piece && piece.type === 'k' && piece.color === color) {
          const square = (FILES[c] + (8 - r)) as Square;
          this.fallen = square;
          const img = this.cells[this.indexOf(square)].img;
          if (!motionOn()) {
            this.paint();
            return;
          }
          img.style.transition = 'transform 600ms ease-in';
          img.style.transform = (img.style.transform + ' rotate(90deg)').trim();
          return;
        }
      }
    }
  }

  /** The piece that has just given check puts on a pair of glasses for a
   *  moment — on the board where the move happened, not on a player's face. */
  spectacles(square: Square): void {
    if (!motionOn()) return;
    const cell = this.cells[this.indexOf(square)];
    const specs = h(
      'span',
      { class: 'specs' },
      h('i', { class: 'lens left' }),
      h('i', { class: 'lens right' }),
      h('b', { class: 'bridge' }),
    );
    cell.el.appendChild(specs);
    window.setTimeout(() => {
      if (specs.parentNode) specs.parentNode.removeChild(specs);
    }, 2200);
  }

  /** The king in check shakes once; it does not keep moving. */
  private nudge(square: Square): void {
    const img = this.cells[this.indexOf(square)].img;
    img.className = 'piece nudge';
    window.setTimeout(() => {
      img.className = 'piece';
    }, 400);
  }

  private squareOf(index: number): { square: Square; file: number; rank: number } {
    const white = !this.state || this.state.orientation === 'w';
    const row = Math.floor(index / 8);
    const col = index % 8;
    const file = white ? col : 7 - col;
    const rank = white ? 7 - row : row;
    return { square: (FILES[file] + (rank + 1)) as Square, file, rank };
  }

  private indexOf(square: Square): number {
    const white = !this.state || this.state.orientation === 'w';
    const file = FILES.indexOf(square[0]);
    const rank = Number(square[1]) - 1;
    const row = white ? 7 - rank : rank;
    const col = white ? file : 7 - file;
    return row * 8 + col;
  }

  private paint(): void {
    const state = this.state;
    if (!state) return;
    for (let i = 0; i < 64; i++) {
      const cell = this.cells[i];
      const at = this.squareOf(i);
      const piece = state.rows[7 - at.rank][at.file];
      const last = state.lastMove && (state.lastMove.from === at.square || state.lastMove.to === at.square);
      let name = 'sq ' + ((at.file + at.rank) % 2 === 0 ? 'dark' : 'light');
      const queued = state.premove;
      if (this.selected === at.square) name += ' selected';
      else if (queued && (queued.from === at.square || queued.to === at.square)) name += ' pre';
      else if (state.check === at.square) name += ' check';
      else if (last) name += ' last';
      if (state.spot === at.square) name += ' spot';
      const guide = state.guide;
      if (guide && guide.from === at.square) name += ' guide-from';
      if (guide && guide.to === at.square) name += ' guide-to';
      if (state.showTargets && this.pre && this.preList.indexOf(at.square) >= 0) name += ' pre-dot';
      if (state.showTargets) {
        for (let t = 0; t < this.targets.length; t++) {
          if (this.targets[t].to === at.square) {
            name += this.targets[t].capture ? ' capture' : ' target';
            break;
          }
        }
      }
      if (cell.el.className !== name) cell.el.className = name;
      if (cell.rank) cell.rank.textContent = String(at.rank + 1);
      if (cell.file) cell.file.textContent = FILES[at.file];
      cell.name.textContent = FILES[at.file] + (at.rank + 1);
      if (piece) {
        const url = pieceUrl(piece.color, piece.type);
        if (cell.img.getAttribute('src') !== url) cell.img.setAttribute('src', url);
        cell.img.style.display = '';
        cell.img.style.transition = 'none';
        const turn = state.turned === piece.color ? 'rotate(180deg)' : '';
        cell.img.style.transform = this.fallen === at.square ? (turn + ' rotate(90deg)').trim() : turn;
        cell.img.style.opacity = this.drag && this.drag.moved && this.drag.from === at.square ? '0.35' : '';
      } else {
        cell.img.style.display = 'none';
      }
    }
  }

  private typeAt(square: Square): PieceSymbol | null {
    if (!this.state) return null;
    const piece = this.state.rows[7 - (Number(square[1]) - 1)][FILES.indexOf(square[0])];
    return piece ? piece.type : null;
  }

  /** A knight hops: it rises in an arc and comes down on its square. */
  private hop(img: HTMLImageElement, dx: number, dy: number, rest: string): void {
    const started = Date.now();
    const length = 260;
    img.style.transition = 'none';
    const frame = () => {
      const t = Math.min(1, (Date.now() - started) / length);
      const ease = 1 - (1 - t) * (1 - t);
      const x = dx * (1 - ease);
      const y = dy * (1 - ease) - Math.sin(Math.PI * t) * this.size * 0.06;
      img.style.transform = 'translate(' + x + 'px,' + y + 'px) ' + rest;
      if (t < 1) window.requestAnimationFrame(frame);
      else img.style.transform = rest;
    };
    frame();
  }

  /** Slides the piece that just moved from its old square to its new one. */
  private slide(from: Square, to: Square): void {
    const a = this.indexOf(from);
    const b = this.indexOf(to);
    const img = this.cells[b].img;
    const step = this.size / 8;
    const dx = ((a % 8) - (b % 8)) * step;
    const dy = (Math.floor(a / 8) - Math.floor(b / 8)) * step;
    const rest = img.style.transform;
    if (this.typeAt(to) === 'n' && motionOn()) {
      this.hop(img, dx, dy, rest);
      return;
    }
    img.style.transform = 'translate(' + dx + 'px,' + dy + 'px) ' + rest;
    void img.offsetWidth; // apply the start position before animating
    // A slight overshoot, so the piece settles onto its square.
    img.style.transition = 'transform ' + (SLIDE_MS[settings.pieces] || 160) + 'ms cubic-bezier(0.34, 1.4, 0.64, 1)';
    img.style.transform = rest;
  }

  // ---------------- input

  private squareAt(x: number, y: number): Square | null {
    const box = this.grid.getBoundingClientRect();
    if (x < box.left || y < box.top || x >= box.right || y >= box.bottom) return null;
    const col = Math.floor(((x - box.left) / box.width) * 8);
    const row = Math.floor(((y - box.top) / box.height) * 8);
    return this.squareOf(row * 8 + col).square;
  }

  private isTarget(square: Square): boolean {
    return this.targets.some((target) => target.to === square);
  }

  private isPreTarget(square: Square): boolean {
    return this.preList.indexOf(square) >= 0;
  }

  private select(square: Square | null): void {
    if (square && square !== this.selected) playSound('select');
    this.selected = square;
    this.targets = square ? this.actions.targets(square) : [];
    this.paint();
  }

  clearSelection(): void {
    this.selected = null;
    this.targets = [];
    this.preList = [];
    this.pre = false;
    this.drag = null;
    this.ghost.style.display = 'none';
  }

  /** Hands a prepared move to the game screen and clears the board for it. */
  private queuePremove(from: Square, to: Square): void {
    this.clearSelection();
    if (this.actions.premove) this.actions.premove(from, to);
    this.paint();
  }

  private tryMove(from: Square, to: Square): void {
    const promotes = this.targets.some((target) => target.to === to && target.promotion);
    if (promotes) {
      this.askPromotion(from, to);
      return;
    }
    this.clearSelection();
    this.paint();
    this.actions.move(from, to);
  }

  private askPromotion(from: Square, to: Square): void {
    if (!this.state) return;
    const color: Color = to[1] === '8' ? 'w' : 'b';
    const choices: PieceSymbol[] = ['q', 'r', 'b', 'n'];
    const names: { [type: string]: string } = { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' };
    const picker = h(
      'div',
      { class: 'picker' },
      h(
        'div',
        { class: 'picker-row' },
        choices.map((type) =>
          h(
            'button',
            {
              type: 'button',
              'aria-label': names[type],
              onclick: () => {
                this.closePicker();
                this.clearSelection();
                this.actions.move(from, to, type);
              },
            },
            h('img', { src: pieceUrl(color, type), alt: '' }),
          ),
        ),
      ),
    );
    picker.addEventListener('click', (event) => {
      if (event.target === picker) {
        this.closePicker();
        this.clearSelection();
        this.skipAnimation = false;
        this.paint();
      }
    });
    this.picker = picker;
    this.el.appendChild(picker);
  }

  private closePicker(): void {
    if (this.picker && this.picker.parentNode) this.picker.parentNode.removeChild(this.picker);
    this.picker = null;
  }

  private down(x: number, y: number): void {
    if (this.picker) return;
    const square = this.squareAt(x, y);
    if (!square) return;
    const aimed = this.pre ? this.isPreTarget(square) : this.isTarget(square);
    if (this.selected && square !== this.selected && aimed) {
      if (this.pre) this.queuePremove(this.selected, square);
      else this.tryMove(this.selected, square);
    } else if (this.actions.canPick(square)) {
      this.pre = false;
      const wasSelected = this.selected === square;
      this.drag = { from: square, x, y, moved: false, wasSelected };
      this.select(square);
    } else if (this.actions.canPrePick && this.actions.canPrePick(square)) {
      // The opponent is to move: a piece and a square can still be prepared,
      // and it is played only if it makes sense once the turn comes back.
      if (this.pre && this.selected === square) {
        this.clearSelection();
        if (this.actions.clearPremove) this.actions.clearPremove();
        this.paint();
        return;
      }
      this.drag = { from: square, x, y, moved: false, wasSelected: this.selected === square };
      this.pre = true;
      this.selected = square;
      this.targets = [];
      this.preList = this.actions.preTargets ? this.actions.preTargets(square) : [];
      this.paint();
    } else {
      // A tap on anything else gives the prepared move up, as both sites do.
      this.pre = false;
      this.preList = [];
      this.select(null);
    }
  }

  private move(x: number, y: number): void {
    const drag = this.drag;
    if (!drag) return;
    if (!drag.moved) {
      if (Math.abs(x - drag.x) + Math.abs(y - drag.y) < 10) return;
      drag.moved = true;
      playSound('lift');
      const source = this.cells[this.indexOf(drag.from)].img;
      this.ghost.src = source.getAttribute('src') || '';
      // The piece lifts a little off the board while it is dragged.
      this.ghost.style.transform = 'scale(1.08) ' + source.style.transform;
      this.ghost.style.width = this.ghost.style.height = this.size / 6 + 'px';
      this.ghost.style.display = '';
      this.paint();
    }
    const box = this.el.getBoundingClientRect();
    this.ghost.style.left = x - box.left - this.size / 12 + 'px';
    this.ghost.style.top = y - box.top - this.size / 12 + 'px';
  }

  private up(x: number, y: number): void {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    this.ghost.style.display = 'none';
    const square = this.squareAt(x, y);
    if (drag.moved && square && square !== drag.from) {
      if (this.pre && this.isPreTarget(square)) {
        this.queuePremove(drag.from, square);
        return;
      }
      if (this.pre) {
        // Dropped where that piece cannot reach: nothing is prepared.
        this.clearSelection();
        this.paint();
        return;
      }
      if (this.isTarget(square)) {
        this.skipAnimation = true;
        this.tryMove(drag.from, square);
        return;
      }
    }
    if (drag.moved && square && square !== drag.from && !this.isTarget(square)) playSound('error');
    if (!drag.moved && drag.wasSelected) this.select(null);
    else this.paint();
  }

  private listen(): void {
    const grid = this.grid;
    const options = { passive: false } as any;
    grid.addEventListener(
      'touchstart',
      (event: TouchEvent) => {
        event.preventDefault();
        if (event.touches.length === 1) this.down(event.touches[0].clientX, event.touches[0].clientY);
      },
      options,
    );
    grid.addEventListener(
      'touchmove',
      (event: TouchEvent) => {
        event.preventDefault();
        this.move(event.changedTouches[0].clientX, event.changedTouches[0].clientY);
      },
      options,
    );
    grid.addEventListener('touchend', (event: TouchEvent) => {
      event.preventDefault();
      this.up(event.changedTouches[0].clientX, event.changedTouches[0].clientY);
    });
    grid.addEventListener('touchcancel', () => {
      this.drag = null;
      this.ghost.style.display = 'none';
      this.paint();
    });
    grid.addEventListener('mousedown', (event: MouseEvent) => {
      event.preventDefault();
      const move = (e: MouseEvent) => this.move(e.clientX, e.clientY);
      const up = (e: MouseEvent) => {
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
        this.up(e.clientX, e.clientY);
      };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
      this.down(event.clientX, event.clientY);
    });
  }
}
