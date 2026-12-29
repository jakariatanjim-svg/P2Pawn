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
  { id: 'eren-yeager', label: 'Eren Yeager' },
  { id: 'gohan', label: 'Gohan' },
  { id: 'gojo', label: 'Gojo' },
  { id: 'goku-ultra-instinct-omen', label: 'Goku' },
  { id: 'hinata', label: 'Hinata' },
  { id: 'ichigo', label: 'Ichigo' },
  { id: 'iori-yagami', label: 'Iori' },
  { id: 'itachi', label: 'Itachi' },
  { id: 'jinwoo', label: 'Jinwoo' },
  { id: 'kakashi', label: 'Kakashi' },
  { id: 'kyo-kusanagi', label: 'Kyo' },
  { id: 'lawliet', label: 'L' },
  { id: 'levi', label: 'Levi' },
  { id: 'light-yagami', label: 'Light' },
  { id: 'luffy', label: 'Luffy' },
  { id: 'madara-edo', label: 'Madara' },
  { id: 'mikasa', label: 'Mikasa' },
  { id: 'minato', label: 'Minato' },
  { id: 'muzan', label: 'Muzan' },
  { id: 'naruto-sage-mode', label: 'Naruto' },
  { id: 'nezuko', label: 'Nezuko' },
  { id: 'pain', label: 'Pain' },
  { id: 'rengoku', label: 'Rengoku' },
  { id: 'saitama', label: 'Saitama' },
  { id: 'sasuke-late-shippuden', label: 'Sasuke' },
  { id: 'sukuna', label: 'Sukuna' },
  { id: 'tanjiro', label: 'Tanjiro' },
  { id: 'tobi', label: 'Tobi' },
  { id: 'toji', label: 'Toji' },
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
