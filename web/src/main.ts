import './polyfills.ts';
// Started before anything else, so a failure anywhere after this is written down.
import { installLog, record } from './app/log.ts';
import './app/import-storage.ts';
import { back, push, reset } from './app/router.ts';
import { applySeason } from './app/season.ts';
import { initEffects } from './app/effects.ts';
import { watchLag } from './app/perf.ts';
import { isApp, onNative, takeLaunchUrl } from './app/platform.ts';
import { finishLogin } from './net/lichess-api.ts';
import { homeScreen } from './screens/home.ts';
import { lichessScreen } from './screens/lichess.ts';
import { friendsScreen } from './screens/friends.ts';
import { threadScreen } from './screens/messages.ts';
import { initNotify } from './app/notify.ts';
import { toast } from './ui/widgets.ts';

installLog();

// Android asks this before closing the app on "back".
(window as any).p2pawnBack = back;

/** The address Lichess sends the player back to after signing in. */
function openLink(url: string): void {
  finishLogin(url).then(
    (done) => {
      if (!done) return;
      reset(homeScreen());
      push(lichessScreen());
    },
    (error: Error) => toast(error.message),
  );
}

onNative('open', (event) => openLink(event.url));

applySeason();
initEffects();
// A new invite or friend message calls for attention, on any screen.
initNotify((notice) => push(notice.kind === 'invite' ? friendsScreen() : threadScreen(notice.friend.id)));
// If the phone starts to drop frames with effects on, the player is asked once.
watchLag();
// The sky moves on with the clock.
setInterval(applySeason, 5 * 60 * 1000);
// A phone left open overnight may wake up in the next season.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) applySeason();
});

reset(homeScreen());
record('screen', 'home drawn');

// The first screen is up: the boot knight bows out.
const boot = document.getElementById('boot');
if (boot) {
  boot.className += ' done';
  window.setTimeout(() => {
    if (boot.parentNode) boot.parentNode.removeChild(boot);
  }, 350);
}

const launched = takeLaunchUrl();
if (launched) openLink(launched);
else if (!isApp && /[?&]state=/.test(location.href)) {
  const url = location.href;
  history.replaceState(null, '', location.pathname);
  openLink(url);
}
