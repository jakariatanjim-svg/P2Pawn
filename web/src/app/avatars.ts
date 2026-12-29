// The profile pictures the player can wear. The files live under
// web/static/avatars and reach the bundle through build-web.mjs.

export interface AvatarDef {
  id: string;
  label: string;
}

export const AVATARS: readonly AvatarDef[] = [
  { id: 'aizen', label: 'Aizen' },
  { id: 'akaza', label: 'Akaza' },
  { id: 'boruto-tbv', label: 'Boruto' },
  { id: 'denji', label: 'Denji' },
  { id: 'eren-yeager', label: 'Eren Yeager' },
  { id: 'gohan', label: 'Gohan' },
  { id: 'gojo', label: 'Gojo' },
  { id: 'goku-ultra-instinct-omen', label: 'Goku' },
  { id: 'himeno', label: 'Himeno' },
  { id: 'hinata', label: 'Hinata' },
  { id: 'ichigo', label: 'Ichigo' },
  { id: 'ino', label: 'Ino' },
  { id: 'iori-yagami', label: 'Iori' },
  { id: 'itachi', label: 'Itachi' },
  { id: 'jinwoo', label: 'Jinwoo' },
  { id: 'jiraiya', label: 'Jiraiya' },
  { id: 'kakashi', label: 'Kakashi' },
  { id: 'kaneki', label: 'Kaneki' },
  { id: 'kyo-kusanagi', label: 'Kyo' },
  { id: 'lawliet', label: 'L' },
  { id: 'levi', label: 'Levi' },
  { id: 'light-yagami', label: 'Light' },
  { id: 'luffy', label: 'Luffy' },
  { id: 'madara-edo', label: 'Madara' },
  { id: 'makima', label: 'Makima' },
  { id: 'mikasa', label: 'Mikasa' },
  { id: 'minato', label: 'Minato' },
  { id: 'muzan', label: 'Muzan' },
  { id: 'naruto-sage-mode', label: 'Naruto' },
  { id: 'nezuko', label: 'Nezuko' },
  { id: 'pain', label: 'Pain' },
  { id: 'pigeon', label: 'Pigeon' },
  { id: 'rengoku', label: 'Rengoku' },
  { id: 'saitama', label: 'Saitama' },
  { id: 'sarada', label: 'Sarada' },
  { id: 'sasuke-late-shippuden', label: 'Sasuke' },
  { id: 'sheru-bhai', label: 'Sheru Bhai' },
  { id: 'sukuna', label: 'Sukuna' },
  { id: 'tanjiro', label: 'Tanjiro' },
  { id: 'thukuna', label: 'Thukuna' },
  { id: 'tobi', label: 'Tobi' },
  { id: 'toji', label: 'Toji' },
  { id: 'tung-tung', label: 'Tung Tung' },
  { id: 'vegeta', label: 'Vegeta' },
  { id: 'yuji-itadori', label: 'Yuji' },
  { id: 'zenitsu-agatsuma', label: 'Zenitsu' },
  { id: 'zoro', label: 'Zoro' },
];

const BY_ID = new Map(AVATARS.map((def) => [def.id, def]));

/** The picture's address, or '' when the id is not one of ours. */
export function avatarUrl(id: string): string {
  return BY_ID.has(id) ? 'avatars/' + id + '.webp' : '';
}

export function avatarLabel(id: string): string {
  const def = BY_ID.get(id);
  return def ? def.label : '';
}

export interface BannerDef {
  id: string;
  label: string;
  /** CSS background for the swatch and the preview card. */
  css: string;
}

/**
 * Profile banners behind the picture. Gradient ones for now; painted banner
 * images slot into this same list when they are ready.
 */
export const BANNERS: readonly BannerDef[] = [
  { id: '', label: 'None', css: '' },
  { id: 'royal-black', label: 'Royal Black', css: 'url(banners/royal-black.webp) center/cover' },
  { id: 'neon-arc', label: 'Neon Arc', css: 'url(banners/neon-arc.webp) center/cover' },
  { id: 'phoenix', label: 'Phoenix', css: 'url(banners/phoenix.webp) center/cover' },
  { id: 'ice-crystal', label: 'Ice Crystal', css: 'url(banners/ice-crystal.webp) center/cover' },
  { id: 'nebula', label: 'Nebula', css: 'url(banners/nebula.webp) center/cover' },
  { id: 'emerald', label: 'Emerald', css: 'url(banners/emerald.webp) center/cover' },
  { id: 'crimson', label: 'Crimson', css: 'url(banners/crimson.webp) center/cover' },
  { id: 'abyss', label: 'Abyss', css: 'url(banners/abyss.webp) center/cover' },
  { id: 'sunset', label: 'Sunset', css: 'url(banners/sunset.webp) center/cover' },
  { id: 'cyber-grid', label: 'Cyber Grid', css: 'url(banners/cyber-grid.webp) center/cover' },
  { id: 'gold-wings', label: 'Golden Wings', css: 'url(banners/gold-wings.webp) center/cover' },
  { id: 'storm', label: 'Storm', css: 'url(banners/storm.webp) center/cover' },
  { id: 'velvet', label: 'Velvet', css: 'url(banners/velvet.webp) center/cover' },
  { id: 'aurora', label: 'Aurora', css: 'url(banners/aurora.webp) center/cover' },
  { id: 'lava', label: 'Lava', css: 'url(banners/lava.webp) center/cover' },
  { id: 'prism', label: 'Prism', css: 'url(banners/prism.webp) center/cover' },
  { id: 'maia', label: 'Maia', css: 'linear-gradient(135deg, #2b1432, #7b4a8f 55%, #a9c2e2)' },
  { id: 'rodent', label: 'Rodent', css: 'linear-gradient(135deg, #04262b, #0b4f4a 55%, #137a6b)' },
];

const BANNER_BY_ID = new Map(BANNERS.map((def) => [def.id, def]));

/** The banner's CSS background, or '' for none. */
export function bannerCss(id: string): string {
  const def = BANNER_BY_ID.get(id);
  return def ? def.css : '';
}

/** Whether the id is one of our banners ('' counts as none, still ours). */
export function hasBanner(id: string): boolean {
  return BANNER_BY_ID.has(id);
}
