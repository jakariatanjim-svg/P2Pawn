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

/**
 * Measures the frame rate for as long as the app is on screen. Below about 40
 * frames a second with effects on, the phone is lagging, and the player is
 * asked once per session whether to switch performance mode on.
 */
export function watchLag(): void {
  if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return;
  let frames = 0;
  let since = 0;
  let asked = false;
  const tick = (now: number) => {
    if (!since) since = now;
    frames++;
    if (now - since >= 1500) {
      const fps = (frames * 1000) / (now - since);
      frames = 0;
      since = now;
      const visible = !document.hidden && document.visibilityState === 'visible';
      // A win is allowed to be the heaviest moment; never offer here.
      if (!asked && visible && !settings.performance && effectsShowing() && !isCelebrating() && fps < 40) {
        asked = true;
        confirmDialog(
          'The phone is struggling',
          'Frames are dropping to ' +
            Math.round(fps) +
            ' a second. Turn on performance mode? Every effect stops at once, and nothing about your game changes.',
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
