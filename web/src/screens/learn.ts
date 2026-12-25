// Learn: the same puzzles, arranged as lessons. Each lesson is one idea, said
// in a few lines, then shown on the board — you can try it, ask for a hint, or
// watch the stored answer play itself out slowly.
import { type PieceSymbol, type Square } from 'chess.js';
import { fill, h, setText } from '../ui/dom.ts';
import { button, header } from '../ui/widgets.ts';
import { pop, push, type Screen } from '../app/router.ts';
import { BoardView } from '../ui/board.ts';
import { readJson, writeJson } from '../app/store.ts';
import { currentSeason } from '../app/season.ts';
import { boardFxOn } from '../app/effects.ts';
import { celebrate } from '../ui/celebrate.ts';
import { playSound } from '../ui/sound.ts';
import { PuzzleRun, type PuzzleData } from '../play/puzzle-run.ts';
import { puzzlesScreen } from './puzzles.ts';

interface Lesson {
  theme: string;
  title: string;
  idea: string;
  watch: string;
}

/** One idea per lesson, easiest idea first. */
const LESSONS: Lesson[] = [
  {
    theme: 'mateIn1',
    title: 'Mate in one',
    idea: 'The king is nearly trapped. One move takes his last square, and that is the game.',
    watch: 'Try every check you have. If the king cannot run, block or capture, it is mate.',
  },
  {
    theme: 'backRankMate',
    title: 'Back-rank mate',
    idea: 'A king behind his own pawns has nowhere to go. A rook or queen arriving on the last rank mates him.',
    watch: 'Look at the enemy king and count the empty squares beside him. The pawns do the trapping for you.',
  },
  {
    theme: 'fork',
    title: 'The fork',
    idea: 'One piece attacks two things at once. The opponent can only save one of them.',
    watch: 'Knights fork best, because nothing they attack can see them coming. Look for two enemy pieces a knight-jump apart.',
  },
  {
    theme: 'pin',
    title: 'The pin',
    idea: 'A piece cannot move because something more valuable stands behind it. Freeze it, then pile on.',
    watch: 'Line up your bishop, rook or queen against the king or queen, with a lesser piece in between.',
  },
  {
    theme: 'hangingPiece',
    title: 'A piece is hanging',
    idea: 'Something on the board is defended by nobody. Take it, and check what can take back.',
    watch: 'Count attackers and defenders of every piece you can capture. More of yours than his means free material.',
  },
  {
    theme: 'mateIn2',
    title: 'Mate in two',
    idea: 'You cannot mate at once, so you force it: a check or a threat he must answer, and the answer walks into mate.',
    watch: 'After your first move, ask: what can he still play? If every answer loses, you have found it.',
  },
  {
    theme: 'discoveredAttack',
    title: 'Discovered attack',
    idea: 'Move one piece out of the way and the piece behind it attacks. The moving piece can threaten too.',
    watch: 'Look for two of your pieces on one line. Moving the front one opens the back one.',
  },
  {
    theme: 'skewer',
    title: 'The skewer',
    idea: 'A pin in reverse: attack the big piece, it must move, and you take what stood behind it.',
    watch: 'A king in front of a queen on a line is the easiest skewer on the board.',
  },
  {
    theme: 'deflection',
    title: 'Deflect the defender',
    idea: 'A piece is guarding something. Make it do another job — a check, a capture, a threat — then take what it was guarding.',
    watch: 'Find what defends his key square, then find a way to drag that piece away.',
  },
  {
    theme: 'attraction',
    title: 'Attract the defender',
    idea: 'Pull a piece onto a square where it is in the way of its own king, or overloaded with work.',
    watch: 'Sacrifices are the usual bait: he has to take, and taking is the mistake.',
  },
  {
    theme: 'sacrifice',
    title: 'Sacrifice to win',
    idea: 'Give material for something bigger: a mate, a queen, or an endgame that cannot be lost.',
    watch: 'Do not count the pieces you give, count what you get. A mate ends the game, a pawn does not.',
  },
  {
    theme: 'promotion',
    title: 'Promote to win',
    idea: 'A pawn one step from the last rank is a queen waiting. Sometimes the new queen forks or mates at once.',
    watch: 'Check whether promoting comes with check or a fork. That is what turns a pawn into a win.',
  },
  {
    theme: 'doubleCheck',
    title: 'Double check',
    idea: 'Two pieces check at once. The king must move — he cannot block or capture his way out.',
    watch: 'A discovered check where the moving piece also gives check is the strongest move on the board.',
  },
];

const KEY = 'p2pawn.learn';
const EXAMPLES = 4;

interface LearnProgress {
  solved: { [id: string]: number };
}

export function learnScreen(): Screen {
  const progress = readJson<LearnProgress>(KEY, { solved: {} });
  let all: PuzzleData[] = [];
  let lesson: Lesson | null = null;
  let examples: PuzzleData[] = [];
  let at = 0;
  /** Lessons that have examples, easiest first, worked out from the pack. */
  let order: Lesson[] = LESSONS.slice();

  const run = new PuzzleRun(() => paintBoard());
  const board = new BoardView({
    canPick: (square) => run.canPick(square),
    targets: (square) =>
      run.done || run.pending
        ? []
        : run.chess
            .moves({ square, verbose: true })
            .map((move) => ({ to: move.to as Square, capture: !!move.captured, promotion: !!move.promotion })),
    move: (from, to, promotion) => attempt(from, to, promotion),
  });

  const said = h('p', { class: 'muted' });
  const status = h('p', { class: 'status', 'aria-live': 'polite' });
  const actions = h('div', { class: 'row' });
  const body = h('div', null);
  const head = header('Learn puzzles', () => (lesson ? backToList() : pop()));

  /**
   * The examples a lesson uses: the easiest four of its theme, and never a
   * puzzle above 1100 unless the whole theme lives up there. A lesson that
   * starts with a 1600 puzzle teaches despair, not chess.
   */
  function examplesFor(theme: string): PuzzleData[] {
    const pool = all.filter((puzzle) => puzzle.theme === theme);
    const easy = pool.filter((puzzle) => puzzle.rating <= 1100);
    return (easy.length >= 3 ? easy : pool).slice(0, EXAMPLES);
  }

  function difficultyOf(lesson: Lesson): number {
    const list = examplesFor(lesson.theme);
    if (!list.length) return 9999;
    return list.reduce((sum, puzzle) => sum + puzzle.rating, 0) / list.length;
  }

  function solvedIn(theme: string): number {
    return all.filter((puzzle) => puzzle.theme === theme && progress.solved[puzzle.id]).length;
  }

  function say(text: string): void {
    setText(said, text);
  }

  function paintBoard(): void {
    if (!lesson) return;
    const rows = run.chess.board().map((row) => row.map((cell) => (cell ? { type: cell.type, color: cell.color } : null)));
    let check: Square | null = null;
    for (const row of run.chess.board()) {
      for (const cell of row) {
        if (cell && cell.type === 'k' && cell.color === run.chess.turn()) check = run.chess.inCheck() ? (cell.square as Square) : null;
      }
    }
    board.render({
      rows,
      ply: run.chess.history().length,
      orientation: run.chess.turn() === 'b' ? 'b' : 'w',
      lastMove: null,
      check,
      turned: null,
      showTargets: true,
    });
    setText(status, (at + 1) + ' of ' + examples.length + ' · rated ' + run.puzzle!.rating + ' · ' + lesson.title);
    layout();
  }

  function attempt(from: Square, to: Square, promotion?: PieceSymbol): void {
    const result = run.attempt(from, to, promotion);
    if (result === 'wrong') {
      say('Not that one. ' + run.hint());
      paintBoard();
      return;
    }
    playSound(run.chess.history().length && run.chess.isGameOver() ? 'end' : 'move');
    if (result === 'solved') finish();
    else say('Good. He answers — and then?');
    paintBoard();
  }

  function finish(): void {
    const puzzle = run.puzzle;
    if (!puzzle) return;
    progress.solved[puzzle.id] = Date.now();
    writeJson(KEY, progress);
    playSound('end');
    if (boardFxOn()) celebrate(currentSeason().id);
    say('That is it. ' + lesson!.watch);
    fill(
      actions,
      at + 1 < examples.length
        ? button('Next example', () => open(at + 1), 'primary')
        : button('Back to lessons', backToList, 'primary'),
      button('Show me again', () => {
        run.load(puzzle);
        run.showSolution();
      }, 'ghost'),
    );
  }

  function open(index: number): void {
    at = Math.max(0, Math.min(examples.length - 1, index));
    run.load(examples[at]);
    say('Your move.');
    fill(
      actions,
      button('Hint', () => say(run.hint()), 'ghost'),
      button('Show me', () => {
        run.showSolution();
        say('Watch the line: it is the idea, not a lucky move.');
      }, 'ghost'),
      button('Reset', () => {
        run.load(examples[at]);
        say('Your move.');
      }, 'ghost'),
    );
    paintAll();
    paintBoard();
  }

  function backToList(): void {
    lesson = null;
    run.stop();
    paintAll();
  }

  function paintList(): void {
    const nodes: HTMLElement[] = [
      h(
        'p',
        { class: 'muted' },
        'Thirteen ideas, one at a time. Each lesson says the idea in a line, then puts it on the board: try it, ask for a hint, or watch the answer play itself out.',
      ),
    ];
    order.forEach((item, index) => {
      const total = all.filter((puzzle) => puzzle.theme === item.theme).length;
      if (!total) return;
      const learned = solvedIn(item.theme);
      nodes.push(
        h(
          'button',
          {
            type: 'button',
            class: 'card lesson',
            onclick: () => {
              lesson = item;
              examples = examplesFor(item.theme);
              paintAll();
              open(0);
            },
          },
          h('span', { class: 'lesson-no' }, String(index + 1)),
          h('span', { class: 'lesson-text' }, h('strong', null, item.title), h('span', { class: 'muted' }, ' — ' + item.idea)),
          h('span', { class: 'lesson-count' }, learned + '/' + Math.min(EXAMPLES, total)),
        ),
      );
    });
    nodes.push(h('div', { class: 'row' }, button('All 900+ puzzles', () => push(puzzlesScreen()), 'ghost')));
    fill(body, nodes);
  }

  function paintLesson(): void {
    fill(
      body,
      h('h2', { class: 'lesson-title' }, lesson!.title),
      h('p', null, lesson!.idea),
      h('p', { class: 'muted' }, 'Watch for: ' + lesson!.watch),
      board.el,
      status,
      said,
      actions,
      h('p', { class: 'muted' }, 'Puzzles from the Lichess puzzle database (CC0). The answer that plays is the stored one.'),
    );
  }

  /** Two views on one screen: the lesson list, and a lesson open on the board. */
  function paintAll(): void {
    if (lesson) paintLesson();
    else paintList();
  }

  function layout(): void {
    const page = el.querySelector('.learn-page') as HTMLElement | null;
    if (!page || !lesson) return;
    const size = Math.max(200, Math.min(page.clientWidth - 8, window.innerHeight * 0.5));
    board.setSize(size);
  }

  const el = h('div', { class: 'screen learn' }, head, h('main', { class: 'page learn-page' }, body));
  const onResize = () => layout();
  window.addEventListener('resize', onResize);

  fill(body, [h('p', { class: 'muted' }, 'Loading lessons…')]);
  fetch('puzzles/pack.json')
    .then((response) => (response.ok ? response.json() : null))
    .then((data: { puzzles?: PuzzleData[] } | null) => {
      all = (data && data.puzzles) || [];
      order = LESSONS.filter((item) => all.some((puzzle) => puzzle.theme === item.theme)).sort(
        (a, b) => difficultyOf(a) - difficultyOf(b),
      );
      paintAll();
    })
    .catch(() => fill(body, [h('p', { class: 'muted' }, 'The puzzle pack could not be read.')]));

  return {
    el,
    onShow() {
      window.setTimeout(layout, 30);
      paintAll();
    },
    onHide() {
      window.removeEventListener('resize', onResize);
      run.stop();
    },
  };
}
