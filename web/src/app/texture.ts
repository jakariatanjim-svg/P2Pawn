// Each season gives the buttons, cards and chips a surface of its own.
// Winter: a frosted glass pane with powder snow piled along its top edge.
// Summer: dry clay with fine cracks. Monsoon: wet glass with beads of water.
// Autumn: old paper with fibres. Late autumn: a haze of dust. Spring: linen.
// The marks stay light and low in opacity, so text keeps its contrast.
import type { SeasonId } from './season.ts';

/** A small seeded random source, so every visit draws the same surface. */
function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

function f(n: number): string {
  return n.toFixed(1);
}

function svg(width: number, height: number, defs: string, body: string): string {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '">' +
    (defs ? '<defs>' + defs + '</defs>' : '') +
    body +
    '</svg>'
  );
}

/** A branching crack drawn as a short random walk. */
function crack(next: () => number, x: number, y: number, length: number, angle: number, depth: number): string {
  let d = 'M' + f(x) + ' ' + f(y);
  let cx = x;
  let cy = y;
  let a = angle;
  let branches = '';
  const steps = 3 + Math.floor(next() * 4);
  for (let i = 0; i < steps; i++) {
    a += (next() - 0.5) * 0.9;
    cx += Math.cos(a) * length;
    cy += Math.sin(a) * length;
    d += 'L' + f(cx) + ' ' + f(cy);
    if (depth > 0 && next() < 0.4) branches += crack(next, cx, cy, length * 0.7, a + (next() < 0.5 ? -0.8 : 0.8), depth - 1);
  }
  return '<path d="' + d + '" fill="none"/>' + branches;
}

/**
 * Powder snow: soft mounds of different heights along a strip. The bottom of the
 * strip sits on the edge, and a faint blue shadow lies under the drift.
 */
function powder(next: () => number, width: number, base: number): string {
  const mounds: Array<{ c: number; w: number; h: number }> = [];
  for (let i = 0; i < 7; i++) {
    mounds.push({ c: next() * width, w: 9 + next() * 14, h: 6 + next() * 11 });
  }
  let d = 'M0 ' + f(base);
  for (let x = 0; x <= width; x += 3) {
    let h = 0;
    mounds.forEach((m) => {
      // Wrap the mound around the strip, so the pattern repeats without a seam.
      for (const shift of [-width, 0, width]) {
        const dx = x - (m.c + shift);
        h = Math.max(h, m.h * Math.exp(-(dx * dx) / (2 * m.w * m.w)));
      }
    });
    d += 'L' + f(x) + ' ' + f(base - h);
  }
  d += 'L' + width + ' ' + f(base) + 'Z';
  const grains = [];
  for (let i = 0; i < 16; i++) {
    grains.push('<circle cx="' + f(next() * width) + '" cy="' + f(base - 2 - next() * 8) + '" r="' + f(0.35 + next() * 0.4) + '" fill="#ffffff" fill-opacity="0.85"/>');
  }
  return (
    '<path d="' + d + '" fill="url(#snow)"/>' +
    '<ellipse cx="' + f(width / 2) + '" cy="' + f(base + 1) + '" rx="' + f(width / 2) + '" ry="2.4" fill="#1d3550" fill-opacity="0.16"/>' +
    grains.join('')
  );
}

const TILES: { [id in SeasonId]: string } = {
  winter: (() => {
    const next = random(7);
    const defs =
      '<linearGradient id="snow" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#ffffff" stop-opacity="0.98"/>' +
      '<stop offset="0.45" stop-color="#f3f8fb" stop-opacity="0.92"/>' +
      '<stop offset="1" stop-color="#c9dcea" stop-opacity="0.8"/>' +
      '</linearGradient>';
    return svg(160, 30, defs, powder(next, 160, 26));
  })(),

  summer: (() => {
    const next = random(11);
    const defs =
      '<radialGradient id="b" cx="50%" cy="50%" r="50%">' +
      '<stop offset="0" stop-color="#c98a5a" stop-opacity="0.24"/>' +
      '<stop offset="1" stop-color="#c98a5a" stop-opacity="0"/>' +
      '</radialGradient>';
    let blotches = '';
    for (let i = 0; i < 7; i++) {
      blotches += '<ellipse cx="' + f(next() * 128) + '" cy="' + f(next() * 128) + '" rx="' + f(18 + next() * 20) + '" ry="' + f(12 + next() * 14) + '" fill="url(#b)"/>';
    }
    let cracks = '';
    for (let i = 0; i < 5; i++) {
      cracks += crack(next, next() * 128, next() * 128, 11 + next() * 8, next() * Math.PI * 2, 2);
    }
    let grains = '';
    for (let i = 0; i < 60; i++) {
      grains += '<circle cx="' + f(next() * 128) + '" cy="' + f(next() * 128) + '" r="' + f(0.4 + next() * 0.5) + '" fill="#ffd9b0" fill-opacity="0.1"/>';
    }
    // The shadow line under each crack makes it look cut into the surface.
    const body =
      blotches +
      grains +
      '<g transform="translate(0.8 0.8)" stroke="#000000" stroke-opacity="0.18" stroke-width="1" stroke-linecap="round">' + cracks + '</g>' +
      '<g stroke="#ffd6aa" stroke-opacity="0.14" stroke-width="0.8" stroke-linecap="round">' + cracks + '</g>';
    return svg(128, 128, defs, body);
  })(),

  monsoon: (() => {
    const next = random(23);
    const defs =
      '<radialGradient id="w" cx="32%" cy="28%" r="60%">' +
      '<stop offset="0" stop-color="#ffffff" stop-opacity="0.5"/>' +
      '<stop offset="0.3" stop-color="#cfeef6" stop-opacity="0.24"/>' +
      '<stop offset="1" stop-color="#5fa9bd" stop-opacity="0.1"/>' +
      '</radialGradient>';
    let body = '';
    for (let i = 0; i < 9; i++) {
      const x = next() * 96;
      const y = next() * 96;
      const r = 3 + next() * 4;
      // A drop that has started to run leaves a faint trail below it.
      if (next() < 0.5) {
        const len = 10 + next() * 16;
        body +=
          '<path d="M' + f(x) + ' ' + f(y) + 'L' + f(x) + ' ' + f(y + len) +
          '" stroke="#cfeef6" stroke-opacity="0.12" stroke-width="' + f(r * 0.6) + '" stroke-linecap="round"/>';
      }
      body +=
        '<circle cx="' + f(x) + '" cy="' + f(y) + '" r="' + f(r) + '" fill="url(#w)"/>' +
        '<circle cx="' + f(x - r * 0.35) + '" cy="' + f(y - r * 0.4) + '" r="' + f(r * 0.18) + '" fill="#ffffff" fill-opacity="0.7"/>';
    }
    return svg(96, 96, defs, body);
  })(),

  autumn: (() => {
    const next = random(37);
    let fibres = '';
    for (let i = 0; i < 70; i++) {
      const x = next() * 128;
      const y = next() * 128;
      const bend = (next() - 0.5) * 12;
      const light = next() < 0.5;
      fibres +=
        '<path d="M' + f(x) + ' ' + f(y) + 'q' + f(4 + next() * 7) + ' ' + f(bend) + ' ' + f(9 + next() * 9) + ' ' + f(bend * 0.3) +
        '" stroke="' + (light ? '#fff1d6' : '#7a4a24') + '" stroke-opacity="' + f(light ? 0.1 : 0.12) + '" stroke-width="0.6" fill="none"/>';
    }
    let grain = '';
    for (let i = 0; i < 140; i++) {
      grain += '<circle cx="' + f(next() * 128) + '" cy="' + f(next() * 128) + '" r="0.4" fill="#7a4a24" fill-opacity="0.07"/>';
    }
    const vein =
      '<path d="M8 116Q60 56 120 14" stroke="#ffe6bf" stroke-opacity="0.08" stroke-width="1" fill="none"/>' +
      '<path d="M60 56Q72 52 84 42" stroke="#ffe6bf" stroke-opacity="0.07" stroke-width="0.7" fill="none"/>';
    return svg(128, 128, '', fibres + grain + vein);
  })(),

  'late-autumn': (() => {
    const next = random(51);
    const defs =
      '<radialGradient id="d" cx="50%" cy="50%" r="50%">' +
      '<stop offset="0" stop-color="#d6cab4" stop-opacity="0.2"/>' +
      '<stop offset="1" stop-color="#d6cab4" stop-opacity="0"/>' +
      '</radialGradient>';
    let haze = '';
    for (let i = 0; i < 5; i++) {
      haze += '<ellipse cx="' + f(next() * 96) + '" cy="' + f(next() * 96) + '" rx="' + f(22 + next() * 18) + '" ry="' + f(14 + next() * 12) + '" fill="url(#d)"/>';
    }
    let specks = '';
    for (let i = 0; i < 40; i++) {
      specks += '<circle cx="' + f(next() * 96) + '" cy="' + f(next() * 96) + '" r="' + f(0.4 + next() * 0.7) + '" fill="#e6dccb" fill-opacity="0.2"/>';
    }
    return svg(96, 96, defs, haze + specks);
  })(),

  spring: (() => {
    // Linen: crossed threads, with a thicker slub now and then.
    const body =
      '<path d="M0 4H24M0 12H24M0 20H24" stroke="#ffffff" stroke-opacity="0.045" stroke-width="2.6"/>' +
      '<path d="M4 0V24M12 0V24M20 0V24" stroke="#ffffff" stroke-opacity="0.04" stroke-width="2.6"/>' +
      '<path d="M0 8.2H24M0 16.2H24" stroke="#000000" stroke-opacity="0.06" stroke-width="0.9"/>' +
      '<path d="M8.2 0V24M16.2 0V24" stroke="#000000" stroke-opacity="0.06" stroke-width="0.9"/>' +
      '<path d="M12 2Q13 12 12 22" stroke="#ffffff" stroke-opacity="0.07" stroke-width="1.6" fill="none"/>';
    return svg(24, 24, '', body);
  })(),
};

/** Rules that put the season's surface on cards, buttons and chips. Add after the season's own rules. */
export function textureRules(id: SeasonId): string[] {
  const url = (svgText: string) => 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText) + '")';
  if (id === 'winter') {
    // Frosted glass: a translucent white sheen, a light rim, and the powder snow on the top edge.
    const sheen = 'linear-gradient(180deg,rgba(255,255,255,0.2) 0%,rgba(255,255,255,0.05) 40%,rgba(255,255,255,0.1) 100%)';
    return [
      '.card,.chip,.btn,.btn-primary{background-image:' + url(TILES.winter) + ',' + sheen + ';background-repeat:repeat-x;background-position:top left}',
      '.card,.chip,.btn{box-shadow:inset 0 1px 0 rgba(255,255,255,0.4),inset 0 0 0 1px rgba(255,255,255,0.12)}',
      '.btn-primary{box-shadow:inset 0 1px 0 rgba(255,255,255,0.4),inset 0 0 0 1px rgba(255,255,255,0.12),0 8px 20px rgba(0,0,0,0.25)}',
    ];
  }
  return ['.card,.chip,.btn,.btn-primary{background-image:' + url(TILES[id]) + '}'];
}
