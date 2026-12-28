// Calls for attention while the app is open: a chime and a pop-up when a friend
// writes, sends a game invite, or chats during a game. The pop-up can be tapped
// through to the thing it is about. Nothing here runs while the app is in the
// background.
import type { IncomingNotice } from '../net/friends.ts';
import { onIncoming } from '../net/friends.ts';
import { playNotice } from '../ui/sound.ts';
import { toastAction } from '../ui/widgets.ts';

/** Long text is cut, so a pop-up stays a line. */
function short(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 80 ? clean.slice(0, 79) + '…' : clean;
}

/** Only the chime, for a line that is already on screen. */
export function chime(): void {
  if (document.hidden) return;
  playNotice();
}

/** The chime, and a pop-up that runs the given action when tapped. */
export function callFor(message: string, label: string, run: () => void): void {
  if (document.hidden) return;
  playNotice();
  toastAction(short(message), label, run);
}

/** Calls for every new invite and friend message, whichever screen is up, a game included. */
export function initNotify(open: (notice: IncomingNotice) => void): void {
  onIncoming((notice) => {
    if (notice.kind === 'invite') {
      callFor('Game invite from ' + notice.friend.name + ' · code ' + notice.text, 'View', () => open(notice));
    } else {
      callFor(notice.friend.name + ': ' + notice.text, 'Open', () => open(notice));
    }
  });
}
