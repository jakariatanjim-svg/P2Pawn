// Puzzles: positions that ship inside the app, each one checked when the pack
// was built (mate in 1, mate in 2 against every defence, or a piece won with
// nothing given back). Nothing here needs the internet.
import { Chess, type PieceSymbol, type Square } from 'chess.js';
import { fill, h, setText } from '../ui/dom.ts';
import { button, header, toast } from '../ui/widgets.ts';
import { pop, type Screen } from '../app/router.ts';
import { BoardView } from '../ui/board.ts';
import { readJson, writeJson } from '../app/store.ts';
import { currentSeason } from '../app/season.ts';
import { boardFxOn } from '../app/effects.ts';
import { celebrate } from '../ui/celebrate.ts';
import { playSound } from '../ui/sound.ts';

interface Puzzle {
  id: string;
  fen: string;
  line: string;
  goal: string;
}

const KEY = 'p2pawn.puzzles';

interface Progress {
  solved: { [id: string]: number };
}

export function puzzlesScreen(): Screen {
  const progress = readJson<Progress>(KEY, { solved: {} });
  let puzzles: Puzzle[] = [];
  let at = 0;
  let chess = new Chess();
  let phase: 'first' | 'second' = 'first';
  let solvedNow = false;
  let line = '';
  let hint = '';

  const status = h('p', { class: 'status', 'aria-live': 'polite' });
  const goal = h('p', { class: 'puzzle-goal' });
  const lineEl = h('p', { class: 'muted' });
  const actions = h('div', { class: 'row' });
  const solved = () => Object.keys(progress.solved).length;

  const board = new BoardView({
    canPick: (square) => {
      if (solvedNow) return false;
      const piece = chess.get(square);
      return !!piece && piece.color === chess.turn();
    },
    targets: (square) => {
      if (solvedNow) return [];
      return chess
        .moves({ square, verbose: true })
        .map((move) => ({ to: move.to as Square, capture: !!move.captured, promotion: !!move.promotion }));
    },
    move: (from, to, promotion) => attempt(from, to, promotion),
  });

  function say(text: string): void {
    line = text;
    setText(lineEl, text);
  }

  /** Draws the position as it stands, with the puzzle's own side at the bottom. */
  function paint(): void {
    const rows: Array<Array<{ type: PieceSymbol; color: 'w' | 'b' } | null>> = chess.board().map((row) =>
      row.map((cell) => (cell ? { type: cell.type, color: cell.color } : null)),
    );
    board.render({
      rows,
      ply: chess.history().length,
      orientation: 'w',
      lastMove: null,
      check: chess.inCheck() ? checkSquare() : null,
      turned: null,
      showTargets: true,
    });
  }

  function checkSquare(): Square | null {
    const turn = chess.turn();
    const board = chess.board();
    for (const row of board) {
      for (const cell of row) {
        if (cell && cell.type === 'k' && cell.color === turn) return cell.square as Square;
      }
    }
    return null;
  }

  function load(): void {
    if (!puzzles.length) {
      setText(status, 'No puzzles on this phone.');
      return;
    }
    const puzzle = puzzles[at];
    chess = new Chess(puzzle.fen);
    phase = 'first';
    solvedNow = false;
    hint = '';
    const expected = puzzle.line.slice(0, 2);
    const piece = chess.get(expected as Square);
    const names: { [key: string]: string } = {
      p: 'pawn',
      n: 'knight',
      b: 'bishop',
      r: 'rook',
      q: 'queen',
      k: 'king',
    };
    hint = piece ? 'Start with the ' + names[piece.type] + ' on ' + expected + '.' : '';
    setText(goal, puzzle.goal);
    setText(status, 'White to move · ' + (at + 1) + ' of ' + puzzles.length + ' · ' + solved() + ' solved');
    paint();
    say(progress.solved[puzzle.id] ? 'Solved before. Try it again from the start.' : 'Your move.');
    paintActions();
  }

  function paintActions(): void {
    fill(
      actions,
      button('Hint', () => say(hint || 'The first move is the one that ends it.'), 'ghost'),
      button('Reset', () => load(), 'ghost'),
      button('Next', () => {
        at = (at + 1) % puzzles.length;
        load();
      }, 'ghost'),
    );
  }

  /** A move from the player: right one advances, anything else is taken back. */
  function attempt(from: Square, to: Square, promotion?: PieceSymbol): void {
    if (solvedNow || !puzzles.length) return;
    const puzzle = puzzles[at];
    const uci = from + to + (promotion || '');
    const wanted = puzzle.line.slice(0, 2);

    if (phase === 'first' && uci !== wanted) {
      say('Not this one. The move that ends it is still there.');
      paint();
      return;
    }

    const played = chess.move({ from, to, promotion });
    if (played) playSound(played.captured ? 'capture' : 'move');
    if (!played) {
      paint();
      return;
    }
    paint();

    if (chess.isCheckmate()) {
      finish(true);
      return;
    }
    if (puzzle.goal !== 'Mate in 2') {
      // A piece won: the point is the capture that gave nothing back.
      finish(phase === 'first');
      return;
    }
    if (phase === 'first') {
      // The defence is whatever black likes; the second move has to mate.
      phase = 'second';
      say('Good. Black answers — and then?');
      window.setTimeout(() => {
        const replies = chess.moves({ verbose: true });
        if (!replies.length) {
          finish(false);
          return;
        }
        const reply = replies[Math.floor(Math.random() * replies.length)];
        chess.move(reply);
        paint();
        say('Now finish it.');
      }, 420);
      return;
    }
    // Wrong mating try: take it back and let them look again.
    chess.undo();
    say('That one does not mate. Look again.');
    paint();
  }

  function finish(good: boolean): void {
    const puzzle = puzzles[at];
    if (!good) {
      say('Not quite — reset and try again.');
      return;
    }
    solvedNow = true;
    progress.solved[puzzle.id] = Date.now();
    writeJson(KEY, progress);
    playSound('end');
    if (boardFxOn()) celebrate(currentSeason().id);
    setText(status, 'Solved · ' + solved() + ' of ' + puzzles.length);
    say('Solved. Next?');
    fill(
      actions,
      button('Next puzzle', () => {
        at = (at + 1) % puzzles.length;
        window.setTimeout(load, 900);
      }, 'primary'),
      button('Stay', () => load(), 'ghost'),
    );
    toast('Solved');
  }

  function layout(): void {
    const width = document.querySelector('.puzzle-page') as HTMLElement | null;
    if (!width) return;
    const size = Math.max(200, Math.min(width.clientWidth - 8, window.innerHeight * 0.52));
    board.setSize(size);
  }

  const el = h(
    'div',
    { class: 'screen puzzle' },
    header('Puzzles', pop),
    h('main', { class: 'page puzzle-page' }, goal, status, board.el, lineEl, actions, h('p', { class: 'muted' }, 'Every position is checked when the pack is built: a mate really mates, and a win really wins.')),
  );

  const onResize = () => layout();
  window.addEventListener('resize', onResize);

  setText(status, 'Loading puzzles…');
  fetch('puzzles/pack.json')
    .then((response) => (response.ok ? response.json() : null))
    .then((data: { puzzles?: Puzzle[] } | null) => {
      puzzles = (data && data.puzzles) || [];
      // Open on the first one not yet solved.
      const next = puzzles.findIndex((puzzle) => !progress.solved[puzzle.id]);
      at = next < 0 ? 0 : next;
      load();
      layout();
    })
    .catch(() => setText(status, "The puzzle pack could not be read."));

  return {
    el,
    onShow() {
      window.setTimeout(layout, 30);
    },
    onHide() {
      window.removeEventListener('resize', onResize);
    },
  };
}
