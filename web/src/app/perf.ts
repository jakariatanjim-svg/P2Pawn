// Performance, watched from inside the app while it runs.
//
// A phone that drops a frame is not a phone that lags. A screen being built, a
// wasm engine starting, a celebration beginning, a download arriving — each of
// them costs frames, and none of them is the game. What matters is the steady
// pace: the middle frame time across a couple of seconds, with one-off stalls
// set aside. Only a phone that stays slow through two whole windows in a row is
// ever asked anything, and it is asked once.
//
// Nothing here flips a setting behind the player's back: it measures, and asks.
import { isCelebrating } from '../ui/celebrate.ts';
import { confirmDialog } from '../ui/widgets.ts';
import { applyScreenFx, applyPerformance } from './effects.ts';
import { record } from './log.ts';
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

/** One measurement window. Two of them in a row make a decision. */
const WINDOW = 2000;
/**
 * The app's own first seconds are the heaviest the phone will ever see: a
 * bundle to parse, a home screen to build, fonts and pictures to arrive.
 */
const WARM_UP = 5000;
/**
 * A frame longer than this is the phone busy with something else, not a slow
 * frame. One of them ends the measurement — the window is thrown away instead
 * of being averaged into an opinion about the phone.
 */
const HITCH = 250;
/** A middle frame time above this is under about 38 frames a second. */
const SLOW = 26;
/**
 * And most frames in the window must be slow. A handful of slow frames beside
 * sixty good ones is not a phone struggling; it is a moment.
 */
const SHARE = 0.6;
/** Windows in a row before the player is asked: four seconds of steady lag. */
const STRIKES = 2;

/**
 * Measures the frame rate for as long as the app is on screen. Steady, well
 * below the pace, and past the app's own startup: then the player is asked once
 * whether to switch performance mode on.
 */
export function watchLag(): void {
  if (typeof window === 'undefined' || typeof requestAnimationFrame !== 'function') return;

  let frames: number[] = [];
  let since = 0;
  let last = 0;
  let first = 0;
  let hitches = 0;
  let strikes = 0;
  let asked = false;
  let hidden = false;
  let busyUntil = 0;

  // Work the app knows is heavy announces itself and is never measured.
  window.addEventListener('p2pawn:busy', (event: Event) => {
    const ms = Number((event as CustomEvent).detail) || 1500;
    busyUntil = Math.max(busyUntil, Date.now() + ms);
    frames = [];
    hitches = 0;
    since = 0;
  });

  // Coming back from the background costs frames of its own; start again.
  document.addEventListener('visibilitychange', () => {
    frames = [];
    hitches = 0;
    since = 0;
  });

  const tick = (now: number) => {
    if (!first) first = now;
    // A window that was thrown away starts again on the next frame, otherwise
    // one busy moment would stop the measuring for the rest of the session.
    if (!since) {
      since = now;
      last = now;
      frames = [];
      hitches = 0;
    }
    const delta = now - last;
    last = now;
    if (document.hidden) hidden = true;
    if (delta > HITCH) hitches += 1;
    else if (delta > 0) frames.push(delta);

    if (since && now - since >= WINDOW) {
      const stalled = hitches > 0 || document.hidden || hidden;
      const settled = now - first >= WARM_UP && Date.now() >= busyUntil;
      const sorted = frames.slice().sort((a, b) => a - b);
      frames = [];
      hitches = 0;
      hidden = false;
      since = now;

      // The middle frame time: one long frame cannot move it, and a phone that
      // is genuinely slow cannot hide it.
      const count = sorted.length;
      const median = count ? sorted[Math.floor(count / 2)] : 0;
      const slowShare = count ? sorted.filter((time) => time > SLOW).length / count : 0;
      const lagging = count >= 20 && median > SLOW && slowShare >= SHARE;

      if (!settled || stalled || !lagging) strikes = 0;
      else strikes += 1;

      // A win is allowed to be the heaviest moment; never offer here.
      if (
        strikes >= STRIKES &&
        !asked &&
        !settings.performance &&
        effectsShowing() &&
        !isCelebrating() &&
        !document.hidden
      ) {
        asked = true;
        const fps = Math.round(1000 / median);
        record(
          'lag',
          'frames held at about ' + fps + ' a second over ' + (WINDOW * STRIKES) / 1000 + ' s, not a one-off stall — asking',
        );
        confirmDialog(
          'The phone is struggling',
          'Frames have been running at about ' +
            fps +
            ' a second for the last few seconds — steadily, not one slow moment. Turn on performance mode? Every effect stops at once, and nothing about your game changes.',
          'Turn on',
        ).then((ok) => {
          record('lag', ok ? 'performance mode turned on' : 'performance mode left off');
          if (ok) setPerformanceMode(true);
        });
      }
    }
    window.requestAnimationFrame(tick);
  };
  window.requestAnimationFrame(tick);
}
