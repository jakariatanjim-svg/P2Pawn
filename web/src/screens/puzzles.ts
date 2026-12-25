// Puzzles: 900+ positions from the Lichess puzzle database (CC0), picked and
// checked when the pack was built. The line is exact — the defence the pack
// stores is the defence that gets played — so a solution either works or the
// player is told it does not. Nothing here needs the internet.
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
  /** The whole line: our move, the answer to it, our move again. */
  moves: string;
  rating: number;
  goal: string;
  theme: string;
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
  let line: string[] = [];
  let step = 0;
  let done = false;
  let hint = '';
  let pending = 0;

  const status = h('p', { class: 'status', 'aria-live': 'polite' });
  const goal = h('p', { class: 'puzzle-goal' });
  const said = h('p', { class: 'muted' });
  const actions = h('div', { class: 'row' });
  const solvedCount = () => Object.keys(progress.solved).length;

  const board = new BoardView({
    canPick: (square) => {
      if (done || pending) return false;
      if (chess.turn() !== solverColor()) return false;
      const piece = chess.get(square);
      return !!piece && piece.color === solverColor();
    },
    targets: (square) => {
      if (done || pending) return [];
      if (chess.turn() !== solverColor()) return [];
      return chess
        .moves({ square, verbose: true })
        .map((move) => ({ to: move.to as Square, capture: !!move.captured, promotion: !!move.promotion }));
    },
    move: (from, to, promotion) => attempt(from, to, promotion),
  });

  /** The side that solves the puzzle is the side to move in its stored position. */
  function solverColor(): 'w' | 'b' {
    const puzzle = puzzles[at];
    if (!puzzle) return 'w';
    return puzzle.fen.split(' ')[1] === 'b' ? 'b' : 'w';
  }

  function say(text: string): void {
    setText(said, text);
  }

  function checkSquare(): Square | null {
    const turn = chess.turn();
    for (const row of chess.board()) {
      for (const cell of row) {
        if (cell && cell.type === 'k' && cell.color === turn) return cell.square as Square;
      }
    }
    return null;
  }

  function paint(): void {
    const rows = chess.board().map((row) => row.map((cell) => (cell ? { type: cell.type, color: cell.color } : null)));
    board.render({
      rows,
      ply: chess.history().length,
      orientation: solverColor(),
      lastMove: null,
      check: chess.inCheck() ? checkSquare() : null,
      turned: null,
      showTargets: true,
    });
  }

  function paintActions(): void {
    fill(
      actions,
      button('Hint', () => say(hint || 'The first move is the one that ends it.'), 'ghost'),
      button('Reset', () => load(), 'ghost'),
      button('Next', () => {
        at = (at + 1) % Math.max(1, puzzles.length);
        load();
      }, 'ghost'),
    );
  }

  function load(): void {
    window.clearTimeout(pending);
    pending = 0;
    if (!puzzles.length) {
      setText(status, 'No puzzles on this phone.');
      return;
    }
    const puzzle = puzzles[at];
    chess = new Chess(puzzle.fen);
    line = puzzle.moves.split(' ');
    step = 0;
    done = false;
    const first = line[0] || '';
    const piece = chess.get(first.slice(0, 2) as Square);
    const names: { [key: string]: string } = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
    hint = piece ? 'Start with the ' + (names[piece.type] || 'piece') + ' on ' + first.slice(0, 2) + '.' : '';
    setText(goal, puzzle.goal + ' · ' + puzzle.rating);
    setText(status, (solverColor() === 'w' ? 'White' : 'Black') + ' to play · ' + solvedCount() + ' of ' + puzzles.length + ' solved');
    say(progress.solved[puzzle.id] ? 'Solved before. Try it again.' : 'Your move.');
    paint();
    paintActions();
  }

  function playStep(uci: string): boolean {
    const played = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: (uci[4] as PieceSymbol) || undefined,
    });
    if (!played) return false;
    playSound(played.captured ? 'capture' : 'move');
    return true;
  }

  function attempt(from: Square, to: Square, promotion?: PieceSymbol): void {
    if (done || pending || !puzzles.length) return;
    const wanted = line[step];
    const uci = from + to + (promotion || '');
    if (uci !== wanted) {
      say('Not this one. The move that ends it is still there.');
      paint();
      return;
    }
    playStep(uci);
    step++;
    paint();

    if (step >= line.length || chess.isGameOver()) {
      finish();
      return;
    }
    // The defence stored with the puzzle, played as it was solved by others.
    pending = window.setTimeout(() => {
      pending = 0;
      playStep(line[step]);
      step++;
      paint();
      if (step >= line.length || chess.isGameOver()) finish();
      else say('Now finish it.');
    }, 420);
    say('Good. Black answers — and then?');
  }

  function finish(): void {
    const puzzle = puzzles[at];
    done = true;
    progress.solved[puzzle.id] = Date.now();
    writeJson(KEY, progress);
    playSound('end');
    if (boardFxOn()) celebrate(currentSeason().id);
    setText(status, 'Solved · ' + solvedCount() + ' of ' + puzzles.length);
    say('Solved. Next?');
    fill(
      actions,
      button('Next puzzle', () => {
        at = (at + 1) % Math.max(1, puzzles.length);
        window.setTimeout(load, 900);
      }, 'primary'),
      button('Stay', () => load(), 'ghost'),
    );
    toast('Solved');
  }

  function layout(): void {
    const page = el.querySelector('.puzzle-page') as HTMLElement | null;
    if (!page) return;
    const size = Math.max(200, Math.min(page.clientWidth - 8, window.innerHeight * 0.52));
    board.setSize(size);
  }

  const el = h(
    'div',
    { class: 'screen puzzle' },
    header('Puzzles', pop),
    h(
      'main',
      { class: 'page puzzle-page' },
      goal,
      status,
      board.el,
      said,
      actions,
      h('p', { class: 'muted' }, 'Puzzles from the Lichess puzzle database (CC0). Every line was played out when the pack was built.'),
    ),
  );

  const onResize = () => layout();
  window.addEventListener('resize', onResize);

  setText(status, 'Loading puzzles…');
  fetch('puzzles/pack.json')
    .then((response) => (response.ok ? response.json() : null))
    .then((data: { puzzles?: Puzzle[] } | null) => {
      puzzles = (data && data.puzzles) || [];
      const next = puzzles.findIndex((puzzle) => !progress.solved[puzzle.id]);
      at = next < 0 ? 0 : next;
      load();
      layout();
    })
    .catch(() => setText(status, 'The puzzle pack could not be read.'));

  return {
    el,
    onShow() {
      window.setTimeout(layout, 30);
    },
    onHide() {
      window.removeEventListener('resize', onResize);
      window.clearTimeout(pending);
    },
  };
}
