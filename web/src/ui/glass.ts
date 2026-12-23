// The painted card on the home screen is a window: wipe the winter fog or the
// monsoon rain off it, or scatter the season with a finger in other seasons.
import type { SeasonId } from '../app/season.ts';
import { h } from './dom.ts';
import { burst, random } from './fx.ts';

type Point = (clientX: number, clientY: number, first: boolean) => void;

/** Follows a finger, or a held mouse button, over an element. */
function follow(el: HTMLElement, point: Point): () => void {
  let touched = 0; // a touch is followed by made-up mouse events
  const touch = (event: TouchEvent) => {
    touched = Date.now();
    if (event.type === 'touchmove') event.preventDefault();
    const at = event.changedTouches[0];
    point(at.clientX, at.clientY, event.type === 'touchstart');
  };
  const drag = (event: MouseEvent) => point(event.clientX, event.clientY, false);
  const up = () => {
    window.removeEventListener('mousemove', drag);
    window.removeEventListener('mouseup', up);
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
  el.addEventListener('mousedown', down);
  return () => {
    up();
    el.removeEventListener('touchstart', touch);
    el.removeEventListener('touchmove', touch);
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

function layer(width: number, height: number): CanvasRenderingContext2D {
  const el = document.createElement('canvas');
  el.width = width;
  el.height = height;
  return el.getContext('2d') as CanvasRenderingContext2D;
}

function disc(c: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string | CanvasGradient): void {
  c.fillStyle = fill;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}

function soft(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, core = 0): void {
  const g = c.createRadialGradient(x, y, r * core, x, y, r);
  g.addColorStop(0, 'rgba(' + color + ')');
  g.addColorStop(1, 'rgba(' + color.replace(/,[^,]*$/, ',0') + ')');
  disc(c, x, y, r, g);
}

/** A misted pane over the picture, cleared where the finger goes. */
function pane(host: HTMLElement, before: Node, kind: 'fog' | 'rain'): () => void {
  const width = host.offsetWidth;
  const height = host.offsetHeight;
  if (!width || !height) return () => {};
  const canvas = h('canvas', { class: 'glass', 'aria-hidden': 'true' });
  canvas.width = width;
  canvas.height = height;
  const hint = h('div', { class: 'hint' }, kind === 'fog' ? 'Wipe the fog with your finger' : 'Wipe the rain off with your finger');
  host.insertBefore(canvas, before);
  host.appendChild(hint);
  const c = canvas.getContext('2d') as CanvasRenderingContext2D;

  const mist = layer(width, height);
  mist.fillStyle = kind === 'fog' ? 'rgba(206,220,232,0.8)' : 'rgba(150,178,198,0.3)';
  mist.fillRect(0, 0, width, height);
  if (kind === 'fog') {
    for (let i = 0; i < 70; i++) soft(mist, random(0, width), random(0, height), random(18, 56), '240,246,250,0.22');
    for (let i = 0; i < 110; i++) disc(mist, random(0, width), random(0, height), random(0.6, 1.7), 'rgba(255,255,255,0.6)');
  }
  const wiped = layer(width, height); // where the finger has been

  const newDrop = (): Drop => ({ x: random(0, width), y: random(0, height), r: random(1.5, 4.2), speed: 0 });
  const drops: Drop[] = [];
  if (kind === 'rain') for (let i = 0; i < 80; i++) drops.push(newDrop());

  function paint(): void {
    c.clearRect(0, 0, width, height);
    c.drawImage(mist.canvas, 0, 0);
    c.globalCompositeOperation = 'destination-out';
    c.drawImage(wiped.canvas, 0, 0);
    c.globalCompositeOperation = 'source-over';
    drops.forEach((drop) => {
      if (drop.speed) {
        // The faster it runs, the longer the trail it leaves on the glass.
        c.strokeStyle = 'rgba(215,236,248,0.3)';
        c.lineWidth = drop.r;
        c.beginPath();
        c.moveTo(drop.x, drop.y - Math.min(30, 6 + drop.speed * 4));
        c.lineTo(drop.x, drop.y);
        c.stroke();
      }
      disc(c, drop.x, drop.y, drop.r, 'rgba(200,228,245,0.4)');
      c.strokeStyle = 'rgba(255,255,255,0.6)';
      c.lineWidth = 0.8;
      c.beginPath();
      c.arc(drop.x, drop.y, drop.r, 0.2, Math.PI - 0.2);
      c.stroke();
      disc(c, drop.x - drop.r * 0.3, drop.y - drop.r * 0.35, drop.r * 0.3, 'rgba(255,255,255,0.95)');
    });
  }

  let frame = 0;
  let last = 0;
  let idle = 0; // ticks since the last wipe
  function tick(time: number): void {
    frame = window.requestAnimationFrame(tick);
    if (time - last < 45) return;
    last = time;
    let changed = false;
    if (idle < 500) {
      idle++;
      // The mist creeps back: each step keeps a little less of the wipe.
      wiped.globalCompositeOperation = 'destination-out';
      wiped.fillStyle = 'rgba(0,0,0,' + (idle > 30 ? 0.035 : 0) + ')';
      wiped.fillRect(0, 0, width, height);
      wiped.globalCompositeOperation = 'source-over';
      changed = idle > 30;
    }
    if (kind === 'rain') {
      if (drops.length < 90 && Math.random() < 0.5) drops.push(newDrop());
      // A stuck drop lets go now and then.
      if (Math.random() < 0.04 && drops.length) {
        const drop = drops[Math.floor(Math.random() * drops.length)];
        if (!drop.speed) {
          drop.speed = 0.6;
          drop.r = Math.max(drop.r, 2.6);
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
      changed = true;
    }
    if (changed) paint();
  }

  let from: { x: number; y: number } | null = null;
  function wipe(clientX: number, clientY: number, first: boolean): void {
    const box = canvas.getBoundingClientRect();
    const x = clientX - box.left;
    const y = clientY - box.top;
    const start = first || !from ? { x, y } : from;
    const steps = Math.ceil(Math.sqrt((x - start.x) * (x - start.x) + (y - start.y) * (y - start.y)) / 8) + 1;
    for (let i = 1; i <= steps; i++) {
      const px = start.x + ((x - start.x) * i) / steps;
      const py = start.y + ((y - start.y) * i) / steps;
      soft(wiped, px, py, 30, '0,0,0,1', 0.55);
      for (let d = drops.length - 1; d >= 0; d--) {
        if (Math.abs(drops[d].x - px) < 24 && Math.abs(drops[d].y - py) < 24) drops.splice(d, 1);
      }
    }
    from = { x, y };
    idle = 0;
    hint.className = 'hint gone';
    paint();
  }

  const stopFollowing = follow(host, wipe);
  paint();
  frame = window.requestAnimationFrame(tick);
  return () => {
    stopFollowing();
    window.cancelAnimationFrame(frame);
    if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    if (hint.parentNode) hint.parentNode.removeChild(hint);
  };
}

/** Makes the season's picture answer the finger. Returns how to stop. */
export function playWindow(host: HTMLElement, season: SeasonId, before: Node): () => void {
  if (season === 'winter') return pane(host, before, 'fog');
  if (season === 'monsoon') return pane(host, before, 'rain');
  let last = 0;
  return follow(host, (x, y, first) => {
    if (!first && Date.now() - last < 90) return;
    last = Date.now();
    burst(season, x, y, first ? 0.8 : 0.3);
  });
}
