// Setting up a game against the computer (Rodent IV by default, or MAIA
// when it has been downloaded in Settings): a named level (or a custom
// Elo), your colour, and the clock. Nothing deeper is offered — the
// engine's own options stay inside the engine.
import { h, setText } from '../ui/dom.ts';
import { button, chips, confirmDialog, field, header, section, textInput } from '../ui/widgets.ts';
import { pop, replace, type Screen } from '../app/router.ts';
import { installedMaia } from '../app/platform.ts';
import { readJson, writeJson } from '../app/store.ts';
import { TIME_CONTROLS, type Color, type TimeControl } from '../chess/game.ts';
import { ComputerController, savedComputerGame } from '../play/computer.ts';
import { ENGINE_ELO_MAX, ENGINE_ELO_MIN, LEVEL_PRESETS, clampElo, resolveLevel } from '../play/stockfish.ts';
import { gameScreen } from './game.ts';

const KEY = 'p2pawn.computer-setup';

interface ComputerPrefs {
  levelPreset: string;
  customElo: number | null;
  name: string;
  me: Color | 'random';
  tc: TimeControl | null;
}

export function computerScreen(): Screen {
  const foe = installedMaia() ? 'MAIA' : 'Rodent IV';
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

  const detail = h('p', { class: 'computer-detail' });
  function paintDetail(): void {
    const level = resolveLevel(presetId, customElo);
    const strength = level.rating === null ? 'Maximum strength' : level.rating + ' Elo';
    setText(detail, level.title + ' · ' + strength + ' — ' + level.blurb);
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
  const customField = field('Custom Elo (' + ENGINE_ELO_MIN + '–' + ENGINE_ELO_MAX + ')', customSlider);
  customField.style.display = presetId === 'custom' ? '' : 'none';

  const levelOptions = LEVEL_PRESETS.map((preset) => ({ label: preset.label, value: preset.id }));
  levelOptions.push({ label: 'Custom', value: 'custom' });

  function start(): void {
    const me: Color = color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : color;
    const level = resolveLevel(presetId, customElo);
    writeJson(KEY, { levelPreset: presetId, customElo, name: name.value, me: color, tc });
    replace(gameScreen(new ComputerController({ level, name: name.value.trim() || 'You', me, tc })));
  }

  const el = h(
    'div',
    { class: 'screen' },
    header('Play computer', pop),
    h(
      'main',
      { class: 'page' },
      section(
        foe + ' level',
        chips<string>(levelOptions, presetId, (value) => {
          presetId = value;
          customField.style.display = value === 'custom' ? '' : 'none';
          paintDetail();
        }),
        detail,
        customField,
      ),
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
      h('p', { class: 'muted' }, foe + ' loads only when the computer has to move.'),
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

  return { el };
}
