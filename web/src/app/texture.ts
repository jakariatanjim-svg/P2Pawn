// Each season gives the buttons, cards and chips a quiet surface of its own.
// Winter: a glass pane with powder snow resting on its top edge.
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
  const steps = 3 + Math.floor(next() * 3);
  for (let i = 0; i < steps; i++) {
    a += (next() - 0.5) * 0.9;
    cx += Math.cos(a) * length;
    cy += Math.sin(a) * length;
    d += 'L' + f(cx) + ' ' + f(cy);
    if (depth > 0 && next() < 0.35) branches += crack(next, cx, cy, length * 0.7, a + (next() < 0.5 ? -0.8 : 0.8), depth - 1);
  }
  return '<path d="' + d + '" fill="none"/>' + branches;
}

const TILES: { [id in SeasonId]: string } = {
  winter: (() => {
    // Powder snow: soft drifts on a strip, meant to repeat along the top edge only.
    const defs =
      '<radialGradient id="s" cx="50%" cy="45%" r="50%">' +
      '<stop offset="0" stop-color="#ffffff" stop-opacity="0.95"/>' +
      '<stop offset="0.6" stop-color="#eef6fb" stop-opacity="0.55"/>' +
      '<stop offset="1" stop-color="#dcebf5" stop-opacity="0"/>' +
      '</radialGradient>';
    const drifts: Array<[number, number, number, number]> = [
      [14, 9, 13, 5],
      [38, 7, 19, 6],
      [64, 10, 15, 4],
      [86, 7, 21, 6],
      [108, 10, 13, 5],
    ];
    const body =
      '<ellipse cx="60" cy="15" rx="60" ry="4" fill="#1d3550" fill-opacity="0.16"/>' +
      drifts.map((d) => '<ellipse cx="' + d[0] + '" cy="' + d[1] + '" rx="' + d[2] + '" ry="' + d[3] + '" fill="url(#s)"/>').join('') +
      '<circle cx="24" cy="3" r="0.8" fill="#ffffff" fill-opacity="0.8"/><circle cx="72" cy="2" r="0.6" fill="#ffffff" fill-opacity="0.7"/>' +
      '<circle cx="98" cy="4" r="0.7" fill="#ffffff" fill-opacity="0.8"/><circle cx="50" cy="3" r="0.5" fill="#ffffff" fill-opacity="0.6"/>';
    return svg(120, 24, defs, body);
  })(),

  summer: (() => {
    const next = random(11);
    const defs =
      '<radialGradient id="b" cx="50%" cy="50%" r="50%">' +
      '<stop offset="0" stop-color="#c98a5a" stop-opacity="0.22"/>' +
      '<stop offset="1" stop-color="#c98a5a" stop-opacity="0"/>' +
      '</radialGradient>';
    let blotches = '';
    for (let i = 0; i < 6; i++) {
      blotches += '<ellipse cx="' + f(next() * 96) + '" cy="' + f(next() * 96) + '" rx="' + f(14 + next() * 14) + '" ry="' + f(10 + next() * 10) + '" fill="url(#b)"/>';
    }
    let cracks = '';
    for (let i = 0; i < 4; i++) {
      cracks += crack(next, next() * 96, next() * 96, 9 + next() * 6, next() * Math.PI * 2, 2);
    }
    // The shadow line under each crack makes it look cut into the surface.
    const body =
      blotches +
      '<g transform="translate(0.7 0.7)" stroke="#000000" stroke-opacity="0.16" stroke-width="0.9" stroke-linecap="round">' + cracks + '</g>' +
      '<g stroke="#ffd6aa" stroke-opacity="0.16" stroke-width="0.8" stroke-linecap="round">' + cracks + '</g>';
    return svg(96, 96, defs, body);
  })(),

  monsoon: (() => {
    const next = random(23);
    const defs =
      '<radialGradient id="w" cx="32%" cy="28%" r="60%">' +
      '<stop offset="0" stop-color="#ffffff" stop-opacity="0.5"/>' +
      '<stop offset="0.3" stop-color="#cfeef6" stop-opacity="0.26"/>' +
      '<stop offset="1" stop-color="#5fa9bd" stop-opacity="0.1"/>' +
      '</radialGradient>';
    let beads = '';
    for (let i = 0; i < 9; i++) {
      const x = next() * 64;
      const y = next() * 64;
      const r = 2.6 + next() * 3.4;
      beads +=
        '<circle cx="' + f(x) + '" cy="' + f(y) + '" r="' + f(r) + '" fill="url(#w)"/>' +
        '<circle cx="' + f(x - r * 0.35) + '" cy="' + f(y - r * 0.4) + '" r="' + f(r * 0.18) + '" fill="#ffffff" fill-opacity="0.7"/>';
    }
    return svg(64, 64, defs, beads);
  })(),

  autumn: (() => {
    const next = random(37);
    let fibres = '';
    for (let i = 0; i < 46; i++) {
      const x = next() * 96;
      const y = next() * 96;
      const bend = (next() - 0.5) * 10;
      const light = next() < 0.5;
      fibres +=
        '<path d="M' + f(x) + ' ' + f(y) + 'q' + f(4 + next() * 6) + ' ' + f(bend) + ' ' + f(8 + next() * 8) + ' ' + f(bend * 0.3) +
        '" stroke="' + (light ? '#fff1d6' : '#7a4a24') + '" stroke-opacity="' + f(light ? 0.1 : 0.12) + '" stroke-width="0.6" fill="none"/>';
    }
    const vein =
      '<path d="M8 84Q48 44 90 10" stroke="#ffe6bf" stroke-opacity="0.08" stroke-width="1" fill="none"/>' +
      '<path d="M48 44Q58 42 66 34" stroke="#ffe6bf" stroke-opacity="0.07" stroke-width="0.7" fill="none"/>';
    return svg(96, 96, '', fibres + vein);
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
      haze += '<ellipse cx="' + f(next() * 80) + '" cy="' + f(next() * 80) + '" rx="' + f(18 + next() * 16) + '" ry="' + f(12 + next() * 10) + '" fill="url(#d)"/>';
    }
    let specks = '';
    for (let i = 0; i < 34; i++) {
      specks += '<circle cx="' + f(next() * 80) + '" cy="' + f(next() * 80) + '" r="' + f(0.4 + next() * 0.6) + '" fill="#e6dccb" fill-opacity="0.2"/>';
    }
    return svg(80, 80, defs, haze + specks);
  })(),

  spring: (() => {
    // Linen: crossed threads, with a faint dark line beside each light one.
    const body =
      '<path d="M0 3H18M0 9H18M0 15H18" stroke="#ffffff" stroke-opacity="0.04" stroke-width="2.2"/>' +
      '<path d="M3 0V18M9 0V18M15 0V18" stroke="#ffffff" stroke-opacity="0.035" stroke-width="2.2"/>' +
      '<path d="M0 5.4H18M0 11.4H18" stroke="#000000" stroke-opacity="0.05" stroke-width="0.8"/>' +
      '<path d="M5.4 0V18M11.4 0V18" stroke="#000000" stroke-opacity="0.05" stroke-width="0.8"/>';
    return svg(18, 18, '', body);
  })(),
};

/** Rules that put the season's surface on cards, buttons and chips. Add after the season's own rules. */
export function textureRules(id: SeasonId): string[] {
  const url = (svgText: string) => 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText) + '")';
  if (id === 'winter') {
    // Glass: a faint sheen from the top, a light rim, and the snow lying along the top edge.
    const sheen = 'linear-gradient(180deg,rgba(255,255,255,0.16) 0%,rgba(255,255,255,0.04) 45%,rgba(255,255,255,0.08) 100%)';
    return [
      '.card,.chip,.btn,.btn-primary{background-image:' + url(TILES.winter) + ',' + sheen + ';background-repeat:repeat-x;background-position:top left}',
      '.card,.chip,.btn{box-shadow:inset 0 1px 0 rgba(255,255,255,0.4),inset 0 0 0 1px rgba(255,255,255,0.1)}',
      '.btn-primary{box-shadow:inset 0 1px 0 rgba(255,255,255,0.4),inset 0 0 0 1px rgba(255,255,255,0.1),0 8px 20px rgba(0,0,0,0.25)}',
    ];
  }
  return ['.card,.chip,.btn,.btn-primary{background-image:' + url(TILES[id]) + '}'];
}
