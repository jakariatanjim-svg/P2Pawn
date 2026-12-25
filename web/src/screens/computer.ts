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
import { settingsScreen } from './settings.ts';
import { ENGINE_ELO_MAX, ENGINE_ELO_MIN, LEVEL_PRESETS, clampElo, resolveLevel } from '../play/stockfish.ts';
import { maiaRating } from '../play/maia.ts';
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
  let presetId = last.levelPreset;
  let customElo = last.customElo === null ? 1200 : clampElo(last.customElo);
  let color: Color | 'random' = last.me;
  let tc: TimeControl | null = last.tc;
  const name = textInput(last.name, 'You');
  // Rodent IV is built in and selected first; MAIA only when downloaded.
  let opponent: Opponent = last.opponent === 'maia' && maiaInstalled ? 'maia' : 'rodent';
  const foeName = (): string => (opponent === 'maia' ? 'MAIA' : 'Rodent IV');

  const detail = h('p', { class: 'computer-detail' });
  function paintDetail(): void {
    const level = resolveLevel(presetId, customElo);
    const strength =
      level.elo === null
        ? 'Maximum strength'
        : opponent === 'maia'
          ? 'Elo ' + maiaRating(level) + ', human-like'
          : 'Elo ' + level.rating;
    setText(detail, strength + ' — ' + level.blurb);
    if (customReadout) setText(customReadout, 'Set to ' + customElo + ' Elo.');
  }

  const customSlider = h('input', {
    type: 'range',
    min: String(ENGINE_ELO_MIN),
    max: String(ENGINE_ELO_MAX),
    step: '10',
    value: String(customElo),
    class: 'elo-slider',
    'aria-label': 'Custom Elo',
  }) as HTMLInputElement;
  customSlider.addEventListener('input', () => {
    customElo = clampElo(parseInt(customSlider.value, 10));
    paintDetail();
  });
  const customReadout = h('p', { class: 'muted' });
  const customField = field('Set Elo (' + ENGINE_ELO_MIN + '–' + ENGINE_ELO_MAX + ')', h('div', null, customSlider, customReadout));
  customField.style.display = presetId === 'custom' ? '' : 'none';

  const levelOptions = LEVEL_PRESETS.map((preset) => ({ label: preset.label, value: preset.id }));
  levelOptions.push({ label: 'Set Elo', value: 'custom' });

  function start(): void {
    const me: Color = color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : color;
    const level = resolveLevel(presetId, customElo);
    writeJson(KEY, { opponent, levelPreset: presetId, customElo, name: name.value, me: color, tc });
    replace(gameScreen(new ComputerController({ opponent, level, name: name.value.trim() || 'You', me, tc })));
  }

  const levelSection = section(
    foeName() + ' level',
    chips<string>(levelOptions, presetId, (value) => {
      presetId = value;
      customField.style.display = value === 'custom' ? '' : 'none';
      paintDetail();
    }),
    detail,
    customField,
  );
  const loadNote = h('p', { class: 'muted' }, foeName() + ' loads only when the computer has to move.');

  const rodentChip = h('button', { class: 'chip', type: 'button', 'aria-pressed': 'true' }, 'Rodent IV');
  const maiaChip = h(
    'button',
    { class: 'chip' + (maiaInstalled ? '' : ' grey'), type: 'button', 'aria-pressed': 'false' },
    'MAIA',
  );
  function paintOpponent(): void {
    rodentChip.classList.toggle('on', opponent === 'rodent');
    maiaChip.classList.toggle('on', opponent === 'maia');
    rodentChip.setAttribute('aria-pressed', opponent === 'rodent' ? 'true' : 'false');
    maiaChip.setAttribute('aria-pressed', opponent === 'maia' ? 'true' : 'false');
    paintDetail();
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
      toastAction('MAIA is not downloaded yet. Download it in Settings → Computer engine.', 'Open', () => {
        push(settingsScreen());
        requestAnimationFrame(() => {
          const target = document.getElementById('settings-engine');
          if (target) target.scrollIntoView();
        });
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
  paintDetail();

  return {
    el,
    onShow() {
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
