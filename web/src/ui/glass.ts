// The painted card on the home screen is a window, and each season does its own
// thing with it. Winter ice sheets the whole window until the finger cracks
// it open and the pieces fall. Monsoon rain runs, merges, and a swipe clears it.
// Autumn leaves stick to the glass until
// a tap shakes them loose. Summer glass shimmers in the heat and flashes when
// touched. A bird sits on the spring sill. Now and then a visitor crosses any window,
// once a day, and a tap catches it.
import type { SeasonId } from '../app/season.ts';
import { devicePreset } from '../app/device.ts';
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

type ToolId = 'hammer' | 'torch';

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

function layer(width: number, height: number, scale = 1): CanvasRenderingContext2D {
  const el = document.createElement('canvas');
  el.width = Math.round(width * scale);
  el.height = Math.round(height * scale);
  const c = el.getContext('2d') as CanvasRenderingContext2D;
  if (scale !== 1) c.scale(scale, scale); // the page is measured in CSS pixels
  return c;
}

function disc(c: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string): void {
  c.fillStyle = fill;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}

/** Strokes a pile of line segments in one go. */
function strokeSegs(c: CanvasRenderingContext2D, segs: number[]): void {
  if (!segs.length) return;
  c.beginPath();
  for (let i = 0; i < segs.length; i += 4) {
    c.moveTo(segs[i], segs[i + 1]);
    c.lineTo(segs[i + 2], segs[i + 3]);
  }
  c.stroke();
}

/** Frost grows as a tree, not as a smear: a rib wanders out across the glass,
 *  side branches leave it at about sixty degrees — the angle ice keeps — and
 *  each of those branches again, until the last generation is nothing but
 *  needles. Segments are filed by depth so every generation is stroked at its
 *  own weight. Branching is capped: at three children a level, four levels is
 *  already a few thousand lines, which is as much as an old phone wants. */
function growFrost(limbs: number[][], x: number, y: number, angle: number, len: number, depth: number): void {
  const bucket = limbs[depth] || (limbs[depth] = []);
  const steps = 9;
  const step = len / steps;
  let a = angle;
  let px = x;
  let py = y;
  for (let i = 0; i < steps; i++) {
    a += random(-0.12, 0.12); // a rib on glass is never quite straight
    const nx = px + Math.cos(a) * step;
    const ny = py + Math.sin(a) * step;
    bucket.push(px, py, nx, ny);
    // Every twig carries needles, at every depth: a bare stem reads as a
    // scratch on the glass, and frost never grows a naked line.
    const needles = depth === 0 ? 3 : 2;
    const longest = depth === 0 ? 9 : 7 - depth * 1.2;
    [1, -1].forEach((side) => {
      for (let k = 0; k < needles; k++) {
        const bar = random(longest * 0.5, longest) * (1 - (i / steps) * 0.35);
        const ba = a + side * (0.85 + k * 0.28);
        bucket.push(nx, ny, nx + Math.cos(ba) * bar, ny + Math.sin(ba) * bar);
      }
    });
    px = nx;
    py = ny;
  }
  if (depth > 0) {
    for (let k = 0; k < 3; k++) {
      const at = 0.25 + (0.65 * (k + 1)) / 4;
      const side = k % 2 ? 1 : -1;
      growFrost(
        limbs,
        x + Math.cos(a) * len * at,
        y + Math.sin(a) * len * at,
        a + side * random(0.85, 1.15),
        len * random(0.58, 0.68),
        depth - 1,
      );
    }
  }
}

/** A sheet of window ice, grown in from two corners. Building it as mass
 *  rather than as lines is what makes it read as ice: each corner gets a
 *  body with light at its top and cold blue at its depth, a cut rim that
 *  catches the light, teeth of new crystals along the growing edge, and ferns
 *  reaching off that rim into the clear part of the glass. The pane is left
 *  open on a diagonal between them, so the board behind can still be seen. */
function frostSheet(c: CanvasRenderingContext2D, width: number, height: number): void {
  const short = Math.min(width, height);

  // Cold air on the glass, heaviest where the frame is.
  const veil = c.createLinearGradient(0, 0, width * 0.7, height);
  veil.addColorStop(0, 'rgba(226,246,255,0.34)');
  veil.addColorStop(0.45, 'rgba(196,230,250,0.14)');
  veil.addColorStop(1, 'rgba(212,239,255,0.3)');
  c.fillStyle = veil;
  c.fillRect(0, 0, width, height);

  /** The shoreline where new ice meets clear glass: one smooth wander, then a
   *  fine jitter on top, so no two stretches of the front are the same. */
  const edgePath = (w: number, h: number, n: number): Array<[number, number]> => {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = w * (1 - t) * (1 - 0.3 * Math.sin(Math.PI * t));
      const y = h * t * (1 - 0.22 * Math.sin(Math.PI * t));
      pts.push([x + random(-w * 0.035, w * 0.035), y + random(-h * 0.035, h * 0.035)]);
    }
    return pts;
  };

  /** One corner of ice, drawn in local coordinates with its mass at 0,0. */
  const corner = (w: number, h: number): void => {
    const edge = edgePath(w, h, 30);
    const shape = (): void => {
      c.beginPath();
      c.moveTo(0, 0);
      edge.forEach(([x, y]) => c.lineTo(x, y));
      c.closePath();
    };

    // The body: white where the light reaches, cold blue where it thickens.
    const body = c.createLinearGradient(0, 0, w * 0.85, h * 0.85);
    body.addColorStop(0, 'rgba(248,254,255,0.44)');
    body.addColorStop(0.45, 'rgba(198,233,252,0.22)');
    body.addColorStop(1, 'rgba(126,182,222,0.3)');
    shape();
    c.fillStyle = body;
    c.fill();

    c.save();
    shape();
    c.clip();

    // Inside the ice: planes and grains, so it is a solid and not a flat tint.
    c.lineWidth = 0.7;
    for (let i = 0; i < 90; i++) {
      const px = random(0, w);
      const py = random(0, h);
      const angle = random(-0.9, -0.4) + (Math.random() < 0.3 ? Math.PI : 0);
      const len = random(10, 46);
      c.strokeStyle = 'rgba(255,255,255,' + random(0.06, 0.22).toFixed(3) + ')';
      c.beginPath();
      c.moveTo(px, py);
      c.lineTo(px + Math.cos(angle) * len, py + Math.sin(angle) * len);
      c.stroke();
    }

    // Rime thickens the mass: grit, densest near the corner that froze first.
    for (let i = 0; i < 520; i++) {
      const px = random(0, w);
      const py = random(0, h);
      const near = 1 - Math.min(1, Math.sqrt(px * px + py * py) / (w * 0.9));
      disc(c, px, py, random(0.5, 1.8), 'rgba(255,255,255,' + (0.1 + near * 0.55).toFixed(3) + ')');
    }
    c.restore();

    // The front: short cuts of bright edge with gaps, never one clean line.
    c.lineCap = 'round';
    for (let i = 0; i < edge.length - 1; i++) {
      if (Math.random() < 0.12) continue;
      const [x1, y1] = edge[i];
      const [x2, y2] = edge[i + 1];
      c.strokeStyle = 'rgba(255,255,255,' + random(0.3, 0.72).toFixed(3) + ')';
      c.lineWidth = random(0.9, 2.4);
      c.beginPath();
      c.moveTo(x1, y1);
      c.lineTo(x2, y2);
      c.stroke();
    }

    // Teeth of new crystal, and a crust of rime right on the edge.
    for (let i = 0; i < edge.length - 1; i++) {
      const [x1, y1] = edge[i];
      const [x2, y2] = edge[i + 1];
      const out = Math.atan2(y2 - y1, x2 - x1) + Math.PI / 2;
      for (let k = 0; k < 2; k++) {
        const at = (k + 0.5) / 2;
        const x = x1 + (x2 - x1) * at;
        const y = y1 + (y2 - y1) * at;
        const tooth = random(2.5, 6.5);
        c.strokeStyle = 'rgba(255,255,255,' + random(0.3, 0.65).toFixed(3) + ')';
        c.lineWidth = random(0.7, 1.3);
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x + Math.cos(out) * tooth, y + Math.sin(out) * tooth);
        c.stroke();
      }
      for (let k = 0; k < 5; k++) {
        const at = Math.random();
        const back = random(0.5, 9);
        const x = x1 + (x2 - x1) * at - Math.cos(out) * back;
        const y = y1 + (y2 - y1) * at - Math.sin(out) * back;
        disc(c, x, y, random(0.6, 1.6), 'rgba(255,255,255,' + random(0.25, 0.6).toFixed(3) + ')');
      }
    }

    // Ferns reach off the front into the clear glass, thinning as they go.
    const limbs: number[][] = [];
    for (let i = 2; i < edge.length - 2; i += 7) {
      const [x, y] = edge[i];
      growFrost(limbs, x, y, Math.atan2(y, x) + random(-0.35, 0.35), random(short * 0.26, short * 0.44), 3);
    }
    for (let depth = limbs.length - 1; depth >= 0; depth--) {
      const segs = limbs[depth];
      if (!segs) continue;
      const weight = Math.max(0.32, 1.15 - depth * 0.26);
      const alpha = Math.min(0.8, 0.4 + depth * 0.13);
      c.strokeStyle = 'rgba(200,230,248,' + (alpha * 0.4).toFixed(3) + ')';
      c.lineWidth = weight * 2.4;
      strokeSegs(c, segs);
      c.strokeStyle = 'rgba(255,255,255,' + alpha.toFixed(3) + ')';
      c.lineWidth = weight;
      strokeSegs(c, segs);
    }
  };

  // Top-left, then bottom-right, turned about to save a second drawing.
  c.save();
  corner(width * 0.5, height * 0.56);
  c.restore();
  c.save();
  c.translate(width, height);
  c.scale(-1, -1);
  corner(width * 0.46, height * 0.52);
  c.restore();

  // Water caught under the ice: round beads, cold rim, one catch of light.
  for (let i = 0; i < 30; i++) {
    const dx = random(0, width);
    const dy = random(0, height);
    const r = random(1.5, 4.4);
    const g = c.createRadialGradient(dx - r * 0.32, dy - r * 0.36, 0, dx, dy, r);
    g.addColorStop(0, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.62, 'rgba(200,226,242,0.24)');
    g.addColorStop(1, 'rgba(118,166,198,0.2)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(dx, dy, r, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = 'rgba(240,250,255,0.45)';
    c.lineWidth = 0.5;
    c.stroke();
    disc(c, dx - r * 0.32, dy - r * 0.36, Math.max(0.45, r * 0.17), 'rgba(255,255,255,0.85)');
  }

  // Glints where a crystal edge takes the light.
  c.strokeStyle = 'rgba(255,255,255,0.7)';
  c.lineWidth = 0.8;
  for (let i = 0; i < 16; i++) {
    const gx = random(0, width);
    const gy = random(0, height);
    const gr = random(1.2, 3);
    c.beginPath();
    c.moveTo(gx - gr, gy);
    c.lineTo(gx + gr, gy);
    c.moveTo(gx, gy - gr);
    c.lineTo(gx, gy + gr);
    c.stroke();
  }

  // A cold vignette, so the pane darkens toward its frame.
  const vg = c.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.42, width / 2, height / 2, Math.max(width, height) * 0.8);
  vg.addColorStop(0, 'rgba(25,80,135,0)');
  vg.addColorStop(1, 'rgba(25,80,135,0.16)');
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
  // Drawn at the screen's own density: the ice and its cracks are hairline
  // detail, and one canvas pixel per CSS pixel turns them to mush. The older
  // presets stop at 1.5 so a J7 still keeps its frame rate, and 1.5 is already
  // twice the detail they had.
  const density = Math.min(devicePreset() === 'normal' ? 2 : 1.5, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  canvas.style.width = width + 'px';
  canvas.style.height = height + 'px';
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
  let tool: ToolId = 'torch';
  let toolsEl: HTMLElement | null = null;
  if (season === 'winter') {
    const box = h('div', { class: 'glass-tools' });
    toolsEl = box;
    const tools: Array<[ToolId, string, string]> = [
      [
        'torch',
        'Smelter',
        // A forge: flame over a bowl, with the coals' glow inside it.
        '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">' +
          '<path d="M12 2.3c2.1 2.4 1.1 4 2.4 5.4.9-.8 1.1-1.8 1-2.7 1.7 1.5 2.7 3.5 2.7 5.5 0 3-2.4 4.9-6.1 4.9S5.9 13.5 5.9 10.5c0-1.8.8-3.1 2-4.1-.2 1.1.1 2 .9 2.4 0-2 1-4.3 3.2-6.5z" fill="currentColor"/>' +
          '<path d="M12 7.6c1 1.3.6 2.1 1.2 2.9.4-.4.5-.9.5-1.4.8.8 1.2 1.7 1.2 2.6 0 1.5-1.3 2.5-3 2.5s-3-1-3-2.5c0-.9.4-1.5 1-2-.1.5 0 .9.4 1.1.1-1.1.6-2.2 1.7-3.2z" fill="currentColor" opacity=".45"/>' +
          '<path d="M4.4 15.2h15.2l-1.7 3.5a2.2 2.2 0 0 1-2 1.2H8.1a2.2 2.2 0 0 1-2-1.2z" fill="currentColor" opacity=".85"/>' +
          '<path d="M4.2 14.4h15.6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" opacity=".55"/>' +
          '<path d="M8.6 20.6v1.1M15.4 20.6v1.1" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity=".55"/>' +
          '</svg>',
      ],
      [
        'hammer',
        'Mjolnir',
        // The hammer: bevelled head, engraved band, wrapped haft, pommel ring.
        '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">' +
          '<path d="M15.9 11.2l1.9-3.4-2.1-2.6H4.1L2.2 8l1.9 3.2z" fill="currentColor" opacity=".22"/>' +
          '<path d="M3.2 3.4h11.4l2.5 2.4v4.2l-2.5 2.4H3.2L1.4 10V5.8z" fill="currentColor"/>' +
          '<path d="M3.6 4.4h10.7l1.9 1.8H3.1z" fill="#ffffff" opacity=".28"/>' +
          '<path d="M4.2 8.6c1.3-.7 2.2.2 2.9.9M8.2 8.6c1.3-.7 2.2.2 2.9.9M12.2 8.6c.9-.5 1.6 0 2.2.5" stroke="#0d1620" stroke-width=".9" stroke-linecap="round" opacity=".35"/>' +
          '<path d="M9.4 12.2l3.2-1.1 5.6 8.4-3.1 1.2z" fill="currentColor"/>' +
          '<path d="M10.1 14.4l3.1-1M11.5 16.6l3.1-1M12.9 18.8l3-1" stroke="#0d1620" stroke-width=".85" stroke-linecap="round" opacity=".45"/>' +
          '<path d="M17.6 20.1a2.2 2.2 0 0 0 2.6-2.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" opacity=".6"/>' +
          '<circle cx="19.9" cy="18.6" r="1.5" stroke="currentColor" stroke-width="1.1" opacity=".7"/>' +
          '</svg>',
      ],
    ];
    tools.forEach(([id, label, svg]) => {
      const btn = h('button', { class: 'glass-tool' + (id === tool ? ' on' : ''), 'aria-label': label, title: label }) as HTMLButtonElement;
      btn.innerHTML = svg;
      btn.addEventListener('click', () => {
        tool = id;
        box.querySelectorAll('.glass-tool').forEach((el) => el.classList.toggle('on', el === btn));
      });
      box.appendChild(btn);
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
  const mist = layer(width, height, density);
  const ice = layer(width, height, density);
  const iceFull = layer(width, height, density);
  if (season === 'winter') {
    frostSheet(ice, width, height);
    iceFull.drawImage(ice.canvas, 0, 0, width, height);
  } else if (season === 'monsoon') {
    mist.fillStyle = 'rgba(150,178,198,0.3)';
    mist.fillRect(0, 0, width, height);
  }
  const wiped = layer(width, height, density); // where the finger has been
  const crackInk = layer(width, height, density); // cracks, masked onto the ice that remains
  const shards: Shard[] = [];
  const strikes: Strike[] = [];
  // The sheet as the frame feels it: cells pinned to the border hold the rest
  // up; a patch left with no path to the frame lets go and falls.
  const CELL = 14;
  const COLS = Math.ceil(width / CELL);
  const ROWS = Math.ceil(height / CELL);
  // Ice used to be erased in whole cells, and the melt front showed its grid
  // as little squares. A soft round stamp, stamped once per cell, overlaps with
  // its neighbours and leaves a smooth edge instead.
  const meltDot = (() => {
    const r = Math.ceil(CELL * 0.95 * density);
    const el = document.createElement('canvas');
    el.width = r * 2;
    el.height = r * 2;
    const d = el.getContext('2d') as CanvasRenderingContext2D;
    const rg = d.createRadialGradient(r, r, 0, r, r, r);
    rg.addColorStop(0, 'rgba(0,0,0,1)');
    rg.addColorStop(0.42, 'rgba(0,0,0,0.72)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    d.fillStyle = rg;
    d.fillRect(0, 0, r * 2, r * 2);
    return el;
  })();
  const meltSpan = CELL * 1.9;
  const solid = new Uint8Array(COLS * ROWS).fill(1);
  const freeze = new Float32Array(COLS * ROWS).fill(1);
  let charging: { x: number; y: number; at: number; fired: boolean } | null = null;
  const chargeTime = () => (tool === 'hammer' ? 1200 : 900);
  const swingSpan = (s: Strike) => 820 - 180 * s.power;
  const radiusFor = (t: ToolId, p: number) => (34 + 26 * p) * (t === 'hammer' ? 1.9 : 1);
  let brokenAt = 0;
  let reicing = false;
  let reiceT = 0;
  const MELT_AT = Math.max(10, Math.floor(COLS * ROWS * 0.35));
  const rings: Array<{ x: number; y: number; at: number; power: number }> = [];
  const bolts: Array<{ x: number; y: number; at: number }> = [];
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


  /** Erases a round of ice, softly enough that the grid never shows. */
  function thawStamp(x: number, y: number, alpha: number): void {
    ice.save();
    ice.globalCompositeOperation = 'destination-out';
    ice.globalAlpha = alpha;
    ice.drawImage(meltDot, x - meltSpan / 2, y - meltSpan / 2, meltSpan, meltSpan);
    ice.restore();
  }

  function paint(): void {
    c.setTransform(density, 0, 0, density, 0, 0);
    c.clearRect(0, 0, width, height);
    if (season === 'winter' && shakePow > 0) {
      const age = Date.now() - shakeAt;
      if (age < 170) {
        const k = (1 - age / 170) * 2.4 * shakePow;
        c.translate((Math.random() - 0.5) * 2 * k, (Math.random() - 0.5) * 2 * k);
      } else shakePow = 0;
    }
    if (season === 'winter') {
      c.drawImage(ice.canvas, 0, 0, width, height);
      shards.forEach(paintShard);
      rings.forEach(paintRing);
      paintFrame();
      bolts.forEach(paintBolt);
      strikes.forEach(paintSwing);
      paintCharge();
    } else if (misted) {
      c.drawImage(mist.canvas, 0, 0, width, height);
      c.globalCompositeOperation = 'destination-out';
      c.drawImage(wiped.canvas, 0, 0, width, height);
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
          ice.drawImage(
            iceFull.canvas,
            cx * CELL * density,
            cy * CELL * density,
            CELL * density,
            CELL * density,
            cx * CELL,
            cy * CELL,
            CELL,
            CELL,
          );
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
      for (let i = bolts.length - 1; i >= 0; i--) if (now - bolts[i].at > 300) bolts.splice(i, 1);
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
          bolts.push({ x: s.x, y: s.y, at: now });
          if (bolts.length > 3) bolts.shift();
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

  /** A piece of broken ice is a splinter, never a pebble: three to five
   *  straight sides, cut wherever the crack happened to run. */
  function shardPoints(x: number, y: number, r: number): Array<[number, number]> {
    const pts: Array<[number, number]> = [];
    const n = 3 + Math.floor(Math.random() * 3);
    let a = random(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const rr = r * random(0.7, 1.25);
      pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]);
      a += (Math.PI * 2) / n + random(-0.3, 0.3);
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
        const pts = shardPoints(cx + random(-4, 4), cy + random(-4, 4), CELL * 1.5);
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
      thawStamp(cx * CELL + CELL / 2, cy * CELL + CELL / 2, 0.15 + 0.12 * Math.min(1, freeze[i]));
      if (freeze[i] >= 1) {
        solid[i] = 0;
        freeze[i] = 0;
        if (Math.random() < 0.25) {
          const pts = shardPoints(cx * CELL + CELL / 2, cy * CELL + CELL / 2, random(1.4, 2.2));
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
    thawStamp(cx * CELL + CELL / 2, cy * CELL + CELL / 2, 0.16 + 0.16 * Math.min(1, freeze[i]));
    if (freeze[i] >= 1) {
      solid[i] = 0;
      freeze[i] = 0;
      const pts = shardPoints(cx * CELL + CELL / 2, cy * CELL + CELL / 2, random(1.4, 2.6));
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
    const pool = ice.createRadialGradient(x, y, rad * 0.4, x, y, rad * 1.18);
    pool.addColorStop(0, 'rgba(0,0,0,1)');
    pool.addColorStop(0.68, 'rgba(0,0,0,0.92)');
    pool.addColorStop(1, 'rgba(0,0,0,0)');
    ice.fillStyle = pool;
    ice.fillRect(x - rad * 1.2, y - rad * 1.2, rad * 2.4, rad * 2.4);
    ice.restore();
    // The grid stays square underneath: it is the physics of what holds up
    // the sheet, not the picture of it.
    for (let cy = c0y; cy <= c1y; cy++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        const dx = cx * CELL + CELL / 2 - x;
        const dy = cy * CELL + CELL / 2 - y;
        if (dx * dx + dy * dy > rad * rad) continue;
        solid[cy * COLS + cx] = 0;
        freeze[cy * COLS + cx] = 0;
      }
    }
    dropUnsupported();
  }

  /** The cold takes the pane back all at once. */
  function finishReice(): void {
    reicing = false;
    reiceT = 0;
    brokenAt = 0;
    ice.clearRect(0, 0, width, height);
    ice.drawImage(iceFull.canvas, 0, 0, width, height);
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

  /** Mjolnir does not land quietly: a bolt runs out of the dark above the
   *  pane into the blow, branches flickering, with a white flash as it goes. */
  function paintBolt(bolt: { x: number; y: number; at: number }): void {
    const t = (Date.now() - bolt.at) / 300;
    if (t < 0 || t > 1) return;
    const fade = 1 - t;
    c.save();
    c.fillStyle = 'rgba(215,238,255,' + (0.32 * fade).toFixed(3) + ')';
    c.fillRect(0, 0, width, height);
    const trace = (x0: number, y0: number, x1: number, y1: number): Array<[number, number]> => {
      const pts: Array<[number, number]> = [[x0, y0]];
      const steps = 6;
      for (let i = 1; i <= steps; i++) {
        const u = i / steps;
        const jx = i === steps ? 0 : random(-14, 14) * (1 - u * 0.6);
        pts.push([x0 + (x1 - x0) * u + jx, y0 + (y1 - y0) * u]);
      }
      return pts;
    };
    const strokePts = (pts: Array<[number, number]>, wdt: number, style: string) => {
      c.strokeStyle = style;
      c.lineWidth = wdt;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.beginPath();
      pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])));
      c.stroke();
    };
    const path = trace(bolt.x + random(-30, 30), -8, bolt.x, bolt.y);
    strokePts(path, 7, 'rgba(140,200,255,' + (0.35 * fade).toFixed(3) + ')');
    strokePts(path, 2.6, 'rgba(255,255,255,' + (0.95 * fade).toFixed(3) + ')');
    if (Math.random() < 0.8) {
      const bx = bolt.x + random(-10, 10);
      const by = bolt.y * random(0.3, 0.5);
      strokePts(trace(bx, by, bx + random(-46, 46), by + random(18, 44)), 1.4, 'rgba(200,232,255,' + (0.7 * fade).toFixed(3) + ')');
    }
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
        const pts = shardPoints(x + random(-8, 8), y + random(-8, 8), random(1.2, 2.4));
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
    const pieces = [shardPoints(x, y, r)];
    for (let i = 0; i < 3; i++) pieces.push(shardPoints(x + random(-r, r), y + random(-r, r), r * random(0.3, 0.5)));
    // The neighbours feel the blow too: smaller pieces give way nearby.
    const neighbours = 1 + Math.round(power * 3);
    for (let i = 0; i < neighbours; i++) {
      const a = random(0, Math.PI * 2);
      const d = r * random(1.3, 1.8);
      pieces.push(shardPoints(x + Math.cos(a) * d, y + Math.sin(a) * d, r * random(0.35, 0.5)));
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
    crackInk.drawImage(ice.canvas, 0, 0, width, height);
    crackInk.globalCompositeOperation = 'source-over';
    ice.drawImage(crackInk.canvas, 0, 0, width, height);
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
      const pts = shardPoints(x + random(-6, 6), y + random(-6, 6), random(1.6, 3.6));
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

  /** Mjolnir falling: drawn back, swung down onto the blow with its bolt,
   *  then rebounded and faded. Halfway through its swing the ice answers. */
  function paintSwing(s: Strike): void {
    const t = (Date.now() - s.at) / swingSpan(s);
    if (t < 0 || t > 1) return;
    const gx = s.x + 52;
    const gy = s.y - 54;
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
    drawHammerShape(gx, gy, base, off, t < 0.78 ? 1 : Math.max(0, 1 - (t - 0.78) / 0.22));
  }

  /** Mjolnir: a great bevelled head of steel, a leather-bound haft with
   *  chevron bands of metal, and the strap that hangs from its pommel. */
  function drawHammerShape(gx: number, gy: number, base: number, off: number, alpha: number): void {
    c.save();
    c.globalAlpha = alpha;
    c.translate(gx, gy);
    c.rotate(base + off);

    // The strap, thrown back over the shoulder as the hammer swings.
    c.strokeStyle = 'rgba(58,32,20,0.95)';
    c.lineWidth = 5.4;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-15, 1);
    c.bezierCurveTo(-24, -4, -30, -13, -24, -22);
    c.stroke();
    c.strokeStyle = 'rgba(126,76,44,0.95)';
    c.lineWidth = 3.4;
    c.beginPath();
    c.moveTo(-15, 1);
    c.bezierCurveTo(-24, -4, -30, -13, -24, -22);
    c.stroke();

    // The haft: leather, darker at its edges than down the middle.
    const leather = c.createLinearGradient(0, -6, 0, 6);
    leather.addColorStop(0, '#2c1509');
    leather.addColorStop(0.42, '#8a4e2a');
    leather.addColorStop(0.62, '#6d3a1e');
    leather.addColorStop(1, '#2a1308');
    c.fillStyle = leather;
    c.beginPath();
    c.moveTo(-16, -5.2);
    c.lineTo(45, -4.4);
    c.lineTo(45, 4.4);
    c.lineTo(-16, 5.2);
    c.quadraticCurveTo(-19.5, 0, -16, -5.2);
    c.closePath();
    c.fill();
    // The seam of the wrap, and the grain of the leather under it.
    c.strokeStyle = 'rgba(24,11,4,0.5)';
    c.lineWidth = 0.7;
    for (let gx2 = -12; gx2 < 42; gx2 += 3.6) {
      // Fixed, not rolled: the haft must not shimmer as it swings.
      const t = Math.abs(Math.sin(gx2 * 12.9898) * 43758.5453) % 1;
      c.beginPath();
      c.moveTo(gx2, -4.4 + t * 1.6);
      c.lineTo(gx2 + 1.6 + t * 1.5, 4.4 - t * 1.6);
      c.stroke();
    }

    // Bands of steel binding the wrap, each a chevron pointing at the head.
    [-8, -1, 6, 13, 20, 27, 34].forEach((bx) => {
      c.strokeStyle = 'rgba(18,26,34,0.55)';
      c.lineWidth = 2.1;
      c.beginPath();
      c.moveTo(bx, -4.9);
      c.lineTo(bx + 5, 0.5);
      c.lineTo(bx, 5.9);
      c.stroke();
      const steel = c.createLinearGradient(bx, -5, bx + 5, 5);
      steel.addColorStop(0, '#eaf2f9');
      steel.addColorStop(0.5, '#9fb0c0');
      steel.addColorStop(1, '#5c6b7a');
      c.strokeStyle = steel;
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(bx, -5.4);
      c.lineTo(bx + 5, 0);
      c.lineTo(bx, 5.4);
      c.stroke();
    });

    // Pommel cap and its ring.
    c.fillStyle = '#7f8f9e';
    c.beginPath();
    c.arc(-16.5, 0, 4.6, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = 'rgba(232,242,250,0.8)';
    c.lineWidth = 0.9;
    c.beginPath();
    c.arc(-16.5, 0, 4.6, -2.4, 0.6);
    c.stroke();
    c.strokeStyle = '#aebac7';
    c.lineWidth = 1.8;
    c.beginPath();
    c.arc(-22.5, -1.5, 2.6, 0, Math.PI * 2);
    c.stroke();

    // The collar where the haft meets the head.
    const collar = c.createLinearGradient(0, -8, 0, 8);
    collar.addColorStop(0, '#e8f1f8');
    collar.addColorStop(0.45, '#93a3b3');
    collar.addColorStop(1, '#46525f');
    c.fillStyle = collar;
    c.beginPath();
    c.moveTo(42, -7.6);
    c.lineTo(48, -6.6);
    c.lineTo(48, 6.6);
    c.lineTo(42, 7.6);
    c.closePath();
    c.fill();

    // The head hangs from the haft with its long, flat side toward you: the
    // broad face is wide across and shallow along the haft, and the two small
    // square faces you would strike with are turned edge-on, above and below.
    c.save();
    c.shadowColor = 'rgba(8,18,28,0.5)';
    c.shadowBlur = 10;
    c.shadowOffsetX = 2;
    c.shadowOffsetY = 5;
    const steel = c.createLinearGradient(0, -26, 0, 26);
    steel.addColorStop(0, '#e3ecf4');
    steel.addColorStop(0.3, '#a9b7c4');
    steel.addColorStop(0.62, '#68757f');
    steel.addColorStop(1, '#2f3944');
    c.fillStyle = steel;
    c.beginPath();
    c.moveTo(49, -25);
    c.lineTo(69, -25);
    c.lineTo(72, -22);
    c.lineTo(72, 22);
    c.lineTo(69, 25);
    c.lineTo(49, 25);
    c.lineTo(46, 22);
    c.lineTo(46, -22);
    c.closePath();
    c.fill();
    c.restore();

    // The two striking faces, seen almost edge-on: a narrow band each, bright
    // where the light catches the turn, dark where it falls away.
    const bevel = c.createLinearGradient(0, -25, 0, -20.5);
    bevel.addColorStop(0, '#f4fafe');
    bevel.addColorStop(1, '#93a3b1');
    c.fillStyle = bevel;
    c.beginPath();
    c.moveTo(49, -25);
    c.lineTo(69, -25);
    c.lineTo(70.5, -20.5);
    c.lineTo(47.5, -20.5);
    c.closePath();
    c.fill();
    const bevelLow = c.createLinearGradient(0, 20.5, 0, 25);
    bevelLow.addColorStop(0, '#8797a5');
    bevelLow.addColorStop(1, '#333d48');
    c.fillStyle = bevelLow;
    c.beginPath();
    c.moveTo(47.5, 20.5);
    c.lineTo(70.5, 20.5);
    c.lineTo(69, 25);
    c.lineTo(49, 25);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(14,22,30,0.5)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(47.5, -20.5);
    c.lineTo(70.5, -20.5);
    c.moveTo(47.5, 20.5);
    c.lineTo(70.5, 20.5);
    c.stroke();

    // The broad face: a raised border cut with knotwork around a plain plate.
    const facePlate = c.createLinearGradient(0, -20, 0, 20);
    facePlate.addColorStop(0, 'rgba(152,166,180,0.5)');
    facePlate.addColorStop(0.5, 'rgba(98,112,126,0.38)');
    facePlate.addColorStop(1, 'rgba(52,64,76,0.46)');
    c.fillStyle = facePlate;
    c.fillRect(47.5, -20.5, 23, 41);

    // Knotwork runs along the middle of each border strip.
    const knot = (shift: number, color: string, weight: number) => {
      c.strokeStyle = color;
      c.lineWidth = weight;
      [-19, 19].forEach((ky) => {
        for (let k = 0; k < 5; k++) {
          const kx = 51 + k * 3.6 + shift;
          c.beginPath();
          c.moveTo(kx, ky + 1.2);
          c.bezierCurveTo(kx + 1.2, ky - 1.3, kx + 2.6, ky + 1.3, kx + 3.6, ky - 0.4);
          c.stroke();
        }
      });
      [49, 69].forEach((kx) => {
        for (let k = 0; k < 7; k++) {
          const ky = -16 + k * 5.4 + shift;
          c.beginPath();
          c.moveTo(kx - 0.7, ky);
          c.bezierCurveTo(kx + 0.9, ky + 1.2, kx - 0.9, ky + 2.6, kx + 0.7, ky + 3.6);
          c.stroke();
        }
      });
    };
    knot(0.6, 'rgba(16,24,32,0.42)', 1.3);
    knot(0, 'rgba(238,246,253,0.4)', 0.9);

    // The plate itself: plain, brushed, and darker than its border.
    const plate = c.createLinearGradient(0, -17, 0, 17);
    plate.addColorStop(0, 'rgba(76,88,101,0.85)');
    plate.addColorStop(0.45, 'rgba(56,68,80,0.8)');
    plate.addColorStop(1, 'rgba(33,43,54,0.86)');
    c.fillStyle = plate;
    c.fillRect(50.5, -17.5, 17, 35);
    c.strokeStyle = 'rgba(20,28,36,0.4)';
    c.lineWidth = 0.9;
    c.strokeRect(50.5, -17.5, 17, 35);
    c.strokeStyle = 'rgba(226,238,250,0.15)';
    c.lineWidth = 0.7;
    for (let by = -15.5; by < 16; by += 2.4) {
      c.beginPath();
      c.moveTo(51.5, by);
      c.lineTo(66.5, by);
      c.stroke();
    }

    // Polished edges: the left one catches the light, the rest stays quiet.
    c.strokeStyle = 'rgba(255,255,255,0.5)';
    c.lineWidth = 1.1;
    c.beginPath();
    c.moveTo(46, -21);
    c.lineTo(46, 21);
    c.moveTo(49, -25);
    c.lineTo(69, -25);
    c.stroke();

    // The far side of the block, turned away and dark.
    c.fillStyle = 'rgba(24,34,44,0.4)';
    c.beginPath();
    c.moveTo(69, -25);
    c.lineTo(72, -22);
    c.lineTo(72, 22);
    c.lineTo(69, 25);
    c.lineTo(67.5, 25);
    c.lineTo(67.5, -25);
    c.closePath();
    c.fill();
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
    const gx = charging.x + 52;
    const gy = charging.y - 54;
    const base = Math.atan2(charging.y - gy, charging.x - gx);
    const tremble = held >= 1 ? Math.sin(Date.now() / 26) * 0.03 : Math.sin(Date.now() / 55) * 0.015 * held;
    const off = -1.4 - held * 0.95 + tremble;
    drawHammerShape(gx, gy, base, off, 1);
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
    tracePath(c, s.pts);
    if (s.steam) {
      // Vapour is the one thing here that is soft: it stays a puff.
      c.fillStyle = 'rgba(240,248,255,0.42)';
      c.fill();
      c.restore();
      return;
    }
    let top = Infinity;
    let bot = -Infinity;
    s.pts.forEach((p) => {
      top = Math.min(top, p[1]);
      bot = Math.max(bot, p[1]);
    });
    // Ice is lit from above: bright where the face turns up, blue where it
    // turns away and thickens.
    const sg = c.createLinearGradient(0, top, 0, bot);
    sg.addColorStop(0, 'rgba(250,254,255,0.96)');
    sg.addColorStop(0.45, 'rgba(196,232,250,0.9)');
    sg.addColorStop(1, 'rgba(122,180,220,0.92)');
    c.fillStyle = sg;
    c.fill();

    // The fracture face: one half of the splinter catches the light, the other
    // stays cold, with the lines where the crystal split.
    c.save();
    tracePath(c, s.pts);
    c.clip();
    c.beginPath();
    c.moveTo(s.pts[0][0], s.pts[0][1]);
    c.lineTo(s.pts[1][0], s.pts[1][1]);
    c.lineTo(0, 0);
    c.closePath();
    c.fillStyle = 'rgba(255,255,255,0.3)';
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.4)';
    c.lineWidth = 0.6;
    s.pts.forEach(([x, y], i) => {
      if (i > 2) return;
      c.beginPath();
      c.moveTo(x * 0.15, y * 0.15);
      c.lineTo(x * 0.95, y * 0.95);
      c.stroke();
    });
    c.restore();

    // The cut rim: bright on the side the light comes from, cold under it.
    tracePath(c, s.pts);
    c.strokeStyle = 'rgba(255,255,255,0.95)';
    c.lineWidth = 1.2;
    c.stroke();
    c.strokeStyle = 'rgba(96,150,190,0.4)';
    c.lineWidth = 0.8;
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
