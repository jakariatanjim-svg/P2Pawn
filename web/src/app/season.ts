// Bangladesh's six seasons, by the revised Bangla calendar in which Pohela
// Boishakh is 14 April. The app dresses itself for the season it is.
import { settings } from './store.ts';
import { FESTIVALS, festivalOn, type Festival, type FestivalId } from './festivals.ts';
import { horizonSvg, skyAt, type SkyTime } from '../ui/scene.ts';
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

const named = (id: FestivalId | null) => FESTIVALS.filter((f) => f.id === id)[0] || null;

/** A festival being tried out, else the season picked in Settings, or today's. */
export function currentSeason(): Season {
  const tried = named(preview.festival);
  const id = tried ? tried.season : settings.season === 'auto' ? seasonOn(new Date()) : settings.season;
  return SEASONS.filter((season) => season.id === id)[0] || SEASONS[4];
}

/** Today's festival, if its season is the one showing, or one being tried out. */
export function currentFestival(): Festival | null {
  if (preview.festival) return named(preview.festival);
  const today = festivalOn(new Date());
  return today && today.season === currentSeason().id ? today : null;
}

/** What Settings is trying out; forgotten when the app restarts. */
export const preview: { sky: SkyTime | null; festival: FestivalId | null } = { sky: null, festival: null };

export function currentSky(): SkyTime {
  return preview.sky || skyAt(new Date());
}

const BASE = '#0f1318'; // also the Android status and navigation bars

function tint(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + alpha + ')';
}

/** Winter buttons wear that frozen style: a bright ice body, a cap of snow
 *  along the top with drips hanging from it, and a deep blue edge. */
const WINTER_ICE = [
  '.btn:not(.btn-ghost):not(.btn-danger){position:relative;overflow:hidden;background:linear-gradient(180deg,#cdeffb,#6fd3f0 55%,#2fb2dd);border-color:#0b6f9e;color:#06405e;box-shadow:inset 0 1px 0 rgba(255,255,255,0.8),inset 0 -3px 6px rgba(4,90,130,0.35),0 6px 18px rgba(2,40,70,0.35);text-shadow:0 1px 0 rgba(255,255,255,0.35)}',
  '.btn:not(.btn-ghost):not(.btn-danger)>*{position:relative;z-index:1}',
  '.btn:not(.btn-ghost):not(.btn-danger):before{content:"";position:absolute;left:0;right:0;top:0;height:42%;background:linear-gradient(180deg,#ffffff,#eefaff 60%,#d9f3fd);clip-path:polygon(0 0,100% 0,100% 36%,94% 56%,90% 38%,84% 64%,80% 40%,72% 58%,66% 42%,58% 76%,52% 44%,44% 62%,38% 42%,30% 70%,25% 46%,17% 60%,12% 42%,6% 58%,0 40%);pointer-events:none}',
  '.btn-primary{background:linear-gradient(180deg,rgba(255,255,255,0.28),rgba(255,255,255,0) 45%),linear-gradient(180deg,#7fe0f7,#25b4e4 48%,#0f8cbd);border:2px solid #075e86;color:#ffffff;text-shadow:0 1px 3px rgba(3,60,95,0.6);box-shadow:inset 0 2px 3px rgba(255,255,255,0.75),inset 0 -6px 10px rgba(3,75,115,0.45),0 8px 22px rgba(2,45,75,0.45)}',
  '.btn-primary:before{height:52%}',
  '.btn:not(.btn-ghost):not(.btn-danger):active{filter:brightness(0.96)}',
  '.icon-btn{background:linear-gradient(180deg,#cdeffb,#3bb9e4);border-color:#0b6f9e;color:#06405e;box-shadow:inset 0 1px 0 rgba(255,255,255,0.8),inset 0 -3px 6px rgba(4,90,130,0.35)}',
];

/** The season's colours, on top of style.css. Old WebViews have no CSS variables. */
function themeCss(season: Season): string {
  const p = season.palette;
  const soft = tint(p.accent, 0.16);
  const edge = tint(p.accent, 0.55);
  const horizon = 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(horizonSvg(season.id, p.accent)) + '")';
  const glow = tint(p.accent, 0.3);
  const rules = [
    'body{background-image:linear-gradient(180deg,' + BASE + ' 0%,' + p.sky + ' 45%,' + BASE + ' 100%)}',
    '.screen:not(.home):not(.game){background:' + horizon + ' no-repeat center bottom;background-size:100% auto}',
    // The game screen: a spotlight of the season's colour behind the board, and dark edges like a film frame.
    '.screen.game .game-main{background:radial-gradient(ellipse 60% 45% at 50% 48%,' + glow + ',rgba(0,0,0,0) 100%)}',
    '.screen.game:before{content:"";position:absolute;z-index:-1;top:0;left:0;right:0;bottom:0;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 50%,rgba(0,0,0,0.5) 100%);pointer-events:none}',
    // The home screen is lit from the top by the season's colour.
    '.screen.home:before{content:"";position:absolute;z-index:-1;top:0;left:0;right:0;height:360px;background:radial-gradient(ellipse 80% 100% at 50% 0%,' + glow + ',rgba(0,0,0,0) 100%);pointer-events:none}',
    // background-color, not background, so the sheen on .btn-primary shows through.
    // The glow under it carries the season's colour.
    '.btn-primary{box-shadow:inset 0 1px 0 rgba(255,255,255,0.35),inset 0 -2px 0 rgba(0,0,0,0.16),0 8px 26px ' + tint(p.accent, 0.4) + '}',
    '.btn-primary,.clock.running{background-color:' + p.accent + ';color:' + p.ink + '}',
    '.chip.on,.mode.featured{background:' + soft + ';border-color:' + edge + '}',
    '.chip.on{box-shadow:inset 0 1px 0 rgba(255,255,255,0.14),0 4px 14px ' + tint(p.accent, 0.28) + '}',
    // The mode cards pick up the season's colour from the top-left corner.
    '.tiles .mode{background:linear-gradient(160deg,' + soft + ',rgba(255,255,255,0.03) 70%)}',
    '.tiles .mode.featured{box-shadow:inset 0 1px 0 rgba(255,255,255,0.1),0 10px 28px ' + tint(p.accent, 0.24) + '}',
    '.toggle input:checked+i{background:' + p.accent + ';box-shadow:inset 0 1px 2px rgba(0,0,0,0.28),0 0 14px ' + tint(p.accent, 0.4) + '}',
    '.dots i.on{background:' + p.accent + '}',
    '.mode-icon,.section h2{color:' + p.accent + '}',
    // The game's action keys answer a press in the season's colour.
    '.action:active{background:' + soft + '}',
    '.card.waiting{border-color:' + edge + ';background:' + soft + '}',
    '.code{border-color:' + edge + '}',
    'input[type=text]:focus{outline-color:' + p.accent + '}',
    // Kept apart: a WebView that does not know :focus-visible drops the whole rule.
    'button:focus-visible{outline-color:' + p.accent + '}',
    '.board{box-shadow:0 0 0 4px ' + p.light + ',0 18px 36px rgba(0,0,0,0.45)}',
    '.sq.light,.picker-row,.set-preview .light{background:' + p.light + '}',
    '.sq.dark,.picker-row button:active,.set-preview .dark{background:' + p.dark + '}',
    '.sq.light .coord{color:' + p.coord + '}',
    '.sq.dark .coord{color:' + p.light + '}',
  ];
  if (season.id === 'winter') rules.push(...WINTER_ICE);
  return rules.join('');
}

let style: HTMLStyleElement | null = null;
let shown = '';
const watchers: Array<() => void> = [];

/** Puts the current season on screen. Cheap to call again. */
export function applySeason(): void {
  const season = currentSeason();
  const festival = currentFestival();
  // Performance mode draws no weather at all, whatever the weather switch says.
  const sky = settings.weather && !settings.performance;
  // The home picture is rebuilt when any of these change, so their switches
  // take effect the moment they are touched.
  const key =
    season.id +
    ' ' +
    sky +
    ' ' +
    currentSky() +
    ' ' +
    (festival && festival.id) +
    ' ' +
    settings.sceneMotion +
    ' ' +
    settings.windowGlass +
    ' ' +
    settings.tilt;
  if (key === shown) return;
  shown = key;
  // The boot screen is still up on the first pass: give it the season's ground,
  // so the hand-over from the native splash is one colour into another.
  const boot = document.getElementById('boot');
  if (boot) boot.style.background = season.palette.sky;
  if (!style) {
    style = document.createElement('style');
    document.head.appendChild(style);
  }
  style.textContent = themeCss(season);
  showWeather(sky ? season.id : null, currentSky());
  watchers.slice().forEach((watch) => watch());
}

export function onSeasonChange(watch: () => void): () => void {
  watchers.push(watch);
  return () => {
    const at = watchers.indexOf(watch);
    if (at >= 0) watchers.splice(at, 1);
  };
}
