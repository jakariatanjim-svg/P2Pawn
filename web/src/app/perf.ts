// Performance, watched from inside the app while it runs.
//
// Nothing here flips a setting behind the player's back. It measures the frame
// rate, and when the phone is clearly struggling it asks once — the answer is
// the player's. The same switch is a button inside a game, so a game that
// starts to lag never has to be abandoned to reach it.
import { isCelebrating } from '../ui/celebrate.ts';
import { confirmDialog } from '../ui/widgets.ts';
import { applyScreenFx, applyPerformance } from './effects.ts';
import { applySeason } from './season.ts';
import { saveSettings, settings } from './store.ts';

/** Turns the one switch on or off and applies it where the app can see it. */
export function setPerformanceMode(on: boolean): void {
  saveSettings({ performance: on });
  applyPerformance();
  applyScreenFx();
  applySeason();
}

/** True when enough effects are on that a slow phone would feel them. */
function effectsShowing(): boolean {
  return (
    settings.weather ||
    settings.sceneMotion ||
    settings.windowGlass ||
    settings.tilt ||
    settings.surprises ||
    settings.boardFx ||
    settings.screenFx ||
    settings.moveAnim
  );
}

/** One measurement window, and the longest frame inside it. */
const WINDOW = 1500;
/**
 * The app's own first seconds are the heaviest the phone will ever see: a
 * bundle to parse, a home screen to build, fonts and pictures to arrive. Those
 * seconds say nothing about how the game runs, so nothing is measured until
 * they are over.
 */
const WARM_UP = 4000;
/**
 * A single long frame is the phone busy with something of its own — a download
 * starting, a collection running, the next screen being built. Only a phone
 * that stays below the pace for two windows in a row is really struggling.
 */
const STALL = 400;

/**
 * Measures the frame rate for as long as the app is on screen. Below about 40
 * frames a second with effects on, and only once the app has settled, the
 * player is asked once per session whether to switch performance mode on.
 */
export function watchLag(): void {
  if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return;
  let frames = 0;
  let since = 0;
  let last = 0;
  let first = 0;
  let worst = 0;
  let slow = 0;
  let asked = false;
  const tick = (now: number) => {
    if (!first) {
      first = now;
      since = now;
      last = now;
    }
    if (now - last > worst) worst = now - last;
    last = now;
    frames++;
    if (now - since >= WINDOW) {
      const fps = (frames * 1000) / (now - since);
      const settled = now - first >= WARM_UP;
      const stalled = worst > STALL;
      frames = 0;
      since = now;
      worst = 0;
      // Starting up, or one heavy frame: this window is not the game.
      if (!settled || stalled) slow = 0;
      else if (fps < 40) slow += 1;
      else slow = 0;
      const visible = !document.hidden && document.visibilityState === 'visible';
      // A win is allowed to be the heaviest moment; never offer here.
      if (!asked && slow >= 2 && visible && !settings.performance && effectsShowing() && !isCelebrating()) {
        asked = true;
        confirmDialog(
          'The phone is struggling',
          'Frames have been dropping to about ' +
            Math.round(fps) +
            ' a second, and staying there. Turn on performance mode? Every effect stops at once, and nothing about your game changes.',
          'Turn on',
        ).then((ok) => {
          if (ok) setPerformanceMode(true);
        });
      }
    }
    window.requestAnimationFrame(tick);
  };
  window.requestAnimationFrame(tick);
}
