// Effects in front of the app: the bursts that answer a finger, and anything
// else that passes by. Nothing here takes taps, and the loop stops as soon as
// the screen is clear.
import type { SeasonId } from '../app/season.ts';
import { sprite, type Kind } from './weather.ts';
import { particleScale } from '../app/device.ts';

/** One thing on screen. `step` returns false once it is finished. */
export interface Actor {
  step(dt: number): boolean;
  draw(c: CanvasRenderingContext2D): void;
}

export interface Bit {
  look: Kind | 'grain' | 'dot' | 'spark';
  color?: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  gravity?: number;
  drag?: number;
  spin?: number;
  sway?: number;
  delay?: number;
}

export const ABIR = ['#ff4f8b', '#ffd23f', '#8d5bd6', '#4fc46a', '#ff7a1a'];

let canvas: HTMLCanvasElement | null = null;
let context: CanvasRenderingContext2D;
let actors: Actor[] = [];
let frame = 0;
let last = 0;
/** The window, known even before the first effect makes the canvas. */
export const screen = {
  get width() {
    return window.innerWidth;
  },
  get height() {
    return window.innerHeight;
  },
};

export const random = (min: number, max: number) => min + Math.random() * (max - min);
export const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)];

function resize(): void {
  const scale = Math.min(window.devicePixelRatio || 1, 1.5);
  const el = canvas as HTMLCanvasElement;
  el.width = Math.round(screen.width * scale);
  el.height = Math.round(screen.height * scale);
  el.style.width = screen.width + 'px';
  el.style.height = screen.height + 'px';
  context.setTransform(scale, 0, 0, scale, 0, 0);
}

function loop(time: number): void {
  const dt = Math.max(0, Math.min(0.05, (time - last) / 1000));
  last = time;
  context.clearRect(0, 0, screen.width, screen.height);
  const now = actors;
  actors = [];
  const kept = now.filter((actor) => {
    const alive = actor.step(dt);
    if (alive) actor.draw(context);
    return alive;
  });
  actors = kept.concat(actors); // plus any that were born just now
  frame = actors.length ? window.requestAnimationFrame(loop) : 0;
}

export function addActor(actor: Actor): void {
  if (actors.length > 700) return;
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.className = 'fx';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    context = canvas.getContext('2d') as CanvasRenderingContext2D;
    resize();
    window.addEventListener('resize', resize);
  }
  actors.push(actor);
  if (!frame) {
    last = window.performance.now();
    frame = window.requestAnimationFrame(loop);
  }
}

export function clearFx(): void {
  actors = [];
  if (frame) window.cancelAnimationFrame(frame);
  frame = 0;
  if (canvas && context) context.clearRect(0, 0, screen.width, screen.height);
}

/** Runs something after a while, unless the screen is cleared first. */
export function later(seconds: number, run: () => void): void {
  let age = 0;
  addActor({
    step(dt) {
      age += dt;
      if (age < seconds) return true;
      run();
      return false;
    },
    draw() {},
  });
}

/** A small flying thing: a petal, a grain, a drop, a spark. */
export function bit(o: Bit): void {
  let age = -(o.delay || 0);
  let x = o.x;
  let y = o.y;
  let vx = o.vx;
  let vy = o.vy;
  let angle = random(0, Math.PI * 2);
  const phase = random(0, Math.PI * 2);
  addActor({
    step(dt) {
      age += dt;
      if (age < 0) return true;
      const keep = Math.max(0, 1 - (o.drag || 0) * dt);
      vx *= keep;
      vy = vy * keep + (o.gravity || 0) * dt;
      x += (vx + Math.sin(age * 5 + phase) * (o.sway || 0)) * dt;
      y += vy * dt;
      angle += (o.spin || 0) * dt;
      return age < o.life && y < screen.height + 40;
    },
    draw(c) {
      if (age < 0) return;
      const size = o.size;
      c.save();
      c.globalAlpha = Math.max(0, Math.min(1, (o.life - age) / (o.life * 0.35)));
      c.translate(x, y);
      if (o.look === 'spark') {
        c.strokeStyle = o.color || '#ffffff';
        c.lineWidth = 1.4;
        c.beginPath();
        c.moveTo(-size / 2, 0);
        c.lineTo(size / 2, 0);
        c.moveTo(0, -size / 2);
        c.lineTo(0, size / 2);
        c.stroke();
      } else if (o.look === 'grain' || o.look === 'dot') {
        c.rotate(angle);
        if (o.look === 'grain') c.scale(1, 0.42);
        c.fillStyle = o.color || '#ffffff';
        c.beginPath();
        c.arc(0, 0, size / 2, 0, Math.PI * 2);
        c.fill();
      } else {
        if (o.look === 'butterfly') c.scale(0.25 + 0.75 * Math.abs(Math.sin(age * 16 + phase)), 1);
        else {
          c.rotate(angle);
          c.scale(0.45 + 0.55 * Math.abs(Math.cos(age * 4 + phase)), 1); // tumbling
        }
        c.drawImage(sprite(o.look), -size / 2, -size / 2, size, size);
      }
      c.restore();
    },
  });
}

/** `count` bits thrown from one point in every direction. */
export function fling(
  x: number,
  y: number,
  count: number,
  speed: number,
  lift: number,
  make: () => Omit<Bit, 'x' | 'y' | 'vx' | 'vy'>,
): void {
  for (let i = 0; i < count; i++) {
    const angle = random(0, Math.PI * 2);
    const push = random(speed * 0.25, speed);
    bit(Object.assign({ x, y, vx: Math.cos(angle) * push, vy: Math.sin(angle) * push - lift }, make()));
  }
}

/** A ring spreading on water. */
export function ripple(x: number, y: number, delay = 0, reach = 40): void {
  let age = -delay;
  addActor({
    step(dt) {
      age += dt;
      return age < 0.8;
    },
    draw(c) {
      if (age < 0) return;
      const t = age / 0.8;
      c.save();
      c.translate(x, y);
      c.scale(1, 0.45);
      c.strokeStyle = 'rgba(205,236,246,' + 0.8 * (1 - t) + ')';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(0, 0, 3 + t * reach, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    },
  });
}

const puffs: { [color: string]: HTMLCanvasElement } = {};

function puffSprite(color: string): HTMLCanvasElement {
  if (puffs[color]) return puffs[color];
  const el = document.createElement('canvas');
  el.width = el.height = 64;
  const c = el.getContext('2d') as CanvasRenderingContext2D;
  const n = parseInt(color.slice(1), 16);
  const rgb = (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255);
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(' + rgb + ',0.85)');
  g.addColorStop(0.55, 'rgba(' + rgb + ',0.4)');
  g.addColorStop(1, 'rgba(' + rgb + ',0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  puffs[color] = el;
  return el;
}

/** A cloud of coloured powder that swells and thins. */
export function puff(x: number, y: number, color: string, size: number, delay = 0): void {
  let age = -delay;
  addActor({
    step(dt) {
      age += dt;
      return age < 1.3;
    },
    draw(c) {
      if (age < 0) return;
      const t = age / 1.3;
      const wide = size * (0.35 + Math.sqrt(t));
      c.globalAlpha = 1 - t;
      c.drawImage(puffSprite(color), x - wide / 2, y - wide / 2 - t * 18, wide, wide);
      c.globalAlpha = 1;
    },
  });
}

/** The season answering a touch at this point. */
export function burst(season: SeasonId, x: number, y: number, power = 1): void {
  const many = (count: number) => Math.max(3, Math.round(count * power * particleScale()));
  if (season === 'summer') {
    fling(x, y, many(20), 260, 90, () => ({
      look: 'krishnachura', size: random(11, 19), life: random(1.2, 2), gravity: 320, drag: 1.6, spin: random(-6, 6), sway: 36,
    }));
  } else if (season === 'monsoon') {
    [0, 0.14, 0.28].forEach((delay) => ripple(x, y, delay, 46 * power + 8));
    fling(x, y, many(18), 230, 160, () => ({
      look: 'dot', color: '#cdeaf7', size: random(3, 6), life: random(0.5, 0.9), gravity: 760,
    }));
  } else if (season === 'autumn') {
    fling(x, y, many(14), 170, 30, () => ({
      look: 'fluff', size: random(15, 25), life: random(1.8, 2.8), gravity: -12, drag: 2.2, spin: random(-2, 2), sway: 40,
    }));
    fling(x, y, many(5), 150, 40, () => ({
      look: 'shiuli', size: random(14, 19), life: random(1.4, 2), gravity: 190, drag: 1.4, spin: random(-3, 3), sway: 20,
    }));
  } else if (season === 'late-autumn') {
    fling(x, y, many(34), 290, 130, () => ({
      look: 'grain', color: pick(['#ffe08a', '#f2c04a', '#d99a2b']), size: random(8, 13), life: random(0.9, 1.5),
      gravity: 560, drag: 1, spin: random(-8, 8),
    }));
  } else if (season === 'winter') {
    // A tap shakes loose what is already on the glass: beads drop, flakes drift.
    fling(x, y, many(10), 140, 30, () => ({
      look: 'dew', size: random(4, 7), life: random(0.7, 1.2), gravity: 300, drag: 0.8, sway: 16, spin: random(-1, 1),
    }));
    fling(x, y, many(8), 120, 20, () => ({
      look: 'snow', size: random(4, 7), life: random(1.2, 2), gravity: 55, drag: 1.4, sway: 26, spin: random(-2, 2),
    }));
    fling(x, y, many(6), 90, 10, () => ({
      look: 'spark', color: '#dff2ff', size: random(3, 6), life: random(0.4, 0.8), drag: 4,
    }));
  } else {
    for (let i = 0; i < many(6); i++) {
      puff(x + random(-26, 26), y + random(-22, 22), pick(ABIR), random(50, 90) * (0.6 + power * 0.4), i * 0.03);
    }
    fling(x, y, many(28), 280, 50, () => ({
      look: 'dot', color: pick(ABIR), size: random(3, 6), life: random(0.8, 1.4), gravity: 130, drag: 2.5,
    }));
  }
}
