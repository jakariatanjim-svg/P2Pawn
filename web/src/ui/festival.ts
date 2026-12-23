// How each festival dresses the picture, and what it throws into the air.
import type { FestivalId } from '../app/festivals.ts';
import { fall } from './celebrate.ts';
import { show, surprise, swell } from './events.ts';
import { ABIR, bit, fling, pick, puff, random } from './fx.ts';
import { disc, line, paddy, seeded, shape, type SkyTime } from './scene.ts';

// ---------------- painted into the picture

function kite(x: number, y: number, size: number, left: string, right: string): string {
  const s = (v: number) => Math.round(v * size * 10) / 10;
  return (
    '<g>' +
    line(`M${x} ${y + s(16)} Q${x - 16} ${y + 70} ${x - 8} 176`, '#ffffff', 0.5, 'opacity="0.6"') +
    shape(`M${x} ${y - s(14)} L${x - s(12)} ${y} L${x} ${y + s(16)} Z`, left) +
    shape(`M${x} ${y - s(14)} L${x + s(12)} ${y} L${x} ${y + s(16)} Z`, right) +
    line(`M${x} ${y - s(14)} V${y + s(16)} M${x - s(12)} ${y} Q${x} ${y - s(8)} ${x + s(12)} ${y}`, '#3b2618', 0.8) +
    line(`M${x} ${y + s(16)} q${s(8)} ${s(9)} ${s(2)} ${s(18)} t${s(3)} ${s(16)}`, left, 1.4) +
    `<animateTransform attributeName="transform" type="translate" values="0 0;${s(12)} ${s(-6)};0 0" dur="${3 + size * 2}s" repeatCount="indefinite"/></g>`
  );
}

/** A burst painted in the night sky that keeps going off. */
function firework(x: number, y: number, r: number, color: string, delay: number): string {
  let rays = '';
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const at = (k: number) => `${(x + Math.cos(a) * r * k).toFixed(1)} ${(y + Math.sin(a) * r * k).toFixed(1)}`;
    rays += line(`M${at(0.45)} L${at(1)}`, color, 1.3) + disc(x + Math.cos(a) * r * 1.2, y + Math.sin(a) * r * 1.2, 1.2, color);
  }
  return `<g>${rays}<animate attributeName="opacity" values="0;1;0.8;0;0" dur="2.6s" begin="${delay}s" repeatCount="indefinite"/></g>`;
}

/** Old Dhaka's roofs, its kites, and after dark its fireworks. */
function shakrain(when: SkyTime): string {
  const next = seeded(19);
  const dark = when === 'night' || when === 'dusk';
  let art = '';
  for (let x = -6; x < 364; ) {
    const width = 26 + next() * 34;
    const top = 146 + next() * 24;
    art += shape(`M${x} 200 V${top} h${width} V200 Z`, dark ? '#10192a' : '#8d5a44') + line(`M${x} ${top + 1} h${width}`, dark ? '#2a3a58' : '#c98b68', 2);
    if (next() > 0.6) art += shape(`M${x + 6} ${top} v-9 h12 v9 Z`, dark ? '#1b2740' : '#6d4535');
    for (let i = 0; i < 3; i++) {
      if (next() > 0.5) art += shape(`M${x + 5 + i * 9} ${top + 8} h4 v6 h-4 Z`, dark ? '#ffc451' : '#4a2e22');
    }
    x += width + 1;
  }
  if (dark) art += firework(88, 46, 24, '#ff5c8a', 0) + firework(246, 34, 30, '#ffd23f', 0.9) + firework(308, 82, 18, '#7fd0ff', 1.7);
  return (
    art +
    kite(62, 52, 1, '#e8442e', '#ffd23f') +
    kite(188, 34, 0.8, '#2f9e6a', '#ffffff') +
    kite(292, 62, 0.95, '#8d3fd1', '#ff9e2c') +
    kite(138, 86, 0.6, '#1f6fd6', '#ff6fa5')
  );
}

/** A painted alpona rosette. */
function alpona(x: number, y: number, r: number): string {
  let out =
    `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="#ffffff" stroke-width="1.6"/>` +
    `<circle cx="${x}" cy="${y}" r="${r * 0.55}" fill="none" stroke="#ffffff" stroke-width="1.2"/>` +
    disc(x, y, r * 0.2, '#ffffff');
  for (let i = 0; i < 10; i++) {
    const turn = i * 36;
    out +=
      `<g transform="rotate(${turn} ${x} ${y})">` +
      shape(`M${x} ${y - r * 0.55} q${r * 0.2} ${-r * 0.25} 0 ${-r * 0.45} q${-r * 0.2} ${r * 0.2} 0 ${r * 0.45} Z`, '#ffffff') +
      disc(x, y - r * 1.2, 1.6, '#ffffff') +
      '</g>';
  }
  return out;
}

/** A point on a hanging string from (x0, y) to (x0 + span, y). */
function swag(x0: number, y: number, span: number, drop: number, k: number): [number, number] {
  return [x0 + span * k, y + 4 * drop * k * (1 - k)];
}

function boishakh(): string {
  let art = '';
  [0, 180].forEach((from) => {
    art += line(`M${from} 4 Q${from + 90} 50 ${from + 180} 4`, '#ffffff', 1);
    for (let i = 1; i < 10; i++) {
      const [x, y] = swag(from, 4, 180, 23, i / 10);
      art += shape(`M${x - 6} ${y} h12 l-6 13 Z`, i % 2 ? '#e3262f' : '#ffffff');
    }
  });
  return art + alpona(34, 92, 22) + alpona(326, 92, 22);
}

function falgun(): string {
  let art = '';
  const bead = (x: number, y: number, i: number) => disc(x, y, 4.4, i % 2 ? '#ffd23f' : '#ff8c1a') + disc(x, y, 1.6, '#e8590c');
  [0, 120, 240].forEach((from) => {
    for (let i = 0; i <= 15; i++) {
      const [x, y] = swag(from, 4, 120, 30, i / 15);
      art += bead(x, y, i);
    }
  });
  [4, 120, 240, 356].forEach((x) => {
    for (let i = 1; i < 6; i++) art += bead(x, 4 + i * 8.5, i);
  });
  return art;
}

function sheaf(x: number, y: number): string {
  let art = '';
  for (let i = 0; i < 17; i++) art += paddy(x + (i - 8) * 1.2, y, 46 - Math.abs(i - 8) * 1.6, (i - 8) * 3.4);
  return art + line(`M${x - 11} ${y - 12} q11 5 22 0`, '#c62f2f', 3.4);
}

function nabanna(): string {
  let art = line('M0 6 Q90 30 180 6 Q270 30 360 6', '#e3b343', 1.4);
  for (let i = 0; i < 36; i++) {
    const from = i < 18 ? 0 : 180;
    const [x, y] = swag(from, 6, 180, 12, ((i % 18) + 0.5) / 18);
    art += line(`M${x} ${y} l-2 9 M${x} ${y} l3 10`, '#f6d062', 2.4);
  }
  return art + sheaf(38, 128) + sheaf(322, 128);
}

export function festivalArt(id: FestivalId, when: SkyTime): string {
  if (id === 'shakrain') return shakrain(when);
  if (id === 'boishakh') return boishakh();
  return id === 'falgun' ? falgun() : nabanna();
}

// ---------------- thrown into the air

function rocket(delay: number): void {
  const x = random(window.innerWidth * 0.15, window.innerWidth * 0.85);
  const top = random(window.innerHeight * 0.12, window.innerHeight * 0.42);
  const color = pick(['#ff5c8a', '#ffd23f', '#7fd0ff', '#9dff8f', '#ffffff', '#ff8a3d']);
  show(delay + 0.8, (c, t) => {
    if (t < delay) return;
    const k = (t - delay) / 0.8;
    const y = window.innerHeight - (window.innerHeight - top) * (1 - (1 - k) * (1 - k));
    c.strokeStyle = color;
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x, y + 26 * (1 - k) + 6);
    c.stroke();
  });
  fling(x, top, 56, 260, 0, () => ({
    look: 'dot', color, size: random(2.5, 5), life: random(1, 1.7), drag: 1.8, gravity: 130, delay: delay + 0.8,
  }));
  fling(x, top, 14, 150, 0, () => ({
    look: 'spark', color: '#ffffff', size: random(6, 11), life: random(0.6, 1.1), drag: 2.2, delay: delay + 0.85,
  }));
}

/** Kites crossing the sky on a winter afternoon. */
function kites(): void {
  const width = window.innerWidth;
  const list = [0, 1, 2, 3, 4].map((i) => ({
    x: -40 - i * 90,
    y: random(window.innerHeight * 0.12, window.innerHeight * 0.55),
    size: random(0.9, 1.6),
    phase: random(0, 6.3),
    colors: pick([['#e8442e', '#ffd23f'], ['#2f9e6a', '#ffffff'], ['#8d3fd1', '#ff9e2c'], ['#1f6fd6', '#ff6fa5']]),
  }));
  show(8, (c, t) => {
    c.globalAlpha = swell(t, 8, 0.8);
    list.forEach((k) => {
      const x = k.x + ((width + 480) / 8) * t;
      const y = k.y + Math.sin(t * 1.8 + k.phase) * 22;
      c.save();
      c.translate(x, y);
      c.strokeStyle = 'rgba(255,255,255,0.45)';
      c.lineWidth = 0.8;
      c.beginPath();
      c.moveTo(0, 14 * k.size);
      c.quadraticCurveTo(-50, 110, -130, 190);
      c.stroke();
      c.rotate(0.25 + Math.sin(t * 2.4 + k.phase) * 0.16);
      c.scale(k.size, k.size);
      [-1, 1].forEach((side, i) => {
        c.fillStyle = k.colors[i];
        c.beginPath();
        c.moveTo(0, -18);
        c.lineTo(side * 15, 0);
        c.lineTo(0, 20);
        c.fill();
      });
      c.strokeStyle = k.colors[0];
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(0, 20);
      c.quadraticCurveTo(9 + Math.sin(t * 7 + k.phase) * 6, 34, 0, 46);
      c.quadraticCurveTo(-9 - Math.sin(t * 7 + k.phase) * 6, 56, 0, 64);
      c.stroke();
      c.restore();
    });
    c.globalAlpha = 1;
  });
}

export function festivalSurprise(id: FestivalId, when: SkyTime): void {
  if (id === 'shakrain') {
    if (when === 'day' || when === 'dawn') kites();
    else [0, 0.5, 1.1, 1.6, 2.4, 3, 3.3].forEach(rocket);
  } else if (id === 'boishakh') {
    fall(130, () => ({ look: 'grain', color: pick(['#e3262f', '#ffffff', '#ffd23f']), size: random(9, 14) }));
  } else if (id === 'falgun') {
    for (let i = 0; i < 16; i++) {
      puff(random(20, window.innerWidth - 20), random(window.innerHeight * 0.1, window.innerHeight * 0.85), pick(ABIR), random(80, 150), random(0, 2.4));
    }
    fall(60, () => ({ look: 'marigold', size: random(13, 21) }));
  } else {
    surprise('late-autumn');
    fall(90, () => ({ look: 'grain', color: pick(['#ffe08a', '#f2c04a']), size: random(8, 13) }));
  }
}
