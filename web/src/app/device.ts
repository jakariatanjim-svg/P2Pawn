// Which preset this phone runs: modern devices open with every effect on,
// older ones open quiet with all of them off, and the Galaxy J7 (SM-J700) gets
// its own preset. The preset only picks the starting point — every switch stays
// available on every phone, so nothing is out of reach on an older one.
export type Preset = 'normal' | 'light' | 'j7';

let cached: Preset | null = null;

function detect(): Preset {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  // The 2015 Galaxy J7 family — that hardware gets its own tune.
  if (/SM-J700[A-Za-z0-9]*/.test(ua)) return 'j7';
  const android = /Android\s+(\d+)/.exec(ua);
  // Android 7 and up open with the full show; older versions open quiet.
  if (android && Number(android[1]) < 7) return 'light';
  return 'normal';
}

/** The preset for this device, decided once. */
export function devicePreset(): Preset {
  if (cached === null) cached = detect();
  return cached;
}
