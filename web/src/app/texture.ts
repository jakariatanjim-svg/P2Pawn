// Each season gives the buttons, cards and chips a faint surface of its own:
// frost on winter, cracked clay in summer, wet beads in the monsoon, paper grain
// and leaf veins in autumn, dust in late autumn, and linen in spring. The marks
// are light and low in opacity, so text keeps its contrast.
import type { SeasonId } from './season.ts';

const LINE = 'fill="none" stroke-linecap="round"';

/** A six-spoked frost crystal, centred on (cx, cy). */
function crystal(cx: number, cy: number, r: number): string {
  let d = '';
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3;
    const ex = cx + Math.cos(a) * r;
    const ey = cy + Math.sin(a) * r;
    d += 'M' + cx + ' ' + cy + 'L' + ex.toFixed(1) + ' ' + ey.toFixed(1);
    const mx = cx + Math.cos(a) * r * 0.6;
    const my = cy + Math.sin(a) * r * 0.6;
    for (const side of [-0.8, 0.8]) {
      const b = a + side;
      d += 'M' + mx.toFixed(1) + ' ' + my.toFixed(1) + 'L' + (mx + Math.cos(b) * r * 0.35).toFixed(1) + ' ' + (my + Math.sin(b) * r * 0.35).toFixed(1);
    }
  }
  return d;
}

function svg(size: number, body: string): string {
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '">' + body + '</svg>';
}

const TILES: { [id in SeasonId]: string } = {
  winter: svg(
    56,
    '<path d="' + crystal(14, 14, 9) + '" ' + LINE + ' stroke="rgba(226,242,255,0.22)" stroke-width="1"/>' +
      '<path d="' + crystal(42, 40, 7) + '" ' + LINE + ' stroke="rgba(226,242,255,0.16)" stroke-width="0.9"/>',
  ),
  summer: svg(
    64,
    '<path d="M6 8L14 18L10 27L22 36L17 46M44 4L50 14L46 24L56 32L52 44M30 52L36 60" ' +
      LINE + ' stroke="rgba(255,214,170,0.16)" stroke-width="1"/>',
  ),
  monsoon: svg(
    40,
    '<circle cx="9" cy="10" r="3.2" fill="rgba(190,230,240,0.16)"/><circle cx="8" cy="9" r="0.9" fill="rgba(255,255,255,0.4)"/>' +
      '<circle cx="28" cy="24" r="2.4" fill="rgba(190,230,240,0.14)"/><circle cx="27.3" cy="23.4" r="0.7" fill="rgba(255,255,255,0.4)"/>' +
      '<circle cx="18" cy="34" r="2" fill="rgba(190,230,240,0.12)"/>',
  ),
  autumn: svg(
    60,
    '<path d="M10 50Q30 30 50 12M30 30Q36 26 40 22M30 30Q26 36 22 40" ' + LINE + ' stroke="rgba(255,230,190,0.13)" stroke-width="1"/>' +
      '<circle cx="14" cy="18" r="1" fill="rgba(255,230,190,0.12)"/><circle cx="46" cy="44" r="1.1" fill="rgba(255,230,190,0.1)"/><circle cx="40" cy="10" r="0.8" fill="rgba(255,230,190,0.12)"/>',
  ),
  'late-autumn': svg(
    28,
    '<circle cx="5" cy="7" r="1.2" fill="rgba(230,220,200,0.14)"/><circle cx="18" cy="15" r="1" fill="rgba(230,220,200,0.12)"/>' +
      '<circle cx="11" cy="22" r="1.3" fill="rgba(230,220,200,0.12)"/><circle cx="24" cy="4" r="0.9" fill="rgba(230,220,200,0.1)"/>',
  ),
  spring: svg(
    12,
    '<path d="M0 3H12M0 9H12M3 0V12M9 0V12" stroke="rgba(255,255,255,0.05)" stroke-width="1"/>',
  ),
};

/** Rules that put the season's surface on cards, buttons and chips. Add after the season's own rules. */
export function textureRules(id: SeasonId): string[] {
  const url = 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(TILES[id]) + '")';
  return ['.card,.chip,.btn,.btn-primary{background-image:' + url + '}'];
}
