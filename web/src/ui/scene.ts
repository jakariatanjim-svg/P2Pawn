// A painted scene for each of the six seasons, drawn in SVG so it stays sharp on
// any screen and adds almost nothing to the app. 360 x 200, ground at the bottom.
import type { SeasonId } from '../app/season.ts';

const n = (value: number) => Math.round(value * 10) / 10;

export type SkyTime = 'dawn' | 'day' | 'dusk' | 'night';

/** Where the sun is, roughly, in Bangladesh. */
export function skyAt(date: Date): SkyTime {
  const hour = date.getHours() + date.getMinutes() / 60;
  if (hour < 5 || hour >= 18.5) return 'night';
  if (hour < 7.5) return 'dawn';
  return hour < 16.5 ? 'day' : 'dusk';
}

/** Where the sun (or moon) belongs now, roughly: rising in the east, setting in the west. */
export function sunTrack(date: Date): { x: number; y: number; night: boolean } {
  const hour = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
  if (hour >= 5.5 && hour <= 18.5) {
    const p = (hour - 5.5) / 13;
    return { x: 36 + p * 288, y: 100 - Math.sin(Math.PI * p) * 56, night: false };
  }
  const nh = hour < 12 ? hour + 24 : hour;
  const p = Math.min(1, Math.max(0, (nh - 18.5) / 11));
  return { x: 48 + p * 264, y: 88 - Math.sin(Math.PI * p) * 44, night: true };
}

/** Moves every sun and moon in a painted scene to where the hour puts it. */
export function applySkyBodies(root: Element): void {
  const pos = sunTrack(new Date());
  root.querySelectorAll('.sky-body').forEach((body) => {
    const el = body as SVGElement;
    const nx = parseFloat(el.getAttribute('data-x') || '180');
    const ny = parseFloat(el.getAttribute('data-y') || '60');
    el.setAttribute('transform', 'translate(' + n(pos.x - nx) + ' ' + n(pos.y - ny) + ')');
  });
}

let time: SkyTime = 'day'; // of the scene being painted
let lights = ''; // lamps, painted over the night

const SKIES: { [key: string]: Array<[number, string]> } = {
  dawn: [[0, '#39497a'], [0.55, '#c9808c'], [1, '#ffd6a0']],
  dusk: [[0, '#2a2a58'], [0.5, '#a9466c'], [1, '#ff9a52']],
  night: [[0, '#050a1c'], [0.62, '#132250'], [1, '#2c4270']],
};

/** The same numbers every time, so a scene always looks the same. */
export function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

export function disc(x: number, y: number, r: number, fill: string, extra = ''): string {
  return `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${fill}" ${extra}/>`;
}

export function shape(d: string, fill: string, extra = ''): string {
  return `<path d="${d}" fill="${fill}" ${extra}/>`;
}

export function line(d: string, stroke: string, width: number, extra = ''): string {
  return `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
}

/** A top to bottom gradient over part of the picture. */
function band(id: string, y: number, height: number, stops: Array<[number, string]>): string {
  const colors = stops.map(([at, color]) => `<stop offset="${at}" stop-color="${color}"/>`).join('');
  return (
    `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${colors}</linearGradient></defs>` +
    `<rect x="0" y="${y}" width="360" height="${height}" fill="url(#${id})"/>`
  );
}

/** A soft round light: a sun halo, or a bank of mist when flattened. */
function glow(id: string, x: number, y: number, rx: number, ry: number, color: string, opacity: number, move = ''): string {
  return (
    `<defs><radialGradient id="${id}"><stop offset="0" stop-color="${color}" stop-opacity="${opacity}"/>` +
    `<stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient></defs>` +
    `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="url(#${id})">${move}</ellipse>`
  );
}

function drift(dx: number, seconds: number): string {
  return `<animateTransform attributeName="transform" type="translate" values="0 0;${dx} 0;0 0" dur="${seconds}s" repeatCount="indefinite"/>`;
}

function sway(degrees: number, x: number, y: number, seconds: number): string {
  return `<animateTransform attributeName="transform" type="rotate" values="${-degrees} ${x} ${y};${degrees} ${x} ${y};${-degrees} ${x} ${y}" dur="${seconds}s" repeatCount="indefinite"/>`;
}

/** One soaring bird, drawn whole — body, head, fanned tail and two wings —
 *  facing +x, flapping gently out of step with its neighbours. */
function bird(color: string, flapDur: number, phase: number, amp: number): string {
  const flap = (from: number, to: number): string =>
    `<animateTransform attributeName="transform" type="rotate" values="${n(from)};${n(to)};${n(from)}" dur="${n(flapDur)}s" begin="${n(-phase)}s" repeatCount="indefinite"/>`;
  const farWing =
    `<g>${flap(7 * amp, -13 * amp)}` +
    shape('M-0.4 0.1 C-2.8 -1.6 -5.8 -2.8 -8.6 -2.7 C-7 -0.9 -4.6 0.2 -1.6 0.7 Z', color, 'opacity="0.5"') +
    `</g>`;
  const nearWing =
    `<g>${flap(-7 * amp, 13 * amp)}` +
    shape('M0.4 -0.1 C3 -2.4 6.2 -3.6 9 -3.1 C7.2 -1 4.4 0.4 1.2 0.9 Z', color) +
    `</g>`;
  const body =
    shape('M-3.1 0.1 L-6 -1.4 L-5.5 0.3 L-6 1.6 Z', color, 'opacity="0.8"') +
    shape('M-3.4 0.3 C-1.4 -1.1 1.4 -1.5 3.2 -0.7 C4.1 -0.3 4.3 0.3 3.5 0.8 C1.2 1.7 -1.8 1.5 -3.4 0.3 Z', color) +
    disc(3.7, -0.6, 1, color);
  return `<g>${farWing}${nearWing}${body}</g>`;
}

type Formation = 'skein' | 'echelon' | 'stream' | 'arc';

/** A flock crossing the sky, shaped by the season it belongs to: geese in a
 *  curved skein, a diagonal echelon, a loose stream, a distant murmuration
 *  arc. Each bird keeps its own place, size and pace, but the flap travels
 *  down the line like a wave, the outer birds bank a little into the turn,
 *  and the tail of the flock falls back and fades — near, far, and the
 *  whole flock drifting slowly on so the scene is never quite still. */
function birds(
  x: number,
  y: number,
  count: number,
  color: string,
  seed: number,
  dir = 1,
  opacity = 0.8,
  formation: Formation = 'skein',
): string {
  const next = seeded(seed);
  let out = '';
  for (let i = 0; i < count; i++) {
    let bx = x;
    let by = y;
    let s = 1;
    let bank = 0;
    let fade = 1;
    let phase = next() * 0.35;
    let flapDur = 1.4 + next() * 1.1;
    if (formation === 'skein') {
      // Leader ahead, two swept-back arms curving gently away behind.
      const step = Math.ceil(i / 2);
      const arm = i === 0 ? 0 : i % 2 ? 1 : -1;
      bx = x - dir * (step * 12 + step * step * 0.85) + (next() - 0.5) * 4;
      by = y + arm * (step * 4.3 + step * step * 0.18) + (next() - 0.5) * 3;
      s = Math.max(0.72, 1.55 - step * 0.09) * (0.9 + next() * 0.25);
      bank = arm * 4.5;
      fade = Math.max(0.6, 1 - step * 0.07);
      phase += i * 0.42;
    } else if (formation === 'echelon') {
      // One bird after another down a soft diagonal, shrinking astern.
      bx = x - dir * (i * 11.5 + i * i * 0.35) + (next() - 0.5) * 3;
      by = y + i * 4.8 + i * i * 0.12 + (next() - 0.5) * 2.5;
      s = Math.max(0.75, 1.45 - i * 0.08) * (0.9 + next() * 0.25);
      bank = 3.5;
      fade = Math.max(0.65, 1 - i * 0.06);
      phase += i * 0.4;
    } else if (formation === 'stream') {
      // A loose river of birds along a shallow curve, the front ones
      // fullest and biggest, the tail thinning into the distance.
      const mid = (count - 1) / 2;
      const ahead = (i - mid) * dir;
      const span = Math.max(1, mid);
      bx = x + dir * (i - mid) * 12.5 + (next() - 0.5) * 6;
      by = y + (i - mid) * 1.6 + Math.sin(i * 0.85) * 3 + (next() - 0.5) * 4;
      s = (0.95 + 0.3 * (ahead / span)) * (0.85 + next() * 0.3);
      bank = dir * 3;
      fade = Math.max(0.55, 1 - Math.abs(i - mid) * 0.07);
      phase += i * 0.38;
    } else {
      // 'arc' — a far-off murmuration: tiny birds along a crescent,
      // banking with the curve, each flickering to its own rhythm.
      const t = count > 1 ? i / (count - 1) - 0.5 : 0;
      bx = x + dir * t * 64 + (next() - 0.5) * 5;
      by = y - (1 - Math.pow(2 * t, 2)) * 9 + (next() - 0.5) * 3;
      s = (0.55 + next() * 0.3) * (1 - Math.abs(t) * 0.3);
      bank = -dir * t * 20;
      fade = Math.max(0.55, 1 - Math.abs(t) * 0.5);
      phase += next() * 1.6;
      flapDur = 0.9 + next() * 0.5;
    }
    const amp = next() < 0.3 ? 0.35 : 1; // a few birds just glide
    const bob = 1.1 + next() * 0.9;
    out +=
      `<g opacity="${n(fade)}" transform="translate(${n(bx)} ${n(by)}) rotate(${n(bank)}) scale(${n(dir * s)} ${n(s)})">` +
      `<animateTransform attributeName="transform" additive="sum" type="translate" values="0 0;0 ${n(-bob)};0 0" dur="${n(1.9 + next() * 1.3)}s" begin="${n(-next() * 2)}s" repeatCount="indefinite"/>` +
      bird(color, flapDur, phase, amp) +
      `</g>`;
  }
  return `<g opacity="${opacity}">${drift(dir * 26, 26 + count * 2)}${out}</g>`;
}

function stars(): string {
  const next = seeded(97);
  let out = '';
  for (let i = 0; i < 70; i++) {
    const twinkle = i % 6 ? '' : `<animate attributeName="opacity" values="1;0.2;1" dur="${n(2 + next() * 3)}s" repeatCount="indefinite"/>`;
    out += `<circle cx="${n(next() * 360)}" cy="${n(next() * 112)}" r="${n(0.4 + next() * 0.9)}" fill="#ffffff">${twinkle}</circle>`;
  }
  return out;
}

/** The sky of the hour; `day` is the season's own. */
function sky(id: string, day: Array<[number, string]>): string {
  return band(id, 0, 200, time === 'day' ? day : SKIES[time]) + (time === 'night' ? stars() : '');
}

function moon(x: number, y: number, r: number): string {
  const art =
    glow('moon-halo', x, y, r * 1.9, r * 1.9, '#cfe0ff', 0.16) +
    `<defs><mask id="moon-cut"><circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="#ffffff"/><circle cx="${n(x + r * 0.62)}" cy="${n(y - r * 0.32)}" r="${n(r * 0.88)}" fill="#000000"/></mask></defs>` +
    disc(x, y, r, '#fbf6dc', 'mask="url(#moon-cut)"');
  return `<g class="sky-body" data-x="${n(x)}" data-y="${n(y)}">${art}</g>`;
}

/** The sun by day, low and orange at either end of it, the moon by night. */
function sun(id: string, x: number, y: number, halo: number, haloColor: string, r: number, color: string): string {
  if (time === 'night') return moon(x, y - 8, r * 1.15);
  const cy = time === 'day' ? y : y + 30;
  const art =
    time === 'day'
      ? glow(id, x, cy, halo, halo, haloColor, 0.9) + disc(x, cy, r, color)
      : glow(id, x, cy, halo * 1.4, halo, '#ffb05c', 0.9) + disc(x, cy, r, time === 'dawn' ? '#ffe2a8' : '#ffb06a');
  return `<g class="sky-body" data-x="${n(x)}" data-y="${n(cy)}">${art}</g>`;
}

/** Darkens the land for the hour, leaving the sky above as painted. */
function shade(color: string, strength: number): string {
  const stop = (at: number, opacity: number) => `<stop offset="${at}" stop-color="${color}" stop-opacity="${opacity}"/>`;
  return (
    `<defs><linearGradient id="hour-shade" x1="0" y1="0" x2="0" y2="1">${stop(0, 0)}${stop(0.4, strength)}${stop(1, strength)}</linearGradient></defs>` +
    '<rect x="0" y="80" width="360" height="120" fill="url(#hour-shade)"/>'
  );
}

/** A far row of round tree tops, down to the bottom edge. */
function treeline(y: number, color: string, seed: number, extra = ''): string {
  const next = seeded(seed);
  let d = `M0 200 V${y}`;
  for (let x = 0; x < 360; ) {
    const width = 14 + next() * 22;
    d += ` q ${n(width / 2)} ${n(-6 - next() * 13)} ${n(width)} 0`;
    x += width;
  }
  return shape(d + ' V200 Z', color, extra);
}

function cloud(x: number, y: number, size: number, color: string, opacity: number, move = ''): string {
  if (time === 'night') color = '#425684';
  else if (time !== 'day' && color === '#ffffff') color = time === 'dusk' ? '#f7b7a6' : '#ffdcc6';
  return (
    `<g opacity="${opacity}">` +
    disc(x, y, 12 * size, color) +
    disc(x + 15 * size, y - 7 * size, 16 * size, color) +
    disc(x + 32 * size, y - size, 12 * size, color) +
    `<ellipse cx="${n(x + 16 * size)}" cy="${n(y + 5 * size)}" rx="${n(27 * size)}" ry="${n(9 * size)}" fill="${color}"/>` +
    move +
    '</g>'
  );
}

/** A clump of leaves or flowers: many small discs inside an ellipse. */
function canopy(x: number, y: number, rx: number, ry: number, colors: string[], count: number, size: number, seed: number): string {
  const next = seeded(seed);
  let out = '';
  for (let i = 0; i < count; i++) {
    const angle = next() * Math.PI * 2;
    const reach = Math.sqrt(next());
    out += disc(
      x + Math.cos(angle) * reach * rx,
      y + Math.sin(angle) * reach * ry,
      size * (0.6 + next() * 0.7),
      colors[Math.floor(next() * colors.length)],
    );
  }
  return out;
}

/** A date palm with the clay pot that catches its sap overnight. */
function datePalm(x: number, base: number, tall: number, color: string): string {
  const top = base - tall;
  let out = shape(`M${x - 4} ${base} L${x - 2.5} ${top} L${x + 2.5} ${top} L${x + 4} ${base} Z`, color);
  for (let y = top + 8; y < base - 4; y += 7) out += line(`M${x - 4} ${y - 2} l4 3 l4 -3`, '#4a6376', 1);
  const fronds = [[-38, 12], [-34, -9], [-18, -23], [3, -28], [23, -21], [36, -6], [38, 13], [-21, 18], [21, 20]];
  fronds.forEach(([dx, dy]) => {
    out += shape(
      `M${x} ${top} Q${n(x + dx * 0.55)} ${top + dy - 15} ${x + dx} ${top + dy} Q${n(x + dx * 0.5)} ${top + dy - 6} ${x} ${top + 4} Z`,
      color,
    );
  });
  const bare = time !== 'day';
  return (
    out +
    shape(`M${x + 5} ${top + 10} c8 0 9 7 6 11 c-3 4 -9 4 -12 0 c-3 -4 -2 -11 6 -11 Z`, bare ? color : '#b9653c') +
    line(`M${x + 1} ${top + 10} h8`, bare ? color : '#e09163', 2)
  );
}

/** Kash grass: a thin stem and a white plume bent by the wind. */
function kash(x: number, base: number, tall: number, bend: number): string {
  const tx = n(x + bend);
  const ty = n(base - tall);
  return (
    line(`M${x} ${base} Q${x} ${n(base - tall * 0.6)} ${tx} ${ty}`, '#a9b873', 1.2) +
    shape(`M${tx} ${n(ty + 2)} c2 -10 11 -15 21 -11 c-6 2 -9 6 -13 10 c-2 3 -5 4 -8 1 Z`, '#ffffff', 'opacity="0.95"') +
    shape(`M${n(tx - 1)} ${n(ty + 5)} c6 -4 12 -4 17 0 c-6 0 -11 2 -16 3 Z`, '#eaf3f8', 'opacity="0.9"')
  );
}

/** A ripe stalk of rice, heavy at the tip. */
export function paddy(x: number, base: number, tall: number, lean: number): string {
  const tx = x + lean;
  const ty = base - tall;
  let out = line(`M${x} ${base} Q${x} ${n(ty - 5)} ${n(tx + 6)} ${n(ty + 3)}`, '#8c6a1c', 1);
  for (let i = 0; i < 4; i++) {
    const gx = n(tx + 2 + i * 2.2);
    const gy = n(ty - 1 + i * 2.6);
    out += `<ellipse cx="${gx}" cy="${gy}" rx="1.3" ry="2.7" fill="#f6d062" transform="rotate(35 ${gx} ${gy})"/>`;
  }
  return out;
}

/** A shimul or palash flower. */
function blossom(x: number, y: number, size: number, color: string): string {
  let out = '';
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2;
    out += disc(x + Math.cos(angle) * 3 * size, y + Math.sin(angle) * 3 * size, 2.7 * size, color);
  }
  return out + disc(x, y, 1.6 * size, '#ffcf3f');
}

/** A kadam flower: a golden ball with white threads all round. */
function kadam(x: number, y: number, r: number): string {
  let out = '';
  for (let i = 0; i < 20; i++) {
    const angle = (i / 20) * Math.PI * 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    out += line(`M${n(x + cos * r)} ${n(y + sin * r)} l${n(cos * 3)} ${n(sin * 3)}`, '#fff3d0', 1);
  }
  return out + disc(x, y, r, '#eea01b') + disc(x - r * 0.25, y - r * 0.25, r * 0.55, '#ffd35a', 'opacity="0.85"');
}

function hut(x: number, y: number, width: number, wall: string, roof: string): string {
  if (time === 'night' || time === 'dusk') {
    lights += `<rect x="${n(x + width * 0.4)}" y="${n(y - width * 0.24)}" width="${n(width * 0.2)}" height="${n(width * 0.24)}" fill="#ffc451"/>`;
    lights += glow('lamp' + x, x + width * 0.5, y - width * 0.1, width * 0.55, width * 0.4, '#ffc451', 0.55);
  }
  return (
    shape(`M${x} ${y} h${width} v${n(-width * 0.36)} h${-width} Z`, wall) +
    shape(`M${x - 5} ${n(y - width * 0.33)} L${x + width / 2} ${n(y - width * 0.78)} L${x + width + 5} ${n(y - width * 0.33)} Z`, roof) +
    `<rect x="${n(x + width * 0.4)}" y="${n(y - width * 0.24)}" width="${n(width * 0.2)}" height="${n(width * 0.24)}" fill="#2a1a0e"/>`
  );
}

/** The country boat with a woven hood. */
function nouka(x: number, y: number): string {
  return (
    shape(
      `M${x - 50} ${y - 8} C${x - 34} ${y + 13} ${x + 32} ${y + 13} ${x + 54} ${y - 13} C${x + 32} ${y} ${x - 30} ${y + 2} ${x - 50} ${y - 8} Z`,
      '#3b2417',
    ) +
    shape(`M${x - 20} ${y - 1} C${x - 18} ${y - 24} ${x + 16} ${y - 24} ${x + 18} ${y - 1} Z`, '#a8844b') +
    line(`M${x - 12} ${y - 2} q1 -14 9 -16 M${x - 2} ${y - 1} q0 -15 6 -17 M${x + 9} ${y - 2} q-1 -10 3 -12`, '#6d5128', 1.2) +
    disc(x + 34, y - 21, 3.4, '#1c2a2e') +
    line(`M${x + 34} ${y - 18} l-1 13 M${x + 33} ${y - 14} l8 4`, '#1c2a2e', 2.6) +
    line(`M${x + 42} ${y - 30} L${x + 30} ${y + 16}`, '#c7a56d', 1.4)
  );
}

function butterfly(x: number, y: number, size: number, color: string): string {
  return (
    `<g transform="translate(${x} ${y}) scale(${size})">` +
    shape('M0 0 C-9 -13 -19 -7 -11 1 C-17 4 -11 12 0 3 Z', color) +
    shape('M0 0 C9 -13 19 -7 11 1 C17 4 11 12 0 3 Z', color) +
    line('M0 -3 v9', '#3b2618', 1.6) +
    '</g>'
  );
}

/** A smooth far ridge, the palest thing in the scene: depth before detail. */
function hills(y: number, amp: number, color: string, seed: number, extra = ''): string {
  const next = seeded(seed);
  let d = `M-10 200 V${n(y + next() * amp * 0.4)}`;
  for (let x = -10; x < 380; ) {
    const w = 46 + next() * 60;
    d += ` q ${n(w / 2)} ${n(-amp - next() * amp * 0.5)} ${n(w)} 0`;
    x += w;
  }
  return shape(d + ' V200 Z', color, extra);
}

function winter(): string {
  // Snow falling in the scene itself, as real snow falls: mostly tiny flakes
  // drifting down slow and swaying, a few larger ones tumbling faster, every
  // one gone behind the hills instead of landing as a hard white dot.
  const next = seeded(91);
  let snow = '<defs><radialGradient id="w-flake"><stop offset="0" stop-color="#ffffff" stop-opacity="0.95"/><stop offset="0.55" stop-color="#ffffff" stop-opacity="0.5"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient></defs>';
  for (let i = 0; i < 56; i++) {
    const x = next() * 360;
    const y = next() * 90 - 24;
    const big = next();
    const r = 0.5 + big * big * 1.9;
    const dur = 15 - big * 7 + next() * 3;
    const begin = (-(next() * dur)).toFixed(1);
    const swayA = 3 + next() * 9;
    const swayB = -(2 + next() * 7);
    const peak = (0.45 + big * 0.5).toFixed(2);
    let flake = '';
    if (r > 1.15 && next() < 0.55) {
      let spokes = '';
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3 + next() * 0.3;
        spokes += `M${n(x)} ${n(y)}L${n(x + Math.cos(a) * r * 1.9)} ${n(y + Math.sin(a) * r * 1.9)}`;
      }
      flake = `<path d="${spokes}" stroke="#ffffff" stroke-width="${n(r * 0.4)}" stroke-linecap="round" opacity="0.85"/>${disc(x, y, r * 0.55, '#ffffff')}`;
    } else {
      flake = disc(x, y, r, 'url(#w-flake)');
    }
    const tumble = r > 1.0 ? `<animateTransform attributeName="transform" type="rotate" values="0 ${n(x)} ${n(y)};${next() < 0.5 ? 360 : -360} ${n(x)} ${n(y)}" dur="${n(7 + next() * 8)}s" begin="${begin}s" repeatCount="indefinite"/>` : '';
    snow += `<g><animateTransform attributeName="transform" type="translate" values="0 0;${n(swayA)} 118;${n(swayB)} 238" dur="${n(dur)}s" begin="${begin}s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;${peak};${peak};0" keyTimes="0;0.1;0.9;1" dur="${n(dur)}s" begin="${begin}s" repeatCount="indefinite"/><g>${tumble}${flake}</g></g>`;
  }
  return (
    sky('w-sky', [[0, '#3b5676'], [0.62, '#a8bfd1'], [1, '#e0e8ee']]) +
    sun('w-halo', 266, 62, 54, '#fff0c8', 15, '#fff5d8') +
    cloud(40, 42, 1.5, '#e8eef4', 0.85, drift(14, 31)) +
    cloud(238, 26, 1.1, '#dfe8f0', 0.8, drift(-11, 37)) +
    // Winter visitors: dark against the pale sky — a skein crossing, and
    // a small echelon trailing behind its leader.
    birds(64, 44, 5, '#3d5470', 311, 1, 0.85) +
    birds(238, 62, 3, '#4a6180', 407, -1, 0.7, 'echelon') +
    snow +
    hills(110, 20, '#b9cbd9', 31, 'opacity="0.85"') +
    treeline(124, '#92a8bb', 3, 'opacity="0.75"') +
    glow('w-mist1', 100, 134, 190, 12, '#ffffff', 0.8, drift(26, 19)) +
    treeline(138, '#6d879c', 11) +
    shape('M0 152 Q90 142 180 151 T360 148 V200 H0 Z', '#47627a') +
    hut(232, 156, 24, '#2c4254', '#1f3142') +
    hut(262, 158, 18, '#2c4254', '#1f3142') +
    glow('w-mist2', 250, 158, 200, 13, '#ffffff', 0.65, drift(-30, 23)) +
    `<g>${datePalm(44, 184, 96, '#203240')}${sway(0.6, 44, 184, 8)}</g>` +
    `<g>${datePalm(92, 176, 58, '#35505f')}${sway(0.8, 92, 176, 6.5)}</g>` +
    shape('M0 178 Q110 166 220 180 T360 174 V200 H0 Z', '#1d2f3d') +
    `<g>${datePalm(322, 198, 130, '#141f29')}${sway(0.5, 322, 198, 9)}</g>` +
    glow('w-mist3', 150, 184, 210, 10, '#dfeaf2', 0.45, drift(34, 27))
  );
}

function spring(): string {
  const reds = ['#e23a27', '#f2542d', '#d92b22', '#ff6e3a'];
  const next = seeded(29);
  let flowers = '';
  [[236, 108], [258, 66], [330, 84], [346, 136], [300, 58], [318, 112], [272, 90]].forEach(([x, y]) => {
    for (let i = 0; i < 6; i++) {
      flowers += blossom(x + next() * 30 - 15, y + next() * 22 - 11, 0.75 + next() * 0.45, reds[Math.floor(next() * reds.length)]);
    }
  });
  let farFlowers = '';
  [[52, 102], [92, 94], [148, 106], [206, 98]].forEach(([x, y]) => {
    for (let i = 0; i < 4; i++) {
      farFlowers += blossom(x + next() * 22 - 11, y + next() * 14 - 7, 0.45 + next() * 0.3, '#e88a72');
    }
  });
  let marigolds = '';
  for (let i = 0; i < 24; i++) {
    const x = next() * 236;
    const y = 180 + next() * 18;
    marigolds += disc(x, y, 4.6, next() > 0.5 ? '#f59a00' : '#ffc21f') + disc(x, y, 2.3, '#ffdc5e') + disc(x, y, 1, '#e8590c');
  }
  let grass = '';
  for (let i = 0; i < 22; i++) {
    const x = next() * 360;
    const tall = 7 + next() * 8;
    grass += line(`M${n(x)} 200 q${n(next() * 4 - 2)} ${n(-tall * 0.6)} ${n(next() * 6 - 3)} ${n(-tall)}`, '#3c6630', 1.3);
  }
  return (
    sky('s-sky', [[0, '#cf6257'], [0.55, '#f5a768'], [1, '#ffe6b8']]) +
    sun('s-halo', 96, 66, 58, '#fff1c0', 17, '#fff2c6') +
    cloud(210, 36, 1.3, '#fff1dc', 0.9, drift(16, 27)) +
    cloud(40, 58, 0.9, '#ffe9d2', 0.85, drift(-12, 33)) +
    // Small birds streaming home over the blossom.
    birds(168, 30, 5, '#7c4a34', 613, 1, 0.8, 'stream') +
    hills(102, 15, '#c9dd9f', 37) +
    farFlowers +
    shape('M0 132 C60 108 122 112 184 128 S300 108 360 122 V200 H0 Z', '#adc474') +
    glow('s-mist', 150, 142, 200, 10, '#fff3d0', 0.4, drift(20, 25)) +
    shape('M0 152 C80 132 160 142 222 150 S322 136 360 142 V200 H0 Z', '#78a655') +
    shape('M0 172 Q180 156 360 170 V200 H0 Z', '#4d7e3b') +
    `<g>${line('M298 202 C295 162 288 130 290 92', '#4a2e23', 10) +
    line('M290 134 C270 118 254 114 236 108 M290 114 C302 98 314 90 330 84 M290 96 C280 80 270 70 258 66 M292 152 C312 138 330 134 346 136 M290 92 l10 -34', '#4a2e23', 4) +
    flowers +
    shape('M262 104 c6 -7 16 -5 17 1 l9 2 l-10 3 c-5 4 -13 3 -16 -1 l-9 4 Z', '#1f1712')}${sway(0.7, 294, 200, 7)}</g>` +
    marigolds +
    grass +
    `<g>${butterfly(150, 104, 0.8, '#ffd23f')}${drift(14, 7)}</g>` +
    `<g>${butterfly(196, 70, 0.6, '#fff1d6')}${drift(-18, 9)}</g>`
  );
}

function summer(): string {
  return (
    sky('g-sky', [[0, '#c4461f'], [0.5, '#f18a38'], [1, '#ffd889']]) +
    sun('g-halo', 250, 66, 100, '#fff2b4', 27, '#fff2c0') +
    cloud(52, 30, 1.2, '#fff4e0', 0.9, drift(15, 29)) +
    cloud(300, 18, 0.8, '#ffeeda', 0.85, drift(-10, 35)) +
    // A far-off flock turning high over the heat, barely there.
    birds(155, 25, 7, '#8a4520', 719, 1, 0.55, 'arc') +
    hills(108, 18, '#cf8652', 43, 'opacity="0.8"') +
    treeline(128, '#a94f28', 21, 'opacity="0.85"') +
    glow('g-heat', 180, 142, 210, 12, '#ffd9a0', 0.32, drift(18, 29)) +
    band('g-land', 144, 56, [[0, '#c9803e'], [1, '#86491f']]) +
    line('M140 160 l14 6 l6 10 l16 4 M154 166 l12 -5 M196 188 l18 -6 l10 8 M236 168 l-12 8 l2 10 M110 190 l16 -4 l12 8', '#6e3814', 1.2) +
    line('M118 136 q14 -5 28 0 t28 0 M190 132 q14 -5 28 0 t28 0 M170 148 q14 -5 28 0 t28 0', '#fff0c4', 1.6, 'opacity="0.45"') +
    line('M66 182 C62 156 70 138 60 116 M63 146 C50 130 40 124 28 122 M66 138 C78 122 90 118 104 114', '#4a2717', 7) +
    `<g>${canopy(66, 100, 62, 32, ['#c92a14', '#e8441c', '#ff6a26', '#ff8a2e'], 110, 5.4, 7) +
    canopy(62, 104, 56, 26, ['#5f7c2c', '#6f8f34'], 14, 3, 9)}${sway(0.8, 64, 160, 6.5)}</g>` +
    line('M310 184 C308 160 314 142 306 122 M309 150 C320 138 328 136 338 134', '#4a2c14', 7) +
    `<g>${canopy(308, 112, 40, 28, ['#3d5c22', '#4f7529', '#5f8a30'], 70, 7, 13) +
    line('M290 128 v10 M304 134 v12 M324 126 v11 M314 120 v12', '#54741f', 1) +
    [[290, 142], [304, 150], [324, 141], [314, 136]]
      .map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="4" ry="5.6" fill="#ffc230" transform="rotate(22 ${x} ${y})"/>`)
      .join('')}${sway(0.9, 308, 150, 7.5)}</g>` +
    shape('M0 188 Q90 180 180 190 T360 184 V200 H0 Z', '#6b3716') +
    line('M16 200 q3 -13 7 -19 M26 200 q-2 -11 2 -17 M340 200 q-3 -13 -7 -19 M331 200 q2 -11 -2 -17 M52 200 q2 -9 5 -13 M312 200 q-2 -9 -5 -13', '#572c11', 1.4)
  );
}

function monsoon(): string {
  const next = seeded(41);
  // Rain in four identical bands, so the fall loops without a visible jump.
  let rain = '';
  const streaks: Array<[number, number]> = [];
  for (let i = 0; i < 26; i++) streaks.push([next() * 430 - 40, next() * 120]);
  [-120, 0, 120, 240].forEach((off) => {
    streaks.forEach(([x, y]) => {
      rain += `M${n(x)} ${n(y + off)} l-3 12 `;
    });
  });
  const leaves = [[344, 26, 28], [318, 34, -34], [300, 58, 24], [352, 50, 66]]
    .map(([x, y, turn]) => `<ellipse cx="${x}" cy="${y}" rx="19" ry="9" fill="#2f6d46" transform="rotate(${turn} ${x} ${y})"/>`)
    .join('');
  let reeds = '';
  [[18, 26], [30, 20], [44, 24], [322, 24], [336, 28], [350, 20]].forEach(([x, tall]) => {
    reeds +=
      line(`M${x} 200 q2 ${-tall - 8} ${n(next() * 6 - 3)} ${-tall}`, '#0f2c20', 1.6) +
      `<ellipse cx="${n(x + next() * 4 - 2)}" cy="${n(200 - tall)}" rx="2" ry="5" fill="#1d4630" transform="rotate(${n(next() * 30 - 15)} ${x} ${200 - tall})"/>`;
  });
  return (
    sky('m-sky', [[0, '#1e2c40'], [0.6, '#48657e'], [1, '#84a0ab']]) +
    cloud(16, 30, 2.1, '#2d4156', 1, drift(16, 19)) +
    cloud(142, 20, 2.5, '#394f68', 1, drift(-14, 23)) +
    cloud(268, 46, 1.7, '#2a3c51', 1, drift(12, 17)) +
    // Three birds beating low home through the rain.
    birds(74, 70, 3, '#101c26', 823, 1, 0.85, 'echelon') +
    hills(106, 16, '#33524a', 47, 'opacity="0.8"') +
    glow('m-mist1', 160, 124, 210, 11, '#cfe0e2', 0.5, drift(-22, 27)) +
    treeline(122, '#24463e', 5) +
    treeline(131, '#18342e', 17) +
    band('m-river', 132, 68, [[0, '#4a7282'], [1, '#1b3440']]) +
    `<g>${line('M20 148 h30 M90 142 h18 M238 150 h36 M300 164 h26 M44 176 h40 M262 184 h30 M120 190 h22 M330 142 h16', '#cfe8ee', 1.4, 'opacity="0.4"')}<animate attributeName="opacity" values="0.3;0.6;0.3" dur="4.5s" repeatCount="indefinite"/></g>` +
    glow('m-mist2', 220, 140, 200, 9, '#d8ecf4', 0.3, drift(18, 31)) +
    `<g><animateTransform attributeName="transform" type="translate" values="-96 0;96 0;96 0;-96 0" keyTimes="0;0.45;0.55;1" calcMode="spline" keySplines="0.42 0 0.58 1;0 0 1 1;0.42 0 0.58 1" dur="38s" repeatCount="indefinite"/>` +
    `<ellipse cx="160" cy="172" rx="10" ry="3" fill="none" stroke="#cfe8ee" stroke-width="1.3" opacity="0.5"><animate attributeName="rx" values="10;52" dur="2.8s" repeatCount="indefinite"/><animate attributeName="ry" values="3;14" dur="2.8s" repeatCount="indefinite"/><animate attributeName="opacity" values="0.5;0" dur="2.8s" repeatCount="indefinite"/></ellipse>` +
    `<ellipse cx="160" cy="172" rx="10" ry="3" fill="none" stroke="#cfe8ee" stroke-width="1.3" opacity="0.5"><animate attributeName="rx" values="10;52" dur="2.8s" begin="-1.4s" repeatCount="indefinite"/><animate attributeName="ry" values="3;14" dur="2.8s" begin="-1.4s" repeatCount="indefinite"/><animate attributeName="opacity" values="0.5;0" dur="2.8s" begin="-1.4s" repeatCount="indefinite"/></ellipse>` +
    `<g transform="translate(160 163)"><g><animateTransform attributeName="transform" type="scale" values="1 1;-1 1;-1 1;1 1" keyTimes="0;0.45;0.55;1" calcMode="discrete" dur="38s" repeatCount="indefinite"/><g transform="translate(-160 -163)"><g><animateTransform attributeName="transform" type="translate" values="0 0;3 2;0 0" dur="5s" repeatCount="indefinite"/>${nouka(160, 163)}</g></g></g></g>` +
    `</g>` +
    `<g>${line(rain, '#d8ecf4', 0.9, 'opacity="0.35"')}<animateTransform attributeName="transform" type="translate" values="30 -120;0 0" dur="0.55s" repeatCount="indefinite"/></g>` +
    shape('M0 188 Q110 178 220 188 T360 184 V200 H0 Z', '#12261f') +
    reeds +
    line('M366 6 C340 22 320 30 294 54 M330 30 C326 40 328 46 330 50 M312 40 C306 34 298 34 290 36', '#3c2a1a', 3) +
    `<g>${leaves}${sway(1.1, 332, 26, 6)}</g>` +
    kadam(300, 66, 11) +
    kadam(332, 48, 9) +
    kadam(282, 40, 7.5)
  );
}

function autumn(): string {
  const next = seeded(53);
  const field = (from: number, to: number, count: number) => {
    let out = '';
    for (let i = 0; i < count; i++) {
      out += kash(n(from + next() * (to - from)), n(188 + next() * 14), n(26 + next() * 36), n(5 + next() * 9));
    }
    return out;
  };
  const foreKash = (from: number, to: number, count: number) => {
    let out = '';
    for (let i = 0; i < count; i++) {
      out += kash(n(from + next() * (to - from)), 202, n(40 + next() * 22), n(6 + next() * 10));
    }
    return out;
  };
  return (
    sky('a-sky', [[0, '#2767ae'], [0.6, '#6db0e3'], [1, '#d6eef9']]) +
    (time === 'night' ? moon(300, 36, 15) : sun('a-halo', 292, 54, 52, '#fff3c0', 16, '#fff6d8')) +
    cloud(36, 54, 1.6, '#ffffff', 0.96, drift(22, 29)) +
    cloud(190, 34, 1.2, '#ffffff', 0.92, drift(-18, 33)) +
    cloud(286, 78, 0.9, '#ffffff', 0.88, drift(12, 23)) +
    // Cranes migrating in a broad skein, and a second far flock beyond.
    birds(92, 40, 6, '#2f4356', 929, 1, 0.9) +
    birds(288, 32, 6, '#547086', 1031, -1, 0.5, 'arc') +
    hills(110, 17, '#9dc49c', 59, 'opacity="0.85"') +
    treeline(128, '#5a8d69', 9) +
    glow('a-mist', 170, 134, 205, 10, '#eaf6ff', 0.45, drift(24, 33)) +
    band('a-river', 136, 22, [[0, '#a5d5f2'], [1, '#6fa9d6']]) +
    `<g>${line('M40 142 h26 M120 147 h40 M230 141 h22 M290 149 h34', '#ffffff', 1.2, 'opacity="0.7"')}<animate attributeName="opacity" values="0.45;0.85;0.45" dur="3.8s" repeatCount="indefinite"/></g>` +
    shape('M0 156 Q90 148 180 158 T360 152 V200 H0 Z', '#5d8f4d') +
    `<g>${field(0, 116, 17)}${sway(2.2, 60, 200, 5)}</g>` +
    `<g>${field(122, 236, 10)}${sway(2.8, 180, 200, 6)}</g>` +
    `<g>${field(238, 346, 17)}${sway(2.4, 300, 200, 5.4)}</g>` +
    shape('M0 190 Q90 182 180 192 T360 186 V200 H0 Z', '#3f6b39') +
    `<g>${foreKash(2, 78, 7)}${sway(1.8, 40, 200, 4.8)}</g>` +
    `<g>${foreKash(284, 358, 7)}${sway(2.1, 320, 200, 5.2)}</g>`
  );
}

function lateAutumn(): string {
  const next = seeded(67);
  const rows = (y: number, count: number) => {
    let out = '';
    for (let i = 0; i < count; i++) {
      out += paddy(n((i * 368) / count + next() * 6 - 6), n(y + next() * 6), n(14 + next() * 9), n(next() * 5));
    }
    return out;
  };
  let near = '';
  for (let i = 0; i < 26; i++) {
    near += paddy(n((i * 368) / 26 + next() * 8 - 4), 202, n(24 + next() * 12), n(next() * 10 - 5));
  }
  return (
    sky('h-sky', [[0, '#a4502a'], [0.55, '#e39a4b'], [1, '#f9de9b']]) +
    sun('h-halo', 80, 100, 66, '#fff0b8', 21, '#ffe9ae') +
    cloud(250, 34, 1.2, '#ffe9c4', 0.9, drift(13, 31)) +
    cloud(60, 52, 0.8, '#ffdcb0', 0.85, drift(-10, 37)) +
    hills(106, 17, '#bd9059', 71, 'opacity="0.85"') +
    // Homeward birds in echelon, silhouetted against the low golden sky.
    birds(232, 50, 6, '#472613', 113, -1, 0.9, 'echelon') +
    treeline(124, '#8c5c2b', 13) +
    glow('h-mist1', 170, 140, 205, 11, '#ffedca', 0.45, drift(-20, 29)) +
    hut(262, 146, 30, '#7a4c22', '#5d3717') +
    hut(300, 149, 22, '#7a4c22', '#5d3717') +
    band('h-field', 146, 54, [[0, '#dcab3f'], [1, '#94671b']]) +
    `<g>${shape('M204 158 C204 142 213 122 224 116 C235 122 244 142 244 158 Z', '#c48f2b') +
    line('M224 116 v-9 M214 134 l-4 14 M224 128 v24 M234 136 l4 14', '#805716', 1.4)}${sway(0.7, 224, 158, 7)}</g>` +
    `<g>${rows(170, 40)}${sway(0.6, 180, 200, 6)}</g>` +
    `<g>${rows(186, 38)}${sway(0.9, 180, 200, 5)}</g>` +
    `<g>${rows(204, 34)}${sway(1.1, 180, 210, 5.6)}</g>` +
    `<g>${near}${sway(1.3, 180, 210, 5.1)}</g>` +
    glow('h-mist', 180, 152, 220, 9, '#fff3d6', 0.45, drift(24, 21))
  );
}
const SCENES: { [id in SeasonId]: () => string } = {
  summer,
  monsoon,
  autumn,
  'late-autumn': lateAutumn,
  winter,
  spring,
};

export function sceneSvg(id: SeasonId, animate: boolean, when: SkyTime = 'day', extra = ''): string {
  time = when;
  lights = '';
  let art = SCENES[id]();
  if (when === 'night') art += shade('#040a1e', 0.55);
  else if (when === 'dusk') art += shade('#3c1236', 0.22);
  else if (when === 'dawn') art += shade('#3a2446', 0.16);
  const svg = '<svg viewBox="0 0 360 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' + art + extra + lights + '</svg>';
  time = 'day';
  return animate ? svg : svg.replace(/<animate[^>]*\/>/g, '');
}

/** A quiet outline of the season along the bottom of the other screens. */
export function horizonSvg(id: SeasonId, color: string): string {
  const next = seeded(83);
  let art = '';
  if (id === 'winter') art = treeline(68, color, 4) + datePalm(36, 86, 56, color) + datePalm(322, 88, 62, color);
  else if (id === 'spring') {
    art = shape('M0 62 C70 40 150 58 210 68 S310 50 360 56 V90 H0 Z', color);
    for (let i = 0; i < 12; i++) art += blossom(n(250 + next() * 100), n(28 + next() * 26), 1, color);
  } else if (id === 'summer') art = treeline(74, color, 6) + canopy(58, 52, 40, 22, [color], 60, 5, 7) + line('M58 62 v26', color, 6);
  else if (id === 'monsoon') art = shape('M0 66 q30 -10 60 0 t60 0 t60 0 t60 0 t60 0 t60 0 V90 H0 Z', color) + nouka(268, 62);
  else if (id === 'autumn') {
    for (let i = 0; i < 34; i++) art += kash(n(next() * 350), 92, n(20 + next() * 40), n(5 + next() * 9));
  } else for (let i = 0; i < 80; i++) art += paddy(n(i * 4.6), 92, n(14 + next() * 24), n(next() * 5));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 90"><g opacity="0.13">${art.replace(/#\w{6}/g, color)}</g></svg>`;
}
