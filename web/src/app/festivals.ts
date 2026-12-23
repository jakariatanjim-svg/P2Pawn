// The days of the Bangla year the app celebrates, by the revised calendar.
import type { SeasonId } from './season.ts';

export type FestivalId = 'boishakh' | 'falgun' | 'nabanna' | 'shakrain';

export interface Festival {
  id: FestivalId;
  name: string;
  season: SeasonId;
  month: number; // 1 to 12
  day: number;
}

export const FESTIVALS: Festival[] = [
  { id: 'boishakh', name: 'Pohela Boishakh', season: 'summer', month: 4, day: 14 },
  { id: 'falgun', name: 'Pohela Falgun', season: 'spring', month: 2, day: 14 },
  { id: 'nabanna', name: 'Nabanna', season: 'late-autumn', month: 11, day: 16 },
  { id: 'shakrain', name: 'Shakrain', season: 'winter', month: 1, day: 14 },
];

export function festivalOn(date: Date): Festival | null {
  return FESTIVALS.filter((f) => f.month === date.getMonth() + 1 && f.day === date.getDate())[0] || null;
}

const bangla = (n: number) => String(n).replace(/\d/g, (digit) => '০১২৩৪৫৬৭৮৯'.charAt(Number(digit)));

export function greeting(festival: Festival, date: Date): string {
  if (festival.id === 'boishakh') {
    // The year that begins on the coming 14 April (today's, on the day itself).
    const passed = date.getMonth() > 3 || (date.getMonth() === 3 && date.getDate() > 14);
    return 'শুভ নববর্ষ ' + bangla(date.getFullYear() + (passed ? 1 : 0) - 593);
  }
  if (festival.id === 'falgun') return 'শুভ বসন্ত';
  if (festival.id === 'nabanna') return 'নবান্নের শুভেচ্ছা';
  return 'শুভ সাকরাইন';
}
