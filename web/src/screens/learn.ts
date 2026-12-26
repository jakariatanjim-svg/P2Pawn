// Learn: the same puzzles, taught by a coach instead of tested.
//
// A lesson opens on the position and says nothing has happened yet: the idea is
// written out, and Start is the learner's to press. From there the coach takes
// one move at a time — it names the square to lift from and the square to land
// on, marks both on the board, and only then plays the move, so the learner sees
// the move and its reason together. When the line is finished the same position
// comes back for the learner to play, with the same two squares marked.
import { type Move, type PieceSymbol, type Square } from 'chess.js';
import { fill, h, setText } from '../ui/dom.ts';
import { button, header } from '../ui/widgets.ts';
import { pop, type Screen } from '../app/router.ts';
import { loadPack } from '../play/pack.ts';
import { paintPuzzleBoard, puzzleBoard } from '../play/puzzle-board.ts';
import { readJson, writeJson } from '../app/store.ts';
import { currentSeason } from '../app/season.ts';
import { boardFxOn } from '../app/effects.ts';
import { celebrate } from '../ui/celebrate.ts';
import { playSound } from '../ui/sound.ts';
import { pieceUrl } from '../ui/board.ts';
import { PuzzleRun, type PuzzleData } from '../play/puzzle-run.ts';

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
    theme: 'hangingPiece',
    title: 'A piece is hanging',
    idea: 'Something on the board is defended by nobody. Take it, and check what can take back.',
    watch: 'Count attackers and defenders of every piece you can capture. More of yours than his means free material.',
  },
  {
    theme: 'pin',
    title: 'The pin',
    idea: 'A piece cannot move because something more valuable stands behind it. Freeze it, then pile on.',
    watch: 'Line up your bishop, rook or queen against the king or queen, with a lesser piece in between.',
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
/** Three steps per lesson: the easiest three of its theme, always in order. */
const STEPS = 3;
/** A lesson step is meant to be solvable, so it stays near the bottom. */
const EASY = 1000;

const NAMES: { [key: string]: string } = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

interface LearnProgress {
  solved: { [id: string]: number };
}

/** "the knight from g5 to f7" — the squares, in the learner's words. */
function pointAt(run: PuzzleRun): string {
  const move = run.nextMove();
  if (!move) return '';
  const piece = run.chess.get(move.from);
  return 'the ' + (piece ? NAMES[piece.type] : 'piece') + ' from ' + move.from + ' to ' + move.to;
}

/** What just happened, in a line a beginner can follow. */
function describe(move: Move, run: PuzzleRun): string {
  const piece = NAMES[move.piece] || 'piece';
  let text: string;
  if (move.captured) {
    text = 'The ' + piece + ' takes the ' + (NAMES[move.captured] || 'piece') + ' on ' + move.to;
  } else if (move.promotion) {
    text = 'The pawn reaches ' + move.to + ' and becomes a queen';
  } else if (move.flags.indexOf('k') >= 0 || move.flags.indexOf('q') >= 0) {
    text = 'The king castles to ' + move.to;
  } else {
    text = 'The ' + piece + ' goes to ' + move.to;
  }
  if (run.chess.isCheckmate()) text += ' — and that is mate.';
  else if (run.chess.inCheck()) text += ' — check.';
  else if (run.chess.isGameOver()) text += ' — and the game is over.';
  else text += '.';
  return text;
}

export function learnScreen(options: { withHeader?: boolean; onPlay?: () => void } = {}): Screen {
  const progress = readJson<LearnProgress>(KEY, { solved: {} });
  let all: PuzzleData[] = [];
  let lesson: Lesson | null = null;
  let steps: PuzzleData[] = [];
  let at = 0;
  /** Ready to start, watching the idea, or playing it. */
  let stage: 'ready' | 'watch' | 'try' | 'done' = 'ready';
  /** The colour the learner plays in the current step. */
  let solver: 'w' | 'b' = 'w';
  let order: Lesson[] = LESSONS.slice();

  const run = new PuzzleRun(() => paintBoard());
  const board = puzzleBoard(
    run,
    (from, to, promotion) => attempt(from, to, promotion),
    // Nothing is picked off the board while the coach is showing the idea.
    () => stage === 'try',
  );

  const coachSay = h('p', { class: 'coach-say', 'aria-live': 'polite' });
  const coach = h(
    'div',
    { class: 'coach' },
    h('span', { class: 'coach-face' }, h('img', { src: pieceUrl('w', 'n'), alt: '' })),
    coachSay,
  );
  const status = h('p', { class: 'learn-status' });
  const actions = h('div', { class: 'row' });
  const body = h('div', null);
  const head = header('Learn', () => (lesson ? backToList() : pop()));

  /** The examples a lesson teaches: the easiest of its theme, easiest first. */
  function stepsFor(theme: string): PuzzleData[] {
    const pool = all.filter((puzzle) => puzzle.theme === theme).sort((a, b) => a.rating - b.rating);
    const easy = pool.filter((puzzle) => puzzle.rating <= EASY);
    return (easy.length >= STEPS ? easy : pool).slice(0, STEPS);
  }

  function stepRating(theme: string): number {
    const list = stepsFor(theme);
    return list.length ? list[0].rating : 9999;
  }

  function paintBoard(): void {
    if (!lesson) return;
    // The two squares the coach is talking about, marked before the move is made.
    const guide = stage === 'watch' || stage === 'try' ? run.nextMove() : null;
    paintPuzzleBoard(board, run, guide);
    layout();
  }

  function say(text: string): void {
    setText(coachSay, text);
  }

  function paintScale(): void {
    const dots = h('div', { class: 'learn-scale', 'aria-hidden': 'true' });
    const solved = steps.filter((puzzle) => progress.solved[puzzle.id]).length;
    for (let i = 0; i < steps.length; i++) {
      dots.appendChild(h('span', { class: 'learn-dot' + (i < solved ? ' on' : '') }));
    }
    fill(
      status,
      'Step ' + (at + 1) + ' of ' + steps.length + ' · rated ' + steps[at].rating + ' · ' + lesson!.title,
      h('span', { class: 'learn-dots-wrap' }, dots),
    );
  }

  /** Nothing has happened yet: the idea is written, the start is theirs. */
  function ready(): void {
    stage = 'ready';
    run.load(steps[at]);
    solver = run.chess.turn();
    say('I will play the first move for you, one step at a time, and say why. Press Start when you are ready.');
    fill(actions, button('Start', () => watch(), 'primary'));
    paintAll();
  }

  /** Watching: the coach names the move, marks it, and then plays it. */
  function watch(): void {
    stage = 'watch';
    say('My move. Look at ' + pointAt(run) + ', marked on the board. Press Next for it.');
    fill(
      actions,
      button('Next move', () => step(), 'primary'),
      button('Play the rest', () => theRest(), 'ghost'),
    );
    paintAll();
  }

  /** The last move played, as words. */
  function lastMove(): string {
    return describe(run.chess.history({ verbose: true }).pop() as Move, run);
  }

  /** One move of the demonstration: what happened, then what is next. */
  function step(): void {
    if (stage !== 'watch') return;
    playSound('move');
    if (!run.playNext()) return;
    if (run.done) {
      theEnd();
      return;
    }
    say(lastMove() + ' Next: ' + pointAt(run) + '.');
    paintAll();
  }

  /** Skips the pressing but keeps the words, one move after another. */
  function theRest(): void {
    if (stage !== 'watch' || run.done) return;
    const again = () => {
      if (stage !== 'watch' || !run.nextMove()) return;
      playSound('move');
      if (!run.playNext()) return;
      if (run.done) {
        theEnd();
        return;
      }
      say(lastMove() + ' Next: ' + pointAt(run) + '.');
      paintBoard();
      run.pending = window.setTimeout(again, 900);
    };
    again();
  }

  function theEnd(): void {
    stage = 'done';
    say('That is the idea. ' + lesson!.watch + ' Now you try the same position.');
    fill(actions, button('Now you try', () => tryIt(), 'primary'), button('Show it again', () => ready(), 'ghost'));
    paintAll();
  }

  /** The same position, in the learner's hands, with the move marked. */
  function tryIt(): void {
    stage = 'try';
    run.load(steps[at]);
    solver = run.chess.turn();
    say('Your turn: ' + pointAt(run) + '. Both squares are marked for you.');
    fill(actions, button('Reset', () => tryIt(), 'ghost'), button('Show it again', () => ready(), 'ghost'));
    paintAll();
  }

  function attempt(from: Square, to: Square, promotion?: PieceSymbol): void {
    if (stage !== 'try') return;
    const result = run.attempt(from, to, promotion);
    if (result === 'wrong') {
      const move = run.nextMove();
      say('Not that one. ' + (move ? 'It is ' + pointAt(run) + '.' : 'Try again from the marked square.'));
      paintBoard();
      return;
    }
    playSound(result === 'solved' ? 'end' : 'move');
    if (result === 'solved') {
      finish();
      return;
    }
    say('Yes. ' + lastMove());
    paintAll();
    // The defence answers by itself a beat later; say that too, then ask again.
    window.setTimeout(() => {
      if (stage !== 'try' || run.done) return;
      const reply = run.chess.history({ verbose: true }).pop() as Move;
      say((reply && reply.color !== solver ? 'He: ' + lastMove() + ' ' : '') + 'Your turn: ' + pointAt(run) + '.');
      paintBoard();
    }, 520);
  }

  function finish(): void {
    const puzzle = run.puzzle;
    if (!puzzle) return;
    progress.solved[puzzle.id] = Date.now();
    writeJson(KEY, progress);
    if (boardFxOn()) celebrate(currentSeason().id);
    paintBoard();
    say('That is it. ' + lesson!.watch);
    const next = at + 1 < steps.length;
    fill(
      actions,
      next ? button('Next step', () => open(at + 1), 'primary') : button('Back to lessons', backToList, 'primary'),
      button('Show it again', () => ready(), 'ghost'),
    );
    paintScale();
  }

  function open(index: number): void {
    if (!steps.length) return;
    at = Math.max(0, Math.min(steps.length - 1, index));
    ready();
  }

  function openLesson(item: Lesson): void {
    lesson = item;
    steps = stepsFor(item.theme);
    if (!steps.length) {
      lesson = null;
      return;
    }
    const firstUnpractised = steps.findIndex((puzzle) => !progress.solved[puzzle.id]);
    at = firstUnpractised < 0 ? 0 : firstUnpractised;
    paintAll();
    ready();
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
        'A coach takes you through each idea: it says the move, marks the two squares, and plays it only when you press Next. Then you do the same move yourself. Three steps a lesson, easiest first.',
      ),
    ];
    order.forEach((item, index) => {
      const list = stepsFor(item.theme);
      if (!list.length) return;
      const learned = list.filter((puzzle) => progress.solved[puzzle.id]).length;
      const dots = h('span', { class: 'learn-scale', 'aria-hidden': 'true' });
      for (let i = 0; i < list.length; i++) {
        dots.appendChild(h('span', { class: 'learn-dot' + (i < learned ? ' on' : '') }));
      }
      nodes.push(
        h(
          'button',
          {
            type: 'button',
            class: 'card lesson',
            onclick: () => openLesson(item),
          },
          h('span', { class: 'lesson-no' }, String(index + 1)),
          h(
            'span',
            { class: 'lesson-text' },
            h('strong', null, item.title),
            h('span', { class: 'muted' }, ' — ' + item.idea),
          ),
          h('span', { class: 'lesson-count' }, 'from ' + (list[0].rating || ''), dots),
        ),
      );
    });
    if (options.onPlay) {
      nodes.push(h('div', { class: 'row' }, button('All 900+ puzzles', options.onPlay, 'ghost')));
    }
    fill(body, nodes);
  }

  function paintLesson(): void {
    fill(
      body,
      h('h2', { class: 'lesson-title' }, lesson!.title),
      h('p', { class: 'lesson-idea' }, lesson!.idea),
      status,
      coach,
      board.el,
      actions,
      h('p', { class: 'muted' }, 'Green rings show the move being taught: a solid ring where the piece comes from, a soft one where it goes.'),
    );
  }

  /** Two views on one screen: the lesson list, and a lesson open on the board. */
  function paintAll(): void {
    if (lesson) {
      paintLesson();
      paintScale();
      paintBoard();
    } else {
      paintList();
    }
  }

  function layout(): void {
    const page = el.querySelector('.learn-page') as HTMLElement | null;
    if (!page || !lesson) return;
    const size = Math.max(200, Math.min(page.clientWidth - 8, window.innerHeight * 0.46));
    board.setSize(size);
  }

  const el = h(
    'div',
    { class: 'puzzle-tab' },
    options.withHeader === false ? null : head,
    h('main', { class: 'page learn-page' }, body),
  );
  const onResize = () => layout();

  fill(body, [h('p', { class: 'muted' }, 'Loading lessons…')]);
  loadPack().then((pack) => {
    if (!pack.length) {
      fill(body, [h('p', { class: 'muted' }, 'The puzzle pack could not be read.')]);
      return;
    }
    all = pack;
    order = LESSONS.filter((item) => all.some((puzzle) => puzzle.theme === item.theme)).sort(
      (a, b) => stepRating(a.theme) - stepRating(b.theme),
    );
    paintAll();
  });

  return {
    el,
    onShow() {
      // The screen may be shown and hidden many times inside the Puzzles tabs.
      window.addEventListener('resize', onResize);
      window.setTimeout(layout, 30);
      paintAll();
    },
    // The phone's back gesture leaves the lesson, not the whole screen.
    onBack() {
      if (!lesson) return false;
      backToList();
      return true;
    },
    onHide() {
      window.removeEventListener('resize', onResize);
      run.stop();
    },
  };
}
