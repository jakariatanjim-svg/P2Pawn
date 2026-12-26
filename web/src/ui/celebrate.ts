// What the board does: light round a king in check, and a festival for a win.
import { busy } from '../app/busy.ts';
import type { SeasonId } from '../app/season.ts';
import { devicePreset } from '../app/device.ts';
import { downpour, lightning, show } from './events.ts';
import { ABIR, addActor, bit, burst, fling, later, pick, puff, random, screen, type Bit } from './fx.ts';

/** Easy out: fast off the mark, slow into place. Everything here is timed
 *  with it, because linear motion looks like a diagram, not a blow. */
const easeOut = (p: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, p)), 3);

/** How much of the show this phone is asked for. The Galaxy J7 draws far
 *  fewer pieces without the win looking any less like a win. */
function scale(count: number): number {
  const preset = devicePreset();
  const factor = preset === 'j7' ? 0.42 : preset === 'light' ? 0.68 : 1;
  return Math.max(2, Math.round(count * factor));
}

/** True while a win is being shown, so nothing else asks for attention. */
let celebrating = false;

export function isCelebrating(): boolean {
  return celebrating;
}

/** A point along a quadratic curve, for the thread that links two squares. */
function curve(
  from: { x: number; y: number },
  control: { x: number; y: number },
  to: { x: number; y: number },
  p: number,
): { x: number; y: number } {
  const u = 1 - p;
  return {
    x: u * u * from.x + 2 * u * p * control.x + p * p * to.x,
    y: u * u * from.y + 2 * u * p * control.y + p * p * to.y,
  };
}

/** Check, told as a fact rather than a ring of sparks: a lit thread runs from
 *  the piece that gives it to the king that has it, a ring gathers on the king
 *  and lets go, and the square breathes out a few motes. */
export function checkFlare(
  from: { x: number; y: number } | null,
  king: { x: number; y: number },
  shape: 'straight' | 'knight' | 'close' = 'straight',
): void {
  const start = from || { x: king.x, y: king.y };
  const dx = king.x - start.x;
  const dy = king.y - start.y;
  const len = Math.max(1, Math.hypot(dx, dy));
  const bow = Math.min(26, len * 0.13);
  const control = {
    x: (start.x + king.x) / 2 - (dy / len) * bow,
    y: (start.y + king.y) / 2 + (dx / len) * bow,
  };
  // A knight does not attack along a line, so its thread goes round the corner
  // the way it moved. A pawn or king checking from next door needs no thread.
  const corner = shape === 'knight' ? { x: king.x, y: start.y } : null;
  const total = 1.1;
  const threadPoint = (p: number): { x: number; y: number } => {
    if (!corner) return curve(start, control, king, p);
    // Two legs: out of the from-square, turn at the corner, in to the king.
    const legA = Math.hypot(corner.x - start.x, corner.y - start.y);
    const legB = Math.hypot(king.x - corner.x, king.y - corner.y);
    const along = p * (legA + legB);
    if (along <= legA) {
      const k = legA ? along / legA : 0;
      return { x: start.x + (corner.x - start.x) * k, y: start.y + (corner.y - start.y) * k };
    }
    const k = legB ? (along - legA) / legB : 0;
    return { x: corner.x + (king.x - corner.x) * k, y: corner.y + (king.y - corner.y) * k };
  };

  show(total, (c, t) => {
    const leave = Math.max(0, Math.min(1, (total - t) / 0.4));

    if (from) {
      // The thread draws itself from the attacker, then a bead runs along it.
      const drawn = easeOut(t / 0.3);
      const steps = 30;
      c.lineCap = 'round';
      // Three passes, because the board is half light and half dark: a dark bed
      // so the line shows on a pale square, the red itself, then a warm core
      // that shows on a dark one. White alone vanished on the light squares.
      const passes: Array<[string, number]> = [
        ['rgba(40,8,8,' + 0.3 * leave + ')', 9],
        ['rgba(229,72,77,' + 0.95 * leave + ')', 5],
        ['rgba(255,236,228,' + 0.9 * leave + ')', 2],
      ];
      passes.forEach(([stroke, width]) => {
        c.strokeStyle = stroke;
        c.lineWidth = width;
        c.beginPath();
        for (let i = 0; i <= steps; i++) {
          const at = threadPoint((i / steps) * drawn);
          if (i === 0) c.moveTo(at.x, at.y);
          else c.lineTo(at.x, at.y);
        }
        c.stroke();
      });
      // A bead of light running to the king once the line is whole.
      if (t > 0.3) {
        const bead = Math.min(1, (t - 0.3) / 0.34);
        const at = threadPoint(bead);
        c.fillStyle = 'rgba(96,20,18,' + 0.4 * leave + ')';
        c.beginPath();
        c.arc(at.x, at.y, 7 - bead * 1.8, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = 'rgba(255,244,238,' + (0.9 * (1 - bead) + 0.25) * leave + ')';
        c.beginPath();
        c.arc(at.x, at.y, 4.6 - bead * 1.8, 0, Math.PI * 2);
        c.fill();
      }
    }

    // The ring: it gathers onto the king, then snaps outward and thins away.
    if (t < 0.42) {
      const p = easeOut(t / 0.3);
      const ring = (shape === 'close' ? 56 : 46) - 28 * p;
      const alpha = p * (1 - Math.max(0, (t - 0.3) / 0.12));
      c.strokeStyle = 'rgba(60,12,12,' + 0.45 * alpha + ')';
      c.lineWidth = 6;
      c.beginPath();
      c.arc(king.x, king.y, ring, 0, Math.PI * 2);
      c.stroke();
      c.strokeStyle = 'rgba(255,150,130,' + 0.95 * alpha + ')';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(king.x, king.y, ring, 0, Math.PI * 2);
      c.stroke();
    }
    const snap = Math.max(0, Math.min(1, (t - 0.28) / 0.34));
    if (snap > 0) {
      const reach = 18 + 58 * easeOut(snap);
      c.strokeStyle = 'rgba(60,12,12,' + 0.4 * (1 - snap) * leave + ')';
      c.lineWidth = 6 * (1 - snap) + 2;
      c.beginPath();
      c.arc(king.x, king.y, reach, 0, Math.PI * 2);
      c.stroke();
      c.strokeStyle = 'rgba(255,140,90,' + 0.9 * (1 - snap) * leave + ')';
      c.lineWidth = 3.2 * (1 - snap) + 1;
      c.beginPath();
      c.arc(king.x, king.y, reach, 0, Math.PI * 2);
      c.stroke();
    }

    // Motes lift off the square, the way dust does when something lands.
    const lift = Math.max(0, Math.min(1, t / 0.9));
    if (lift < 1) {
      c.fillStyle = 'rgba(255,176,132,' + 0.6 * (1 - lift) + ')';
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 + 0.4;
        const r = 9 + lift * 24;
        const size = 1.6 - lift * 0.8;
        c.beginPath();
        c.arc(king.x + Math.cos(a) * r, king.y + Math.sin(a) * r - lift * 10, Math.max(0.4, size), 0, Math.PI * 2);
        c.fill();
      }
    }
  });
}

/** A checked king sweats. Two drops bead at the crown and run, and a third
 *  swells but never falls — the small human panic of being one move from mate. */
export function sweat(x: number, y: number): void {
  const drops = [
    { dx: -11, dy: -16, delay: 0.12, run: 30, rad: 2.5 },
    { dx: 12, dy: -13, delay: 0.34, run: 36, rad: 2.1 },
  ];
  show(1.7, (c, t) => {
    // the bead that never falls
    const swellUp = Math.max(0, Math.min(1, (t - 0.05) / 0.5));
    if (swellUp > 0 && t < 1.2) {
      const r = 2.6 * swellUp;
      c.globalAlpha = 0.9 * Math.min(1, (1.2 - t) / 0.4);
      c.fillStyle = 'rgba(176,220,244,0.95)';
      c.beginPath();
      c.arc(x + 1, y - 21, Math.max(0.4, r), 0, Math.PI * 2);
      c.fill();
      c.fillStyle = 'rgba(255,255,255,0.9)';
      c.beginPath();
      c.arc(x + 1 - r * 0.3, y - 21 - r * 0.3, Math.max(0.3, r * 0.3), 0, Math.PI * 2);
      c.fill();
      c.globalAlpha = 1;
    }
    drops.forEach((drop) => {
      const k = Math.max(0, Math.min(1, (t - drop.delay) / 1.15));
      if (k <= 0) return;
      const r = drop.rad * Math.min(1, k * 8);
      const dx = drop.dx + Math.sin(k * 9 + drop.dx) * 1.6;
      const dy = drop.dy + easeOut(k) * drop.run;
      c.globalAlpha = Math.max(0, Math.min(1, 1 - Math.max(0, k - 0.7) / 0.3));
      c.fillStyle = 'rgba(56,110,150,0.5)';
      c.beginPath();
      c.moveTo(x + dx, y + dy - r * 2.1);
      c.quadraticCurveTo(x + dx + r * 1.25, y + dy - r * 0.05, x + dx, y + dy + r * 1.2);
      c.quadraticCurveTo(x + dx - r * 1.25, y + dy - r * 0.05, x + dx, y + dy - r * 2.1);
      c.fill();
      c.fillStyle = 'rgba(168,216,244,0.95)';
      c.beginPath();
      c.moveTo(x + dx, y + dy - r * 1.9);
      c.quadraticCurveTo(x + dx + r, y + dy - r * 0.1, x + dx, y + dy + r);
      c.quadraticCurveTo(x + dx - r, y + dy - r * 0.1, x + dx, y + dy - r * 1.9);
      c.fill();
      c.fillStyle = 'rgba(255,255,255,0.92)';
      c.beginPath();
      c.arc(x + dx - r * 0.28, y + dy - r * 0.2, Math.max(0.3, r * 0.26), 0, Math.PI * 2);
      c.fill();
      c.globalAlpha = 1;
    });
  });
}

/** A capture: the blow carries through the square it lands on, so the sparks
 *  fly on past it, the steel crosses, and the season's dust settles. */
export function clash(
  from: { x: number; y: number },
  to: { x: number; y: number },
  dust: string,
  power = 1,
): void {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.max(1, Math.hypot(dx, dy));
  const ux = dx / dist;
  const uy = dy / dist;
  const angle = Math.atan2(uy, ux);

  // Sparks: mostly onward, a few thrown back off the edge.
  const sparks = Math.round(12 + 8 * power);
  for (let i = 0; i < sparks; i++) {
    const back = i > sparks - 4;
    const spread = random(-0.8, 0.8);
    const dir = back ? angle + Math.PI + spread : angle + spread;
    const speed = random(120, 330) * (0.7 + 0.3 * power) * (1 - Math.abs(spread) * 0.35) * (back ? 0.6 : 1);
    bit({
      look: 'spark',
      color: pick(['#ffb020', '#ff8a2a', '#fff0c0']),
      x: to.x + ux * 3,
      y: to.y + uy * 3,
      vx: Math.cos(dir) * speed,
      vy: Math.sin(dir) * speed - 30,
      size: random(4, 9),
      life: random(0.26, 0.55),
      gravity: 420,
      drag: 3.4,
    });
  }
  // Dust in the season's own colour, drifting out and up.
  fling(to.x, to.y, 10, 110, 16, () => ({
    look: 'dot' as const,
    color: dust,
    size: random(3.5, 7),
    life: random(0.4, 0.85),
    gravity: -14,
    drag: 4,
  }));

  show(0.5, (c, t) => {
    // The swipe: the blow's own path, flashing from where it came and shrinking
    // into the square it broke on. This is what makes it a strike, not a bang.
    if (t < 0.14) {
      const p = t / 0.14;
      const fade = 1 - p;
      const ax = from.x + (to.x - from.x) * p * 0.15;
      const ay = from.y + (to.y - from.y) * p * 0.15;
      c.lineCap = 'round';
      c.strokeStyle = 'rgba(44,20,8,' + 0.28 * fade + ')';
      c.lineWidth = 10 * fade + 2;
      c.beginPath();
      c.moveTo(ax, ay);
      c.lineTo(to.x, to.y);
      c.stroke();
      c.strokeStyle = 'rgba(255,246,224,' + 0.85 * fade + ')';
      c.lineWidth = 5 * fade + 0.8;
      c.beginPath();
      c.moveTo(ax, ay);
      c.lineTo(to.x, to.y);
      c.stroke();
    }

    // white-hot point, gone almost at once
    if (t < 0.18) {
      const hot = 1 - t / 0.18;
      // A breath of shadow first: on a pale square a white flash alone is
      // invisible, and the blow needs to land whatever the square's colour.
      const bed = c.createRadialGradient(to.x, to.y, 0, to.x, to.y, 40);
      bed.addColorStop(0, 'rgba(44,20,8,' + 0.46 * hot + ')');
      bed.addColorStop(0.5, 'rgba(44,20,8,' + 0.24 * hot + ')');
      bed.addColorStop(1, 'rgba(44,20,8,0)');
      c.fillStyle = bed;
      c.fillRect(to.x - 40, to.y - 40, 80, 80);
      const g = c.createRadialGradient(to.x, to.y, 0, to.x, to.y, 26);
      g.addColorStop(0, 'rgba(255,252,240,' + 0.95 * hot + ')');
      g.addColorStop(0.35, 'rgba(255,206,120,' + 0.8 * hot + ')');
      g.addColorStop(1, 'rgba(255,150,60,0)');
      c.fillStyle = g;
      c.fillRect(to.x - 26, to.y - 26, 52, 52);
    }
    // the shock ring, thinning as it goes
    const k = Math.min(1, t / 0.42);
    if (k < 1) {
      const reach = 10 + 44 * easeOut(k);
      c.strokeStyle = 'rgba(52,26,10,' + 0.45 * (1 - k) + ')';
      c.lineWidth = 5 * (1 - k) + 2;
      c.beginPath();
      c.arc(to.x, to.y, reach * (0.8 + 0.2 * power), 0, Math.PI * 2);
      c.stroke();
      c.strokeStyle = 'rgba(255,200,110,' + 0.95 * (1 - k) + ')';
      c.lineWidth = 3 * (1 - k) + 0.8;
      c.beginPath();
      c.arc(to.x, to.y, reach, 0, Math.PI * 2);
      c.stroke();
    }
    // steel crossed: two short strokes along the perpendicular, sliding apart
    const cross = Math.min(1, t / 0.3);
    if (cross < 1) {
      const slide = 6 + easeOut(cross) * 16;
      const px = -uy;
      const py = ux;
      for (const side of [-1, 1]) {
        const x1 = to.x + px * side * slide;
        const y1 = to.y + py * side * slide;
        const x2 = to.x + px * side * (slide + 12);
        const y2 = to.y + py * side * (slide + 12);
        c.strokeStyle = 'rgba(52,26,10,' + 0.4 * (1 - cross) + ')';
        c.lineWidth = 4.6;
        c.beginPath();
        c.moveTo(x1, y1);
        c.lineTo(x2, y2);
        c.stroke();
        c.strokeStyle = 'rgba(255,250,236,' + 0.9 * (1 - cross) + ')';
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(x1, y1);
        c.lineTo(x2, y2);
        c.stroke();
      }
    }
  });
}

/** Things falling from the top of the screen for a few seconds. *//** Things falling from the top of the screen for a few seconds. */
export function fall(count: number, make: () => Pick<Bit, 'look' | 'size' | 'color'>): void {
  for (let i = 0; i < count; i++) {
    bit(
      Object.assign(
        {
          x: random(0, screen.width),
          y: -24,
          vx: random(-25, 25),
          vy: random(150, 300),
          spin: random(-5, 5),
          sway: 45,
          life: random(3.2, 5),
          delay: random(0, 2.2),
        },
        make(),
      ),
    );
  }
}

/** Winter's win: the fog burns off and the sun comes up. */
/** A hex colour at a given strength, for the gradients below. */
function tint(hex: string, alpha: number): string {
  const value = parseInt(hex.slice(1), 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
}

/** The season's own colours, plus gold — a win should look like the season and
 *  like something valuable at the same time. */
const WIN_COLORS: { [key in SeasonId]: string[] } = {
  spring: ['#ff4f8b', '#ffd23f', '#8d5bd6', '#fff1c2'],
  summer: ['#ff8a2b', '#ffd23f', '#e8443f', '#fff1c2'],
  monsoon: ['#4fb3ff', '#a9e0ff', '#ffd23f', '#ffffff'],
  autumn: ['#ff9a3c', '#ffd76a', '#d4552b', '#fff3d0'],
  'late-autumn': ['#f2c04a', '#ffe08a', '#c98a1f', '#fff6dc'],
  winter: ['#bfe6ff', '#ffffff', '#ffd98a', '#8fc7e8'],
};

/** The hit: one warm punch of light over the whole screen, gone in a breath. */
function winFlash(): void {
  const length = 1;
  show(length, (c, t) => {
    const punch = t < 0.07 ? 1 : Math.max(0, 1 - (t - 0.07) / 0.5);
    if (punch <= 0) return;
    const { width, height } = screen;
    const glow = c.createRadialGradient(width / 2, height * 0.42, 0, width / 2, height * 0.42, Math.max(width, height) * 0.9);
    glow.addColorStop(0, 'rgba(255,248,222,' + 0.55 * punch + ')');
    glow.addColorStop(0.45, 'rgba(255,214,150,' + 0.2 * punch + ')');
    glow.addColorStop(1, 'rgba(255,214,150,0)');
    c.fillStyle = glow;
    c.fillRect(0, 0, width, height);
  });
}

/** Three rings leaving the winning square, wide apart, thinning as they go. */
function shockwave(at: { x: number; y: number }, colors: string[]): void {
  const length = 1.7;
  const reach = Math.hypot(screen.width, screen.height) * 0.62;
  show(length, (c, t) => {
    for (let ring = 0; ring < 3; ring++) {
      const age = t - ring * 0.17;
      if (age <= 0 || age > 1.2) continue;
      const p = easeOut(age / 1.2);
      const alpha = Math.pow(1 - age / 1.2, 1.7);
      c.strokeStyle = tint(colors[(ring + 1) % colors.length], 0.6 * alpha);
      c.lineWidth = 12 * (1 - p) + 1.4;
      c.beginPath();
      c.arc(at.x, at.y, 24 + p * reach, 0, Math.PI * 2);
      c.stroke();
    }
  });
}

/** Light thrown out of the square, turning slowly: the shape of a trophy, not
 *  of a weather app. */
function winRays(at: { x: number; y: number }, colors: string[]): void {
  const length = 2.6;
  const count = scale(20);
  const reach = Math.hypot(screen.width, screen.height);
  show(length, (c, t) => {
    const fade = Math.min(1, t / 0.16) * Math.max(0, 1 - Math.max(0, t - 0.8) / 1.5);
    if (fade <= 0) return;
    c.save();
    c.translate(at.x, at.y);
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + t * 0.22;
      const width = 0.05 + 0.022 * Math.sin(i * 2.3 + t * 3.1);
      const beam = c.createLinearGradient(0, 0, Math.cos(angle) * reach, Math.sin(angle) * reach);
      beam.addColorStop(0, tint(colors[i % colors.length], 0.42 * fade));
      beam.addColorStop(1, tint(colors[i % colors.length], 0));
      c.fillStyle = beam;
      c.beginPath();
      c.moveTo(0, 0);
      c.arc(0, 0, reach, angle, angle + width);
      c.closePath();
      c.fill();
    }
    c.restore();
  });
}

interface Paper {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  width: number;
  height: number;
  color: string;
  sway: number;
  phase: number;
  life: number;
  age: number;
}

/** Paper thrown in the air: it falls, turns over, and only catches the light
 *  when it is edge-on to you — the thing that makes confetti read as real. */
function confetti(colors: string[], count: number): void {
  const papers: Paper[] = [];
  for (let i = 0; i < count; i++) {
    papers.push({
      x: random(-20, screen.width + 20),
      y: random(-180, -12),
      vx: random(-50, 50),
      vy: random(120, 320),
      rot: random(0, Math.PI * 2),
      vr: random(-7, 7),
      width: random(5, 11),
      height: random(9, 17),
      color: pick(colors),
      sway: random(0.5, 2.4),
      phase: random(0, Math.PI * 2),
      life: random(2.6, 4.2),
      age: 0,
    });
  }
  addActor({
    step(dt) {
      let alive = false;
      papers.forEach((paper) => {
        paper.age += dt;
        if (paper.age > paper.life || paper.y > screen.height + 60) return;
        alive = true;
        paper.vy += 240 * dt;
        paper.vy = Math.min(paper.vy, 520);
        paper.x += (paper.vx + Math.sin(paper.phase + paper.age * paper.sway * 2) * 34) * dt;
        paper.y += paper.vy * dt;
        paper.rot += paper.vr * dt;
      });
      return alive;
    },
    draw(c) {
      papers.forEach((paper) => {
        if (paper.age > paper.life) return;
        const fade = Math.min(1, (paper.life - paper.age) / 0.6);
        const edge = Math.abs(Math.cos(paper.rot));
        c.save();
        c.translate(paper.x, paper.y);
        c.rotate(paper.rot);
        c.fillStyle = tint(paper.color, (0.55 + 0.45 * edge) * fade);
        c.fillRect(-paper.width / 2, -paper.height / 2, paper.width, paper.height * (0.25 + 0.75 * edge));
        // the lit face of the paper
        c.fillStyle = 'rgba(255,255,255,' + 0.28 * edge * fade + ')';
        c.fillRect(-paper.width / 2, -paper.height / 2, paper.width, paper.height * 0.3 * edge);
        c.restore();
      });
    },
  });
}

/** Gold sparks climbing out of the winning square, each with its own mind. */
function sparkFountain(at: { x: number; y: number }, colors: string[]): void {
  for (let i = 0; i < scale(24); i++) {
    const angle = -Math.PI / 2 + random(-0.9, 0.9);
    const speed = random(180, 420);
    bit({
      look: 'spark',
      color: pick(colors),
      x: at.x,
      y: at.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: random(2.5, 6),
      life: random(0.7, 1.5),
      gravity: 520,
      delay: random(0, 0.28),
    });
  }
}

export function celebrate(season: SeasonId, at?: { x: number; y: number }): void {
  // The heaviest moment the app has on purpose; never read as a slow phone.
  busy(2500);
  const { width, height } = screen;
  const center = at || { x: width / 2, y: height * 0.42 };
  const colors = WIN_COLORS[season];
  // The win itself: light, rings, paper, sparks — the same in every season, so
  // it always reads as a win first and as a season second.
  celebrating = true;
  later(4.8, () => {
    celebrating = false;
  });
  winFlash();
  shockwave(center, colors);
  winRays(center, colors);
  sparkFountain(center, colors);
  confetti(colors, scale(150));
  // Then the season says its piece.
  if (season === 'summer') fall(scale(120), () => ({ look: 'krishnachura', size: random(12, 22) }));
  else if (season === 'monsoon') {
    lightning();
    later(1.3, lightning);
    downpour(4.5);
  } else if (season === 'autumn') fall(scale(100), () => ({ look: 'shiuli', size: random(14, 24) }));
  else if (season === 'late-autumn')
    fall(scale(180), () => ({ look: 'grain', size: random(8, 14), color: pick(['#ffe08a', '#f2c04a', '#d99a2b']) }));
  else if (season === 'winter') {
    // Snow throws itself away from the square, and glitter hangs in the cold.
    burst('winter', center.x, center.y, 1.4);
    fall(scale(90), () => ({ look: 'snow', size: random(9, 18), color: pick(['#ffffff', '#dff1ff', '#bfe6ff']) }));
  } else {
    for (let i = 0; i < 26; i++) {
      puff(random(20, width - 20), random(height * 0.08, height * 0.9), pick(ABIR), random(90, 170), random(0, 2.6));
    }
    fall(scale(70), () => ({ look: 'marigold', size: random(13, 20) }));
  }
}

/** Castling: the king steps aside and the rook comes round, two arcs that cross
 *  the space between them. The whole thing is one quiet sweep, not a bang. */
export function castle(
  kingFrom: { x: number; y: number },
  kingTo: { x: number; y: number },
  rookFrom: { x: number; y: number },
  rookTo: { x: number; y: number },
): void {
  show(0.62, (c, t) => {
    const p = easeOut(t / 0.42);
    const fade = Math.max(0, Math.min(1, (0.62 - t) / 0.26));
    const arc = (
      a: { x: number; y: number },
      b: { x: number; y: number },
      lift: number,
      alpha: number,
    ): void => {
      c.strokeStyle = 'rgba(36,28,14,' + 0.3 * alpha + ')';
      c.lineWidth = 7;
      c.beginPath();
      c.moveTo(a.x, a.y);
      c.quadraticCurveTo((a.x + b.x) / 2, (a.y + b.y) / 2 - lift, b.x, b.y);
      c.stroke();
      c.strokeStyle = 'rgba(255,236,190,' + 0.85 * alpha + ')';
      c.lineWidth = 2.2;
      c.beginPath();
      c.moveTo(a.x, a.y);
      c.quadraticCurveTo((a.x + b.x) / 2, (a.y + b.y) / 2 - lift, b.x, b.y);
      c.stroke();
    };
    // a ghost of each piece's crossing, brightening as it travels
    arc(kingFrom, kingTo, 26 * p, 0.85 * fade);
    arc(rookFrom, rookTo, 34 * p, 0.75 * fade);
  });
}

/** Promotion: a column of light rises out of the square while the new piece
 *  takes its place. The pawn is gone, something larger has arrived. */
export function rise(at: { x: number; y: number }): void {
  show(0.85, (c, t) => {
    const grow = easeOut(Math.min(1, t / 0.32));
    const fade = Math.max(0, Math.min(1, (0.85 - t) / 0.4));
    const height = 30 + grow * 44;
    const wide = 12 + grow * 10;
    const beam = c.createLinearGradient(at.x, at.y + 8, at.x, at.y + 8 - height);
    beam.addColorStop(0, 'rgba(255,226,150,' + 0.5 * fade + ')');
    beam.addColorStop(0.5, 'rgba(255,246,214,' + 0.34 * fade + ')');
    beam.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = beam;
    c.beginPath();
    c.moveTo(at.x - wide, at.y + 8);
    c.lineTo(at.x - wide * 0.45, at.y + 8 - height);
    c.lineTo(at.x + wide * 0.45, at.y + 8 - height);
    c.lineTo(at.x + wide, at.y + 8);
    c.closePath();
    c.fill();
    // motes climbing the column
    c.fillStyle = 'rgba(255,240,190,' + 0.75 * fade + ')';
    for (let i = 0; i < 7; i++) {
      const k = (t * 0.9 + i / 7) % 1;
      const x = at.x + Math.sin(i * 2.1) * wide * 0.5;
      const y = at.y + 6 - k * height;
      c.beginPath();
      c.arc(x, y, 1.7 - k, 0, Math.PI * 2);
      c.fill();
    }
  });
}

/** A move arriving from the other phone: a cool ring opens quietly on the
 *  square it landed on. No bang — it is information, not an event. */
export function arrive(at: { x: number; y: number }): void {
  show(0.72, (c, t) => {
    const k = Math.min(1, t / 0.72);
    const fade = 1 - k;
    const reach = 12 + 34 * easeOut(k);
    c.strokeStyle = 'rgba(18,38,58,' + 0.26 * fade + ')';
    c.lineWidth = 6 * fade + 1.5;
    c.beginPath();
    c.arc(at.x, at.y, reach, 0, Math.PI * 2);
    c.stroke();
    c.strokeStyle = 'rgba(152,220,255,' + 0.85 * fade + ')';
    c.lineWidth = 2.6 * fade + 0.6;
    c.beginPath();
    c.arc(at.x, at.y, reach, 0, Math.PI * 2);
    c.stroke();
  });
}
