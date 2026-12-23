// Preferences, updates and credits.
import { fill, h } from '../ui/dom.ts';
import { button, chips, header, section, toast, toggle } from '../ui/widgets.ts';
import { pop, type Screen } from '../app/router.ts';
import { APP_COMMIT, APP_VERSION, isApp, openUrl } from '../app/platform.ts';
import { saveSettings, settings, type TableMode } from '../app/store.ts';
import { findUpdate, updateCard } from '../app/update.ts';
import { nameField } from './peer-form.ts';

const SOURCE = 'https://github.com/jakariatanjim-svg/P2Pawn';

export function settingsScreen(): Screen {
  const name = nameField();
  const update = h('div', null);

  function checkNow(): void {
    findUpdate(true).then(
      (release) => {
        if (release) fill(update, updateCard(release));
        else toast('You have the latest version');
      },
      () => toast('Could not reach GitHub'),
    );
  }

  const el = h(
    'div',
    { class: 'screen' },
    header('Settings', pop),
    h(
      'main',
      { class: 'page' },
      toggle('Sounds', settings.sounds, (value) => saveSettings({ sounds: value })),
      toggle('Show possible moves', settings.legalMoves, (value) => saveSettings({ legalMoves: value })),
      section(
        'Same phone board',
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
      name.el,
      section(
        'About',
        h('p', { class: 'muted' }, 'P2Pawn ' + APP_VERSION + (APP_COMMIT ? ' (' + APP_COMMIT + ')' : '')),
        isApp ? h('div', { class: 'row' }, button('Check for updates', checkNow)) : null,
        update,
        h('div', { class: 'row' }, button('Source code', () => openUrl(SOURCE), 'ghost')),
        h(
          'p',
          { class: 'credits' },
          'Pieces: Chessnut by Alexis Luengas (Apache 2.0). Icons: Lucide (ISC). ' +
            'Rules: chess.js (BSD). Encryption: TweetNaCl. Relay client: Eclipse Paho (EDL).',
        ),
      ),
    ),
  );

  return {
    el,
    destroy() {
      name.value(); // save what was typed
    },
  };
}
