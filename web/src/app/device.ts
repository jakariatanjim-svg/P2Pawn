// Whether this phone is one of the old ones the effects are judged for: the
// 2015 Galaxy J7 family, or any Android before 7. Such a phone starts with the
// heavy effects off and draws fewer particles. Every switch stays available,
// so nothing is out of reach on an older phone.

let cached: boolean | null = null;

function detect(): boolean {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (/SM-J700[A-Za-z0-9]*/.test(ua)) return true;
  const android = /Android\s+(\d+)/.exec(ua);
  return !!android && Number(android[1]) < 7;
}

/** Whether this is an older phone, decided once. */
export function isLowDevice(): boolean {
  if (cached === null) cached = detect();
  return cached;
}

/** How many particles a show draws: medium on an older phone, high on the rest. */
export function particleScale(): number {
  return isLowDevice() ? 0.6 : 1;
}
