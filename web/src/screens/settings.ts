// Preferences, updates and credits.
import { fill, h, setText } from '../ui/dom.ts';
import { button, chips, header, section, toast, toggle } from '../ui/widgets.ts';
import { pop, type Screen } from '../app/router.ts';
import { APP_COMMIT, APP_VERSION, isApp, openUrl } from '../app/platform.ts';
import { saveSettings, settings, type TableMode } from '../app/store.ts';
import { applySeason, currentSeason, SEASONS, type SeasonId } from '../app/season.ts';
import { findUpdate, updateCard } from '../app/update.ts';
import { nameField } from './peer-form.ts';

const SOURCE = 'https://github.com/jakariatanjim-svg/P2Pawn';

export function settingsScreen(): Screen {
  const name = nameField();
  const update = h('div', null);
  const seasonNow = h('p', { class: 'muted' });

  function showSeason(): void {
    const season = currentSeason();
    const lead = settings.season === 'auto' ? 'Follows the Bangla calendar. Now ' : 'Always ';
    setText(seasonNow, lead + season.name + ' (' + season.dates + ')');
  }
  showSeason();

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
        'Season',
        chips<SeasonId | 'auto'>(
          [{ label: 'Auto', value: 'auto' as SeasonId | 'auto' }].concat(
            SEASONS.map((season) => ({ label: season.name, value: season.id as SeasonId | 'auto' })),
          ),
          settings.season,
          (value) => {
            saveSettings({ season: value });
            applySeason();
            showSeason();
          },
        ),
        seasonNow,
        toggle('Season effects', settings.effects, (value) => {
          saveSettings({ effects: value });
          applySeason();
        }),
      ),
      section(
        'About',
        h('p', { class: 'muted' }, 'P2Pawn ' + APP_VERSION + (APP_COMMIT ? ' (' + APP_COMMIT + ')' : '')),
        isApp ? h('div', { class: 'row' }, button('Check for updates', checkNow)) : null,
        update,
        h('div', { class: 'row' }, button('Source code', () => openUrl(SOURCE), 'ghost')),
        h(
          'p',
          { class: 'credits' },
          'Pieces: Chessnut by Alexis Luengas (Apache 2.0). Icons: Lucide (ISC). Font: Instrument Serif (OFL). ' +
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
