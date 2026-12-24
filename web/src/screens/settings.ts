// Preferences, updates and credits.
import { fill, h, setText } from '../ui/dom.ts';
import { button, chips, header, section, toast, toggle } from '../ui/widgets.ts';
import { pop, type Screen } from '../app/router.ts';
import { APP_COMMIT, APP_VERSION, isApp, openUrl } from '../app/platform.ts';
import { PIECE_SETS, saveSettings, settings, type PieceSet, type TableMode } from '../app/store.ts';
import { pieceUrl } from '../ui/board.ts';
import { visitorTotal } from '../ui/glass.ts';
import { applySeason, currentFestival, currentSeason, currentSky, preview, SEASONS, type SeasonId } from '../app/season.ts';
import { FESTIVALS, type FestivalId } from '../app/festivals.ts';
import { festivalSurprise } from '../ui/festival.ts';
import { celebrate } from '../ui/celebrate.ts';
import { clearFx } from '../ui/fx.ts';
import { findUpdate, updateCard } from '../app/update.ts';
import { effectsOn, playSurprise, syncAmbience, syncAppIcon } from '../app/effects.ts';
import type { SkyTime } from '../ui/scene.ts';
import { nameField } from './peer-form.ts';

const SOURCE = 'https://github.com/jakariatanjim-svg/P2Pawn';

const SET_NAMES: Record<PieceSet, string> = {
  tatiana: 'Tatiana',
  caliente: 'Caliente',
  modern: 'Modern',
  chessnut: 'Classic',
};

/** A piece set shows itself: three of its pieces on the season's squares. */
function setPreview(set: PieceSet): HTMLElement {
  const square = (shade: 'light' | 'dark', color: 'w' | 'b', type: 'k' | 'q' | 'n') =>
    h('span', { class: shade }, h('img', { src: pieceUrl(color, type, set), alt: '' }));
  return h(
    'span',
    null,
    h('span', { class: 'set-preview' }, square('light', 'w', 'k'), square('dark', 'b', 'q'), square('light', 'w', 'n')),
    h('span', { class: 'set-name' }, SET_NAMES[set]),
  );
}

export function settingsScreen(): Screen {
  const name = nameField();
  const update = h('div', null);
  const seasonNow = h('p', { class: 'muted' });

  function showSeason(): void {
    const season = currentSeason();
    const lead = preview.festival ? 'Trying a festival: ' : settings.season === 'auto' ? 'Follows the Bangla calendar. Now ' : 'Always ';
    setText(seasonNow, lead + season.name + ' (' + season.dates + ')');
  }
  showSeason();

  const sets = chips<PieceSet>(
    PIECE_SETS.map((set) => ({ label: setPreview(set), value: set })),
    settings.pieces,
    (value) => saveSettings({ pieces: value }),
  );
  sets.classList.add('sets');

  /** Effects asked for by hand start clean and say why if they cannot run. */
  function demo(run: () => void): void {
    if (!effectsOn()) {
      toast('Turn on Season effects first');
      return;
    }
    clearFx();
    run();
  }

  let checkButton: HTMLButtonElement | null = null;
  function checkNow(): void {
    if (checkButton) checkButton.disabled = true;
    const done = () => {
      if (checkButton) checkButton.disabled = false;
    };
    findUpdate(true).then(
      (release) => {
        if (release) fill(update, updateCard(release));
        else toast('You have the latest version');
        done();
      },
      () => {
        toast("Couldn't check, try again later");
        done();
      },
    );
  }

  const el = h(
    'div',
    { class: 'screen' },
    header('Settings', pop),
    h(
      'main',
      { class: 'page' },
      toggle('Sounds', settings.sounds, (value) => {
        saveSettings({ sounds: value });
        syncAmbience();
      }),
      toggle('Show possible moves', settings.legalMoves, (value) => saveSettings({ legalMoves: value })),
      section('Pieces', sets),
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
        isApp
          ? toggle('Icon follows the season', settings.seasonIcon, (value) => {
              saveSettings({ seasonIcon: value });
              syncAppIcon();
            })
          : null,
        h('p', { class: 'muted' }, 'Visitors caught: ' + visitorTotal() + ' (one a day, when the window has one)'),
        toggle('Season sounds', settings.ambience, (value) => {
          saveSettings({ ambience: value });
          syncAmbience();
        }),
      ),
      section(
        'Try the effects',
        h('div', { class: 'field' }, h('span', null, 'Sky'),
          chips<SkyTime | 'auto'>(
            [
              { label: 'By the clock', value: 'auto' },
              { label: 'Dawn', value: 'dawn' },
              { label: 'Day', value: 'day' },
              { label: 'Dusk', value: 'dusk' },
              { label: 'Night', value: 'night' },
            ],
            preview.sky || 'auto',
            (value) => {
              preview.sky = value === 'auto' ? null : value;
              applySeason();
            },
          ),
        ),
        h('div', { class: 'field' }, h('span', null, 'Festival'),
          chips<FestivalId | 'none'>(
            [{ label: 'By the date', value: 'none' as FestivalId | 'none' }].concat(
              FESTIVALS.map((f) => ({ label: f.name, value: f.id as FestivalId | 'none' })),
            ),
            preview.festival || 'none',
            (value) => {
              preview.festival = value === 'none' ? null : value;
              applySeason();
              showSeason();
            },
          ),
        ),
        h(
          'div',
          { class: 'row' },
          button('Show a surprise', () =>
            demo(() => {
              const festival = currentFestival();
              if (festival) festivalSurprise(festival.id, currentSky());
              else playSurprise();
            }),
          ),
          button('Show a win', () => demo(() => celebrate(currentSeason().id))),
        ),
        h('p', { class: 'muted' }, 'Only for a look: these are forgotten when the app restarts.'),
      ),
      section(
        'About',
        h('p', { class: 'muted' }, 'P2Pawn ' + APP_VERSION + (APP_COMMIT ? ' (' + APP_COMMIT + ')' : '')),
        isApp
          ? h('div', { class: 'row' }, (checkButton = button('Check for updates', checkNow)))
          : null,
        update,
        h('div', { class: 'row' }, button('Source code', () => openUrl(SOURCE), 'ghost')),
        h(
          'p',
          { class: 'credits' },
          'Pieces: Tatiana by sadsnake1 and Caliente by avi (CC BY-NC-SA 4.0, Caliente adapted), ' +
            'Modern from RhosGFX (CC0, recoloured), Classic is Chessnut by Alexis Luengas (Apache 2.0). ' +
            'Icons: Lucide (ISC). Font: Instrument Serif (OFL). ' +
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
