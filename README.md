<div align="center">

# ♟️ P2Pawn

### Chess for two, phone to phone

Play a friend on your own phones, with no account and no sign-up.<br>
Made to run on older Android phones too.

[![Android 5.0+](https://img.shields.io/badge/Android-5.0%2B-3DDC84?style=flat-square&logo=android&logoColor=white)](#requirements)
![In development](https://img.shields.io/badge/status-in%20development-f59e0b?style=flat-square)

**[Download](https://github.com/jakariatanjim-svg/P2Pawn/releases/latest)** · [Features](#features) · [Install](#install) · [Privacy](#privacy)

</div>

> [!NOTE]
> P2Pawn is still being built. The first version will appear on the download page as soon as it is ready.

## Ways to play

| | |
|:---:|:---|
| 🌍 | **Play a friend** over the internet: one phone shows a code, the other types it in. |
| 📶 | **Nearby** over Wi-Fi, a hotspot or Bluetooth, with no internet at all. |
| 📱 | **Same phone**: two players share one screen, face to face. |
| ⚔️ | **Lichess**: play with your free [lichess.org](https://lichess.org) account. |

Only Lichess needs an account.

## Features

| | What you get |
|:---:|:---|
| ♞ | **Real chess rules.** Only legal moves are allowed, with castling, en passant and promotion. Checkmate and draws are detected for you. |
| ♜ | **Chess clocks** for quick games or long ones. |
| ♝ | **A clear board.** Your possible moves and the last move are highlighted. |
| ♛ | **Everything in view.** Player names, captured pieces and the list of moves, with sounds as you play. |
| ♟ | **Updates inside the app** whenever a new version comes out. |

## Requirements

- Android 5.0 (Lollipop) or newer
- One phone for *Same phone*, or one for each player otherwise
- Internet for *Play a friend* and *Lichess*

## Install

1. Open the [download page](https://github.com/jakariatanjim-svg/P2Pawn/releases/latest) on your phone.
2. Download the `.apk` file and open it.
3. Tap <kbd>Install</kbd>.

<details>
<summary><b>Android won't let me install it</b></summary>
<br>

Android asks for permission before it installs an app from outside the Play Store.

- **Android 8 and newer:** tap <kbd>Settings</kbd> on the warning, turn on <kbd>Allow from this source</kbd>, then go back.
- **Android 5 to 7:** open <kbd>Settings</kbd> → <kbd>Security</kbd> and turn on <kbd>Unknown sources</kbd>.

</details>

<details>
<summary><b>Play Protect shows a warning</b></summary>
<br>

P2Pawn isn't on the Play Store, so Play Protect may not recognise it. Tap <kbd>More details</kbd>, then <kbd>Install anyway</kbd>.

</details>

<details>
<summary><b>Signing in to Lichess doesn't work on an old phone</b></summary>
<br>

The Lichess website needs a fairly new browser. In P2Pawn, choose **Use token** instead: create the token on any newer device and type it in.

</details>

## Privacy

- No account, phone number or email, unless you choose to play on Lichess.
- No tracking and no ads.
- Moves between friends are encrypted with your game code. The public servers that pass them on can't read them.
- Your Lichess sign-in stays on your phone, and backups of it are turned off.
- Updates are downloaded from this project's GitHub releases.

| Permission | Why |
|:---|:---|
| Internet | Games over the internet, Lichess and updates |
| Wi-Fi multicast, Bluetooth / nearby devices | Finding and connecting to the other phone |
| Install unknown apps | Installing P2Pawn's own updates |

<details>
<summary><b>Building from source</b></summary>
<br>

The screens are TypeScript in `web/`, bundled into a small Java app in `app/`. You need Node 22.18+, and for the APK, JDK 17, Gradle 9.9 and the Android SDK.

```sh
npm ci
npm test
npm run preview        # try the screens in a desktop browser
npm run build && gradle assembleDebug
```

The list of relay servers for friend games is [`relays.json`](relays.json); changes on `main` reach every phone without a new release.

Pieces: Tatiana by sadsnake1 and Caliente by avi (CC BY-NC-SA 4.0), RhosGFX (CC0) and Chessnut by Alexis Luengas (Apache 2.0), with details in the [notice](web/static/pieces/NOTICE.txt). Icons: Lucide (ISC). Rules: chess.js (BSD).

</details>
