// Preferences, updates and credits.
import { fill, h, setText } from '../ui/dom.ts';
import { button, chips, header, section, toast, toggle } from '../ui/widgets.ts';
import { pop, replace, type Screen } from '../app/router.ts';
import { APP_COMMIT, APP_VERSION, deleteEngine, downloadEngine, installedEngine, isApp, onNative, openUrl } from '../app/platform.ts';
import {
  PIECE_SETS,
  presetDefaults,
  saveSettings,
  settings,
  type PieceSet,
  type TableMode,
} from '../app/store.ts';
import { devicePreset, type Preset } from '../app/device.ts';
import { pieceUrl } from '../ui/board.ts';
import { visitorTotal } from '../ui/glass.ts';
import { applySeason, currentFestival, currentSeason, currentSky, preview, SEASONS, type SeasonId } from '../app/season.ts';
import { FESTIVALS, type FestivalId } from '../app/festivals.ts';
import { festivalSurprise } from '../ui/festival.ts';
import { celebrate } from '../ui/celebrate.ts';
import { clearFx } from '../ui/fx.ts';
import { findUpdate, updateCard } from '../app/update.ts';
import { BUILT_IN_ENGINE_VERSION, compareVersions, fetchFullRelease, type FullEngineRelease } from '../play/stockfish.ts';
import { applyScreenFx, boardFxOn, playSurprise, surprisesOn, syncAmbience, syncAppIcon } from '../app/effects.ts';
import type { SkyTime } from '../ui/scene.ts';
import { nameField } from './peer-form.ts';

const SOURCE = 'https://github.com/jakariatanjim-svg/P2Pawn';

const SET_NAMES: Record<PieceSet, string> = {
  tatiana: 'Tatiana',
  caliente: 'Caliente',
  modern: 'Modern',
  chessnut: 'Classic',
};

const PRESET_NAMES: Record<Preset, string> = {
  normal: 'Full',
  light: 'Light',
  j7: 'Galaxy J7',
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
    saveSettings(presetDefaults());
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
  let fullRelease: FullEngineRelease | null = null;
  let checkingEngine = false;
  let downloadingEngine = false;
  let engineMessage = '';

  function engineSize(release: FullEngineRelease): string {
    return Math.round(release.size / 1048576) + ' MB';
  }

  function paintEngine(): void {
    const installed = installedEngine();
    const nodes: HTMLElement[] = [
      h(
        'p',
        { class: 'muted' },
        'Built into the app: Stockfish ' +
          BUILT_IN_ENGINE_VERSION +
          ' Lite (about 2 MB). The full engine is much stronger and much larger, so it is downloaded only when you ask — always the latest release, never locked to the app version.',
      ),
    ];
    if (!isApp) {
      nodes.push(h('p', { class: 'muted' }, 'Downloadable full engines are available in the Android app.'));
      fill(engineBox, nodes);
      return;
    }
    if (engineMessage) nodes.push(h('p', { class: 'muted' }, engineMessage));
    nodes.push(
      h(
        'p',
        { class: 'muted' },
        installed
          ? 'Full engine ' + installed.version + ' is downloaded and will be used for the next computer game.'
          : 'No full engine downloaded yet.',
      ),
    );
    const actions: HTMLElement[] = [];
    if (!downloadingEngine) {
      if (checkingEngine) {
        const busy = button('Checking…', () => {});
        busy.disabled = true;
        actions.push(busy);
      } else {
        actions.push(button(fullRelease ? 'Check again' : 'Check for full engine', checkEngine));
        if (fullRelease && (!installed || compareVersions(fullRelease.version, installed.version) > 0)) {
          actions.push(button('Download ' + fullRelease.version + ' (' + engineSize(fullRelease) + ')', startEngineDownload, 'primary'));
        }
        if (installed) {
          actions.push(
            button(
              'Remove full engine',
              () => {
                deleteEngine();
                engineMessage = 'Full engine removed. The built-in Lite engine will be used.';
                paintEngine();
              },
              'ghost',
            ),
          );
        }
      }
    }
    if (actions.length) nodes.push(h('div', { class: 'row' }, actions));
    fill(engineBox, nodes);
  }

  function checkEngine(): void {
    checkingEngine = true;
    engineMessage = 'Checking GitHub for the latest full engine…';
    paintEngine();
    fetchFullRelease().then(
      (release) => {
        checkingEngine = false;
        fullRelease = release;
        const installed = installedEngine();
        engineMessage = release
          ? installed && compareVersions(release.version, installed.version) <= 0
            ? 'You have the latest full engine (' + installed.version + ').'
            : 'Full engine ' + release.version + ' is available (' + engineSize(release) + ').'
          : "Couldn't check for a newer engine. Try again later.";
        paintEngine();
      },
      () => {
        checkingEngine = false;
        engineMessage = "Couldn't check for a newer engine. Try again later.";
        paintEngine();
      },
    );
  }

  function startEngineDownload(): void {
    if (!fullRelease || downloadingEngine) return;
    downloadingEngine = true;
    engineMessage = 'Downloading full engine ' + fullRelease.version + '…';
    paintEngine();
    downloadEngine(fullRelease.jsUrl, fullRelease.wasmUrl, fullRelease.jsName, fullRelease.wasmName, fullRelease.version, fullRelease.size);
  }

  const offEngine = onNative('engine', (event: any) => {
    if (!document.body.contains(engineBox)) {
      offEngine();
      return;
    }
    if (event.type === 'progress') {
      downloadingEngine = true;
      engineMessage = 'Downloading full engine… ' + event.percent + '%';
      paintEngine();
    } else if (event.type === 'done') {
      downloadingEngine = false;
      engineMessage = 'Full engine ' + (event.version || '') + ' downloaded. It will be used for the next computer game.';
      paintEngine();
    } else if (event.type === 'error') {
      downloadingEngine = false;
      engineMessage = 'The download did not finish. Nothing was installed.';
      paintEngine();
    }
  });
  paintEngine();

  const el = h(
    'div',
    { class: 'screen' },
    header('Settings', pop),
    h(
      'main',
      { class: 'page' },
      section('You', name.el),
      section(
        'Game',
        toggle('Sounds', settings.sounds, (value) => {
          saveSettings({ sounds: value });
          syncAmbience();
        }),
        toggle('Season sounds', settings.ambience, (value) => {
          saveSettings({ ambience: value });
          syncAmbience();
        }),
        toggle('Show possible moves', settings.legalMoves, (value) => saveSettings({ legalMoves: value })),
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
        toggle('Piece movement', settings.moveAnim, (value) => saveSettings({ moveAnim: value })),
      ),
      section(
        'Motion & effects',
        h(
          'p',
          { class: 'muted' },
          'This device runs the ' +
            PRESET_NAMES[devicePreset()] +
            ' preset, chosen for how it runs. Every switch below is yours — turn any of them on or off, even if the device lags a little.',
        ),
        toggle('Sky weather', settings.weather, (value) => {
          saveSettings({ weather: value });
          applySeason();
        }),
        toggle('Season surprises', settings.surprises, (value) => saveSettings({ surprises: value })),
        toggle('Board effects', settings.boardFx, (value) => saveSettings({ boardFx: value })),
        toggle('Screen transitions', settings.screenFx, (value) => {
          saveSettings({ screenFx: value });
          applyScreenFx();
        }),
        h('div', { class: 'row' }, button('Reset to device recommendation', resetPreset, 'ghost')),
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
      ),
      section(
        'Try the seasons',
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
        h('p', { class: 'muted' }, 'Only for a look: these are forgotten when the app restarts.'),
      ),
      section('Computer engine', engineBox),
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
            'Rules: chess.js (BSD). Computer opponent: Stockfish 19 via Stockfish.js (GPL-3.0). Encryption: TweetNaCl. Relay client: Eclipse Paho (EDL).',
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
