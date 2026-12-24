// Which preset this phone runs: modern devices get everything, older ones
// run lighter, and the Galaxy J7 (SM-J700) gets its own tuned preset.
export type Preset = 'normal' | 'light' | 'j7';

let cached: Preset | null = null;

function detect(): Preset {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  // The 2015 Galaxy J7 family — that hardware gets its own tune.
  if (/SM-J700[A-Za-z0-9]*/.test(ua)) return 'j7';
  const android = /Android\s+(\d+)/.exec(ua);
  // Android 7 and up keep the full show; older versions run light.
  if (android && Number(android[1]) < 7) return 'light';
  return 'normal';
}

/** The preset for this device, decided once. */
export function devicePreset(): Preset {
  if (cached === null) cached = detect();
  return cached;
}

/** Puts the preset on <body> so style.css can trim the heavy animation. */
export function applyPreset(): void {
  const preset = devicePreset();
  if (preset !== 'normal' && document.body) {
    document.body.classList.add('preset-' + preset);
  }
}
