// The painted card on the home screen is a window, and each season does its own
// thing with it. Winter ice sheets the whole window until the finger cracks
// it open and the pieces fall. Monsoon rain runs, merges, and a swipe clears it.
// Autumn leaves stick to the glass until
// a tap shakes them loose. Summer glass shimmers in the heat and flashes when
// touched. A bird sits on the spring sill. Now and then a visitor crosses any window,
// once a day, and a tap catches it.
import type { SeasonId } from '../app/season.ts';
import { h } from './dom.ts';
import { burst, random } from './fx.ts';
import { motionAllowed } from './weather.ts';
import { toast } from './widgets.ts';

type Point = (clientX: number, clientY: number, first: boolean) => void;

/** Follows a finger, or a held mouse button, over an element. */
function follow(el: HTMLElement, point: Point, release?: () => void): () => void {
  let touched = 0; // a touch is followed by made-up mouse events
  const touch = (event: TouchEvent) => {
    touched = Date.now();
    if (event.type === 'touchmove') event.preventDefault();
    const at = event.changedTouches[0];
    point(at.clientX, at.clientY, event.type === 'touchstart');
  };
  const touchEnd = () => {
    touched = Date.now();
    if (release) release();
  };
  const drag = (event: MouseEvent) => point(event.clientX, event.clientY, false);
  const up = () => {
    window.removeEventListener('mousemove', drag);
    window.removeEventListener('mouseup', up);
    if (release) release();
  };
  const down = (event: MouseEvent) => {
    if (Date.now() - touched < 800) return;
    event.preventDefault();
    point(event.clientX, event.clientY, true);
    window.addEventListener('mousemove', drag);
    window.addEventListener('mouseup', up);
  };
  el.addEventListener('touchstart', touch);
  el.addEventListener('touchmove', touch);
  el.addEventListener('touchend', touchEnd);
  el.addEventListener('mousedown', down);
  return () => {
    up();
    el.removeEventListener('touchstart', touch);
    el.removeEventListener('touchmove', touch);
    el.removeEventListener('touchend', touchEnd);
    el.removeEventListener('mousedown', down);
  };
}

interface Drop {
  x: number;
  y: number;
  r: number;
  speed: number; // 0 while the drop is stuck to the glass
  dead?: boolean; // merged into another drop
}

interface Leaf {
  x: number;
  y: number;
  size: number;
  angle: number;
  color: string;
  speed: number; // 0 while the leaf is stuck
  sway: number;
  until: number; // when a stuck leaf may let go
}

interface Visitor {
  kind: string;
  name: string;
  x: number;
  y: number;
  vx: number;
  phase: number;
  left: number; // seconds it will stay
}

interface Shard {
  pts: Array<[number, number]>; // around its own centre
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  age: number;
  life: number;
  delay: number; // neighbours let go a beat after the blow that shook them
  steam?: boolean; // vapour off the smelter, not a piece of ice
}

type ToolId = 'axe' | 'hammer' | 'torch';

interface Strike {
  x: number;
  y: number;
  at: number;
  hit: boolean; // whether the axe has landed yet
  power: number; // 0.35 for a tap, up to 1 held to full charge
  tool: ToolId;
}

interface CrackLine {
  pts: Array<[number, number]>;
  w: number; // width weight
  a: number; // strength
}

function layer(width: number, height: number): CanvasRenderingContext2D {
  const el = document.createElement('canvas');
  el.width = width;
  el.height = height;
  return el.getContext('2d') as CanvasRenderingContext2D;
}

function disc(c: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string): void {
  c.fillStyle = fill;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}

/** A soft spot made of flat rings, so it reads as breath rather than a gradient. */
function breathSpot(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  for (let i = 0; i < 4; i++) disc(c, x, y, r * (1 - i * 0.2), color);
}

/** A fern of frost: a stem reaching inward with barbs sweeping back from it. */
function dendrite(c: CanvasRenderingContext2D, x: number, y: number, a: number, len: number): void {
  const ex = x + Math.cos(a) * len;
  const ey = y + Math.sin(a) * len;
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(ex, ey);
  [0.3, 0.5, 0.7, 0.88].forEach((t) => {
    const px = x + (ex - x) * t;
    const py = y + (ey - y) * t;
    const barb = len * 0.3 * (1 - t * 0.45);
    c.moveTo(px, py);
    c.lineTo(px + Math.cos(a + 0.75) * barb, py + Math.sin(a + 0.75) * barb);
    c.moveTo(px, py);
    c.lineTo(px + Math.cos(a - 0.75) * barb, py + Math.sin(a - 0.75) * barb);
  });
  c.stroke();
}

/** A complete sheet of window ice: milky blooms, fern frost creeping in from
 *  the edges, trapped bubbles and a few scratches. */
function frostSheet(c: CanvasRenderingContext2D, width: number, height: number): void {
  const g = c.createLinearGradient(0, 0, width, height);
  g.addColorStop(0, 'rgba(205,240,252,0.62)');
  g.addColorStop(0.5, 'rgba(148,214,245,0.58)');
  g.addColorStop(1, 'rgba(196,236,251,0.64)');
  c.fillStyle = g;
  c.fillRect(0, 0, width, height);
  for (let i = 0; i < 26; i++) breathSpot(c, random(0, width), random(0, height), random(20, 64), 'rgba(255,255,255,0.10)');
  // Frost gathers thickest in the corners, where the cold gets in first.
  [[0, 0], [width, 0], [0, height], [width, height]].forEach(([cx, cy]) => {
    const rg = c.createRadialGradient(cx, cy, 0, cx, cy, Math.max(width, height) * 0.55);
    rg.addColorStop(0, 'rgba(255,255,255,0.40)');
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = rg;
    c.fillRect(0, 0, width, height);
  });
  c.strokeStyle = 'rgba(255,255,255,0.55)';
  c.lineWidth = 1;
  for (let i = 0; i < 40; i++) {
    const edge = Math.floor(random(0, 4));
    const along = random(0, 1);
    const depth = random(24, 90);
    if (edge === 0) dendrite(c, along * width, 0, Math.PI / 2 + random(-0.5, 0.5), depth);
    else if (edge === 1) dendrite(c, along * width, height, -Math.PI / 2 + random(-0.5, 0.5), depth);
    else if (edge === 2) dendrite(c, 0, along * height, random(-0.5, 0.5), depth);
    else dendrite(c, width, along * height, Math.PI + random(-0.5, 0.5), depth);
  }
  c.strokeStyle = 'rgba(255,255,255,0.35)';
  for (let i = 0; i < 70; i++) {
    c.beginPath();
    c.arc(random(0, width), random(0, height), random(0.7, 2.6), 0, Math.PI * 2);
    c.stroke();
  }
  c.strokeStyle = 'rgba(255,255,255,0.28)';
  for (let i = 0; i < 6; i++) {
    const x = random(0, width);
    const y = random(0, height);
    const a = random(0, Math.PI * 2);
    const len = random(30, 90);
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    c.stroke();
  }
  // Deep water under the surface: soft darker blooms the light falls into.
  for (let i = 0; i < 12; i++) {
    const bx = random(0, width);
    const by = random(0, height);
    const br = random(40, 110);
    const bg = c.createRadialGradient(bx, by, 0, bx, by, br);
    bg.addColorStop(0, 'rgba(64,140,200,0.13)');
    bg.addColorStop(1, 'rgba(64,140,200,0)');
    c.fillStyle = bg;
    c.fillRect(bx - br, by - br, br * 2, br * 2);
  }
  // Frozen drip trails running down.
  c.strokeStyle = 'rgba(255,255,255,0.16)';
  c.lineWidth = 2;
  for (let i = 0; i < 9; i++) {
    const dx0 = random(0, width);
    const dy0 = random(0, height * 0.5);
    c.beginPath();
    c.moveTo(dx0, dy0);
    c.lineTo(dx0 + random(-3, 3), dy0 + random(30, 90));
    c.stroke();
  }
  // Hairline cracks already in the sheet, waiting for a blow.
  c.strokeStyle = 'rgba(255,255,255,0.20)';
  c.lineWidth = 0.8;
  for (let i = 0; i < 7; i++) {
    let px = random(0, width);
    let py = random(0, height);
    let a = random(0, Math.PI * 2);
    c.beginPath();
    c.moveTo(px, py);
    for (let k = 0; k < 5; k++) {
      a += random(-0.4, 0.4);
      px += Math.cos(a) * random(8, 20);
      py += Math.sin(a) * random(8, 20);
      c.lineTo(px, py);
    }
    c.stroke();
  }
  // Glints where the light catches the surface.
  c.strokeStyle = 'rgba(255,255,255,0.65)';
  c.lineWidth = 1;
  for (let i = 0; i < 16; i++) {
    const gx2 = random(0, width);
    const gy2 = random(0, height);
    const gr = random(1.6, 3.6);
    c.beginPath();
    c.moveTo(gx2 - gr, gy2);
    c.lineTo(gx2 + gr, gy2);
    c.moveTo(gx2, gy2 - gr);
    c.lineTo(gx2, gy2 + gr);
    c.stroke();
  }
  // A cold vignette darkening toward the frame.
  const vg = c.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.35, width / 2, height / 2, Math.max(width, height) * 0.75);
  vg.addColorStop(0, 'rgba(25,80,135,0)');
  vg.addColorStop(1, 'rgba(25,80,135,0.20)');
  c.fillStyle = vg;
  c.fillRect(0, 0, width, height);
}

/** Today's date as a key, so a visitor comes once a day. */
function today(): string {
  const d = new Date();
  return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
}

function readStore(key: string): any {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch (error) {
    return null;
  }
}

function writeStore(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    // Private browsing can refuse storage; the visitor just is not counted.
  }
}

/** The visitor each season brings to the window. */
const VISITORS: { [id in SeasonId]: { kind: string; name: string } } = {
  summer: { kind: 'firefly', name: 'Firefly' },
  monsoon: { kind: 'frog', name: 'Frog' },
  autumn: { kind: 'moth', name: 'Moth' },
  'late-autumn': { kind: 'dragonfly', name: 'Dragonfly' },
  winter: { kind: 'snowflake', name: 'Snowflake' },
  spring: { kind: 'butterfly', name: 'Butterfly' },
};

/** A tap on the window, or a press and hold: the handler is told which. */
function pane(host: HTMLElement, before: Node, season: SeasonId): () => void {
  const width = host.offsetWidth;
  const height = host.offsetHeight;
  if (!width || !height) return () => {};
  const canvas = h('canvas', { class: 'glass', 'aria-hidden': 'true' });
  canvas.width = width;
  canvas.height = height;
  const hintText: { [id in SeasonId]?: string } = {
    winter: 'Choose a tool — tap or hold to break the ice',
    monsoon: 'Wipe the rain off with your finger',
    autumn: 'Tap a leaf to shake it loose',
    spring: 'Tap the bird',
  };
  const hint = h('div', { class: 'hint' }, hintText[season] || '');
  if (!hintText[season]) hint.className = 'hint gone';
  host.insertBefore(canvas, before);
  host.appendChild(hint);
  let tool: ToolId = 'axe';
  let toolsEl: HTMLElement | null = null;
  if (season === 'winter') {
    const box = h('div', { class: 'glass-tools' });
    toolsEl = box;
    const tools: Array<[ToolId, string, string]> = [
      ['axe', 'Axe', '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 3.5c3 .8 5.2 3 6 6l-4.8 1.6-1.6-4.7z" fill="currentColor" stroke="none"/><path d="M13.8 6.8L5 20"/><path d="M8.5 12.5l2.2 2.2"/></svg>'],
      ['hammer', 'Hammer', '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2.5h9v5H9z" fill="currentColor" stroke="none"/><path d="M13.5 7.5L6 20"/><path d="M6 20l-2 1.5"/></svg>'],
      ['torch', 'Smelter', '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.5c.8 3-2.2 4.6-2.2 7.3a4.4 4.4 0 0 0 8.8 0c0-1.8-.7-3-1.4-4.4-.4 1.2-1.1 2-2.2 2.4.4-2.2-.7-4.6-3-5.3z" fill="currentColor" stroke="none"/></svg>'],
    ];
    tools.forEach(([id, label, svg]) => {
      const btn = h('button', { class: 'glass-tool' + (id === tool ? ' on' : ''), 'aria-label': label, title: label }) as HTMLButtonElement;
      btn.innerHTML = svg;
      btn.addEventListener('click', () => {
        tool = id;
        const all = toolsEl ? toolsEl.querySelectorAll('.glass-tool') : [];
        all.forEach((el) => el.classList.toggle('on', el === btn));
      });
      toolsEl.appendChild(btn);
    });
    const swallow = (e: Event) => e.stopPropagation();
    box.addEventListener('mousedown', swallow);
    box.addEventListener('touchstart', swallow);
    box.addEventListener('pointerdown', swallow);
    host.appendChild(box);
  }
  const c = canvas.getContext('2d') as CanvasRenderingContext2D;
  const animate = motionAllowed();
  const misted = season === 'winter' || season === 'monsoon';

  // Monsoon rain is a film the finger wipes away; winter is a sheet of ice
  // the finger cracks open (kept whole in iceFull so it can freeze back).
  const mist = layer(width, height);
  const ice = layer(width, height);
  const iceFull = layer(width, height);
  if (season === 'winter') {
    frostSheet(ice, width, height);
    iceFull.drawImage(ice.canvas, 0, 0);
  } else if (season === 'monsoon') {
    mist.fillStyle = 'rgba(150,178,198,0.3)';
    mist.fillRect(0, 0, width, height);
  }
  const wiped = layer(width, height); // where the finger has been
  const crackInk = layer(width, height); // cracks, masked onto the ice that remains
  const shards: Shard[] = [];
  const strikes: Strike[] = [];
  // The sheet as the frame feels it: cells pinned to the border hold the rest
  // up; a patch left with no path to the frame lets go and falls.
  const CELL = 14;
  const COLS = Math.ceil(width / CELL);
  const ROWS = Math.ceil(height / CELL);
  const solid = new Uint8Array(COLS * ROWS).fill(1);
  const freeze = new Float32Array(COLS * ROWS).fill(1);
  let charging: { x: number; y: number; at: number; fired: boolean } | null = null;
  const chargeTime = () => (tool === 'hammer' ? 1200 : 900);
  const swingSpan = (s: Strike) => (s.tool === 'hammer' ? 820 : 640) - 180 * s.power;
  const radiusFor = (t: ToolId, p: number) => (34 + 26 * p) * (t === 'hammer' ? 1.45 : 1);
  let brokenAt = 0;
  let reicing = false;
  let reiceT = 0;
  const MELT_AT = Math.max(10, Math.floor(COLS * ROWS * 0.35));
  const rings: Array<{ x: number; y: number; at: number; power: number }> = [];
  let shakeAt = 0;
  let shakePow = 0;

  const drops: Drop[] = [];
  const newDrop = (): Drop => ({ x: random(0, width), y: random(0, height), r: random(1.5, 4.2), speed: 0 });
  if (season === 'monsoon') for (let i = 0; i < 80; i++) drops.push(newDrop());

  // Autumn: leaves that catch on the glass.
  const leaves: Leaf[] = [];
  const LEAF_COLORS = ['#c7682a', '#d9a22a', '#9c3f1d', '#b9562a'];
  const newLeaf = (y: number): Leaf => ({
    x: random(width * 0.05, width * 0.95),
    y,
    size: random(9, 14),
    angle: random(0, Math.PI * 2),
    color: LEAF_COLORS[Math.floor(random(0, LEAF_COLORS.length))],
    speed: 0,
    sway: random(0, Math.PI * 2),
    until: Date.now() + random(4000, 16000),
  });
  if (season === 'autumn') for (let i = 0; i < 6; i++) leaves.push(newLeaf(random(height * 0.05, height * 0.6)));

  // Summer: a glint that crosses the glass now and then, and a flash where it is touched.
  let glintAt = Date.now() + 2500;
  let glint = -1; // progress across the glass, or -1 when none
  const flashes: Array<{ x: number; y: number; age: number }> = [];

  // Spring: a bird on the sill, which flies off when tapped and comes back.
  const sill = { x: width * 0.8, y: height - 16 };
  const bird = { x: sill.x, y: sill.y, flyUntil: 0, flying: false };

  // A visitor, once a day.
  const visitor: { current: Visitor | null } = { current: null };
  const visitKey = 'p2pawn.visit';
  let visitTimer = 0;
  if (readStore(visitKey) !== today()) {
    visitTimer = window.setTimeout(() => {
      if (!canvas.parentNode) return;
      const base = VISITORS[season];
      const fromLeft = Math.random() < 0.5;
      visitor.current = {
        kind: base.kind,
        name: base.name,
        x: fromLeft ? -20 : width + 20,
        y: random(height * 0.25, height * 0.7),
        vx: (fromLeft ? 1 : -1) * random(26, 38),
        phase: random(0, 6),
        left: 9,
      };
      writeStore(visitKey, today());
    }, random(4000, 14000));
  }


  function paint(): void {
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, width, height);
    if (season === 'winter' && shakePow > 0) {
      const age = Date.now() - shakeAt;
      if (age < 170) {
        const k = (1 - age / 170) * 2.4 * shakePow;
        c.translate((Math.random() - 0.5) * 2 * k, (Math.random() - 0.5) * 2 * k);
      } else shakePow = 0;
    }
    if (season === 'winter') {
      c.drawImage(ice.canvas, 0, 0);
      shards.forEach(paintShard);
      rings.forEach(paintRing);
      paintFrame();
      strikes.forEach(paintAxe);
      paintCharge();
    } else if (misted) {
      c.drawImage(mist.canvas, 0, 0);
      c.globalCompositeOperation = 'destination-out';
      c.drawImage(wiped.canvas, 0, 0);
      c.globalCompositeOperation = 'source-over';
    }
    if (season === 'summer') paintShimmer();
    if (season === 'autumn') leaves.forEach(paintLeaf);
    if (season === 'spring') paintBird();
    flashes.forEach(paintFlash);
    if (visitor.current) paintVisitor(visitor.current);
    drops.forEach(paintDrop);
  }

  function paintDrop(drop: Drop): void {
    if (drop.speed) {
      // The faster it runs, the longer the trail it leaves on the glass.
      c.strokeStyle = 'rgba(215,236,248,0.3)';
      c.lineWidth = drop.r;
      c.beginPath();
      c.moveTo(drop.x, drop.y - Math.min(30, 6 + drop.speed * 4));
      c.lineTo(drop.x, drop.y);
      c.stroke();
    }
    c.save();
    c.translate(drop.x, drop.y);
    c.scale(1, drop.speed ? 1.25 : 0.78); // a stuck drop is a flat dome; a running one stretches
    disc(c, 0, 0, drop.r, 'rgba(200,228,245,0.4)');
    c.strokeStyle = 'rgba(255,255,255,0.6)';
    c.lineWidth = 0.8;
    c.beginPath();
    c.arc(0, 0, drop.r, 0.2, Math.PI - 0.2);
    c.stroke();
    disc(c, -drop.r * 0.3, -drop.r * 0.35, drop.r * 0.3, 'rgba(255,255,255,0.95)');
    c.restore();
  }

  function paintLeaf(leaf: Leaf): void {
    c.save();
    c.translate(leaf.x, leaf.y);
    c.rotate(leaf.angle + Math.sin(leaf.sway) * 0.15);
    c.fillStyle = leaf.color;
    c.beginPath();
    c.moveTo(0, -leaf.size);
    c.quadraticCurveTo(leaf.size * 0.7, 0, 0, leaf.size);
    c.quadraticCurveTo(-leaf.size * 0.7, 0, 0, -leaf.size);
    c.fill();
    c.strokeStyle = 'rgba(60,30,10,0.45)';
    c.lineWidth = 0.9;
    c.beginPath();
    c.moveTo(0, -leaf.size * 0.8);
    c.lineTo(0, leaf.size * 0.8);
    c.stroke();
    c.restore();
  }

  function paintShimmer(): void {
    // Heat over the bottom of the glass: a few faint wavy lines that move.
    const t = Date.now() / 1000;
    for (let row = 0; row < 3; row++) {
      const y = height * (0.72 + row * 0.08);
      c.strokeStyle = 'rgba(255,255,255,0.1)';
      c.lineWidth = 1;
      c.beginPath();
      for (let x = 0; x <= width; x += 6) {
        const wave = Math.sin(x * 0.07 + t * 2 + row) * 2.2;
        if (x === 0) c.moveTo(x, y + wave);
        else c.lineTo(x, y + wave);
      }
      c.stroke();
    }
    if (glint >= 0) {
      // A diagonal band of light crossing the glass.
      const x = -width * 0.3 + glint * width * 1.6;
      c.save();
      c.translate(x, 0);
      c.rotate(-0.35);
      c.fillStyle = 'rgba(255,255,255,0.16)';
      c.fillRect(-18, -height, 36, height * 3);
      c.restore();
    }
  }

  function paintFlash(flash: { x: number; y: number; age: number }): void {
    const reach = 10 + flash.age * 120;
    const alpha = 0.5 * (1 - flash.age / 0.6);
    c.strokeStyle = 'rgba(255,247,220,' + alpha + ')';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(flash.x, flash.y, reach, 0, Math.PI * 2);
    c.stroke();
  }

  /** A small bird on the sill: a body, a head, a beak and a tail. */
  function paintBird(): void {
    const bob = bird.flying ? 0 : Math.sin(Date.now() / 900) * 0.8;
    const x = bird.x;
    const y = bird.y + bob;
    c.save();
    c.translate(x, y);
    c.fillStyle = '#3d4450';
    c.beginPath();
    c.moveTo(-6, -4);
    c.quadraticCurveTo(-2, -15, 6, -10);
    c.quadraticCurveTo(10, -5, 4, 0);
    c.quadraticCurveTo(-2, 1, -6, -4);
    c.fill();
    disc(c, 8, -13, 4.2, '#3d4450');
    c.fillStyle = '#e0a03a';
    c.beginPath();
    c.moveTo(11.5, -14);
    c.lineTo(16, -12.5);
    c.lineTo(11.5, -11);
    c.fill();
    disc(c, 9.5, -14, 0.8, '#ffffff');
    c.fillStyle = '#3d4450';
    c.beginPath();
    c.moveTo(-6, -4);
    c.lineTo(-15, -2);
    c.lineTo(-7, 0);
    c.fill();
    c.strokeStyle = '#3d4450';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(-1, 0);
    c.lineTo(-1, 4);
    c.moveTo(3, 0);
    c.lineTo(3, 4);
    c.stroke();
    c.restore();
  }

  /** A visitor drawn with a few flat shapes, each kind a little different. */
  function paintVisitor(v: Visitor): void {
    const x = v.x;
    const y = v.y + Math.sin(v.phase + v.x * 0.02) * 6;
    c.save();
    c.translate(x, y);
    if (v.kind === 'firefly') {
      const pulse = 0.5 + 0.5 * Math.sin(Date.now() / 180);
      disc(c, 0, 0, 9 + pulse * 3, 'rgba(255,236,120,' + 0.18 * pulse + ')');
      disc(c, 0, 0, 3, 'rgba(255,244,170,' + (0.6 + pulse * 0.4) + ')');
    } else if (v.kind === 'frog') {
      disc(c, 0, 2, 9, '#5f9a4a');
      disc(c, -5, -5, 3.5, '#7fbf62');
      disc(c, 5, -5, 3.5, '#7fbf62');
      disc(c, -5, -5, 1.4, '#1d2a14');
      disc(c, 5, -5, 1.4, '#1d2a14');
    } else if (v.kind === 'moth') {
      c.fillStyle = '#8a6a4a';
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(-11, -7);
      c.lineTo(-8, 3);
      c.closePath();
      c.moveTo(0, 0);
      c.lineTo(11, -7);
      c.lineTo(8, 3);
      c.closePath();
      c.fill();
      disc(c, 0, 0, 1.6, '#3b2618');
    } else if (v.kind === 'dragonfly') {
      c.strokeStyle = 'rgba(120,200,220,0.8)';
      c.lineWidth = 0.9;
      c.beginPath();
      c.moveTo(-10, -3);
      c.lineTo(10, -3);
      c.moveTo(-10, 2);
      c.lineTo(10, 2);
      c.stroke();
      c.strokeStyle = '#2f6f7a';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(-7, 0);
      c.lineTo(7, 0);
      c.stroke();
    } else if (v.kind === 'snowflake') {
      c.strokeStyle = 'rgba(255,255,255,0.95)';
      c.lineWidth = 1.2;
      for (let i = 0; i < 6; i++) {
        c.rotate(Math.PI / 3);
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(0, -7);
        c.moveTo(0, -4);
        c.lineTo(-2, -6);
        c.moveTo(0, -4);
        c.lineTo(2, -6);
        c.stroke();
      }
    } else {
      // Butterfly: two wings, each a blob of yellow.
      c.fillStyle = '#ffcf3a';
      [-1, 1].forEach((side) => {
        c.beginPath();
        c.moveTo(0, 0);
        c.bezierCurveTo(side * 9, -10, side * 14, -2, side * 8, 2);
        c.bezierCurveTo(side * 6, 5, side * 2, 4, 0, 1);
        c.fill();
      });
      disc(c, 0, 0, 1, '#3b2618');
    }
    c.restore();
  }

  function catchVisitor(v: Visitor): void {
    visitor.current = null;
    const stats = readStore('p2pawn.visitors') || { total: 0, seasons: {} };
    stats.total = (stats.total || 0) + 1;
    stats.seasons = stats.seasons || {};
    stats.seasons[season] = (stats.seasons[season] || 0) + 1;
    writeStore('p2pawn.visitors', stats);
    toast('Caught today\u2019s visitor: ' + v.name);
    const box = canvas.getBoundingClientRect();
    burst(season, box.left + v.x, box.top + v.y, 0.6);
  }

  function stepVisitor(v: Visitor, dt: number): void {
    v.x += v.vx * dt;
    v.phase += dt * 2;
    v.left -= dt;
    if (v.left <= 0 || v.x < -40 || v.x > width + 40) visitor.current = null;
  }

  function nearest(x: number, y: number, reach: number): number {
    let best = -1;
    let bestDistance = reach;
    leaves.forEach((leaf, i) => {
      const d = Math.sqrt((leaf.x - x) * (leaf.x - x) + (leaf.y - y) * (leaf.y - y));
      if (d < bestDistance) {
        best = i;
        bestDistance = d;
      }
    });
    return best;
  }

  let frame = 0;
  let last = 0;
  let idle = 0; // ticks since the last wipe
  function tick(time: number): void {
    frame = window.requestAnimationFrame(tick);
    if (time - last < 45) return;
    const dt = Math.min(0.1, (time - last) / 1000 || 0.045);
    last = time;
    const now = Date.now();
    let changed = true;

    if (season === 'winter') {
      // The sheet is never allowed to heal while any of it still stands.
      // Broken scraps melt away on their own (broken ice melts fast), the
      // bare window shows for a few seconds, then the cold takes it back
      // all at once, freezing in from the frame.
      let counted = 0;
      for (let i = 0; i < solid.length; i++) counted += solid[i];
      if (reicing) {
        reiceT = Math.min(1, reiceT + dt / 0.9);
        ice.clearRect(0, 0, width, height);
        const maxD = Math.max(1, Math.min(COLS, ROWS) / 2);
        for (let i = 0; i < solid.length; i++) {
          const cx = i % COLS;
          const cy = (i / COLS) | 0;
          const edgeDist = Math.min(cx, cy, COLS - 1 - cx, ROWS - 1 - cy);
          const local = Math.max(0, Math.min(1, (reiceT - (edgeDist / (maxD + 1)) * 0.75) / 0.25));
          if (local <= 0) {
            solid[i] = 0;
            freeze[i] = 0;
            continue;
          }
          solid[i] = local >= 1 ? 1 : solid[i];
          freeze[i] = local >= 1 ? 1 : 0;
          ice.globalAlpha = local;
          ice.drawImage(iceFull.canvas, cx * CELL, cy * CELL, CELL, CELL, cx * CELL, cy * CELL, CELL, CELL);
        }
        ice.globalAlpha = 1;
        if (reiceT >= 1) {
          reicing = false;
          brokenAt = 0;
          solid.fill(1);
          freeze.fill(1);
        }
      } else if (counted === 0) {
        if (!brokenAt) brokenAt = now;
        else if (now - brokenAt >= 5500) {
          reicing = true;
          reiceT = 0;
          brokenAt = 0;
          ice.clearRect(0, 0, width, height);
        }
      } else {
        brokenAt = 0;
        if (counted <= MELT_AT) meltStep(dt);
      }
      for (let i = rings.length - 1; i >= 0; i--) if (now - rings[i].at > 340) rings.splice(i, 1);
      for (let i = shards.length - 1; i >= 0; i--) {
        const s = shards[i];
        if (s.delay > 0) {
          s.delay -= dt;
        } else {
          s.vy += 520 * dt;
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.rot += s.vr * dt;
          s.age += dt;
        }
        if (s.age > s.life || s.y > height + 50) shards.splice(i, 1);
      }
      if (charging && tool === 'torch') heatIce(dt);
      else if (charging && !charging.fired && now - charging.at >= chargeTime()) fireStrike(1);
      for (let i = strikes.length - 1; i >= 0; i--) {
        const s = strikes[i];
        const t = (now - s.at) / swingSpan(s);
        if (t >= 0.5 && !s.hit) {
          s.hit = true;
          breakIce(s.x, s.y, radiusFor(s.tool, s.power), s.power);
        }
        if (t > 1) strikes.splice(i, 1);
      }
    } else if (misted && idle < 500) {
      idle++;
      // The mist creeps back: each step keeps a little less of the wipe.
      wiped.globalCompositeOperation = 'destination-out';
      wiped.fillStyle = 'rgba(0,0,0,' + (idle > 30 ? 0.035 : 0) + ')';
      wiped.fillRect(0, 0, width, height);
      wiped.globalCompositeOperation = 'source-over';
    }

    // Drops run down under gravity: monsoon rain runs and merges.
    if (misted) {
      if (season === 'monsoon') {
        if (drops.length < 90 && Math.random() < 0.5) drops.push(newDrop());
        // A stuck drop lets go now and then.
        if (Math.random() < 0.04 && drops.length) {
          const drop = drops[Math.floor(Math.random() * drops.length)];
          if (!drop.speed) {
            drop.speed = 0.6;
            drop.r = Math.max(drop.r, 2.6);
          }
        }
      }
      // Gravity: a drop gathers speed as it runs, and a heavier drop runs faster.
      drops.forEach((drop) => {
        if (!drop.speed) return;
        drop.speed = Math.min(drop.speed + 0.22 * (drop.r / 3), 4 + drop.r * 1.1);
        drop.x += Math.sin(drop.y * 0.05) * 0.15; // a little wander as it goes
        drop.y += drop.speed;
        if (Math.random() < 0.006) drop.speed = 0; // it catches on the glass
      });
      // Drops that meet join up: the lower one stays and takes the other's water.
      for (let i = 0; i < drops.length; i++) {
        for (let j = i + 1; j < drops.length; j++) {
          const a = drops[i];
          const b = drops[j];
          if (a.dead || b.dead) continue;
          const reach = (a.r + b.r) * 0.85;
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          if (dx * dx + dy * dy > reach * reach) continue;
          const low = a.y > b.y ? a : b;
          const other = low === a ? b : a;
          low.r = Math.min(9, Math.sqrt(a.r * a.r + b.r * b.r));
          low.speed = Math.max(low.speed, other.speed * 0.7);
          other.dead = true;
        }
      }
      for (let i = drops.length - 1; i >= 0; i--) {
        if (drops[i].dead || drops[i].y > height + 6) drops.splice(i, 1);
      }
    }

    if (season === 'autumn') {
      leaves.forEach((leaf, i) => {
        if (!leaf.speed && now > leaf.until) {
          leaf.speed = random(14, 22); // it lets go and slides down the glass
        }
        if (leaf.speed) {
          leaf.y += leaf.speed * dt;
          leaf.sway += dt * 1.4;
          leaf.x += Math.sin(leaf.sway) * 0.4;
          if (Math.random() < 0.01) leaf.speed = 0; // it catches again
        }
        if (leaf.y > height + 20) leaves[i] = newLeaf(random(height * 0.05, height * 0.3));
      });
    }

    if (season === 'summer') {
      if (glint < 0 && now > glintAt) glint = 0;
      if (glint >= 0) {
        glint += dt / 2.6;
        if (glint > 1) {
          glint = -1;
          glintAt = now + random(7000, 12000);
        }
      }
    }

    if (season === 'spring') {
      if (bird.flying) {
        // Off the top right, then back to the sill.
        if (now < bird.flyUntil) {
          bird.x += 160 * dt;
          bird.y -= 110 * dt;
        } else {
          bird.x += (sill.x - bird.x) * Math.min(1, dt * 2.2);
          bird.y += (sill.y - bird.y) * Math.min(1, dt * 2.2);
          if (Math.abs(bird.x - sill.x) < 0.5 && Math.abs(bird.y - sill.y) < 0.5) {
            bird.flying = false;
            bird.x = sill.x;
            bird.y = sill.y;
          }
        }
      }
    }

    flashes.forEach((flash) => (flash.age += dt));
    for (let i = flashes.length - 1; i >= 0; i--) if (flashes[i].age > 0.6) flashes.splice(i, 1);

    if (visitor.current) stepVisitor(visitor.current, dt);
    if (changed) paint();
  }

  let from: { x: number; y: number } | null = null;

  /** A jagged ring of points around (x, y): the outline of a piece breaking out. */
  function blobPoints(x: number, y: number, r: number): Array<[number, number]> {
    const pts: Array<[number, number]> = [];
    const n = 7 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const rr = r * random(0.55, 1.15);
      pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]);
    }
    return pts;
  }

  /** The crack web of a blow, grown fresh every time so no two hits split
   *  the same way: radial mains that wander, curve and fork, concentric
   *  stress rings whole or broken into arcs, hairline micro-cracks through
   *  the stressed area, a runner racing for the nearest frame edge, and a
   *  tiny star at every satellite chip. One blow in four leans lightning:
   *  long, sharply zigzagging mains with no rings at all. */
  function crackWeb(x: number, y: number, reach: number, power: number, satellites: Array<[number, number]>): CrackLine[] {
    const lines: CrackLine[] = [];
    const walk = (sx: number, sy: number, a0: number, len: number, segs: number, jit: number, drift: number): Array<[number, number]> => {
      const pts: Array<[number, number]> = [[sx, sy]];
      let a = a0;
      let px = sx;
      let py = sy;
      for (let s = 0; s < segs; s++) {
        a += random(-jit, jit) + drift;
        px += Math.cos(a) * (len / segs);
        py += Math.sin(a) * (len / segs);
        pts.push([px, py]);
      }
      return pts;
    };
    const lightning = Math.random() < 0.25;
    const mains = Math.max(5, Math.round(5 + Math.random() * 4 + power * 3));
    const jitter = lightning ? random(0.45, 0.65) : random(0.2, 0.42);
    const lengthK = lightning ? random(2.0, 2.7) : random(1.5, 2.1);
    for (let i = 0; i < mains; i++) {
      const a0 = (i / mains) * Math.PI * 2 + random(-0.3, 0.3);
      const len = reach * lengthK * random(0.55, 1.15);
      const segs = 4 + Math.floor(Math.random() * 3);
      const drift = random(-0.13, 0.13);
      const pts = walk(x, y, a0, len, segs, jitter, drift);
      lines.push({ pts, w: random(0.85, 1.25), a: random(0.75, 1) });
      const forks = Math.floor(Math.random() * 3);
      for (let f = 0; f < forks; f++) {
        const at = 1 + Math.floor(Math.random() * (pts.length - 2));
        if (at < 1 || at >= pts.length) continue;
        const dir = Math.atan2(pts[at][1] - pts[at - 1][1], pts[at][0] - pts[at - 1][0]) + (Math.random() < 0.5 ? -1 : 1) * random(0.45, 1.0);
        lines.push({ pts: walk(pts[at][0], pts[at][1], dir, len * random(0.18, 0.42), 3, jitter * 0.8, drift), w: random(0.45, 0.7), a: random(0.45, 0.75) });
      }
      if (Math.random() < 0.3 && pts.length > 4) {
        const at = 2 + Math.floor(Math.random() * 2);
        const dir = Math.atan2(pts[at][1] - pts[at - 1][1], pts[at][0] - pts[at - 1][0]) + (Math.random() < 0.5 ? -1 : 1) * random(0.5, 0.85);
        lines.push({ pts: walk(pts[at][0], pts[at][1], dir, len * random(0.4, 0.65), 3, jitter, drift), w: random(0.6, 0.85), a: random(0.6, 0.85) });
      }
    }
    const ringCount = lightning ? 0 : Math.floor(random(1, 4));
    for (let k = 0; k < ringCount; k++) {
      const rr = reach * (0.5 + k * random(0.4, 0.55));
      const phase = random(0, Math.PI * 2);
      const wobble = random(2, 5);
      const amp = random(0.06, 0.16);
      let seg: Array<[number, number]> = [];
      for (let i = 0; i <= 26; i++) {
        const a = (i / 26) * Math.PI * 2;
        const rad = rr * (1 + Math.sin(a * wobble + phase) * amp + random(-0.05, 0.05));
        if (Math.random() < 0.16) {
          if (seg.length > 1) lines.push({ pts: seg, w: random(0.4, 0.6), a: random(0.4, 0.65) });
          seg = [];
          continue;
        }
        seg.push([x + Math.cos(a) * rad, y + Math.sin(a) * rad * 0.92]);
      }
      if (seg.length > 1) lines.push({ pts: seg, w: random(0.4, 0.6), a: random(0.4, 0.65) });
    }
    const micros = 6 + Math.floor(Math.random() * 10);
    for (let i = 0; i < micros; i++) {
      const a = random(0, Math.PI * 2);
      const d = reach * random(0.3, 1.9);
      const pts = walk(x + Math.cos(a) * d, y + Math.sin(a) * d, random(0, Math.PI * 2), reach * random(0.15, 0.4), 2 + Math.floor(Math.random() * 2), 0.5, 0);
      lines.push({ pts, w: 0.35, a: random(0.25, 0.5) });
    }
    if (Math.random() < 0.6) {
      const edges = [x, width - x, y, height - y];
      const near = edges.indexOf(Math.min(edges[0], edges[1], edges[2], edges[3]));
      const toEdge = [Math.PI, 0, -Math.PI / 2, Math.PI / 2][near];
      lines.push({ pts: walk(x, y, toEdge + random(-0.25, 0.25), Math.max(width, height), 7, 0.22, random(-0.05, 0.05)), w: 0.8, a: random(0.55, 0.8) });
    }
    satellites.forEach(([sx, sy]) => {
      const star = 3 + Math.floor(Math.random() * 3);
      for (let i = 0; i < star; i++) {
        lines.push({ pts: walk(sx, sy, (i / star) * Math.PI * 2 + random(-0.4, 0.4), reach * random(0.3, 0.55), 3, 0.45, 0), w: 0.5, a: random(0.5, 0.8) });
      }
    });
    return lines;
  }

  function tracePath(c: CanvasRenderingContext2D, pts: Array<[number, number]>): void {
    c.beginPath();
    pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])));
    c.closePath();
  }

  function pointInPoly(px: number, py: number, pts: Array<[number, number]>): boolean {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0];
      const yi = pts[i][1];
      const xj = pts[j][0];
      const yj = pts[j][1];
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  /** Whatever the frame no longer holds up lets go all at once: a patch with
   *  no path of solid ice back to a border has nothing left to hang from. */
  function dropUnsupported(): void {
    const seen = new Uint8Array(solid.length);
    const stack: number[] = [];
    const reach = (i: number) => {
      if (solid[i] && !seen[i]) {
        seen[i] = 1;
        stack.push(i);
      }
    };
    for (let cx = 0; cx < COLS; cx++) {
      reach(cx);
      reach((ROWS - 1) * COLS + cx);
    }
    for (let cy = 0; cy < ROWS; cy++) {
      reach(cy * COLS);
      reach(cy * COLS + COLS - 1);
    }
    while (stack.length) {
      const i = stack.pop() as number;
      const cx = i % COLS;
      const cy = (i / COLS) | 0;
      if (cx > 0) reach(i - 1);
      if (cx < COLS - 1) reach(i + 1);
      if (cy > 0) reach(i - COLS);
      if (cy < ROWS - 1) reach(i + COLS);
    }
    for (let start = 0; start < solid.length; start++) {
      if (!solid[start] || seen[start]) continue;
      const cells: number[] = [];
      const flood = [start];
      seen[start] = 1;
      while (flood.length) {
        const i = flood.pop() as number;
        cells.push(i);
        solid[i] = 0;
        freeze[i] = 0;
        const cx = i % COLS;
        const cy = (i / COLS) | 0;
        const visit = (j: number) => {
          if (solid[j] && !seen[j]) {
            seen[j] = 1;
            flood.push(j);
          }
        };
        if (cx > 0) visit(i - 1);
        if (cx < COLS - 1) visit(i + 1);
        if (cy > 0) visit(i - COLS);
        if (cy < ROWS - 1) visit(i + COLS);
      }
      ice.save();
      ice.globalCompositeOperation = 'destination-out';
      ice.fillStyle = 'rgba(0,0,0,1)';
      cells.forEach((i) => {
        ice.fillRect(((i % COLS) * CELL) - 1, (((i / COLS) | 0) * CELL) - 1, CELL + 2, CELL + 2);
      });
      ice.restore();
      const drops = Math.min(3, cells.length);
      for (let k = 0; k < drops; k++) {
        const at = cells[Math.floor((k * (cells.length - 1)) / Math.max(1, drops - 1))];
        const cx = (at % COLS) * CELL + CELL / 2;
        const cy = (((at / COLS) | 0) * CELL) + CELL / 2;
        const pts = blobPoints(cx + random(-4, 4), cy + random(-4, 4), CELL * 1.5);
        const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
        const my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
        shards.push({
          pts: pts.map((p): [number, number] => [p[0] - mx, p[1] - my]),
          x: mx,
          y: my,
          vx: random(-20, 20),
          vy: random(0, 40),
          rot: random(0, Math.PI * 2),
          vr: random(-2, 2),
          age: 0,
          life: 1.8,
          delay: 0,
        });
      }
    }
  }

  /** Scraps of a broken sheet melt away: every exposed edge thins and gives
   *  way, front after front, until nothing is left standing. Broken ice
   *  does not last; only a whole sheet is strong. */
  function meltStep(dt: number): void {
    for (let i = 0; i < solid.length; i++) {
      if (!solid[i]) continue;
      const cx = i % COLS;
      const cy = (i / COLS) | 0;
      const edge = cx === 0 || cy === 0 || cx === COLS - 1 || cy === ROWS - 1 || !solid[i - 1] || !solid[i + 1] || !solid[i - COLS] || !solid[i + COLS];
      if (!edge) continue;
      if (freeze[i] >= 1) freeze[i] = 0;
      freeze[i] += dt * 3;
      ice.save();
      ice.globalCompositeOperation = 'destination-out';
      ice.fillStyle = 'rgba(0,0,0,0.35)';
      ice.fillRect(cx * CELL - 1, cy * CELL - 1, CELL + 2, CELL + 2);
      ice.restore();
      if (freeze[i] >= 1) {
        solid[i] = 0;
        freeze[i] = 0;
        if (Math.random() < 0.25) {
          const pts = blobPoints(cx * CELL + CELL / 2, cy * CELL + CELL / 2, random(1.4, 2.2));
          const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
          const my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
          shards.push({
            pts: pts.map((p): [number, number] => [p[0] - mx, p[1] - my]),
            x: mx,
            y: my,
            vx: random(-12, 12),
            vy: random(5, 22),
            rot: random(0, Math.PI * 2),
            vr: random(-3, 3),
            age: 0,
            life: 1.1,
            delay: 0,
          });
        }
      }
    }
  }

  /** One cell under the heat: thins, drips, gives way. */
  function thawCell(i: number, dt: number): void {
    if (freeze[i] >= 1) freeze[i] = 0;
    freeze[i] += dt * 2.4;
    const cx = i % COLS;
    const cy = (i / COLS) | 0;
    ice.save();
    ice.globalCompositeOperation = 'destination-out';
    ice.fillStyle = 'rgba(0,0,0,0.3)';
    ice.fillRect(cx * CELL - 1, cy * CELL - 1, CELL + 2, CELL + 2);
    ice.restore();
    if (freeze[i] >= 1) {
      solid[i] = 0;
      freeze[i] = 0;
      const pts = blobPoints(cx * CELL + CELL / 2, cy * CELL + CELL / 2, random(1.4, 2.6));
      const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
      const my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      shards.push({
        pts: pts.map((p): [number, number] => [p[0] - mx, p[1] - my]),
        x: mx,
        y: my,
        vx: random(-16, 16),
        vy: random(5, 30),
        rot: random(0, Math.PI * 2),
        vr: random(-4, 4),
        age: 0,
        life: 1.2,
        delay: 0,
      });
    }
  }

  /** The smelter at work: held flame melts a widening pool in the sheet,
   *  steam curling off where the heat bites. */
  function heatIce(dt: number): void {
    if (!charging) return;
    if (reicing) finishReice();
    const held = Math.min(1, (Date.now() - charging.at) / chargeTime());
    const rad = 24 + held * 34;
    const x = charging.x;
    const y = charging.y;
    const c0x = Math.max(0, Math.floor((x - rad) / CELL));
    const c1x = Math.min(COLS - 1, Math.floor((x + rad) / CELL));
    const c0y = Math.max(0, Math.floor((y - rad) / CELL));
    const c1y = Math.min(ROWS - 1, Math.floor((y + rad) / CELL));
    for (let cy = c0y; cy <= c1y; cy++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        const i = cy * COLS + cx;
        if (!solid[i]) continue;
        const dx = cx * CELL + CELL / 2 - x;
        const dy = cy * CELL + CELL / 2 - y;
        if (dx * dx + dy * dy > (rad + CELL * 0.4) * (rad + CELL * 0.4)) continue;
        thawCell(i, dt);
      }
    }
    if (Math.random() < dt * 7) {
      const pts = blobPoints(x + random(-rad * 0.5, rad * 0.5), y + random(-rad * 0.3, rad * 0.3), random(3, 6));
      const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
      const my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      shards.push({
        pts: pts.map((p): [number, number] => [p[0] - mx, p[1] - my]),
        x: mx,
        y: my,
        vx: random(-12, 12),
        vy: random(-42, -18),
        rot: random(0, Math.PI * 2),
        vr: random(-2, 2),
        age: 0,
        life: random(0.7, 1.2),
        delay: 0,
        steam: true,
      });
    }
  }

  /** Instant melt for the smelter when no animation loop is running. */
  function meltArea(x: number, y: number, rad: number): void {
    if (reicing) finishReice();
    const c0x = Math.max(0, Math.floor((x - rad) / CELL));
    const c1x = Math.min(COLS - 1, Math.floor((x + rad) / CELL));
    const c0y = Math.max(0, Math.floor((y - rad) / CELL));
    const c1y = Math.min(ROWS - 1, Math.floor((y + rad) / CELL));
    ice.save();
    ice.globalCompositeOperation = 'destination-out';
    ice.fillStyle = 'rgba(0,0,0,1)';
    for (let cy = c0y; cy <= c1y; cy++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        const dx = cx * CELL + CELL / 2 - x;
        const dy = cy * CELL + CELL / 2 - y;
        if (dx * dx + dy * dy > rad * rad) continue;
        ice.fillRect(cx * CELL - 1, cy * CELL - 1, CELL + 2, CELL + 2);
        solid[cy * COLS + cx] = 0;
        freeze[cy * COLS + cx] = 0;
      }
    }
    ice.restore();
    dropUnsupported();
  }

  /** The cold takes the pane back all at once. */
  function finishReice(): void {
    reicing = false;
    reiceT = 0;
    brokenAt = 0;
    ice.clearRect(0, 0, width, height);
    ice.drawImage(iceFull.canvas, 0, 0);
    solid.fill(1);
    freeze.fill(1);
  }

  function paintRing(ring: { x: number; y: number; at: number; power: number }): void {
    const t = (Date.now() - ring.at) / 340;
    if (t < 0 || t > 1) return;
    c.save();
    c.strokeStyle = 'rgba(255,255,255,' + (0.45 * (1 - t)).toFixed(3) + ')';
    c.lineWidth = 1 + 2 * ring.power * (1 - t);
    c.beginPath();
    c.arc(ring.x, ring.y, 6 + t * (40 + 44 * ring.power), 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }

  /** One axe blow, as hard as the charge behind it: cracks web out, pieces
   *  break away nearby, ice dust bursts, and anything the frame no longer
   *  holds lets go. */
  function breakIce(x: number, y: number, r: number, power: number): void {
    if (x < -r || x > width + r || y < -r || y > height + r) return;
    if (reicing) finishReice();
    const ccx = Math.max(0, Math.min(COLS - 1, Math.floor(x / CELL)));
    const ccy = Math.max(0, Math.min(ROWS - 1, Math.floor(y / CELL)));
    let nearIce = 0;
    let nearCells = 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const nx = ccx + dx;
        const ny = ccy + dy;
        if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
        nearCells++;
        if (solid[ny * COLS + nx]) nearIce++;
      }
    }
    const solidity = nearCells ? nearIce / nearCells : 0;
    if (solidity < 0.12) {
      // Bare air: there is no ice to take a piece out of, only dust motes.
      for (let i = 0; i < 3; i++) {
        const pts = blobPoints(x + random(-8, 8), y + random(-8, 8), random(1.2, 2.4));
        const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
        const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
        shards.push({
          pts: pts.map((p): [number, number] => [p[0] - cx, p[1] - cy]),
          x: cx,
          y: cy,
          vx: random(-40, 40),
          vy: random(-30, 10),
          rot: random(0, Math.PI * 2),
          vr: random(-6, 6),
          age: 0,
          life: random(0.5, 0.9),
          delay: 0,
        });
      }
      paint();
      return;
    }
    r *= 0.45 + 0.55 * solidity;
    if (power > 0.5) {
      shakeAt = Date.now();
      shakePow = power;
    }
    rings.push({ x, y, at: Date.now(), power });
    if (rings.length > 4) rings.shift();
    const pieces = [blobPoints(x, y, r)];
    for (let i = 0; i < 3; i++) pieces.push(blobPoints(x + random(-r, r), y + random(-r, r), r * random(0.3, 0.5)));
    // The neighbours feel the blow too: smaller pieces give way nearby.
    const neighbours = 1 + Math.round(power * 3);
    for (let i = 0; i < neighbours; i++) {
      const a = random(0, Math.PI * 2);
      const d = r * random(1.3, 1.8);
      pieces.push(blobPoints(x + Math.cos(a) * d, y + Math.sin(a) * d, r * random(0.35, 0.5)));
    }
    // Cracks are masked to the ice that is actually there, so they never
    // float in the air over a hole broken open earlier.
    const centres: Array<[number, number]> = pieces.slice(1).map((pts) => [
      pts.reduce((s, p) => s + p[0], 0) / pts.length,
      pts.reduce((s, p) => s + p[1], 0) / pts.length,
    ]);
    const web = crackWeb(x, y, r * (0.8 + power * 0.9), power, centres);
    crackInk.clearRect(0, 0, width, height);
    const blot = crackInk.createRadialGradient(x, y, 0, x, y, r * 0.55);
    blot.addColorStop(0, 'rgba(20,60,95,0.30)');
    blot.addColorStop(1, 'rgba(20,60,95,0)');
    crackInk.fillStyle = blot;
    crackInk.fillRect(x - r, y - r, r * 2, r * 2);
    crackInk.lineCap = 'round';
    crackInk.lineJoin = 'round';
    const strokeCracks = (style: string, wdt: number, alphaScale: number) => {
      crackInk.strokeStyle = style;
      web.forEach((line) => {
        crackInk.globalAlpha = line.a * alphaScale;
        for (let j = 1; j < line.pts.length; j++) {
          crackInk.lineWidth = Math.max(0.35, line.w * wdt * (1 - (j / line.pts.length) * 0.65));
          crackInk.beginPath();
          crackInk.moveTo(line.pts[j - 1][0], line.pts[j - 1][1]);
          crackInk.lineTo(line.pts[j][0], line.pts[j][1]);
          crackInk.stroke();
        }
      });
      crackInk.globalAlpha = 1;
    };
    strokeCracks('#0a2d4b', 2.2, 0.4);
    strokeCracks('#ffffff', 1.15, 1);
    crackInk.globalCompositeOperation = 'destination-in';
    crackInk.drawImage(ice.canvas, 0, 0);
    crackInk.globalCompositeOperation = 'source-over';
    ice.drawImage(crackInk.canvas, 0, 0);
    ice.globalCompositeOperation = 'destination-out';
    pieces.forEach((pts) => {
      tracePath(ice, pts);
      ice.fillStyle = 'rgba(0,0,0,1)';
      ice.fill();
    });
    ice.globalCompositeOperation = 'source-over';
    pieces.forEach((pts, i) => {
      const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
      const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      shards.push({
        pts: pts.map((p): [number, number] => [p[0] - cx, p[1] - cy]),
        x: cx,
        y: cy,
        vx: random(-30, 30) - power * random(10, 42),
        vy: i === 0 ? random(-25, 10) : random(0, 50),
        rot: random(0, Math.PI * 2),
        vr: random(-2.6, 2.6),
        age: 0,
        life: 1.8,
        delay: i === 0 ? 0 : i < 4 ? random(0, 0.05) : random(0.06, 0.2),
      });
    });
    const dust = Math.round(6 + power * 14);
    for (let i = 0; i < dust; i++) {
      const pts = blobPoints(x + random(-6, 6), y + random(-6, 6), random(1.6, 3.6));
      const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
      const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      shards.push({
        pts: pts.map((p): [number, number] => [p[0] - cx, p[1] - cy]),
        x: cx,
        y: cy,
        vx: random(-120, 120) - power * random(10, 50),
        vy: random(-110, 0),
        rot: random(0, Math.PI * 2),
        vr: random(-8, 8),
        age: 0,
        life: random(0.6, 1.1),
        delay: 0,
      });
    }
    pieces.forEach((pts) => {
      for (let cy = 0; cy < ROWS; cy++) {
        for (let cx = 0; cx < COLS; cx++) {
          const i = cy * COLS + cx;
          if (solid[i] && pointInPoly(cx * CELL + CELL / 2, cy * CELL + CELL / 2, pts)) {
            solid[i] = 0;
            freeze[i] = 0;
          }
        }
      }
    });
    dropUnsupported();
    if (shards.length > 140) shards.splice(0, shards.length - 140);
    idle = 0;
    hint.className = 'hint gone';
    paint();
  }

  /** The window frame the ice is frozen into, drawn over the sheet. */
  function paintFrame(): void {
    const fw = 7;
    c.save();
    c.strokeStyle = '#3a2c22';
    c.lineWidth = fw;
    c.strokeRect(fw / 2 + 1, fw / 2 + 1, width - fw - 2, height - fw - 2);
    c.strokeStyle = 'rgba(255,255,255,0.16)';
    c.lineWidth = 1.4;
    c.strokeRect(fw + 2, fw + 2, width - 2 * fw - 4, height - 2 * fw - 4);
    c.strokeStyle = 'rgba(255,255,255,0.35)';
    c.lineWidth = 2;
    c.lineCap = 'round';
    for (let x = 12; x < width - 8; x += 15) {
      const l = 4 + ((x * 7) % 5);
      c.beginPath();
      c.moveTo(x, fw + 2);
      c.lineTo(x + 2, fw + 2 + l);
      c.stroke();
    }
    c.restore();
  }

  function drawAxeShape(gx: number, gy: number, base: number, off: number, alpha: number): void {
    c.save();
    c.globalAlpha = alpha;
    c.translate(gx, gy);
    c.rotate(base + off);
    // Haft: a tapered wooden shaft with grain and a leather wrap at the grip.
    const wg = c.createLinearGradient(0, -6, 0, 6);
    wg.addColorStop(0, '#b07c3c');
    wg.addColorStop(0.5, '#96622f');
    wg.addColorStop(1, '#74491d');
    c.fillStyle = wg;
    c.beginPath();
    c.moveTo(-9, -5.5);
    c.lineTo(54, -4);
    c.lineTo(54, 4);
    c.lineTo(-9, 5.5);
    c.quadraticCurveTo(-12, 0, -9, -5.5);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(56,32,8,0.45)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(-6, -1.8);
    c.quadraticCurveTo(20, -0.6, 50, -1.4);
    c.moveTo(-6, 1.8);
    c.quadraticCurveTo(22, 2.6, 50, 1.2);
    c.stroke();
    c.fillStyle = '#5d3a1a';
    c.beginPath();
    c.arc(-9, 0, 5.5, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#4a2d12';
    [38, 44, 50].forEach((wx) => c.fillRect(wx, -4.6, 3, 9.2));
    // Head: poll at the back, blade fanning out to a curved cutting edge.
    const hg = c.createLinearGradient(42, 0, 86, 0);
    hg.addColorStop(0, '#8ea9bf');
    hg.addColorStop(0.45, '#c3d6e4');
    hg.addColorStop(0.8, '#e6f2fa');
    hg.addColorStop(1, '#f7fcff');
    c.fillStyle = hg;
    c.beginPath();
    c.moveTo(44, -13);
    c.lineTo(60, -15);
    c.quadraticCurveTo(80, -12, 85, 0);
    c.quadraticCurveTo(81, 10, 66, 15);
    c.lineTo(50, 11);
    c.lineTo(42, 2);
    c.quadraticCurveTo(40, -6, 44, -13);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(35,55,75,0.65)';
    c.lineWidth = 1.2;
    c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.9)';
    c.lineWidth = 2.4;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(68, -9);
    c.quadraticCurveTo(80, -6, 82.5, 0);
    c.quadraticCurveTo(79, 7, 69, 11);
    c.stroke();
    c.fillStyle = 'rgba(40,60,85,0.18)';
    c.beginPath();
    c.moveTo(50, -9);
    c.lineTo(60, -6);
    c.lineTo(60, 7);
    c.lineTo(50, 9);
    c.closePath();
    c.fill();
    c.fillStyle = '#46301c';
    c.fillRect(49, -5, 10, 10);
    c.restore();
  }

  /** The axe that falls on a strike: drawn back, swung down onto the blow,
   *  then rebounded and faded. Halfway through its swing the ice answers. */
  function paintAxe(s: Strike): void {
    const t = (Date.now() - s.at) / swingSpan(s);
    if (t < 0 || t > 1) return;
    const gx = s.x + (s.tool === 'hammer' ? 52 : 58);
    const gy = s.y - (s.tool === 'hammer' ? 54 : 60);
    const base = Math.atan2(s.y - gy, s.x - gx);
    const lift = 1.4 + s.power * 0.7;
    let off = -0.42;
    if (t < 0.32) off = -lift - Math.sin((t / 0.32) * Math.PI) * 0.12;
    else if (t < 0.5) {
      const u = (t - 0.32) / 0.18;
      off = -lift + lift * u * u;
    } else if (t < 0.78) {
      const u = (t - 0.5) / 0.28;
      off = -0.42 * (1 - (1 - u) * (1 - u));
    }
    if (t > 0.32 && t <= 0.52) {
      c.save();
      c.strokeStyle = 'rgba(255,255,255,0.20)';
      c.lineWidth = 12;
      c.beginPath();
      c.arc(gx, gy, 74, base + off - 0.55, base + off);
      c.stroke();
      c.restore();
    }
    if (s.tool === 'hammer') drawHammerShape(gx, gy, base, off, t < 0.78 ? 1 : Math.max(0, 1 - (t - 0.78) / 0.22));
    else drawAxeShape(gx, gy, base, off, t < 0.78 ? 1 : Math.max(0, 1 - (t - 0.78) / 0.22));
  }

  /** A sledgehammer: long haft, a great square head with a bright face. */
  function drawHammerShape(gx: number, gy: number, base: number, off: number, alpha: number): void {
    c.save();
    c.globalAlpha = alpha;
    c.translate(gx, gy);
    c.rotate(base + off);
    const wg = c.createLinearGradient(0, -7, 0, 7);
    wg.addColorStop(0, '#a8743a');
    wg.addColorStop(0.5, '#8a5c28');
    wg.addColorStop(1, '#66401a');
    c.fillStyle = wg;
    c.beginPath();
    c.moveTo(-8, -6.5);
    c.lineTo(46, -5);
    c.lineTo(46, 5);
    c.lineTo(-8, 6.5);
    c.quadraticCurveTo(-11, 0, -8, -6.5);
    c.closePath();
    c.fill();
    c.fillStyle = '#4a2d12';
    [30, 36, 42].forEach((wx) => c.fillRect(wx, -5.4, 3.4, 10.8));
    c.fillStyle = '#5d3a1a';
    c.beginPath();
    c.arc(-8, 0, 6, 0, Math.PI * 2);
    c.fill();
    const hg = c.createLinearGradient(38, 0, 72, 0);
    hg.addColorStop(0, '#7e99ae');
    hg.addColorStop(0.5, '#a9c0d4');
    hg.addColorStop(1, '#e8f2f9');
    c.fillStyle = hg;
    c.beginPath();
    c.moveTo(40, -17);
    c.lineTo(68, -17);
    c.lineTo(72, -6);
    c.lineTo(72, 6);
    c.lineTo(68, 17);
    c.lineTo(40, 17);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(35,55,75,0.65)';
    c.lineWidth = 1.2;
    c.stroke();
    c.fillStyle = 'rgba(240,248,255,0.85)';
    c.fillRect(66, -17, 6, 34);
    c.fillStyle = 'rgba(40,60,85,0.20)';
    c.fillRect(40, -17, 6, 34);
    c.restore();
  }

  /** The smelter's flame, leaning into the ice and flickering as it bites. */
  function drawTorchShape(x: number, y: number, held: number): void {
    const nx = x + 40;
    const ny = y - 34;
    const ang = Math.atan2(y - ny, x - nx);
    const now = Date.now();
    const flick = 0.88 + 0.14 * Math.sin(now / 41) + 0.08 * Math.sin(now / 13);
    const flameLen = (20 + held * 26) * flick;
    c.save();
    c.strokeStyle = '#7a4a21';
    c.lineWidth = 8;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(nx - Math.cos(ang) * 26, ny - Math.sin(ang) * 26);
    c.lineTo(nx, ny);
    c.stroke();
    c.strokeStyle = '#3c3f45';
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(nx, ny);
    c.lineTo(nx + Math.cos(ang) * 7, ny + Math.sin(ang) * 7);
    c.stroke();
    c.translate(nx + Math.cos(ang) * 7, ny + Math.sin(ang) * 7);
    c.rotate(ang);
    const fg = c.createLinearGradient(0, 0, flameLen, 0);
    fg.addColorStop(0, '#ff7a1a');
    fg.addColorStop(0.6, '#ffb347');
    fg.addColorStop(1, 'rgba(255,233,168,0.15)');
    c.fillStyle = fg;
    c.beginPath();
    c.moveTo(0, -6.5);
    c.quadraticCurveTo(flameLen * 0.55, -4.5, flameLen, 0);
    c.quadraticCurveTo(flameLen * 0.55, 4.5, 0, 6.5);
    c.closePath();
    c.fill();
    c.fillStyle = 'rgba(255,250,220,0.9)';
    c.beginPath();
    c.moveTo(2, -3);
    c.quadraticCurveTo(flameLen * 0.3, -1.8, flameLen * 0.55, 0);
    c.quadraticCurveTo(flameLen * 0.3, 1.8, 2, 3);
    c.closePath();
    c.fill();
    c.restore();
  }

  /** While a press is held: the tool draws back (or heats up) with the
   *  charge, trembling at full strength, and a ring fills at the blow point. */
  function paintCharge(): void {
    if (!charging || charging.fired) return;
    const held = Math.min(1, (Date.now() - charging.at) / chargeTime());
    if (tool === 'torch') {
      drawTorchShape(charging.x, charging.y, held);
      c.save();
      c.strokeStyle = 'rgba(255,170,80,0.35)';
      c.lineWidth = 2.5;
      c.beginPath();
      c.arc(charging.x, charging.y, 24 + held * 34, 0, Math.PI * 2);
      c.stroke();
      c.restore();
      return;
    }
    const gx = charging.x + (tool === 'hammer' ? 52 : 58);
    const gy = charging.y - (tool === 'hammer' ? 54 : 60);
    const base = Math.atan2(charging.y - gy, charging.x - gx);
    const tremble = held >= 1 ? Math.sin(Date.now() / 26) * 0.03 : Math.sin(Date.now() / 55) * 0.015 * held;
    const off = -1.4 - held * (tool === 'hammer' ? 0.95 : 0.75) + tremble;
    if (tool === 'hammer') drawHammerShape(gx, gy, base, off, 1);
    else drawAxeShape(gx, gy, base, off, 1);
    c.save();
    c.strokeStyle = 'rgba(255,255,255,0.30)';
    c.lineWidth = 2.5;
    c.beginPath();
    c.arc(charging.x, charging.y, 17, 0, Math.PI * 2);
    c.stroke();
    c.strokeStyle = 'rgba(200,240,255,0.95)';
    c.beginPath();
    c.arc(charging.x, charging.y, 17, -Math.PI / 2, -Math.PI / 2 + held * Math.PI * 2);
    c.stroke();
    c.restore();
  }

  /** Let the charged tool fall. A tap is a normal blow; a hold is a heavy
   *  one. The smelter never strikes: it has been melting all along. */
  function fireStrike(power: number): void {
    if (!charging || charging.fired) return;
    const x = charging.x;
    const y = charging.y;
    const t = tool;
    charging.fired = true;
    charging = null;
    if (!animate) {
      breakIce(x, y, radiusFor(t, power), power);
      return;
    }
    if (strikes.length >= 4) {
      const old = strikes.shift() as Strike;
      if (!old.hit) breakIce(old.x, old.y, radiusFor(old.tool, old.power), old.power);
    }
    strikes.push({ x, y, at: Date.now(), hit: false, power, tool: t });
  }

  function releasePress(): void {
    if (!charging) return;
    if (tool === 'torch') {
      if (!animate) meltArea(charging.x, charging.y, 24);
      charging = null;
      paint();
      return;
    }
    const held = Date.now() - charging.at;
    fireStrike(Math.max(0.35, Math.min(1, held / chargeTime())));
  }

  function paintShard(s: Shard): void {
    c.save();
    c.translate(s.x, s.y);
    c.rotate(s.rot);
    c.globalAlpha = Math.max(0, Math.min(0.95, 1 - Math.max(0, s.age - (s.life - 0.6)) / 0.6));
    let top = Infinity;
    let bot = -Infinity;
    s.pts.forEach((p) => {
      top = Math.min(top, p[1]);
      bot = Math.max(bot, p[1]);
    });
    const sg = c.createLinearGradient(0, top, 0, bot);
    sg.addColorStop(0, 'rgba(230,248,255,0.92)');
    sg.addColorStop(0.5, 'rgba(178,230,252,0.85)');
    sg.addColorStop(1, 'rgba(120,195,235,0.88)');
    tracePath(c, s.pts);
    if (s.steam) {
      c.fillStyle = 'rgba(240,248,255,0.42)';
      c.fill();
      c.restore();
      return;
    }
    c.fillStyle = sg;
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.9)';
    c.lineWidth = 1.1;
    c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.45)';
    c.lineWidth = 0.8;
    c.beginPath();
    c.moveTo(0, 0);
    const far = s.pts[0];
    c.lineTo(far[0] * 0.7, far[1] * 0.7);
    c.stroke();
    c.restore();
  }

  function wipe(clientX: number, clientY: number, first: boolean): void {
    const box = canvas.getBoundingClientRect();
    const x = clientX - box.left;
    const y = clientY - box.top;
    const start = first || !from ? { x, y } : from;
    // One fixed wipe size, however fast or slow the finger moves.
    const reach = 30;
    const steps = Math.ceil(Math.sqrt((x - start.x) * (x - start.x) + (y - start.y) * (y - start.y)) / 8) + 1;
    for (let i = 1; i <= steps; i++) {
      const px = start.x + ((x - start.x) * i) / steps;
      const py = start.y + ((y - start.y) * i) / steps;
      if (misted) soft(wiped, px, py, reach, '0,0,0,1', 0.55);
      for (let d = drops.length - 1; d >= 0; d--) {
        if (Math.abs(drops[d].x - px) < reach - 6 && Math.abs(drops[d].y - py) < reach - 6) drops.splice(d, 1);
      }
    }
    from = { x, y };
    idle = 0;
    hint.className = 'hint gone';
    paint();
  }

  /** A tap that no picture item answers: a flash on summer glass, or a burst of the season. */
  function tapAt(x: number, y: number): void {
    const box = canvas.getBoundingClientRect();
    if (season === 'summer') {
      flashes.push({ x, y, age: 0 });
      glint = -1;
      glintAt = Date.now() + random(6000, 10000);
    }
    burst(season, box.left + x, box.top + y, 0.8);
  }

  function point(clientX: number, clientY: number, first: boolean): void {
    const box = canvas.getBoundingClientRect();
    const x = clientX - box.left;
    const y = clientY - box.top;

    if (!first && !misted) return; // dragging over a picture that is not wiped does nothing
    if (first) {
      // The things on the glass come first: the visitor, a leaf, the bird.
      if (visitor.current && Math.abs(visitor.current.x - x) < 26 && Math.abs(visitor.current.y - y) < 26) {
        catchVisitor(visitor.current);
        return;
      }
      if (season === 'autumn') {
        const i = nearest(x, y, 26);
        if (i >= 0) {
          leaves[i].speed = 6;
          leaves[i].x += random(-6, 6);
          hint.className = 'hint gone';
          paint();
          return;
        }
      }
      if (season === 'spring' && !bird.flying && Math.abs(bird.x - x) < 26 && Math.abs(bird.y - y) < 26) {
        bird.flying = true;
        bird.flyUntil = Date.now() + 2600;
        hint.className = 'hint gone';
        return;
      }
    }
    if (season === 'winter') {
      // Press and hold to charge the axe; the blow lands on release, or by
      // itself at full charge. The axe follows the finger while it charges.
      if (first) charging = { x, y, at: Date.now(), fired: false };
      else if (charging) {
        charging.x = x;
        charging.y = y;
      }
      paint();
      return;
    }
    if (misted) {
      wipe(clientX, clientY, first);
      return;
    }
    if (first) tapAt(x, y);
  }

  const stopFollowing = follow(host, point, releasePress);
  paint();
  if (animate) frame = window.requestAnimationFrame(tick);
  return () => {
    stopFollowing();
    window.cancelAnimationFrame(frame);
    window.clearTimeout(visitTimer);
    if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    if (hint.parentNode) hint.parentNode.removeChild(hint);
    if (toolsEl && toolsEl.parentNode) toolsEl.parentNode.removeChild(toolsEl);
  };
}

/** A soft wipe: a disc with a feathered edge, used to clear the fog. */
function soft(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, core = 0): void {
  if (core > 0) {
    for (let i = 0; i < 5; i++) disc(c, x, y, r * (1 - i * 0.15 * (1 - core)), 'rgba(' + color.replace(/,[^,]*$/, ',' + (0.25 + i * 0.15)) + ')');
  } else {
    disc(c, x, y, r, 'rgba(' + color + ')');
  }
}

/** How many visitors have been caught so far, for the settings screen. */
export function visitorTotal(): number {
  const stats = readStore('p2pawn.visitors');
  return stats && stats.total ? stats.total : 0;
}

/** Makes the season's picture answer the finger. Returns how to stop. */
export function playWindow(host: HTMLElement, season: SeasonId, before: Node): () => void {
  return pane(host, before, season);
}
