// What the board does: light round a king in check, and a festival for a win.
import type { SeasonId } from '../app/season.ts';
import { downpour, lightning, show, swell } from './events.ts';
import { ABIR, bit, burst, fling, later, pick, puff, random, ripple, screen, type Bit } from './fx.ts';

export function checkFlare(x: number, y: number): void {
  ripple(x, y, 0, 70);
  ripple(x, y, 0.18, 70);
  fling(x, y, 16, 220, 0, () => ({
    look: 'spark', color: pick(['#ffd0d0', '#ff7a7a', '#ffffff']), size: random(7, 13), life: random(0.5, 0.9), drag: 3,
  }));
}

/** A checked king sweats. Three drops bead at the crown, swell, then run
 *  down the square — the small human panic of being one move from mate. */
export function sweat(x: number, y: number): void {
  const drops = [
    { dx: -12, dy: -15, delay: 0.04, run: 34 },
    { dx: 1, dy: -19, delay: 0.2, run: 42 },
    { dx: 13, dy: -13, delay: 0.34, run: 30 },
  ];
  show(1.5, (c, t) => {
    drops.forEach((drop) => {
      const k = Math.max(0, Math.min(1, (t - drop.delay) / 1.05));
      if (k <= 0) return;
      const r = 2.7 * Math.min(1, k * 7);
      const dx = drop.dx + Math.sin(k * 8 + drop.dx) * 1.5;
      const dy = drop.dy + k * drop.run;
      c.globalAlpha = Math.max(0, Math.min(1, 1 - Math.max(0, k - 0.72) / 0.28));
      c.fillStyle = 'rgba(154,208,240,0.95)';
      c.beginPath();
      c.moveTo(x + dx, y + dy - r * 1.8);
      c.quadraticCurveTo(x + dx + r, y + dy - r * 0.1, x + dx, y + dy + r);
      c.quadraticCurveTo(x + dx - r, y + dy - r * 0.1, x + dx, y + dy - r * 1.8);
      c.fill();
      c.fillStyle = 'rgba(255,255,255,0.9)';
      c.beginPath();
      c.arc(x + dx - r * 0.28, y + dy - r * 0.22, Math.max(0.4, r * 0.25), 0, Math.PI * 2);
      c.fill();
      c.globalAlpha = 1;
    });
  });
}

/** Steel on steel: a hard ring and a spray of sparks where a piece is taken. */
export function clash(x: number, y: number): void {
  show(0.55, (c, t) => {
    const k = Math.min(1, t / 0.55);
    const fade = 1 - k;
    c.strokeStyle = 'rgba(255,247,222,' + (0.85 * fade).toFixed(3) + ')';
    c.lineWidth = 3 * fade + 0.6;
    c.beginPath();
    c.arc(x, y, 12 + k * 52, 0, Math.PI * 2);
    c.stroke();
    c.strokeStyle = 'rgba(255,226,160,' + (0.7 * fade).toFixed(3) + ')';
    c.lineWidth = 1.4;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.35;
      const r0 = 11 + k * 26;
      const r1 = r0 + 11 * fade;
      c.beginPath();
      c.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
      c.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
      c.stroke();
    }
  });
}

/** Things falling from the top of the screen for a few seconds. */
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
function sunrise(): void {
  const length = 4.5;
  show(length, (c, t) => {
    const { width, height } = screen;
    const up = Math.min(1, t / 2.2);
    const y = height + 80 - up * height * 0.34;
    const fade = swell(t, length, 0.7);
    const g = c.createRadialGradient(width / 2, y, 0, width / 2, y, height * 0.75);
    g.addColorStop(0, 'rgba(255,214,120,' + 0.7 * fade + ')');
    g.addColorStop(0.45, 'rgba(255,150,80,' + 0.28 * fade + ')');
    g.addColorStop(1, 'rgba(255,150,80,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, width, height);
    c.fillStyle = 'rgba(255,232,170,' + 0.16 * fade + ')';
    for (let i = 0; i < 14; i++) {
      const angle = (i / 14) * Math.PI * 2 + t * 0.14;
      c.beginPath();
      c.moveTo(width / 2, y);
      c.arc(width / 2, y, height, angle, angle + 0.13);
      c.fill();
    }
    c.fillStyle = 'rgba(255,240,196,' + fade + ')';
    c.beginPath();
    c.arc(width / 2, y, 46, 0, Math.PI * 2);
    c.fill();
    // The last of the fog, thinning.
    c.fillStyle = 'rgba(226,236,244,' + Math.max(0, 0.5 - t * 0.3) + ')';
    c.fillRect(0, 0, width, height);
  });
}

export function celebrate(season: SeasonId): void {
  const width = window.innerWidth;
  const height = window.innerHeight;
  if (season === 'summer') fall(120, () => ({ look: 'krishnachura', size: random(12, 22) }));
  else if (season === 'monsoon') {
    lightning();
    later(1.3, lightning);
    downpour(4.5);
  } else if (season === 'autumn') fall(100, () => ({ look: 'shiuli', size: random(14, 24) }));
  else if (season === 'late-autumn') fall(180, () => ({ look: 'grain', size: random(8, 14), color: pick(['#ffe08a', '#f2c04a', '#d99a2b']) }));
  else if (season === 'winter') {
    sunrise();
    later(1.5, () => burst('winter', width / 2, height * 0.35, 1.6));
  } else {
    for (let i = 0; i < 26; i++) {
      puff(random(20, width - 20), random(height * 0.08, height * 0.9), pick(ABIR), random(90, 170), random(0, 2.6));
    }
    fall(70, () => ({ look: 'marigold', size: random(13, 20) }));
  }
}
