// Performance, watched from inside the app while it runs.
//
// A phone that drops a frame is not a phone that lags, and a phone at 40 or 50
// frames a second is not lagging either: that is a low frame rate, and the game
// is still fully playable. Lag is only the state where play is impossible: the
// picture has stopped keeping up, a frame taking a fifth of a second or more,
// steadily, for seconds on end. Only that is ever asked about, and only after
// two whole windows in a row, once.
//
// A screen being built, a wasm engine starting, a celebration beginning, a
// download arriving costs frames too, and none of them is the game. Those
// moments are set aside, and the middle frame time is what counts, so one long
// stall cannot decide anything.
//
// Nothing here flips a setting behind the player's back: it measures, and asks.
import { isCelebrating } from '../ui/celebrate.ts';
import { confirmDialog } from '../ui/widgets.ts';
import { applyScreenFx, applyPerformance } from './effects.ts';
import { record } from './log.ts';
import { applySeason } from './season.ts';
import { saveSettings, settings } from './store.ts';

/**
 * Turns the one switch on or off. On holds a calm preset in the switches
 * themselves — the heavy sky and weather effects off, the board effects on —
 * with the player's own choices kept aside and restored when it goes off.
 */
export function setPerformanceMode(on: boolean): void {
  if (on !== settings.performance) {
    if (on) {
      saveSettings({
        performance: true,
        fxBeforePerf: {
          weather: settings.weather,
          sceneMotion: settings.sceneMotion,
          windowGlass: settings.windowGlass,
          tilt: settings.tilt,
          surprises: settings.surprises,
          boardFx: settings.boardFx,
          screenFx: settings.screenFx,
          moveAnim: settings.moveAnim,
        },
        weather: false,
        sceneMotion: false,
        windowGlass: false,
        tilt: false,
        surprises: false,
        boardFx: true,
        screenFx: true,
        moveAnim: true,
      });
    } else {
      const prior = settings.fxBeforePerf;
      saveSettings({ performance: false, ...(prior || {}), fxBeforePerf: undefined });
    }
  }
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
 * A frame this long is about five frames a second: the picture is frozen, and
 * taps land long after they were made. That is play impossible. Anything faster
 * is a low frame rate, and is left alone.
 */
const FROZEN = 200;
/**
 * And most frames in the window must be that slow. A handful of frozen frames
 * beside a good run is a moment, not a phone that cannot play.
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
  let strikes = 0;
  let asked = false;
  let lastFrameLog = 0;
  let hidden = false;
  let busyUntil = 0;

  // Work the app knows is heavy announces itself and is never measured.
  window.addEventListener('p2pawn:busy', (event: Event) => {
    const ms = Number((event as CustomEvent).detail) || 1500;
    busyUntil = Math.max(busyUntil, Date.now() + ms);
    frames = [];
    since = 0;
  });

  // Coming back from the background costs frames of its own; start again.
  document.addEventListener('visibilitychange', () => {
    frames = [];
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
    }
    const delta = now - last;
    last = now;
    if (document.hidden) hidden = true;
    if (delta > 0) frames.push(delta);

    if (since && now - since >= WINDOW) {
      const stalled = document.hidden || hidden;
      const settled = now - first >= WARM_UP && Date.now() >= busyUntil;
      const sorted = frames.slice().sort((a, b) => a - b);
      frames = [];
      hidden = false;
      since = now;

      // The middle frame time: one long frame cannot move it, and a phone that
      // is frozen cannot hide it. Only frozen frames count as lag.
      const count = sorted.length;
      const median = count ? sorted[Math.floor(count / 2)] : 0;
      const frozenShare = count ? sorted.filter((time) => time > FROZEN).length / count : 0;
      const lagging = count >= 20 && median > FROZEN && frozenShare >= SHARE;

      if (!settled || stalled || !lagging) strikes = 0;
      else strikes += 1;

      // Slow stretches are also written down (throttled, so the log stays
      // readable): which screen was up when the frames ran long.
      if (settled && !stalled && count >= 20 && median > 25 && now - lastFrameLog > 30000) {
        lastFrameLog = now;
        const head = document.querySelector('.bar h1, .screen h1');
        const where = head ? ' on ' + String(head.textContent || '').trim().slice(0, 30) : '';
        record(
          'frames',
          Math.round(median) + 'ms median frame, about ' + Math.max(1, Math.round(1000 / median)) + ' fps' + where,
        );
      }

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
        const fps = Math.max(1, Math.round(1000 / median));
        record(
          'lag',
          'picture frozen at about ' + fps + ' a second over ' + (WINDOW * STRIKES) / 1000 + ' s, steadily — asking',
        );
        confirmDialog(
          'The game is lagging',
          'The picture has been stuck for the last few seconds, so taps land late. Turn on performance mode? The sky, weather and surprises stop; board effects stay, and nothing about your game changes.',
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
