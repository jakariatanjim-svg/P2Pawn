// Engine management, on one screen with a tab per engine: what is built in,
// and the optional MAIA with its install, update and remove. There is nothing
// to test here — a download either lands or it does not, and the game screen
// is where an engine that will not run says so.
import { fill, h } from '../ui/dom.ts';
import { button, chips, header, section } from '../ui/widgets.ts';
import { pop, type Screen } from '../app/router.ts';
import { deleteMaia, downloadMaia, installedMaia, isApp, onNative } from '../app/platform.ts';
import { BUILT_IN_RODENT_VERSION } from '../play/rodent.ts';
import { compareMaiaVersions, fetchMaiaRelease, type MaiaRelease } from '../play/maia.ts';
import { ENGINE_ELO_MAX, ENGINE_ELO_MIN } from '../play/levels.ts';
import { readJson } from '../app/store.ts';
import { strengthPicker } from './strength.ts';

type Tab = 'built' | 'maia';

export function enginesScreen(): Screen {
  let tab: Tab = 'built';
  let release: MaiaRelease | null = null;
  let checking = false;
  let downloading = false;
  let message = '';
  /** True when the player pressed install before the release list was known. */
  let installAfterCheck = false;

  const builtTab = h('div', null);
  const maiaTab = h('div', null);

  function paintBuilt(): void {
    fill(builtTab, [
      h(
        'p',
        { class: 'muted' },
        'Rodent IV ' + BUILT_IN_RODENT_VERSION + ' is built into the app — about 0.4 MB, already installed, nothing to download and nothing to remove.',
      ),
      h(
        'p',
        { class: 'muted' },
        'It plays at any strength from ' + ENGINE_ELO_MIN + ' to ' + ENGINE_ELO_MAX + ' Elo, and it is the opponent unless you choose MAIA.',
      ),
      h('p', { class: 'muted' }, 'Its personalities and its own strength options stay inside the engine.'),
    ]);
  }

  function size(release: MaiaRelease | null): string {
    return release ? Math.round(release.size / 1048576) + ' MB' : 'about 36 MB';
  }

  function paintMaia(): void {
    const nodes: HTMLElement[] = [];
    const maia = installedMaia();
    nodes.push(
      h(
        'p',
        { class: 'muted' },
        'MAIA plays the move a human at your chosen rating would most likely play, mistakes included, instead of searching for the best move. It is optional and large (' +
          size(release) +
          ').',
      ),
    );
    if (!isApp) {
      nodes.push(h('p', { class: 'muted' }, 'Installing MAIA works in the Android app.'));
      fill(maiaTab, nodes);
      return;
    }
    nodes.push(
      h(
        'p',
        { class: 'muted' },
        maia ? 'Installed on this phone: MAIA ' + maia.version + '.' : 'Not installed. Rodent IV is used instead.',
      ),
    );
    if (message) nodes.push(h('p', { class: 'muted' }, message));

    const actions: HTMLElement[] = [];
    if (downloading) {
      const busy = button('Downloading…', () => {});
      busy.disabled = true;
      actions.push(busy);
    } else if (checking) {
      const busy = button('Looking up MAIA…', () => {});
      busy.disabled = true;
      actions.push(busy);
    } else if (!maia) {
      actions.push(
        button(release ? 'Install MAIA ' + release.version + ' (' + size(release) + ')' : 'Install MAIA', install, 'primary'),
      );
    } else if (release && compareMaiaVersions(release.version, maia.version) > 0) {
      actions.push(button('Update to ' + release.version + ' (' + size(release) + ')', install, 'primary'));
    }
    if (maia && !downloading && !checking) {
      actions.push(
        button(
          'Remove MAIA',
          () => {
            deleteMaia();
            message = 'MAIA removed. Rodent IV will be used.';
            paintMaia();
          },
          'ghost',
        ),
      );
    }
    if (actions.length) nodes.push(h('div', { class: 'row' }, actions));
    fill(maiaTab, nodes);
  }

  function check(): void {
    if (checking || release) return;
    checking = true;
    message = '';
    paintMaia();
    fetchMaiaRelease().then(
      (found) => {
        checking = false;
        release = found;
        if (!found) message = "Couldn't reach the download list. Check your connection and try again.";
        else if (installAfterCheck) {
          installAfterCheck = false;
          install();
          return;
        }
        paintMaia();
      },
      () => {
        checking = false;
        installAfterCheck = false;
        message = "Couldn't reach the download list. Check your connection and try again.";
        paintMaia();
      },
    );
  }

  function install(): void {
    if (downloading) return;
    if (!release) {
      installAfterCheck = true;
      check();
      return;
    }
    downloading = true;
    message = (installedMaia() ? 'Updating MAIA to ' : 'Downloading MAIA ') + release.version + '…';
    paintMaia();
    downloadMaia(
      release.files.map((file) => ({ name: file.name, url: file.url })),
      release.version,
      release.size,
    );
  }

  const off = onNative('engine', (event: any) => {
    if (event.engine !== 'maia') return;
    if (event.type === 'progress') {
      downloading = true;
      message = 'Downloading MAIA… ' + event.percent + '%';
      paintMaia();
    } else if (event.type === 'done') {
      downloading = false;
      message = 'MAIA ' + (event.version || '') + ' installed. It is used the next time you pick it as the opponent.';
      paintMaia();
    } else if (event.type === 'error') {
      downloading = false;
      message = 'The download did not finish. Nothing was installed.';
      paintMaia();
    }
  });

  // The strength is shared with the before-match page. It reads the opponent
  // saved there, since this page has no opponent choice of its own.
  const picker = strengthPicker(() => {
    const saved = readJson<{ opponent?: string }>('p2pawn.computer-setup', {});
    return saved.opponent === 'maia' && installedMaia() ? 'maia' : 'rodent';
  });

  const tabSlot = h('div', null);
  function paintTabs(): void {
    fill(tabSlot, [
      chips<Tab>(
        [
          { label: 'Built in', value: 'built' },
          { label: 'MAIA · optional', value: 'maia' },
        ],
        tab,
        (value) => {
          tab = value;
          paintTabs();
          showTab();
        },
      ),
    ]);
  }
  function showTab(): void {
    builtTab.style.display = tab === 'built' ? '' : 'none';
    maiaTab.style.display = tab === 'maia' ? '' : 'none';
    if (tab === 'maia') {
      paintMaia();
      check();
    }
  }

  paintBuilt();
  paintMaia();
  paintTabs();

  const el = h(
    'div',
    { class: 'screen' },
    header('Engines', pop),
    h('main', { class: 'page' }, tabSlot, section('Engines on this phone', builtTab, maiaTab), section('Strength', picker.el)),
  );
  showTab();

  return {
    el,
    onShow() {
      paintMaia();
      picker.refresh();
      if (tab === 'maia') check();
    },
    destroy() {
      off();
    },
  };
}
