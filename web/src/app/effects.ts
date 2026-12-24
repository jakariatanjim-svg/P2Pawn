// When the season shows off: a surprise now and then, and what a tap on the
// open background does.
import { settings } from './store.ts';
import { devicePreset } from './device.ts';
import { currentFestival, currentSeason, currentSky, onSeasonChange } from './season.ts';
import { setSeasonIcon } from './platform.ts';
import { gust, motionAllowed } from '../ui/weather.ts';
import { burst, clearFx, random } from '../ui/fx.ts';
import { catchMango, surprise } from '../ui/events.ts';
import { playAmbience } from '../ui/ambience.ts';
import { festivalSurprise } from '../ui/festival.ts';

/** The launcher icon shows the season, or spring when the setting is off. */
export function syncAppIcon(): void {
  setSeasonIcon(settings.seasonIcon ? currentSeason().id : 'spring');
}

export function effectsOn(): boolean {
  // The full show runs on modern devices only; the presets keep the quiet UI.
  return settings.effects && motionAllowed() && devicePreset() === 'normal';
}

let timer = 0;

/** Matches the season's sound to the settings; silent while the app is away. */
export function syncAmbience(): void {
  playAmbience(settings.sounds && settings.ambience && !document.hidden ? currentSeason().id : null);
}

let turn = 0;

/** A festival day takes every other turn from the season, starting with the first. */
export function playSurprise(): void {
  if (!effectsOn() || document.hidden || document.querySelector('.game, .backdrop')) return;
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

/** Taps on these already mean something else. */
const BUSY = /(^| )(game|backdrop|card|hero|chips|toggle)( |$)/;

export function initEffects(): void {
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
  document.addEventListener('click', (event) => {
    if (!effectsOn()) return;
    for (let el = event.target as Element | null; el && el !== document.body; el = el.parentElement) {
      if (/^(BUTTON|INPUT|A|LABEL)$/.test(el.tagName) || BUSY.test(el.className)) return;
    }
    burst(currentSeason().id, event.clientX, event.clientY, 0.8);
    gust(event.clientX, event.clientY, 0.8);
  });
}
