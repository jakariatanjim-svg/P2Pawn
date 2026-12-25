// Preferences, updates and credits.
import { fill, h, setText } from '../ui/dom.ts';
import { button, chips, group, header, section, toast, toggle } from '../ui/widgets.ts';
import { pop, replace, type Screen } from '../app/router.ts';
import { APP_COMMIT, APP_VERSION, deleteEngine, deleteMaia, downloadMaia, installedEngine, installedMaia, isApp, onNative, openUrl } from '../app/platform.ts';
import {
  PIECE_SETS,
  presetDefaults,
  saveSettings,
  settings,
  type PieceSet,
  type TableMode,
} from '../app/store.ts';
import { devicePreset } from '../app/device.ts';
import { pieceUrl } from '../ui/board.ts';
import { visitorTotal } from '../ui/glass.ts';
import { applySeason, currentFestival, currentSeason, currentSky, preview, SEASONS, type SeasonId } from '../app/season.ts';
import { FESTIVALS, type FestivalId } from '../app/festivals.ts';
import { festivalSurprise } from '../ui/festival.ts';
import { celebrate } from '../ui/celebrate.ts';
import { clearFx } from '../ui/fx.ts';
import { findUpdate, updateCard } from '../app/update.ts';
import { BUILT_IN_RODENT_VERSION } from '../play/rodent.ts';
import { compareMaiaVersions, fetchMaiaRelease, type MaiaRelease } from '../play/maia.ts';
import { applyPerformance, applyScreenFx, boardFxOn, playSurprise, surprisesOn, syncAmbience, syncAppIcon } from '../app/effects.ts';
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

  /** A preview effect only starts when its own switch allows it. */
  function demo(run: () => void, allowed: boolean, message: string): void {
    if (!allowed) {
      toast(message);
      return;
    }
    clearFx();
    run();
  }

  /** Back to what this device was recommended, switches and all. */
  function resetPreset(): void {
    saveSettings({ ...presetDefaults(), performance: false });
    applyPerformance();
    applySeason();
    applyScreenFx();
    replace(settingsScreen());
    toast('Recommended for this device');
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

  const engineBox = h('div', null);
  let maiaRelease: MaiaRelease | null = null;
  let checkingMaia = false;
  let downloadingMaia = false;
  let maiaMessage = '';

  function maiaSize(release: MaiaRelease): string {
    return Math.round(release.size / 1048576) + ' MB';
  }

  function paintEngine(): void {
    const maia = installedMaia();
    const nodes: HTMLElement[] = [
      h(
        'p',
        { class: 'muted' },
        'Built into the app: Rodent IV ' +
          BUILT_IN_RODENT_VERSION +
          ' is the computer opponent by default — small, and it plays with human-like personalities at adjustable strength.',
      ),
      h(
        'p',
        { class: 'muted' },
        'MAIA is optional: it picks the move a human at your chosen rating would most likely play, mistakes included, instead of searching for the best move. It is large (about 36 MB), so install it only if your phone can run it. Without it, Rodent IV is used.',
      ),
    ];
    if (!isApp) {
      nodes.push(h('p', { class: 'muted' }, 'Downloading MAIA is available in the Android app.'));
      fill(engineBox, nodes);
      return;
    }
    if (maiaMessage) nodes.push(h('p', { class: 'muted' }, maiaMessage));
    nodes.push(
      h(
        'p',
        { class: 'muted' },
        maia
          ? 'MAIA ' + maia.version + ' is installed and will be used for the next computer game.'
          : 'MAIA is not installed.',
      ),
    );
    const actions: HTMLElement[] = [];
    if (!downloadingMaia) {
      if (checkingMaia) {
        const busy = button('Checking…', () => {});
        busy.disabled = true;
        actions.push(busy);
      } else {
        actions.push(button(maiaRelease ? 'Check again' : 'Check for MAIA', checkMaia));
        if (maiaRelease && (!maia || compareMaiaVersions(maiaRelease.version, maia.version) > 0)) {
          actions.push(
            button(
              (maia ? 'Update MAIA to ' : 'Download MAIA ') + maiaRelease.version + ' (' + maiaSize(maiaRelease) + ')',
              startMaiaDownload,
              'primary',
            ),
          );
        }
        if (maia) {
          actions.push(
            button(
              'Remove MAIA',
              () => {
                deleteMaia();
                maiaMessage = 'MAIA removed. Rodent IV will be used.';
                paintEngine();
              },
              'ghost',
            ),
          );
        }
      }
    }
    if (actions.length) nodes.push(h('div', { class: 'row' }, actions));
    const fullStockfish = installedEngine();
    if (fullStockfish) {
      nodes.push(
        h(
          'p',
          { class: 'muted' },
          'Full Stockfish ' + fullStockfish.version + ' is still downloaded on this phone from before.',
        ),
        h(
          'div',
          { class: 'row' },
          button(
            'Remove full Stockfish',
            () => {
              deleteEngine();
              paintEngine();
            },
            'ghost',
          ),
        ),
      );
    }
    fill(engineBox, nodes);
  }

  function checkMaia(): void {
    checkingMaia = true;
    maiaMessage = 'Checking GitHub for the latest MAIA…';
    paintEngine();
    fetchMaiaRelease().then(
      (release) => {
        checkingMaia = false;
        maiaRelease = release;
        const installed = installedMaia();
        maiaMessage = release
          ? installed && compareMaiaVersions(release.version, installed.version) <= 0
            ? 'You have the latest MAIA (' + installed.version + ').'
            : 'MAIA ' + release.version + ' is available (' + maiaSize(release) + ').'
          : "Couldn't check for a newer MAIA. Try again later.";
        paintEngine();
      },
      () => {
        checkingMaia = false;
        maiaMessage = "Couldn't check for a newer MAIA. Try again later.";
        paintEngine();
      },
    );
  }

  function startMaiaDownload(): void {
    if (!maiaRelease || downloadingMaia) return;
    downloadingMaia = true;
    maiaMessage = (installedMaia() ? 'Updating MAIA to ' : 'Downloading MAIA ') + maiaRelease.version + '…';
    paintEngine();
    downloadMaia(
      maiaRelease.files.map((file) => ({ name: file.name, url: file.url })),
      maiaRelease.version,
      maiaRelease.size,
    );
  }

  const offEngine = onNative('engine', (event: any) => {
    if (!document.body.contains(engineBox)) {
      offEngine();
      return;
    }
    if (event.engine !== 'maia') return;
    if (event.type === 'progress') {
      downloadingMaia = true;
      maiaMessage = 'Downloading MAIA… ' + event.percent + '%';
      paintEngine();
    } else if (event.type === 'done') {
      downloadingMaia = false;
      maiaMessage = 'MAIA ' + (event.version || '') + ' installed. It will be used for the next computer game.';
      paintEngine();
    } else if (event.type === 'error') {
      downloadingMaia = false;
      maiaMessage = 'The MAIA download did not finish. Nothing was installed.';
      paintEngine();
    }
  });
  paintEngine();

  const engineSection = section('Computer engine', engineBox);
  engineSection.id = 'settings-engine';

  /** The one switch that turns every other one off, so it stands apart. */
  const performanceToggle = toggle(
    'Performance mode',
    settings.performance,
    (value) => {
      if (value) {
        saveSettings({
          performance: true,
          weather: false,
          sceneMotion: false,
          windowGlass: false,
          tilt: false,
          surprises: false,
          boardFx: false,
          screenFx: false,
          moveAnim: false,
          ambience: false,
        });
      } else {
        saveSettings({ performance: false });
      }
      applyPerformance();
      applyScreenFx();
      applySeason();
      syncAmbience();
      replace(settingsScreen());
      toast(value ? 'Every effect is off now' : 'Effects are back');
    },
    settings.performance
      ? 'Every effect is off. Turning one on below leaves this mode.'
      : 'Stops every effect at once, on a phone that lags.',
  );
  performanceToggle.classList.add('master');

  const el = h(
    'div',
    { class: 'screen' },
    header('Settings', pop),
    h(
      'main',
      { class: 'page settings-page' },
      section('You', name.el),
      section(
        'Sound',
        toggle('Sounds', settings.sounds, (value) => {
          saveSettings({ sounds: value });
          syncAmbience();
        }),
        toggle('Season sounds', settings.ambience, (value) => {
          saveSettings({ ambience: value, performance: value ? false : settings.performance });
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
          devicePreset() === 'normal'
            ? 'Every effect starts on. These switches are yours.'
            : 'Every effect starts off on this phone, so it stays light. Each switch still works — turn on whatever you want to see.',
        ),
        performanceToggle,
        group(
          'On the home screen',
          toggle('Sky weather', settings.weather, (value) => {
            saveSettings({ weather: value, performance: value ? false : settings.performance });
            applyPerformance();
            applySeason();
          }),
          toggle('Moving scenery', settings.sceneMotion, (value) => {
            saveSettings({ sceneMotion: value, performance: value ? false : settings.performance });
            applyPerformance();
            applySeason();
          }),
          toggle(
            'Window glass',
            settings.windowGlass,
            (value) => {
              saveSettings({ windowGlass: value, performance: value ? false : settings.performance });
              applyPerformance();
              applySeason();
            },
            'Rain, ice or leaves on the window.',
          ),
          toggle(
            'Tilt follow',
            settings.tilt,
            (value) => {
              saveSettings({ tilt: value, performance: value ? false : settings.performance });
              applyPerformance();
              applySeason();
            },
            'The scenery leans with the phone.',
          ),
        ),
        group(
          'In play',
          toggle('Board effects', settings.boardFx, (value) => {
            saveSettings({ boardFx: value, performance: value ? false : settings.performance });
            applyPerformance();
          }),
          toggle(
            'Piece movement',
            settings.moveAnim,
            (value) => {
              saveSettings({ moveAnim: value, performance: value ? false : settings.performance });
              applyPerformance();
            },
            'Pieces glide to their square.',
          ),
          toggle('Screen transitions', settings.screenFx, (value) => {
            saveSettings({ screenFx: value, performance: value ? false : settings.performance });
            applyPerformance();
            applyScreenFx();
          }),
          toggle('Season surprises', settings.surprises, (value) => {
            saveSettings({ surprises: value, performance: value ? false : settings.performance });
            applyPerformance();
          }),
        ),
        h('div', { class: 'row' }, button('Reset to device recommendation', resetPreset, 'ghost')),
      ),
      engineSection,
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
      offEngine();
      name.value(); // save what was typed
    },
  };
}
