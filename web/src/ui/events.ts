// Each season's surprise: a nor'wester with mangoes, a lightning strike, a
// flock of egrets, a gust through the paddy, migratory birds, butterflies.
import type { SeasonId } from '../app/season.ts';
import { addActor, bit, pick, random, screen } from './fx.ts';
import { surpriseSound } from './ambience.ts';

type Paint = (c: CanvasRenderingContext2D, t: number) => void;

/** Something painted for a set time. */
export function show(seconds: number, paint: Paint): void {
  let t = 0;
  addActor({
    step(dt) {
      t += dt;
      return t < seconds;
    },
    draw: (c) => paint(c, t),
  });
}

/** Rises from 0 to 1, stays, and falls back. */
export const swell = (t: number, total: number, edge: number) => Math.max(0, Math.min(1, t / edge, (total - t) / edge));

function many<T>(count: number, make: (i: number) => T): T[] {
  const list: T[] = [];
  for (let i = 0; i < count; i++) list.push(make(i));
  return list;
}

// ---------------- summer: Kalboishakhi

interface Mango {
  x: number;
  y: number;
  seen: number;
  taken: boolean;
}

let mangoes: Mango[] = [];
let caught = 0;

function paintMango(c: CanvasRenderingContext2D): void {
  const g = c.createRadialGradient(-4, -4, 2, 0, 0, 17);
  g.addColorStop(0, '#ffe96e');
  g.addColorStop(0.6, '#ffb31f');
  g.addColorStop(1, '#c9551a');
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(0, -13);
  c.bezierCurveTo(11, -15, 17, -4, 12, 6);
  c.bezierCurveTo(8, 15, -3, 17, -9, 11);
  c.bezierCurveTo(-16, 3, -12, -12, 0, -13);
  c.fill();
  c.fillStyle = '#4a8a2e';
  c.beginPath();
  c.moveTo(0, -13);
  c.quadraticCurveTo(8, -26, 18, -19);
  c.quadraticCurveTo(10, -10, 0, -13);
  c.fill();
}

function mango(x: number, delay: number): void {
  const self: Mango = { x, y: -20, seen: 0, taken: false };
  const floor = screen.height - random(18, 54);
  const tilt = random(-0.6, 0.6);
  let age = -delay;
  let speed = 0;
  let bounces = 0;
  addActor({
    step(dt) {
      age += dt;
      if (age < 0) return true;
      if (!bounces) mangoes.indexOf(self) < 0 && mangoes.push(self);
      speed += 900 * dt;
      self.y += speed * dt;
      self.seen = Date.now();
      if (self.y > floor) {
        self.y = floor;
        speed = bounces < 3 ? -speed * 0.38 : 0;
        bounces++;
      }
      return !self.taken && age < 10;
    },
    draw(c) {
      if (age < 0) return;
      c.save();
      c.globalAlpha = Math.max(0, Math.min(1, (10 - age) / 1.5));
      c.translate(self.x, self.y);
      c.rotate(tilt);
      paintMango(c);
      c.restore();
    },
  });
}

const bangla = (n: number) => String(n).replace(/\d/g, (digit) => '০১২৩৪৫৬৭৮৯'.charAt(Number(digit)));

function label(x: number, y: number, text: string): void {
  show(1.2, (c, t) => {
    c.save();
    c.globalAlpha = swell(t, 1.2, 0.3);
    c.font = 'bold 19px sans-serif';
    c.textAlign = 'center';
    c.shadowColor = 'rgba(0,0,0,0.8)';
    c.shadowBlur = 6;
    c.fillStyle = '#ffe27a';
    c.fillText(text, Math.max(46, Math.min(screen.width - 46, x)), y - t * 34);
    c.restore();
  });
}

/** True if a falling or fallen mango was under the finger. */
export function catchMango(x: number, y: number): boolean {
  mangoes = mangoes.filter((item) => !item.taken && Date.now() - item.seen < 300);
  const hit = mangoes.filter((item) => Math.abs(item.x - x) < 28 && Math.abs(item.y - y) < 28)[0];
  if (!hit) return false;
  hit.taken = true;
  caught++;
  label(hit.x, hit.y - 18, 'আম × ' + bangla(caught));
  return true;
}

function storm(): void {
  surpriseSound('gust');
  const length = 7;
  show(length, (c, t) => {
    c.fillStyle = 'rgba(52,22,8,' + 0.45 * swell(t, length, 1.4) + ')';
    c.fillRect(0, 0, screen.width, screen.height);
  });
  const gusts = many(30, () => ({ x: random(0, 900), y: random(0, screen.height), long: random(40, 130), speed: random(700, 1100) }));
  show(length, (c, t) => {
    c.strokeStyle = 'rgba(255,226,186,' + 0.35 * swell(t, length, 1.4) + ')';
    c.lineWidth = 1.2;
    c.beginPath();
    gusts.forEach((gust) => {
      const x = ((gust.x + gust.speed * t) % (screen.width + 300)) - 150;
      c.moveTo(x, gust.y);
      c.lineTo(x + gust.long, gust.y + gust.long * 0.08);
    });
    c.stroke();
  });
  many(80, (i) =>
    bit({
      look: i % 3 ? 'leaf' : 'krishnachura',
      x: random(-screen.width * 0.6, 0),
      y: random(0, screen.height),
      vx: random(220, 480),
      vy: random(-70, 90),
      size: random(9, 19),
      life: random(2.5, 4.5),
      spin: random(-10, 10),
      sway: 60,
      delay: random(0, 2.6),
    }),
  );
  many(6, (i) => mango(random(30, screen.width - 30), 0.8 + i * 0.45));
}

// ---------------- monsoon: lightning

type Line = Array<[number, number]>;

function jagged(x: number, y: number, toX: number, toY: number, steps: number): Line {
  return many(steps + 1, (i): [number, number] => {
    const k = i / steps;
    const stray = i === 0 || i === steps ? 0 : random(-22, 22);
    return [x + (toX - x) * k + stray, y + (toY - y) * k];
  });
}

export function lightning(): void {
  const x = random(screen.width * 0.2, screen.width * 0.8);
  const main = jagged(x, -10, x + random(-70, 70), screen.height * random(0.45, 0.7), 12);
  const branches = [main[4], main[7]].map((at) => jagged(at[0], at[1], at[0] + random(-90, 90), at[1] + random(60, 130), 5));
  show(1.5, (c, t) => {
    const flash = t < 0.09 ? 1 : t < 0.2 ? 0.12 : t < 0.28 ? 0.85 : Math.max(0, 0.6 - (t - 0.28));
    c.fillStyle = 'rgba(214,232,255,' + 0.4 * flash + ')';
    c.fillRect(0, 0, screen.width, screen.height);
    if (t > 0.55 || (t > 0.1 && t < 0.2)) return;
    c.save();
    c.shadowColor = '#bfe0ff';
    c.shadowBlur = 16;
    c.strokeStyle = '#ffffff';
    [main].concat(branches).forEach((line, index) => {
      c.lineWidth = index ? 1.5 : 3.2;
      c.beginPath();
      line.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py)));
      c.stroke();
    });
    c.restore();
  });
  downpour(4.5);
  window.setTimeout(() => surpriseSound('thunder'), 450);
}

export function downpour(seconds: number): void {
  const drops = many(120, () => ({ x: random(0, screen.width * 1.3), y: random(0, 1200), speed: random(800, 1150) }));
  show(seconds, (c, t) => {
    c.strokeStyle = 'rgba(200,230,245,' + 0.55 * swell(t, seconds, 0.8) + ')';
    c.lineWidth = 1.3;
    c.beginPath();
    drops.forEach((drop) => {
      const y = ((drop.y + drop.speed * t) % (screen.height + 60)) - 30;
      const x = drop.x - y * 0.2;
      c.moveTo(x, y);
      c.lineTo(x + 5, y - 24);
    });
    c.stroke();
  });
}

// ---------------- autumn and winter: birds

function bird(c: CanvasRenderingContext2D, x: number, y: number, size: number, flap: number): void {
  c.beginPath();
  c.moveTo(x - 6 * size, y);
  c.quadraticCurveTo(x - 1 * size, y - 2 * size, x + 1 * size, y - 1 * size);
  c.quadraticCurveTo(x + 6 * size, y - 13 * size * flap, x + 17 * size, y - 10 * size * flap);
  c.quadraticCurveTo(x + 9 * size, y - 3 * size * flap, x + 6 * size, y + 1 * size);
  c.lineTo(x + 13 * size, y + 2 * size);
  c.quadraticCurveTo(x + 1 * size, y + 5 * size, x - 6 * size, y);
  c.fill();
  c.stroke();
}

/** A flock crossing from right to left, loose like egrets or in a V. */
function flock(vee: boolean): void {
  const count = vee ? 13 : 9;
  const birds = many(count, (i) => {
    const k = Math.ceil(i / 2);
    const side = i % 2 ? 1 : -1;
    return vee
      ? { x: k * 25, y: side * k * 13, size: 1.05 - k * 0.04, phase: k * 0.7 }
      : { x: random(0, 170), y: random(-60, 60), size: random(0.8, 1.35), phase: random(0, 6.3) };
  });
  const top = screen.height * random(0.2, 0.3);
  const span = screen.width + 260;
  const length = 7;
  show(length, (c, t) => {
    const lead = screen.width + 20 - (span / length) * t;
    c.fillStyle = vee ? '#eef4fa' : '#ffffff';
    c.strokeStyle = 'rgba(18,34,56,0.85)';
    c.lineWidth = 1;
    birds.forEach((b) => {
      const y = top + b.y + Math.sin(t * 1.4 + b.phase) * 5 - t * 6;
      bird(c, lead + b.x, y, b.size, Math.sin(t * (vee ? 9 : 7) + b.phase));
    });
  });
}

// ---------------- late autumn: a gust through the paddy

function paddyWave(): void {
  const stalks = many(Math.ceil(screen.width / 5.5) + 4, (i) => ({
    x: i * 5.5 - 10 + random(-3, 3),
    tall: random(50, 108),
    lean: random(-4, 4),
    phase: random(0, 6.3),
  }));
  const length = 8;
  show(length, (c, t) => {
    const rise = swell(t, length, 1.1);
    const gust = -130 + (screen.width + 260) * ((t % 2.8) / 2.8);
    stalks.forEach((s) => {
      const near = Math.exp(-Math.pow((s.x - gust) / 75, 2));
      const bend = s.lean + Math.sin(t * 2.2 + s.phase) * 3 + near * 32;
      const base = screen.height + 6;
      const top = base - s.tall * rise + near * 14;
      c.strokeStyle = near > 0.45 ? '#ffd86f' : '#b98d2f';
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(s.x, base);
      c.quadraticCurveTo(s.x, base - s.tall * rise * 0.65, s.x + bend, top);
      c.stroke();
      c.fillStyle = near > 0.45 ? '#ffe9a0' : '#e3b343';
      for (let i = 0; i < 4; i++) {
        c.beginPath();
        c.arc(s.x + bend + i * 2.1, top + i * 3.1, 2, 0, Math.PI * 2);
        c.fill();
      }
    });
  });
  many(50, () =>
    bit({
      look: 'grain',
      color: pick(['#ffe08a', '#f2c04a']),
      x: random(-screen.width * 0.2, screen.width * 0.8),
      y: screen.height - random(40, 120),
      vx: random(90, 230),
      vy: random(-110, -20),
      size: random(5, 10),
      life: random(2, 3.6),
      spin: random(-7, 7),
      sway: 30,
      delay: random(0, 5),
    }),
  );
}

// ---------------- spring: butterflies

function butterflies(): void {
  const swarm = many(18, () => ({
    x: random(-screen.width * 0.9, -20),
    y: random(screen.height * 0.12, screen.height * 0.85),
    speed: random(110, 190),
    size: random(0.7, 1.35),
    phase: random(0, 6.3),
    color: pick(['#ffd23f', '#ff8a3d', '#ffffff', '#ff6fa5', '#7fd0ff']),
  }));
  show(8, (c, t) => {
    swarm.forEach((b) => {
      c.save();
      c.translate(b.x + b.speed * t, b.y + Math.sin(t * 2.6 + b.phase) * 34);
      c.scale(b.size * (0.22 + 0.78 * Math.abs(Math.sin(t * 13 + b.phase))), b.size);
      c.fillStyle = b.color;
      c.beginPath();
      [-1, 1].forEach((side) => {
        c.moveTo(0, 0);
        c.bezierCurveTo(side * 9, -16, side * 21, -9, side * 12, 1);
        c.bezierCurveTo(side * 18, 6, side * 10, 15, 0, 3);
      });
      c.fill();
      c.fillStyle = '#3b2618';
      c.fillRect(-1, -7, 2, 15);
      c.restore();
    });
  });
}

export function surprise(season: SeasonId): void {
  if (season === 'summer') storm();
  else if (season === 'monsoon') lightning();
  else if (season === 'autumn') flock(false);
  else if (season === 'winter') flock(true);
  else if (season === 'late-autumn') paddyWave();
  else {
    butterflies();
    surpriseSound('koel');
  }
}
