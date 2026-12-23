// Setting up a game for two players on one phone.
import { h } from '../ui/dom.ts';
import { button, chips, confirmDialog, field, header, section, textInput } from '../ui/widgets.ts';
import { pop, replace, type Screen } from '../app/router.ts';
import { readJson, saveSettings, settings, writeJson, type TableMode } from '../app/store.ts';
import { TIME_CONTROLS, type TimeControl } from '../chess/game.ts';
import { savedSameGame, SamePhoneController, type SameSetup } from '../play/same-phone.ts';
import { gameScreen } from './game.ts';

const KEY = 'p2pawn.same-setup';

export function newGameScreen(): Screen {
  const last = readJson<SameSetup>(KEY, { white: '', black: '', tc: TIME_CONTROLS[3].value });
  let tc: TimeControl | null = last.tc;
  const white = textInput(last.white, 'White');
  const black = textInput(last.black, 'Black');

  function start(): void {
    writeJson(KEY, { white: white.value, black: black.value, tc });
    replace(
      gameScreen(
        new SamePhoneController({
          white: white.value.trim() || 'White',
          black: black.value.trim() || 'Black',
          tc,
        }),
      ),
    );
  }

  const el = h(
    'div',
    { class: 'screen' },
    header('Same phone', pop),
    h(
      'main',
      { class: 'page' },
      field('White', white),
      field('Black', black),
      section('Time', chips(TIME_CONTROLS, tc, (value) => (tc = value))),
      section(
        'Board',
        chips<TableMode>(
          [
            { label: 'Face to face', value: 'face' },
            { label: 'Turn each move', value: 'flip' },
            { label: 'Fixed', value: 'fixed' },
          ],
          settings.table,
          (value) => saveSettings({ table: value }),
        ),
      ),
      h(
        'div',
        { class: 'submit' },
        button(
          'Start game',
          () => {
            if (!savedSameGame()) start();
            else
              confirmDialog('Start a new game?', 'The saved game will be lost.', 'Start new').then((ok) => {
                if (ok) start();
              });
          },
          'primary',
        ),
      ),
    ),
  );

  return { el };
}
