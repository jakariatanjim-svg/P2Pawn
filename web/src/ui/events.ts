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

type BirdKind = 'egret' | 'crow' | 'duck' | 'kite';

/** Full wing span, how far the tips travel, how fast they beat, and whether
 *  the bird trails a neck and legs. An egret is slow and wide, a duck quick
 *  and stubby, a kite almost never flaps. */
const BIRDS: {
  [kind in BirdKind]: { span: number; wing: number; rate: number; neck: number };
} = {
  egret: { span: 30, wing: 9, rate: 4.2, neck: 1 },
  crow: { span: 20, wing: 7, rate: 8.5, neck: 0 },
  duck: { span: 18, wing: 6, rate: 11, neck: 0 },
  kite: { span: 42, wing: 5, rate: 2.4, neck: 0 },
};

/** A bird in flight. The wings are one unbroken curve through the body — down
 *  on the downbeat, up on the upbeat — with a small body beneath it. Drawn in
 *  strokes so it stays a clean silhouette at any size, and no two species make
 *  the same shape. */
function bird(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  beat: number,
  kind: BirdKind,
  color: string,
  rim?: string,
): void {
  const spec = BIRDS[kind];
  const half = spec.span / 2;
  // A wing is never flat: there is always a little dihedral, so even a gliding
  // bird keeps the shallow V that says "bird" at a glance.
  const tip = -(spec.wing * 0.26) - Math.sin(beat) * spec.wing;
  c.save();
  c.translate(x, y);
  c.scale(size, size);
  c.lineCap = 'round';
  c.lineJoin = 'round';

  const outline = (): void => {
    c.beginPath();
    // one wing out, through the shoulder, out the other side
    c.moveTo(-half, tip);
    c.quadraticCurveTo(-half * 0.42, tip * 0.14, 0, 0);
    c.quadraticCurveTo(half * 0.42, tip * 0.14, half, tip);
    // the body, under the wings
    c.moveTo(-half * 0.2, 0.9);
    c.lineTo(half * 0.24, 0.7);
    if (spec.neck > 0) {
      // an egret's neck bent forward, and its legs trailing behind
      c.moveTo(half * 0.22, 0.7);
      c.quadraticCurveTo(half * 0.48, -1.8, half * 0.6, 0.5);
      c.moveTo(-half * 0.12, 1);
      c.lineTo(-half * 0.66, 2.4);
      c.moveTo(-half * 0.1, 1.3);
      c.lineTo(-half * 0.6, 3.2);
    }
  };

  // A pale rim first, so a light bird still reads against a pale sky.
  if (rim) {
    c.strokeStyle = rim;
    c.lineWidth = 2.9;
    outline();
    c.stroke();
  }
  c.strokeStyle = color;
  c.lineWidth = 1.7;
  outline();
  c.stroke();
  c.restore();
}

/** A flock crossing the sky. No two are the same: the shape (a V, an echelon,
 *  a loose scatter), the species leading it, the height and the pace are all
 *  drawn fresh each time. */
function flock(season: SeasonId): void {
  const winter = season === 'winter';
  const shapes: Array<'vee' | 'echelon' | 'scatter'> = ['vee', 'echelon', 'scatter'];
  const shape = shapes[Math.floor(random(0, shapes.length))];
  const count = Math.round(random(5, shape === 'scatter' ? 9 : 13));
  const pale = winter ? '#2b3f57' : '#fbfdff';
  const rim = winter ? 'rgba(255,255,255,0.5)' : 'rgba(24,40,64,0.55)';
  // A kite or an egret leads; ducks and crows fill the rest of the rank.
  const lead: BirdKind = winter ? (Math.random() < 0.5 ? 'duck' : 'crow') : Math.random() < 0.6 ? 'egret' : 'crow';

  const birds = many(count, (i) => {
    let bx = 0;
    let by = 0;
    if (shape === 'vee') {
      const k = Math.ceil(i / 2);
      const side = i % 2 ? 1 : -1;
      bx = k * random(22, 30);
      by = side * k * random(10, 16);
    } else if (shape === 'echelon') {
      bx = i * random(26, 36);
      by = i * random(6, 12) - 10;
    } else {
      bx = random(0, 210);
      by = random(-54, 54);
    }
    const kind: BirdKind = i === 0 || Math.random() < 0.12 ? lead : Math.random() < 0.25 ? 'kite' : lead;
    const spec = BIRDS[kind];
    return {
      x: bx,
      y: by,
      size: random(0.55, 1.05) * (i === 0 ? 1.15 : 1),
      kind,
      phase: random(0, 6.3),
      rate: spec.rate * random(0.9, 1.1),
      glide: random(0, 1) < 0.3,
    };
  });

  const top = screen.height * random(0.16, 0.32);
  const span = screen.width + 300;
  const length = random(6, 9);
  const climb = random(-14, 6);
  const drift = shape === 'scatter' ? 1.6 : 1;

  show(length, (c, t) => {
    const lead0 = screen.width + 30 - (span / length) * t;
    c.globalAlpha = Math.min(1, Math.min(t * 3, (length - t) * 1.4));
    birds.forEach((b) => {
      const y = top + b.y + Math.sin(t * 1.1 + b.phase) * 6 - (t / length) * climb;
      // A gliding bird holds its wings still; a beating one keeps time.
      const beat = b.glide ? Math.sin(b.phase) * 0.35 : Math.sin(t * b.rate + b.phase);
      bird(c, lead0 + b.x * drift, y, b.size, beat, b.kind, pale, rim);
    });
    c.globalAlpha = 1;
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
  else if (season === 'autumn' || season === 'winter') flock(season);
  else if (season === 'late-autumn') paddyWave();
  else {
    butterflies();
    surpriseSound('koel');
  }
}
