// The season's weather, drawn on one canvas behind the whole app: fog and dew in
// winter, rain in the monsoon, falling flowers in summer and spring.
import type { SeasonId } from '../app/season.ts';

export type Kind =
  | 'fog' | 'dew' | 'palash' | 'marigold' | 'butterfly' | 'krishnachura' | 'dust'
  | 'rain' | 'ripple' | 'fluff' | 'shiuli' | 'chaff' | 'leaf' | 'star' | 'snow';

const RECIPES: { [id in SeasonId]: Array<[number, Kind]> } = {
  summer: [[14, 'krishnachura'], [26, 'dust']],
  monsoon: [[80, 'rain'], [9, 'ripple']],
  autumn: [[16, 'fluff'], [7, 'shiuli']],
  'late-autumn': [[3, 'fog'], [28, 'chaff'], [7, 'leaf']],
  winter: [[6, 'fog'], [64, 'dew']],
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
    const g = c.createRadialGradient(0, 0, 1, 0, 0, 17);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.7, 'rgba(248,252,255,0.55)');
    g.addColorStop(1, 'rgba(248,252,255,0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, 17, 0, Math.PI * 2);
    c.fill();
  } else if (kind === 'dew') {
    // One bead of water on glass: bright core, a defined rim, a pin of light.
    const g = c.createRadialGradient(-3, -4, 1, 0, 0, 15);
    g.addColorStop(0, 'rgba(255,255,255,0.8)');
    g.addColorStop(0.35, 'rgba(205,232,250,0.22)');
    g.addColorStop(0.8, 'rgba(190,225,248,0.3)');
    g.addColorStop(1, 'rgba(190,225,248,0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, 15, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = 'rgba(175,218,246,0.45)';
    c.lineWidth = 1.6;
    c.beginPath();
    c.arc(0, 0, 12.5, Math.PI * 0.15, Math.PI * 0.85);
    c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.95)';
    c.beginPath();
    c.arc(-4, -5, 2.4, 0, Math.PI * 2);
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
      p.angle = p.size * random(2, 3) * p.z; // its pinning limit: heavier than this, it slips
      p.path = [];
      break;
    case 'snow':
      p.size = random(2.5, 5);
      p.vy = random(16, 34);
      p.vx = random(-6, 6);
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
      if (p.x - p.size / 2 > width) p.x -= width + p.size;
      else if (p.x + p.size / 2 < 0) p.x += width + p.size;
      return;
    case 'dew':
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
      c.drawImage(sprite('dew'), p.x - p.size, p.y - p.size * 0.85, p.size * 2, p.size * 1.7);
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
    case 'snow':
      c.drawImage(sprite('snow'), p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
      return;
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
export function showWeather(next: SeasonId | null, night = false): void {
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
      add(count, kind, 1);
      if (kind === 'fog' || kind === 'ripple' || kind === 'butterfly') return;
      add(Math.ceil(count * 0.45), kind, 0.55);
      add(Math.min(4, Math.ceil(count / 6)), kind, 2.1);
    });
  }
  run();
}

/** A tap pushes the weather near it away; the things pushed drift back into the wind. */
export function gust(x: number, y: number, power = 1): void {
  // One fixed wipe size, the same up, down and sideways. Every change below is
  // SET to a target, never compounded, so a slow stroke and a fast flick wipe
  // exactly the same lane: no thin start, no beaded patches further along.
  const reach = 128;
  particles.forEach((p) => {
    if (p.kind === 'star') return;
    const dx = p.x - x;
    const dy = p.y - y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d > reach) return;
    const falloff = 1 - d / reach;
    if (p.kind === 'dew') {
      if (d < 96) {
        // Inside the wipe: smeared to one fixed smallness, then it regrows.
        p.size = Math.min(p.size, Math.max(0.5, p.angle * 0.18));
      } else {
        // Just ahead of the finger, water beads up to one fixed plumpness.
        p.size = Math.min(p.angle * 1.15, Math.max(p.size, p.angle * 0.9));
      }
      return;
    }
    if (p.kind === 'fog') {
      // A lane wiped through mist stays clear a while, then re-forms slowly.
      p.angle = Math.min(p.angle, 0.14 + 0.5 * (d / reach));
      p.gx = Math.max(-120, Math.min(120, p.gx + (dx / (d || 1)) * 60 * power));
      return;
    }
    // Light things and near things move further, equally in every direction.
    // The push is approached, not added to, so fast and slow strokes match.
    const force = (300 * power * falloff * falloff) / Math.max(0.6, p.z);
    const pushX = Math.max(-260, Math.min(260, (dx / (d || 1)) * force));
    const pushY = Math.max(-260, Math.min(260, (dy / (d || 1)) * force));
    p.gx += (pushX - p.gx) * 0.65;
    p.gy += (pushY - p.gy) * 0.65;
  });
}

/** Fewer and fainter while a game is on. */
export function calmWeather(value: boolean): void {
  calm = value;
}
