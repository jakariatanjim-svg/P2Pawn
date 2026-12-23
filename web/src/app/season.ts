// Bangladesh's six seasons, by the revised Bangla calendar in which Pohela
// Boishakh is 14 April. The app dresses itself for the season it is.
import { settings } from './store.ts';
import { horizonSvg } from '../ui/scene.ts';
import { showWeather } from '../ui/weather.ts';

export type SeasonId = 'summer' | 'monsoon' | 'autumn' | 'late-autumn' | 'winter' | 'spring';

interface Palette {
  accent: string; // main buttons, selection, the running clock
  ink: string; // text on the accent
  sky: string; // tint of the page behind everything
  light: string; // board squares
  dark: string;
  coord: string; // coordinates on the light squares
}

export interface Season {
  id: SeasonId;
  name: string;
  months: string;
  dates: string;
  palette: Palette;
}

/** In the order of the Bangla year. */
export const SEASONS: Season[] = [
  {
    id: 'summer',
    name: 'Summer',
    months: 'Boishakh – Joishtho',
    dates: '14 April to 14 June',
    palette: { accent: '#ff9055', ink: '#2b1204', sky: '#3b2018', light: '#fbe6c6', dark: '#bf7e55', coord: '#96592f' },
  },
  {
    id: 'monsoon',
    name: 'Monsoon',
    months: 'Asharh – Shrabon',
    dates: '15 June to 15 August',
    palette: { accent: '#64ccbc', ink: '#04231e', sky: '#132c37', light: '#dfeae7', dark: '#5d8d8b', coord: '#467270' },
  },
  {
    id: 'autumn',
    name: 'Autumn',
    months: 'Bhadro – Ashwin',
    dates: '16 August to 16 October',
    palette: { accent: '#93c4ff', ink: '#0a1d35', sky: '#172d4a', light: '#eef3fa', dark: '#7397c1', coord: '#52739c' },
  },
  {
    id: 'late-autumn',
    name: 'Late autumn',
    months: 'Kartik – Agrahayan',
    dates: '17 October to 15 December',
    palette: { accent: '#eabd4d', ink: '#241a02', sky: '#36270f', light: '#f6e8bd', dark: '#a7884a', coord: '#846930' },
  },
  {
    id: 'winter',
    name: 'Winter',
    months: 'Poush – Magh',
    dates: '16 December to 13 February',
    palette: { accent: '#a9d5f3', ink: '#0b1e2e', sky: '#1c2f43', light: '#e7eef3', dark: '#7a96ab', coord: '#587387' },
  },
  {
    id: 'spring',
    name: 'Spring',
    months: 'Falgun – Chaitra',
    dates: '14 February to 13 April',
    palette: { accent: '#ffb341', ink: '#2b1800', sky: '#35202a', light: '#f9f0d3', dark: '#86a461', coord: '#627e45' },
  },
];

/** Every day of the year falls in one season; winter runs over the new year. */
export function seasonOn(date: Date): SeasonId {
  const day = (date.getMonth() + 1) * 100 + date.getDate();
  if (day >= 1216 || day < 214) return 'winter';
  if (day < 414) return 'spring';
  if (day < 615) return 'summer';
  if (day < 816) return 'monsoon';
  if (day < 1017) return 'autumn';
  return 'late-autumn';
}

/** The season picked in Settings, or today's. */
export function currentSeason(): Season {
  const today = seasonOn(new Date());
  const picked = SEASONS.filter((season) => season.id === settings.season)[0];
  return picked || SEASONS.filter((season) => season.id === today)[0];
}

const BASE = '#0f1318'; // also the Android status and navigation bars

function tint(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + alpha + ')';
}

/** The season's colours, on top of style.css. Old WebViews have no CSS variables. */
function themeCss(season: Season): string {
  const p = season.palette;
  const soft = tint(p.accent, 0.16);
  const edge = tint(p.accent, 0.55);
  const horizon = 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(horizonSvg(season.id, p.accent)) + '")';
  return [
    'body{background-image:linear-gradient(180deg,' + BASE + ' 0%,' + p.sky + ' 45%,' + BASE + ' 100%)}',
    '.screen:not(.home):not(.game){background:' + horizon + ' no-repeat center bottom;background-size:100% auto}',
    '.btn-primary,.clock.running{background:' + p.accent + ';color:' + p.ink + '}',
    '.chip.on,.mode.featured{background:' + soft + ';border-color:' + edge + '}',
    '.toggle input:checked+i,.dots i.on{background:' + p.accent + '}',
    '.mode-icon,.section h2{color:' + p.accent + '}',
    '.card.waiting,.code{border-color:' + edge + '}',
    'input[type=text]:focus{outline-color:' + p.accent + '}',
    // Kept apart: a WebView that does not know :focus-visible drops the whole rule.
    'button:focus-visible{outline-color:' + p.accent + '}',
    '.board{box-shadow:0 0 0 4px ' + p.light + ',0 18px 36px rgba(0,0,0,0.45)}',
    '.sq.light,.picker-row{background:' + p.light + '}',
    '.sq.dark,.picker-row button:active{background:' + p.dark + '}',
    '.sq.light .coord{color:' + p.coord + '}',
    '.sq.dark .coord{color:' + p.light + '}',
  ].join('');
}

let style: HTMLStyleElement | null = null;
let shown = '';
const watchers: Array<() => void> = [];

/** Puts the current season on screen. Cheap to call again. */
export function applySeason(): void {
  const season = currentSeason();
  const key = season.id + ' ' + settings.effects;
  if (key === shown) return;
  shown = key;
  if (!style) {
    style = document.createElement('style');
    document.head.appendChild(style);
  }
  style.textContent = themeCss(season);
  showWeather(settings.effects ? season.id : null);
  watchers.slice().forEach((watch) => watch());
}

export function onSeasonChange(watch: () => void): () => void {
  watchers.push(watch);
  return () => {
    const at = watchers.indexOf(watch);
    if (at >= 0) watchers.splice(at, 1);
  };
}
