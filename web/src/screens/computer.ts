// Setting up a game against the computer (Rodent IV by default, or MAIA
// when it has been downloaded in Settings): a named level (or a custom
// Elo), your colour, and the clock. Nothing deeper is offered — the
// engine's own options stay inside the engine.
import { h, setText } from '../ui/dom.ts';
import { button, chips, confirmDialog, field, header, section, textInput, toastAction } from '../ui/widgets.ts';
import { pop, push, replace, type Screen } from '../app/router.ts';
import { installedMaia } from '../app/platform.ts';
import { readJson, writeJson } from '../app/store.ts';
import { TIME_CONTROLS, type Color, type TimeControl } from '../chess/game.ts';
import { ComputerController, savedComputerGame, type Opponent } from '../play/computer.ts';
import { enginesScreen } from './engines.ts';
import { strengthPicker } from './strength.ts';
import { gameScreen } from './game.ts';

const KEY = 'p2pawn.computer-setup';

interface ComputerPrefs {
  opponent?: Opponent;
  levelPreset: string;
  customElo: number | null;
  name: string;
  me: Color | 'random';
  tc: TimeControl | null;
}

export function computerScreen(): Screen {
  let maiaInstalled = installedMaia() !== null;
  const last = readJson<ComputerPrefs>(KEY, {
    levelPreset: 'intermediate',
    customElo: 1200,
    name: '',
    me: 'w',
    tc: TIME_CONTROLS[3].value,
  });
  let color: Color | 'random' = last.me;
  let tc: TimeControl | null = last.tc;
  const name = textInput(last.name, 'You');
  // Rodent IV is built in and selected first; MAIA only when downloaded.
  let opponent: Opponent = last.opponent === 'maia' && maiaInstalled ? 'maia' : 'rodent';
  const foeName = (): string => (opponent === 'maia' ? 'MAIA' : 'Rodent IV');

  // The same strength setting as on the engines page.
  const picker = strengthPicker(() => opponent);

  function start(): void {
    const me: Color = color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : color;
    const level = picker.level();
    writeJson(KEY, Object.assign({}, readJson(KEY, {}), { opponent, name: name.value, me: color, tc }));
    replace(gameScreen(new ComputerController({ opponent, level, name: name.value.trim() || 'You', me, tc })));
  }

  const levelSection = section(foeName() + ' level', picker.el);
  const loadNote = h('p', { class: 'muted' }, foeName() + ' loads only when the computer has to move.');

  const rodentChip = h(
    'button',
    { class: 'chip', type: 'button', 'aria-pressed': 'true' },
    h('img', { src: 'engines/rodent.webp', alt: '', class: 'engine-ico' }),
    'Rodent IV',
  );
  const maiaChip = h(
    'button',
    { class: 'chip' + (maiaInstalled ? '' : ' grey'), type: 'button', 'aria-pressed': 'false' },
    h('img', { src: 'engines/maia.webp', alt: '', class: 'engine-ico' }),
    'MAIA',
  );
  function paintOpponent(): void {
    rodentChip.classList.toggle('on', opponent === 'rodent');
    maiaChip.classList.toggle('on', opponent === 'maia');
    rodentChip.setAttribute('aria-pressed', opponent === 'rodent' ? 'true' : 'false');
    maiaChip.setAttribute('aria-pressed', opponent === 'maia' ? 'true' : 'false');
    picker.refresh();
    const heading = levelSection.querySelector('h2');
    if (heading) setText(heading as HTMLElement, foeName() + ' level');
    setText(loadNote, foeName() + ' loads only when the computer has to move.');
  }
  rodentChip.addEventListener('click', () => {
    opponent = 'rodent';
    paintOpponent();
  });
  maiaChip.addEventListener('click', () => {
    if (!maiaInstalled) {
      toastAction('MAIA is not installed yet. It is optional and about 36 MB.', 'Open engines', () => {
        push(enginesScreen());
      });
      return;
    }
    opponent = 'maia';
    paintOpponent();
  });
  paintOpponent();

  const el = h(
    'div',
    { class: 'screen' },
    header('Play computer', pop),
    h(
      'main',
      { class: 'page' },
      section('Opponent', h('div', { class: 'chips' }, rodentChip, maiaChip)),
      levelSection,
      field('Your name', name),
      section(
        'Play as',
        chips<Color | 'random'>(
          [
            { label: 'White', value: 'w' },
            { label: 'Black', value: 'b' },
            { label: 'Random', value: 'random' },
          ],
          color,
          (value) => (color = value),
        ),
      ),
      section('Time', chips(TIME_CONTROLS, tc, (value) => (tc = value))),
      loadNote,
      h(
        'div',
        { class: 'submit' },
        button(
          'Start game',
          () => {
            if (!savedComputerGame()) start();
            else
              confirmDialog('Start a new game?', 'The saved computer game will be lost.', 'Start new').then((ok) => {
                if (ok) start();
              });
          },
          'primary',
        ),
      ),
    ),
  );

  return {
    el,
    onShow() {
      picker.refresh();
      // Coming back from Settings after downloading MAIA: ungrey its chip.
      // The selection itself stays whatever the player chose — no auto-pick.
      if (installedMaia()) {
        maiaInstalled = true;
        maiaChip.classList.remove('grey');
        paintOpponent();
      }
    },
  };
}
