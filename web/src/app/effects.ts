// When the season shows off: a surprise now and then, and what a tap on the
// open background does.
import { settings } from './store.ts';
import { currentFestival, currentSeason, currentSky, onSeasonChange } from './season.ts';
import { setSeasonIcon } from './platform.ts';
import { clearWipeTrail, gust, motionAllowed } from '../ui/weather.ts';
import { burst, clearFx, random } from '../ui/fx.ts';
import { catchMango, surprise } from '../ui/events.ts';
import { playAmbience } from '../ui/ambience.ts';
import { festivalSurprise } from '../ui/festival.ts';

/** The launcher icon shows the season, or spring when the setting is off. */
export function syncAppIcon(): void {
  setSeasonIcon(settings.seasonIcon ? currentSeason().id : 'spring');
}

// Each kind of show has its own switch; the device preset only sets the starting
// point. Performance mode sits above all of them and turns every one off.

/** The painted sky moves on its own: the sun and moon, the clouds, the trees. */
export function sceneMotionOn(): boolean {
  return settings.sceneMotion && !settings.performance && motionAllowed();
}

/** The window in front of the sky: rain, drops and wiping them away. */
export function windowOn(): boolean {
  return settings.windowGlass && !settings.performance && motionAllowed();
}

/** The hero picture leans a little as the phone tilts. */
export function tiltOn(): boolean {
  return settings.tilt && !settings.performance && motionAllowed();
}

export function surprisesOn(): boolean {
  return settings.surprises && !settings.performance && motionAllowed();
}

export function boardFxOn(): boolean {
  return settings.boardFx && !settings.performance && motionAllowed();
}

/** Screen transitions follow their own switch, whatever the device. */
export function applyScreenFx(): void {
  if (document.body) document.body.classList.toggle('no-screen-anim', settings.performance || !settings.screenFx);
}

let timer = 0;

/** Matches the season's sound to the settings; silent while the app is away. */
export function syncAmbience(): void {
  const on = settings.sounds && settings.ambience && !settings.performance && !document.hidden;
  playAmbience(on ? currentSeason().id : null);
}

let turn = 0;

/** A festival day takes every other turn from the season, starting with the first. */
export function playSurprise(): void {
  if (!surprisesOn() || document.hidden || document.querySelector('.game, .backdrop')) return;
  const festival = currentFestival();
  if (festival && turn++ % 2 === 0) festivalSurprise(festival.id, currentSky());
  else surprise(currentSeason().id);
}

function schedule(wait: number): void {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    playSurprise();
    schedule(random(35000, 55000));
  }, wait);
}

/**
 * One switch for a laggy phone: no weather, no surprises, no board effects, no
 * transitions, no season sound — and a class that stops every CSS animation.
 */
export function applyPerformance(): void {
  if (document.body) document.body.classList.toggle('perf-mode', settings.performance);
  if (settings.performance) {
    window.clearTimeout(timer);
    clearFx();
    clearWipeTrail();
  } else {
    schedule(3500);
  }
}

/** Taps on these already mean something else. */
const BUSY = /(^| )(game|backdrop|card|hero|chips|toggle)( |$)/;

export function initEffects(): void {
  applyPerformance();
  applyScreenFx();
  syncAmbience();
  syncAppIcon();
  document.addEventListener('visibilitychange', syncAmbience);
  // Browsers keep sound waiting until the first tap.
  document.addEventListener('click', syncAmbience, true);
  schedule(3500);
  // A new season introduces itself straight away.
  const showing = () => {
    const festival = currentFestival();
    return currentSeason().id + ' ' + (festival && festival.id);
  };
  let shown = showing();
  onSeasonChange(() => {
    syncAmbience();
    syncAppIcon();
    if (showing() === shown) return;
    shown = showing();
    turn = 0;
    clearFx();
    schedule(900);
  });
  // Caught first, so that reaching for a mango does not press what is under it.
  document.addEventListener(
    'click',
    (event) => {
      if (!catchMango(event.clientX, event.clientY)) return;
      event.stopPropagation();
      event.preventDefault();
    },
    true,
  );
  // A press on the open background answers at once; dragging on keeps wiping
  // the weather evenly along the whole stroke, sampled along the line.
  function busyTarget(target: EventTarget | null): boolean {
    for (let el = target as Element | null; el && el !== document.body; el = el.parentElement) {
      if (/^(BUTTON|INPUT|A|LABEL)$/.test(el.tagName) || BUSY.test(el.className)) return true;
    }
    return false;
  }

  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  function press(x: number, y: number, target: EventTarget | null): void {
    if (!surprisesOn() || busyTarget(target)) return;
    dragging = true;
    lastX = x;
    lastY = y;
    burst(currentSeason().id, x, y, 0.8);
    clearWipeTrail();
    gust(x, y, 0.8);
  }

  function drag(x: number, y: number): void {
    if (!dragging || !surprisesOn()) return;
    const dx = x - lastX;
    const dy = y - lastY;
    const steps = Math.min(48, Math.max(1, Math.ceil(Math.sqrt(dx * dx + dy * dy) / 12)));
    for (let i = 1; i <= steps; i++) {
      gust(lastX + (dx * i) / steps, lastY + (dy * i) / steps, 0.42);
    }
    lastX = x;
    lastY = y;
  }

  function release(): void {
    dragging = false;
  }

  if ('PointerEvent' in window) {
    document.addEventListener('pointerdown', (event) => press(event.clientX, event.clientY, event.target));
    document.addEventListener('pointermove', (event) => {
      const points = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : [event];
      points.forEach((p) => drag(p.clientX, p.clientY));
    });
    document.addEventListener('pointerup', release);
    document.addEventListener('pointercancel', release);
  } else {
    document.addEventListener('mousedown', (event) => press(event.clientX, event.clientY, event.target));
    document.addEventListener('mousemove', (event) => {
      if (event.buttons) drag(event.clientX, event.clientY);
    });
    document.addEventListener('touchstart', (event) => {
      const touch = event.changedTouches[0];
      if (touch) press(touch.clientX, touch.clientY, event.target);
    }, { passive: true });
    document.addEventListener('touchmove', (event) => {
      const touch = event.changedTouches[0];
      if (touch) drag(touch.clientX, touch.clientY);
    }, { passive: true });
    document.addEventListener('mouseup', release);
    document.addEventListener('touchend', release);
    document.addEventListener('touchcancel', release);
  }
}
