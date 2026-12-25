// The season's weather, drawn on one canvas behind the whole app: fog and dew in
// winter, rain in the monsoon, falling flowers in summer and spring.
import type { SeasonId } from '../app/season.ts';
import { settings } from '../app/store.ts';
import type { SkyTime } from './scene.ts';

export type Kind =
  | 'fog' | 'dew' | 'palash' | 'marigold' | 'butterfly' | 'krishnachura' | 'dust'
  | 'rain' | 'ripple' | 'fluff' | 'shiuli' | 'chaff' | 'leaf' | 'star' | 'snow';

const RECIPES: { [id in SeasonId]: Array<[number, Kind]> } = {
  summer: [[14, 'krishnachura'], [26, 'dust']],
  monsoon: [[80, 'rain'], [9, 'ripple']],
  autumn: [[16, 'fluff'], [7, 'shiuli']],
  'late-autumn': [[3, 'fog'], [28, 'chaff'], [7, 'leaf']],
  winter: [[6, 'fog'], [26, 'snow']],
  spring: [[10, 'palash'], [8, 'marigold'], [2, 'butterfly']],
};

interface Particle {
  kind: Kind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  angle: number;
  spin: number;
  phase: number;
  z: number; // depth: below 1 is far away, above 1 close to the glass
  gx: number; // a push from a tap, which fades back into the wind
  gy: number;
  path: Array<[number, number]>; // where a sliding droplet has been, for its trail
}

let canvas: HTMLCanvasElement | null = null;
let context: CanvasRenderingContext2D | null = null;
let particles: Particle[] = [];
/** Where rain has hit the bottom of the screen, fading as it spreads. */
const splashes: Array<{ x: number; y: number; age: number }> = [];
const WIPE_REACH = 128;
const WIPE_LIFE = 1400; // ms a wiped lane stays freshly clear before mist re-forms
const wipeTrail: Array<{ x: number; y: number; t: number }> = [];
let wipeSegs: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
let season: SeasonId | null = null;
let calm = false;
let frame = 0;
let last = 0;
let wind = 0; // sideways air this frame, shared by all the weather

let width = 0;
let height = 0;
const sprites: { [key: string]: HTMLCanvasElement } = {};

/** How strong the season's air is. The monsoon blows hard, the winter air hardly moves. */
const BREEZE: { [id in SeasonId]: number } = {
  summer: 0.8,
  monsoon: 1.7,
  autumn: 1.2,
  'late-autumn': 0.7,
  winter: 0.45,
  spring: 1,
};

/** The share of the wind each kind of thing takes: rain only leans, dust and chaff are blown along. */
const SHARE: { [key: string]: number } = {
  rain: 0.5,
  dust: 0.7,
  chaff: 0.9,
  fluff: 1.1,
  fog: 0.55,
  dew: 0.12,
  butterfly: 0.4,
  palash: 0.4,
  marigold: 0.4,
  krishnachura: 0.45,
  shiuli: 0.45,
  leaf: 0.5,
  snow: 0.5,
};

const random = (min: number, max: number) => min + Math.random() * (max - min);
const limit = (value: number) => Math.max(-1, Math.min(1, value));

/** Which way the phone leans (on a computer, where the mouse is), from -1 to 1. */
const tilt = { x: 0, y: 0 };
const aim = { x: 0, y: 0 };
const leaners: Array<(x: number, y: number) => void> = [];

/** Hears about the lean on every frame of weather. */
export function onTilt(listener: (x: number, y: number) => void): () => void {
  leaners.push(listener);
  return () => {
    const at = leaners.indexOf(listener);
    if (at >= 0) leaners.splice(at, 1);
  };
}

function watchLean(): void {
  window.addEventListener('deviceorientation', (event: DeviceOrientationEvent) => {
    if (event.gamma === null || event.beta === null) return;
    aim.x = limit(event.gamma / 28);
    aim.y = limit((event.beta - 45) / 28);
  });
  document.addEventListener('mousemove', (event) => {
    aim.x = limit((event.clientX / window.innerWidth) * 2 - 1);
    aim.y = limit((event.clientY / window.innerHeight) * 2 - 1);
  });
}

const blurs: { [key: string]: HTMLCanvasElement } = {};

/** The same shape out of focus, for things passing close by. */
function blurred(kind: Kind): HTMLCanvasElement {
  if (blurs[kind]) return blurs[kind];
  const el = document.createElement('canvas');
  el.width = el.height = 13;
  (el.getContext('2d') as CanvasRenderingContext2D).drawImage(sprite(kind), 0, 0, 13, 13);
  blurs[kind] = el;
  return el;
}

export function motionAllowed(): boolean {
  if (settings.performance) return false;
  return !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

/** Flower, leaf and fog shapes are painted once and stamped many times. */
export function sprite(kind: Kind): HTMLCanvasElement {
  if (sprites[kind]) return sprites[kind];
  const el = document.createElement('canvas');
  const size = kind === 'fog' ? 128 : 40;
  el.width = el.height = size;
  const c = el.getContext('2d') as CanvasRenderingContext2D;
  c.translate(size / 2, size / 2);
  if (kind === 'fog') {
    // A bank of mist is uneven: soft puffs overlapping, densest in the middle.
    const puffs: Array<[number, number, number, number]> = [
      [-26, 4, 44, 0.1], [20, -6, 52, 0.13], [4, 8, 58, 0.16], [-8, -14, 36, 0.09], [30, 12, 30, 0.08],
    ];
    puffs.forEach(([x, y, r, a]) => {
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(226,236,244,' + a + ')');
      g.addColorStop(1, 'rgba(226,236,244,0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    });
  } else if (kind === 'shiuli') {
    c.fillStyle = 'rgba(255,255,255,0.92)';
    for (let i = 0; i < 6; i++) {
      c.rotate(Math.PI / 3);
      c.beginPath();
      c.moveTo(0, 0);
      c.quadraticCurveTo(7, -9, 0, -18);
      c.quadraticCurveTo(-7, -9, 0, 0);
      c.fill();
    }
    c.fillStyle = '#ff7a1a';
    c.beginPath();
    c.arc(0, 0, 4.5, 0, Math.PI * 2);
    c.fill();
  } else if (kind === 'marigold') {
    ['#f08c00', '#ffb000', '#ffd43b'].forEach((color, ring) => {
      c.fillStyle = color;
      const r = 14 - ring * 4;
      for (let i = 0; i < 10; i++) {
        c.beginPath();
        c.arc(Math.cos(i * 0.63) * r * 0.7, Math.sin(i * 0.63) * r * 0.7, r * 0.42, 0, Math.PI * 2);
        c.fill();
      }
    });
  } else if (kind === 'fluff') {
    c.strokeStyle = 'rgba(255,255,255,0.75)';
    c.lineWidth = 1;
    for (let i = 0; i < 11; i++) {
      c.rotate((Math.PI * 2) / 11);
      c.beginPath();
      c.moveTo(0, 0);
      c.quadraticCurveTo(5, -8, 2, -17);
      c.stroke();
    }
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(0, 0, 3, 0, Math.PI * 2);
    c.fill();
  } else if (kind === 'butterfly') {
    c.fillStyle = '#ffcf3a';
    [-1, 1].forEach((side) => {
      c.beginPath();
      c.moveTo(0, 0);
      c.bezierCurveTo(side * 9, -18, side * 22, -10, side * 12, 0);
      c.bezierCurveTo(side * 20, 6, side * 10, 16, 0, 3);
      c.fill();
    });
    c.fillStyle = '#3b2618';
    c.fillRect(-1, -8, 2, 17);
  } else if (kind === 'snow') {
    // A flake: six arms, each with a pair of barbs, over the faintest halo.
    // At the size a flake falls at, the halo alone reads as a dot of rain.
    const g = c.createRadialGradient(0, 0, 1, 0, 0, 17);
    g.addColorStop(0, 'rgba(255,255,255,0.34)');
    g.addColorStop(0.62, 'rgba(248,252,255,0.12)');
    g.addColorStop(1, 'rgba(248,252,255,0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, 17, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.92)';
    c.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      c.save();
      c.rotate((i * Math.PI) / 3);
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(0, -16);
      c.stroke();
      c.lineWidth = 1;
      [-9.5, -13].forEach((at) => {
        c.beginPath();
        c.moveTo(0, at);
        c.lineTo(3.4, at - 3.4);
        c.moveTo(0, at);
        c.lineTo(-3.4, at - 3.4);
        c.stroke();
      });
      c.restore();
    }
    c.fillStyle = 'rgba(255,255,255,0.95)';
    c.beginPath();
    c.arc(0, 0, 1.8, 0, Math.PI * 2);
    c.fill();
  } else if (kind === 'dew') {
    // One drop of water, as a falling drop looks: a point at the top, a
    // round belly at the bottom, light bending round the lower rim, a dark
    // band just inside it, and one crescent of light on its shoulder.
    const drop = new Path2D();
    drop.moveTo(0, -16);
    drop.bezierCurveTo(4.5, -8, 12, -2, 12, 4);
    drop.bezierCurveTo(12, 11.5, 6.5, 16, 0, 16);
    drop.bezierCurveTo(-6.5, 16, -12, 11.5, -12, 4);
    drop.bezierCurveTo(-12, -2, -4.5, -8, 0, -16);
    drop.closePath();
    const g = c.createLinearGradient(0, -16, 0, 16);
    g.addColorStop(0, 'rgba(255,255,255,0.32)');
    g.addColorStop(0.5, 'rgba(205,232,250,0.12)');
    g.addColorStop(0.85, 'rgba(150,200,235,0.26)');
    g.addColorStop(1, 'rgba(115,175,222,0.50)');
    c.fillStyle = g;
    c.fill(drop);
    c.save();
    c.clip(drop);
    c.strokeStyle = 'rgba(85,135,170,0.40)';
    c.lineWidth = 2.4;
    c.beginPath();
    c.arc(0, 4, 10.2, Math.PI * 0.16, Math.PI * 0.84);
    c.stroke();
    c.strokeStyle = 'rgba(225,248,255,0.85)';
    c.lineWidth = 1.4;
    c.beginPath();
    c.arc(0, 4, 11.3, Math.PI * 0.08, Math.PI * 0.92);
    c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.50)';
    c.beginPath();
    c.arc(0, 4, 11.3, Math.PI * 1.08, Math.PI * 1.52);
    c.stroke();
    c.restore();
    c.strokeStyle = 'rgba(255,255,255,0.95)';
    c.lineWidth = 2;
    c.lineCap = 'round';
    c.beginPath();
    c.arc(-3.6, -1.6, 4.8, Math.PI * 1.08, Math.PI * 1.62);
    c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.95)';
    c.beginPath();
    c.arc(-5.2, -4.6, 1.4, 0, Math.PI * 2);
    c.fill();
  } else {
    // A petal, or a dry leaf with its rib.
    const colors = kind === 'leaf' ? ['#8c5a1e', '#d0962f'] : kind === 'palash' ? ['#c92116', '#ff6a2c'] : ['#e0300f', '#ff8a2a'];
    const g = c.createLinearGradient(0, -18, 0, 18);
    g.addColorStop(0, colors[1]);
    g.addColorStop(1, colors[0]);
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(0, -18);
    c.bezierCurveTo(14, -12, 12, 10, 0, 18);
    c.bezierCurveTo(-12, 10, -14, -12, 0, -18);
    c.fill();
    c.strokeStyle = kind === 'leaf' ? '#6b4215' : 'rgba(120,20,8,0.35)';
    c.lineWidth = kind === 'leaf' ? 1.5 : 1.1;
    c.beginPath();
    c.moveTo(0, -16);
    c.lineTo(0, 19);
    c.stroke();
  }
  sprites[kind] = el;
  return el;
}

/** Gives a particle a fresh start: anywhere on screen, or just outside it. */
function spawn(p: Particle, anywhere: boolean): Particle {
  p.x = random(0, width);
  p.y = anywhere ? random(0, height) : -30;
  p.angle = random(0, Math.PI * 2);
  p.phase = random(0, Math.PI * 2);
  p.spin = random(-1.4, 1.4);
  p.vx = random(-8, 12);
  p.vy = random(18, 38);
  p.size = random(9, 15);
  switch (p.kind) {
    case 'rain':
      p.x = random(0, width * 1.2);
      p.vy = random(520, 760);
      p.vx = -p.vy * 0.2;
      p.size = random(10, 18);
      break;
    case 'ripple':
      p.y = random(height * 0.7, height);
      p.phase = anywhere ? Math.random() : 0;
      break;
    case 'fog':
      p.angle = 1; // how much of the bank is there; wiping thins it, slowly it re-forms
      p.size = random(280, 460);
      p.vx = (Math.random() < 0.5 ? -1 : 1) * random(4, 11);
      p.x = anywhere ? random(0, width) : p.vx > 0 ? -p.size / 2 : width + p.size / 2;
      p.y = random(height * 0.3, height);
      break;
    case 'dew':
      p.vy = 0;
      p.vx = 0;
      p.size = random(1.4, 3);
      p.spin = random(0.12, 0.34); // how fast it grows on the glass
      p.angle = Math.min(5.5, p.size * p.z * random(2, 2.8)); // its pinning limit: heavier than this, it slips
      p.path = [];
      break;
    case 'snow':
      p.size = random(2.6, 5.4);
      p.vy = random(14, 30);
      p.vx = random(-6, 6);
      p.angle = random(0, Math.PI * 2);
      p.spin = random(-1.4, 1.4);
      break;
    case 'dust':
    case 'chaff':
      p.y = anywhere ? p.y : height + 8;
      p.vy = -random(7, 18);
      p.size = random(1, 2.4);
      break;
    case 'fluff':
      p.vx = (Math.random() < 0.3 ? -1 : 1) * random(10, 24);
      p.x = anywhere ? p.x : p.vx > 0 ? -20 : width + 20;
      p.y = random(0, height);
      p.vy = random(-3, 6);
      break;
    case 'butterfly':
      p.x = random(width * 0.1, width * 0.9);
      p.y = random(height * 0.2, height * 0.7);
      p.vx = random(18, 28);
      p.size = random(16, 20);
      break;
    case 'star':
      p.y = random(0, height * 0.55);
      p.size = random(0.5, 1.5);
      break;
  }
  p.size *= p.z;
  p.vx *= p.z;
  p.vy *= p.z;
  return p;
}

/** Several slow swells and a few quick puffs, so the air never looks mechanical. */
function breeze(t: number): number {
  const base = season ? BREEZE[season] : 1;
  return base * (10 * Math.sin(t * 0.45) + 5.5 * Math.sin(t * 0.9 + 1.7) + 2.5 * Math.sin(t * 2.1 + 0.4));
}

function step(p: Particle, dt: number, t: number): void {
  const w = p.kind === 'star' || p.kind === 'ripple' || !wipeSegs.length ? null : wipeNear(p.x, p.y);
  if (w && w.d <= WIPE_REACH) {
    // The wiped lane is read off the shape of the stroke itself, so it is the
    // same however fast the finger moved: these are set, never added to.
    const fall = 1 - w.d / WIPE_REACH;
    const ux = (p.x - w.nx) / (w.d || 1);
    const uy = (p.y - w.ny) / (w.d || 1);
    if (p.kind === 'fog') {
      p.gx = Math.max(-120, Math.min(120, ux * 90 * fall));
      p.gy = Math.max(-120, Math.min(120, uy * 90 * fall));
    } else if (p.kind !== 'dew') {
      const force = (300 * fall * fall) / Math.max(0.6, p.z);
      p.gx = Math.max(-260, Math.min(260, ux * force));
      p.gy = Math.max(-260, Math.min(260, uy * force));
    }
  }
  if (p.kind !== 'star' && p.kind !== 'ripple' && p.kind !== 'dew') {
    p.x += (p.gx + wind * (SHARE[p.kind] || 1)) * dt;
    p.y += p.gy * dt;
    const ease = Math.exp(-dt * 2.2); // a push fades in about half a second
    p.gx *= ease;
    p.gy *= ease;
  }
  switch (p.kind) {
    case 'star':
      return;
    case 'rain':
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.y > height) {
        if (splashes.length < 40) splashes.push({ x: p.x, y: height - 3, age: 0 });
        spawn(p, false);
      }
      return;
    case 'ripple':
      p.phase += dt * 0.9;
      if (p.phase > 1) spawn(p, false);
      return;
    case 'fog':
      p.x += p.vx * dt;
      p.y += Math.sin(t * 0.12 + p.phase) * 3 * dt; // banks breathe up and down, slowly
      p.angle = Math.min(1, p.angle + dt * 0.05); // wiped mist re-forms over ~20 seconds
      if (w && w.d <= WIPE_REACH) p.angle = Math.min(p.angle, 0.14 + 0.5 * (w.d / WIPE_REACH));
      if (p.x - p.size / 2 > width) p.x -= width + p.size;
      else if (p.x + p.size / 2 < 0) p.x += width + p.size;
      return;
    case 'dew':
      if (w && w.d <= WIPE_REACH) {
        if (w.d < 96) p.size = Math.min(p.size, Math.max(0.5, p.angle * 0.18));
        else p.size = Math.min(p.angle * 1.15, Math.max(p.size, p.angle * 0.9));
      }
      if (p.vy > 0) {
        // Slipping: heavier drops fall faster; it swallows the beads in its path.
        p.vy = Math.min(p.vy + 200 * dt, 50 + p.size * 16);
        p.y += p.vy * dt;
        p.x += Math.sin(p.y * 0.02 + p.phase) * 6 * dt;
        p.path.unshift([p.x, p.y]);
        if (p.path.length > 14) p.path.pop();
        for (let i = 0; i < particles.length; i++) {
          const o = particles[i];
          if (o === p || o.kind !== 'dew' || o.vy > 0) continue;
          const dx = o.x - p.x;
          const dy = o.y - p.y;
          const reach = p.size + o.size * 0.7;
          if (dx * dx + dy * dy < reach * reach) {
            p.size += o.size * 0.22;
            o.size = 0.5; // swallowed; a new bead starts growing there
          }
        }
        if (p.y > height + 6) spawn(p, true);
      } else {
        p.size += p.spin * dt;
        if (p.size >= p.angle && Math.random() < dt * 0.35) p.vy = 10;
      }
      return;
    case 'dust':
    case 'chaff':
      p.x += (p.vx + Math.sin(t + p.phase) * 8) * dt;
      p.y += p.vy * dt;
      if (p.x < -8) p.x += width + 16;
      else if (p.x > width + 8) p.x -= width + 16;
      if (p.y < -6) spawn(p, false);
      return;
    case 'fluff':
      p.x += p.vx * dt;
      p.y += (p.vy + Math.sin(t * 1.3 + p.phase) * 10) * dt;
      p.angle += p.spin * dt * 0.3;
      if (p.x > width + 20) p.x -= width + 40;
      else if (p.x < -20) p.x += width + 40;
      if (p.y > height + 20 || p.y < -30) spawn(p, false);
      return;
    case 'snow':
      p.x += (p.vx + Math.sin(t * 0.8 + p.phase) * 7) * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt * 0.2;
      if (p.x < -14) p.x += width + 28;
      else if (p.x > width + 14) p.x -= width + 28;
      if (p.y > height + 12) spawn(p, false);
      return;
    case 'butterfly':
      p.angle += random(-2, 2) * dt;
      p.x += Math.cos(p.angle) * p.vx * dt;
      p.y += Math.sin(p.angle) * p.vx * 0.6 * dt;
      if (p.x < 16 || p.x > width - 16) p.angle = Math.PI - p.angle;
      if (p.y < 60 || p.y > height * 0.85) p.angle = -p.angle;
      p.x = Math.max(16, Math.min(width - 16, p.x));
      p.y = Math.max(60, Math.min(height * 0.85, p.y));
      return;
    default:
      p.x += (p.vx + Math.sin(t * (1 + (p.phase % 1) * 0.7) + p.phase) * 18) * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;
      if (p.x < -30) p.x += width + 60;
      else if (p.x > width + 30) p.x -= width + 60;
      if (p.y > height + 20) spawn(p, false);
  }
}

function draw(c: CanvasRenderingContext2D, p: Particle, t: number): void {
  switch (p.kind) {
    case 'star':
      c.fillStyle = 'rgba(255,255,255,' + (0.2 + 0.7 * Math.abs(Math.sin(t * 1.3 + p.phase))) + ')';
      c.beginPath();
      c.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      c.fill();
      return;
    case 'rain':
      c.strokeStyle = 'rgba(190,222,236,0.3)';
      c.lineWidth = 1.1;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(p.x, p.y);
      c.lineTo(p.x - ((p.vx + wind * 0.5) / p.vy) * p.size, p.y - p.size);
      c.stroke();
      return;
    case 'ripple':
      c.save();
      c.translate(p.x, p.y);
      c.scale(1, 0.35);
      c.strokeStyle = 'rgba(200,232,240,' + 0.35 * (1 - p.phase) + ')';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(0, 0, 2 + p.phase * 18, 0, Math.PI * 2);
      c.stroke();
      c.restore();
      return;
    case 'fog':
      c.save();
      c.globalAlpha *= Math.max(0.08, Math.min(1, p.angle));
      c.drawImage(sprite('fog'), p.x - p.size / 2, p.y - p.size * 0.16, p.size, p.size * 0.32);
      c.restore();
      return;
    case 'dew':
      c.save();
      c.globalAlpha = 0.72 + 0.28 * Math.sin(t * 1.7 + p.phase);
      if (p.vy > 0 && p.path.length > 1) {
        c.lineCap = 'round';
        for (let i = 1; i < p.path.length; i++) {
          const a = p.path[i - 1];
          const b = p.path[i];
          c.strokeStyle = 'rgba(215,240,255,' + (0.16 * (1 - i / p.path.length)).toFixed(3) + ')';
          c.lineWidth = Math.max(1, p.size * 0.4 * (1 - i / p.path.length) + 0.4);
          c.beginPath();
          c.moveTo(a[0], a[1]);
          c.lineTo(b[0], b[1]);
          c.stroke();
        }
      }
      const stretch = p.vy > 0 ? Math.min(1.4, 1 + p.vy * 0.003) : 0.9 + 0.03 * Math.sin(t * 2.2 + p.phase);
      const shown = Math.min(p.size, 5.5);
      const dewW = (shown * 2.5) / Math.sqrt(stretch);
      const dewH = shown * 2.5 * stretch;
      c.drawImage(sprite('dew'), p.x - dewW / 2, p.y - dewH / 2, dewW, dewH);
      c.restore();
      return;
    case 'dust':
    case 'chaff': {
      const glint = Math.max(0, Math.sin(t * 2 + p.phase));
      const color = p.kind === 'dust' ? '255,212,150' : '255,208,104';
      c.fillStyle = 'rgba(' + color + ',' + (0.2 + 0.45 * glint) + ')';
      c.beginPath();
      c.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      c.fill();
      return;
    }
    case 'snow': {
      c.save();
      c.translate(p.x, p.y);
      c.rotate(p.angle);
      c.drawImage(sprite('snow'), -p.size, -p.size, p.size * 2, p.size * 2);
      c.restore();
      return;
    }
    default: {
      c.save();
      c.translate(p.x, p.y);
      if (p.kind === 'butterfly') c.scale(0.25 + 0.75 * Math.abs(Math.sin(t * 9 + p.phase)), 1);
      else {
        c.rotate(p.angle);
        c.scale(0.45 + 0.55 * Math.abs(Math.cos(t * 1.6 + p.phase)), 1); // tumbling as it falls
      }
      c.drawImage(p.z > 1.5 ? blurred(p.kind) : sprite(p.kind), -p.size / 2, -p.size / 2, p.size, p.size);
      c.restore();
    }
  }
}

/** About 30 frames a second, which is plenty for weather and kind to old phones. */
function loop(time: number): void {
  if (!season) {
    frame = 0;
    return;
  }
  frame = window.requestAnimationFrame(loop);
  if (time - last < 32) return;
  const dt = Math.min(0.1, (time - last) / 1000);
  last = time;
  const c = context as CanvasRenderingContext2D;
  c.clearRect(0, 0, width, height);
  wind = breeze(time / 1000);
  const cutoff = time - WIPE_LIFE;
  while (wipeTrail.length && wipeTrail[0].t < cutoff) wipeTrail.shift();
  wipeSegs = [];
  for (let i = 0; i < wipeTrail.length; i++) {
    const a = wipeTrail[i];
    const b = wipeTrail[i + 1];
    if (b && b.t - a.t < 350) wipeSegs.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
    else wipeSegs.push({ x1: a.x, y1: a.y, x2: a.x, y2: a.y });
  }
  tilt.x += (aim.x - tilt.x) * 0.14;
  tilt.y += (aim.y - tilt.y) * 0.14;
  const strength = calm ? 0.55 : 0.85;
  for (let i = 0; i < particles.length; i += calm ? 2 : 1) {
    const p = particles[i];
    step(p, dt, time / 1000);
    c.save();
    c.globalAlpha = strength * (p.z < 0.9 ? 0.6 : p.z > 1.5 ? 0.7 : 1);
    c.translate(-tilt.x * (p.z - 0.75) * 24, -tilt.y * (p.z - 0.75) * 16);
    draw(c, p, time / 1000);
    c.restore();
  }
  // Rain splashes at the bottom edge and fades out.
  splashes.forEach((s) => (s.age += dt * 2.4));
  for (let i = splashes.length - 1; i >= 0; i--) if (splashes[i].age >= 1) splashes.splice(i, 1);
  splashes.forEach((s) => {
    c.save();
    c.translate(s.x, s.y);
    c.scale(1, 0.35);
    c.strokeStyle = 'rgba(200,232,240,' + 0.4 * (1 - s.age) + ')';
    c.lineWidth = 1.6;
    c.beginPath();
    c.arc(0, 0, 2 + s.age * 14, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  });
  leaners.forEach((listener) => listener(tilt.x, tilt.y));
}

function run(): void {
  window.cancelAnimationFrame(frame);
  frame = 0;
  if (!context) return;
  context.clearRect(0, 0, width, height);
  if (season && !document.hidden && motionAllowed()) {
    last = 0;
    frame = window.requestAnimationFrame(loop);
  }
}

function resize(): void {
  if (!canvas || !context) return;
  const scale = Math.min(window.devicePixelRatio || 1, 1.5);
  const oldWidth = width;
  const oldHeight = height;
  width = window.innerWidth;
  height = window.innerHeight;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.style.width = width + 'px';
  canvas.style.height = height + 'px';
  context.setTransform(scale, 0, 0, scale, 0, 0);
  // Keep the weather spread over the new size, wherever it was before.
  if (oldWidth > 0 && oldHeight > 0 && (oldWidth !== width || oldHeight !== height)) {
    const sx = width / oldWidth;
    const sy = height / oldHeight;
    particles.forEach((p) => {
      p.x *= sx;
      p.y *= sy;
    });
  }
}

/** Starts the weather of a season, or stops it with `null`. */
export function showWeather(next: SeasonId | null, sky: SkyTime = 'day'): void {
  const night = sky === 'night';
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.className = 'weather';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.insertBefore(canvas, document.body.firstChild);
    context = canvas.getContext('2d');
    resize();
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', run);
    watchLean();
  }
  season = next;
  particles = [];
  splashes.length = 0;
  const add = (count: number, kind: Kind, z: number) => {
    for (let n = 0; n < count; n++) {
      particles.push(spawn({ kind, x: 0, y: 0, vx: 0, vy: 0, size: 0, angle: 0, spin: 0, phase: 0, z, gx: 0, gy: 0, path: [] }, true));
    }
  };
  if (next) {
    if (night) add(46, 'star', 1);
    RECIPES[next].forEach(([count, kind]) => {
      // Winter dew is a daytime thing: beads on sunlit glass, and fewer of them.
      if (next === 'winter' && kind === 'dew' && sky !== 'day') return;
      add(count, kind, 1);
      if (kind === 'fog' || kind === 'ripple' || kind === 'butterfly') return;
      add(Math.ceil(count * 0.45), kind, 0.55);
      add(Math.min(4, Math.ceil(count / 6)), kind, 2.1);
    });
  }
  run();
}

/** A tap pushes the weather near it away; the things pushed drift back into the wind. */
/** The nearest point of the finger's recent stroke, and how far away it is. */
function wipeNear(x: number, y: number): { d: number; nx: number; ny: number } {
  let best = Infinity;
  let bx = x;
  let by = y;
  for (let i = 0; i < wipeSegs.length; i++) {
    const s = wipeSegs[i];
    const vx = s.x2 - s.x1;
    const vy = s.y2 - s.y1;
    const len = vx * vx + vy * vy;
    let u = len ? ((x - s.x1) * vx + (y - s.y1) * vy) / len : 0;
    u = Math.max(0, Math.min(1, u));
    const px = s.x1 + vx * u;
    const py = s.y1 + vy * u;
    const dx = x - px;
    const dy = y - py;
    const d2 = dx * dx + dy * dy;
    if (d2 < best) {
      best = d2;
      bx = px;
      by = py;
    }
  }
  return { d: Math.sqrt(best), nx: bx, ny: by };
}

/** The finger has wiped here. The weather works out the lane from the shape
 *  of the whole stroke, so a slow drag and a fast one clear exactly the same. */
export function gust(x: number, y: number, _power = 1): void {
  wipeTrail.push({ x, y, t: performance.now() });
  if (wipeTrail.length > 160) wipeTrail.splice(0, wipeTrail.length - 160);
}

/** A new stroke starts clean, with no line joining it to the last one. */
export function clearWipeTrail(): void {
  wipeTrail.length = 0;
  wipeSegs = [];
}

/** Fewer and fainter while a game is on. */
export function calmWeather(value: boolean): void {
  calm = value;
}
