// Preferences, updates and credits.
import { fill, h, setText } from '../ui/dom.ts';
import { button, chips, group, header, section, toast, toggle } from '../ui/widgets.ts';
import { pop, push, type Screen } from '../app/router.ts';
import { APP_COMMIT, APP_VERSION, installedMaia, isApp, openUrl } from '../app/platform.ts';
import {
  PIECE_SETS,
  saveSettings,
  settings,
  type PieceSet,
  type TableMode,
} from '../app/store.ts';
import { pieceUrl } from '../ui/board.ts';
import { AVATARS, avatarLabel, avatarUrl } from '../app/avatars.ts';
import { icon } from '../ui/icons.ts';
import { visitorTotal } from '../ui/glass.ts';
import { applySeason, currentFestival, currentSeason, currentSky, preview, SEASONS, type SeasonId } from '../app/season.ts';
import { FESTIVALS, type FestivalId } from '../app/festivals.ts';
import { festivalSurprise } from '../ui/festival.ts';
import { celebrate } from '../ui/celebrate.ts';
import { clearFx } from '../ui/fx.ts';
import { findUpdate, updateCard } from '../app/update.ts';
import { BUILT_IN_RODENT_VERSION } from '../play/rodent.ts';
import { applyPerformance, applyScreenFx, boardFxOn, playSurprise, surprisesOn, syncAmbience, syncAppIcon } from '../app/effects.ts';
import { setPerformanceMode } from '../app/perf.ts';
import type { SkyTime } from '../ui/scene.ts';
import { enginesScreen } from './engines.ts';
import { logScreen } from './log-screen.ts';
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

  /** The player's own picture: a preview on top, then every picture to choose from. */
  const meFace = h('span', { class: 'face me-face' });
  const meName = h('span', { class: 'me-name' });
  const picks: Array<{ id: string; el: HTMLElement }> = [];

  function paintMe(): void {
    const url = avatarUrl(settings.avatar);
    fill(meFace, url ? h('img', { src: url, alt: '' }) : icon('user', 28));
    setText(meName, url ? avatarLabel(settings.avatar) : 'Plain icon');
    picks.forEach((pick) => pick.el.classList.toggle('sel', pick.id === settings.avatar));
  }

  function tile(id: string, label: string): HTMLElement {
    const el = h(
      'button',
      {
        type: 'button',
        class: 'avatar-pick',
        title: label,
        'aria-label': label,
        onclick: () => {
          saveSettings({ avatar: id });
          paintMe();
          setDrop(false);
        },
      },
      id ? h('img', { src: avatarUrl(id), alt: label, loading: 'lazy' }) : icon('user', 28),
      h('span', { class: 'avatar-tile-name' }, label),
    );
    picks.push({ id, el });
    return el;
  }

  const avatarPanel = h(
    'div',
    { class: 'avatar-drop' },
    h(
      'div',
      { class: 'avatar-grid' },
      tile('', 'Plain icon'),
      ...AVATARS.map((def) => tile(def.id, def.label)),
    ),
  );

  const dropBtn = button('Change', () => setDrop(!avatarPanel.classList.contains('open')), 'ghost', 'chev');
  dropBtn.classList.add('avatar-toggle');
  dropBtn.setAttribute('aria-expanded', 'false');

  function setDrop(open: boolean): void {
    avatarPanel.classList.toggle('open', open);
    dropBtn.classList.toggle('open', open);
    dropBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  paintMe();

  const meRow = h(
    'div',
    { class: 'me-row' },
    meFace,
    h('span', { class: 'me-who' }, meName, h('span', { class: 'muted' }, 'Profile picture')),
    dropBtn,
  );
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

  /** A preview effect only starts when its own switch allows it. */
  function demo(run: () => void, allowed: boolean, message: string): void {
    if (!allowed) {
      toast(message);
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

  const engineStatus = h('p', { class: 'muted' });
  function paintEngineRow(): void {
    const maia = installedMaia();
    setText(
      engineStatus,
      'Rodent IV ' + BUILT_IN_RODENT_VERSION + ' is built in · MAIA ' + (maia ? maia.version + ' installed' : 'not installed'),
    );
  }
  paintEngineRow();
  const engineSection = section(
    'Computer engine',
    engineStatus,
    h('div', { class: 'row' }, button('Manage engines', () => push(enginesScreen()), 'ghost')),
  );
  engineSection.id = 'settings-engine';

  /** A calm preset in one press: the switches below hold the preset while it is on, and the player's own choices come back when it goes off. */
  const performanceNote = (on: boolean): string =>
    on
      ? 'A calm preset: weather, sky motion and surprises off, board effects on. Your own choices come back when this is turned off.'
      : 'Calms the sky and weather effects on a lagging phone; board effects stay on.';
  const performanceToggle = toggle(
    'Performance mode',
    settings.performance,
    (value) => {
      // The preset is written into the switches themselves (see perf.ts), and
      // the page stays where it is: nothing is rebuilt.
      setPerformanceMode(value);
      syncAmbience();
      const note = performanceToggle.querySelector('small');
      if (note) note.textContent = performanceNote(value);
      toast(value ? 'Calm effects on' : 'All effects back');
    },
    performanceNote(settings.performance),
  );
  performanceToggle.classList.add('master');

  const el = h(
    'div',
    { class: 'screen' },
    header('Settings', pop),
    h(
      'main',
      { class: 'page settings-page' },
      section('You', name.el, meRow, avatarPanel),
      section(
        'Sound',
        toggle('Sounds', settings.sounds, (value) => {
          saveSettings({ sounds: value });
          syncAmbience();
        }),
        toggle('Season sounds', settings.ambience, (value) => {
          saveSettings({ ambience: value });
          applyPerformance();
          syncAmbience();
        }),
      ),
      section(
        'Board',
        h('div', { class: 'field' }, h('span', null, 'Pieces'), sets),
        h(
          'div',
          { class: 'field' },
          h('span', null, 'Same phone board'),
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
        toggle('Show possible moves', settings.legalMoves, (value) => saveSettings({ legalMoves: value })),
      ),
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
        isApp
          ? toggle('Icon follows the season', settings.seasonIcon, (value) => {
              saveSettings({ seasonIcon: value });
              syncAppIcon();
            })
          : null,
        group(
          'Try another look',
          h(
            'div',
            { class: 'field' },
            h('span', null, 'Sky'),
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
          h(
            'div',
            { class: 'field' },
            h('span', null, 'Festival'),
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
              demo(
                () => {
                  const festival = currentFestival();
                  if (festival) festivalSurprise(festival.id, currentSky());
                  else playSurprise();
                },
                surprisesOn(),
                'Turn on Season surprises first',
              ),
            ),
            button('Show a win', () => demo(() => celebrate(currentSeason().id), boardFxOn(), 'Turn on Board effects first')),
          ),
          h('p', { class: 'muted' }, 'Just for a look: forgotten when the app restarts.'),
        ),
      ),
      section(
        'Effects',
        h(
          'p',
          { class: 'muted' },
          'Every effect starts on, on every phone. Nothing here is locked: turn on whatever you like. A game that starts to lag has a Fast switch inside it.',
        ),
        performanceToggle,
        group(
          'On the home screen',
          toggle('Sky weather', settings.weather, (value) => {
            saveSettings({ weather: value });
            applyPerformance();
            applySeason();
          }),
          toggle('Moving scenery', settings.sceneMotion, (value) => {
            saveSettings({ sceneMotion: value });
            applyPerformance();
            applySeason();
          }),
          toggle(
            'Window glass',
            settings.windowGlass,
            (value) => {
              saveSettings({ windowGlass: value });
              applyPerformance();
              applySeason();
            },
            'Rain, ice or leaves on the window.',
          ),
          toggle(
            'Tilt follow',
            settings.tilt,
            (value) => {
              saveSettings({ tilt: value });
              applyPerformance();
              applySeason();
            },
            'The scenery leans with the phone.',
          ),
        ),
        group(
          'In play',
          toggle('Board effects', settings.boardFx, (value) => {
            saveSettings({ boardFx: value });
            applyPerformance();
          }),
          toggle(
            'Piece movement',
            settings.moveAnim,
            (value) => {
              saveSettings({ moveAnim: value });
              applyPerformance();
            },
            'Pieces glide to their square.',
          ),
          toggle('Screen transitions', settings.screenFx, (value) => {
            saveSettings({ screenFx: value });
            applyPerformance();
            applyScreenFx();
          }),
          toggle('Season surprises', settings.surprises, (value) => {
            saveSettings({ surprises: value });
            applyPerformance();
          }),
        ),
      ),
      engineSection,
      section(
        'If something goes wrong',
        h('p', { class: 'muted' }, 'Keep a record of what the app did, so a problem can be read instead of guessed at.'),
        h('div', { class: 'row' }, button('Open log', () => push(logScreen()), 'ghost')),
      ),
      section(
        'About',
        h('p', { class: 'muted' }, 'P2Pawn ' + APP_VERSION + (APP_COMMIT ? ' (' + APP_COMMIT + ')' : '')),
        isApp
          ? h('div', { class: 'row' }, (checkButton = button('Check for updates', checkNow)))
          : null,
        update,
        h('div', { class: 'row' }, button('Source code', () => openUrl(SOURCE), 'ghost')),
        h('p', { class: 'muted' }, 'Visitors caught: ' + visitorTotal() + ' (one a day, when the window has one)'),
        h(
          'p',
          { class: 'credits' },
          'Pieces: Tatiana by sadsnake1 and Caliente by avi (CC BY-NC-SA 4.0, Caliente adapted), ' +
            'Modern from RhosGFX (CC0, recoloured), Classic is Chessnut by Alexis Luengas (Apache 2.0). ' +
            'Icons: Lucide (ISC). Font: Instrument Serif (OFL). ' +
            'Rules: chess.js (BSD). Computer opponent: Rodent IV (GPL-3.0); optional MAIA-3 via maia3-web (AGPL-3.0) when downloaded. Encryption: TweetNaCl. Relay client: Eclipse Paho (EDL).',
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
