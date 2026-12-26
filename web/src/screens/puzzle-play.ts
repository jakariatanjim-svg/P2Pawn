// Playing puzzles: 900+ positions from the Lichess puzzle database (CC0),
// picked and checked when the pack was built. The line is exact — the defence
// the pack stores is the defence that gets played — so a solution either works
// or the player is told it does not. Nothing here needs the internet.
//
// This is the Play tab of the Puzzles screen; puzzles.ts puts the tabs around
// it and supplies the header.
import { type PieceSymbol, type Square } from 'chess.js';
import { fill, h, setText } from '../ui/dom.ts';
import { button, header, toast } from '../ui/widgets.ts';
import { pop, type Screen } from '../app/router.ts';
import { loadPack } from '../play/pack.ts';
import { paintPuzzleBoard, puzzleBoard } from '../play/puzzle-board.ts';
import { readJson, writeJson } from '../app/store.ts';
import { currentSeason } from '../app/season.ts';
import { boardFxOn } from '../app/effects.ts';
import { celebrate } from '../ui/celebrate.ts';
import { playSound } from '../ui/sound.ts';
import { PuzzleRun, type PuzzleData } from '../play/puzzle-run.ts';

const KEY = 'p2pawn.puzzles';

interface Progress {
  solved: { [id: string]: number };
}

export function puzzlePlayScreen(options: { withHeader?: boolean } = {}): Screen {
  const progress = readJson<Progress>(KEY, { solved: {} });
  let puzzles: PuzzleData[] = [];
  let at = 0;
  /** The piece a hint is pointing at, until the next move clears it. */
  let spot: Square | null = null;

  const status = h('p', { class: 'status', 'aria-live': 'polite' });
  const goal = h('p', { class: 'puzzle-goal' });
  const said = h('p', { class: 'muted' });
  const actions = h('div', { class: 'row' });
  const solvedCount = () => Object.keys(progress.solved).length;

  const run = new PuzzleRun(() => paintBoard());
  const board = puzzleBoard(run, (from, to, promotion) => attempt(from, to, promotion));

  function say(text: string): void {
    setText(said, text);
  }

  function paintBoard(): void {
    paintPuzzleBoard(board, run, { spot });
    layout();
  }

  function paintActions(): void {
    fill(
      actions,
      button('Hint', () => {
        const next = run.nextMove();
        spot = next ? next.from : null;
        say(run.hint());
        paintBoard();
      }, 'ghost'),
      button('Reset', () => load(), 'ghost'),
      button('Next', () => {
        at = (at + 1) % Math.max(1, puzzles.length);
        load();
      }, 'ghost'),
    );
  }

  function load(): void {
    spot = null;
    if (!puzzles.length) {
      setText(status, 'No puzzles on this phone.');
      return;
    }
    const puzzle = puzzles[at];
    run.load(puzzle);
    setText(goal, puzzle.goal + ' · ' + puzzle.rating);
    setText(
      status,
      (run.chess.turn() === 'w' ? 'White' : 'Black') + ' to play · ' + solvedCount() + ' of ' + puzzles.length + ' solved',
    );
    say(progress.solved[puzzle.id] ? 'Solved before. Try it again.' : 'Your move.');
    paintActions();
    paintBoard();
  }

  function attempt(from: Square, to: Square, promotion?: PieceSymbol): void {
    spot = null;
    const result = run.attempt(from, to, promotion);
    if (result === 'wrong') {
      say('Not this one. The move that ends it is still there.');
      paintBoard();
      return;
    }
    playSound(result === 'solved' ? 'end' : 'move');
    if (result === 'solved') finish();
    else say('Good. The answer comes — and then?');
    paintBoard();
  }

  function finish(): void {
    const puzzle = run.puzzle;
    if (!puzzle) return;
    progress.solved[puzzle.id] = Date.now();
    writeJson(KEY, progress);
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
    { class: 'puzzle-tab' },
    options.withHeader === false ? null : header('Puzzles', pop),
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

  setText(status, 'Loading puzzles…');
  loadPack().then((pack) => {
    if (!pack.length) {
      setText(status, 'The puzzle pack could not be read.');
      return;
    }
    puzzles = pack;
    const next = puzzles.findIndex((puzzle) => !progress.solved[puzzle.id]);
    at = next < 0 ? 0 : next;
    load();
  });

  return {
    el,
    onShow() {
      // The screen may be shown and hidden many times inside the Puzzles tabs.
      window.addEventListener('resize', onResize);
      window.setTimeout(layout, 30);
    },
    onHide() {
      window.removeEventListener('resize', onResize);
      run.stop();
    },
  };
}
