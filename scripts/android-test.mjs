// Drives the debug app on a running emulator with real taps, and plays against it
// from this computer over the public relays and over Wi-Fi sockets.
// Run by .github/workflows/android-test.yml.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import net from 'node:net';
import '../web/test/setup.ts';

const { PeerController } = await import('../web/src/play/peer.ts');
const { RelayLink } = await import('../web/src/net/relay.ts');

const PACKAGE = 'io.github.jakariatanjim_svg.p2pawn.debug';
const ADB = process.env.ANDROID_HOME + '/platform-tools/adb';
const adb = (...args) => execFileSync(ADB, args, { maxBuffer: 32 * 1024 * 1024 });
const sh = (command) => adb('shell', command).toString();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (message) => console.log(new Date().toISOString().slice(11, 19), message);
const screens = [];

async function until(what, check, timeout = 30000) {
  const end = Date.now() + timeout;
  for (;;) {
    let value = null;
    let error = null;
    try {
      value = await check();
    } catch (caught) {
      error = caught;
    }
    if (value) return value;
    if (Date.now() > end) throw new Error('Timed out waiting for ' + what + (error ? ': ' + error.message : ''));
    await sleep(500);
  }
}

// ---------------- the page inside the app, through WebView debugging

let devtools;
let nextId = 1;
const replies = new Map();

async function connectPage() {
  const socket = await until('the WebView', () => {
    const match = sh('cat /proc/net/unix').match(/@(webview_devtools_remote_\d+)/);
    return match && match[1];
  }, 90000);
  adb('forward', 'tcp:9222', 'localabstract:' + socket);
  const page = await until('the page', async () => {
    const list = await (await fetch('http://127.0.0.1:9222/json')).json();
    return list.find((item) => item.url.includes('index.html') && item.webSocketDebuggerUrl);
  });
  devtools = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    devtools.onopen = resolve;
    devtools.onerror = () => reject(new Error('DevTools refused the connection'));
  });
  devtools.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (replies.has(message.id)) replies.get(message.id)(message);
    replies.delete(message.id);
  };
}

/** Runs ES5 in the app's page and returns the value. */
function js(expression) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => reject(new Error('The page did not answer')), 15000);
    replies.set(id, (message) => {
      clearTimeout(timer);
      const result = message.result;
      if (message.error || result.wasThrown || result.exceptionDetails) {
        reject(new Error(JSON.stringify(message.error || result.exceptionDetails || result.result)));
      } else resolve(result.result.value);
    });
    devtools.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
  });
}

const has = (text) => js(`document.body.textContent.indexOf(${JSON.stringify(text)}) >= 0`);

// ---------------- touching the screen

let origin; // where the WebView starts on the screen

function findWebView() {
  sh('uiautomator dump /data/local/tmp/ui.xml');
  const xml = sh('cat /data/local/tmp/ui.xml');
  const match = xml.match(/class="android\.webkit\.WebView"[^>]*bounds="\[(\d+),(\d+)\]/);
  if (!match) throw new Error('No WebView on screen');
  return { left: Number(match[1]), top: Number(match[2]) };
}

async function tapAt(point) {
  const ratio = await js('window.devicePixelRatio');
  sh(`input tap ${Math.round(origin.left + point.x * ratio)} ${Math.round(origin.top + point.y * ratio)}`);
  await sleep(400);
}

/** Taps the first element matching `selector` that contains `text`. */
async function tap(selector, text = '') {
  const point = await until(selector + ' "' + text + '"', () =>
    js(`(function () {
      var list = document.querySelectorAll(${JSON.stringify(selector)});
      for (var i = 0; i < list.length; i++) {
        var e = list[i];
        if (e.textContent.indexOf(${JSON.stringify(text)}) < 0) continue;
        var r = e.getBoundingClientRect();
        if (r.bottom > window.innerHeight) { e.scrollIntoView(false); r = e.getBoundingClientRect(); }
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }
      return null;
    })()`),
  );
  await tapAt(point);
}

async function move(from, to, orientation = 'w') {
  for (const square of [from, to]) {
    let file = square.charCodeAt(0) - 97;
    let rank = Number(square[1]) - 1;
    if (orientation === 'b') {
      file = 7 - file;
      rank = 7 - rank;
    }
    await tapAt(
      await js(`(function () {
        var r = document.querySelector('.grid').getBoundingClientRect();
        return { x: r.left + ${file + 0.5} * r.width / 8, y: r.top + ${7.5 - rank} * r.height / 8 };
      })()`),
    );
  }
}

const boardText = () =>
  js(`(function () {
    var cells = document.querySelectorAll('.grid .sq'), out = '';
    for (var i = 0; i < cells.length; i++) {
      var img = cells[i].querySelector('img.piece');
      var name = img && img.style.display !== 'none' ? img.getAttribute('src').replace(/.*\\/|\\.svg/g, '') : '';
      out += name ? (name.charAt(0) === 'w' ? name.charAt(1).toUpperCase() : name.charAt(1).toLowerCase()) : '.';
      if (i % 8 === 7) out += '/';
    }
    return out;
  })()`);

async function seeBoard(expected) {
  await until('board ' + expected, async () => (await boardText()) === expected);
}

const boardReady = () => until('the board', () => js(`document.querySelectorAll('.grid .sq').length === 64`));

function back() {
  sh('input keyevent 4');
  return sleep(800);
}

async function home() {
  await until('the home screen', async () => {
    if (await js(`document.querySelectorAll('.home .mode').length === 4`)) return true;
    await back();
    return false;
  });
}

function screenshot(name) {
  writeFileSync(`shot-${screens.length}-${name}.png`, adb('exec-out', 'screencap', '-p'));
  screens.push(`shot-${screens.length}-${name}.png`);
}

// ---------------- the opponent on this computer

function tcpLink(socket) {
  const link = {
    onMessage: () => {},
    onState: () => {},
    send: (message) => socket.write(JSON.stringify(message) + '\n'),
    close: () => socket.destroy(),
  };
  let buffer = '';
  socket.setEncoding('utf8');
  socket.on('data', (chunk) => {
    buffer += chunk;
    for (let end = buffer.indexOf('\n'); end >= 0; end = buffer.indexOf('\n')) {
      link.onMessage(JSON.parse(buffer.slice(0, end)));
      buffer = buffer.slice(end + 1);
    }
  });
  socket.on('error', (error) => log('socket: ' + error.message));
  return link;
}

function player(link, options = {}) {
  const controller = new PeerController({ link, title: 'Test', name: 'Robot', ...options });
  return controller;
}

async function seeMoves(robot, moves) {
  await until('the robot to get ' + moves, () => robot.game.uciList().join(' ') === moves);
}

const AFTER_E4_E5 = 'rnbqkbnr/pppp.ppp/......../....p.../....P.../......../PPPP.PPP/RNBQKBNR/';
const AFTER_E4_E5_FLIPPED = 'RNBKQBNR/PPP.PPPP/......../...P..../...p..../......../ppp.pppp/rnbkqbnr/';

// ---------------- the tests

async function samePhone() {
  await home();
  await tap('.mode', 'Same phone');
  await tap('button', 'Start game');
  await boardReady();
  await sleep(1000);
  await move('e2', 'e4');
  await move('e7', 'e5');
  await seeBoard(AFTER_E4_E5);
  screenshot('same-phone');
  log('same phone: ok');
}

/** HTTPS through the Java side, which old phones need for current certificates. */
async function https() {
  await js(`(function () {
    window.__test = {};
    var forward = window.__p2pawnEvent;
    window.__p2pawnEvent = function (channel, message) {
      if (channel === 'http' && message.id >= 9000) window.__test[message.id] = message;
      forward(channel, message);
    };
    var urls = ['https://api.github.com/zen', 'https://lichess.org/api/user/lichess',
      'https://github.com/jakariatanjim-svg/P2Pawn'];
    for (var i = 0; i < urls.length; i++) {
      P2PawnNative.httpRequest(9000 + i, 'GET', urls[i], '{"User-Agent":"P2Pawn-test"}', '', false);
    }
  })()`);
  const results = await until('HTTPS answers', () =>
    js(`Object.keys(window.__test).length === 3 && [window.__test[9000], window.__test[9001], window.__test[9002]]`),
  );
  const summary = results.map((r) => r.type + ' ' + (r.status || '')).join(', ');
  log('https: ' + summary);
  if (results.some((r) => r.type !== 'done')) throw new Error('HTTPS failed: ' + summary);
}

async function friend() {
  await home();
  await tap('.mode', 'Play a friend');
  await tap('.chip', 'White');
  await tap('button', 'Create code');
  const code = await until('a code', () =>
    js(`(function () { var c = document.querySelector('.code'); return c && /^\\w{4}-\\w{4}-\\w{4}$/.test(c.textContent) ? c.textContent : null; })()`),
  );
  await until('a relay', () => has('Waiting for your friend'), 40000);
  log('friend: connected to a relay');
  const link = new RelayLink(code);
  const robot = player(link);
  link.start();
  await boardReady();
  await sleep(1000);
  await move('e2', 'e4');
  await seeMoves(robot, 'e2e4');
  robot.move('e7', 'e5');
  await seeBoard(AFTER_E4_E5);
  screenshot('friend');
  robot.close(); // resigns
  await until('the result', () => has('You won'));
  log('friend over public relays: ok');
}

async function wifiHost() {
  await home();
  await tap('.mode', 'Nearby');
  await tap('.chip', 'White');
  await tap('button', 'Start hosting');
  const address = await until('an address', () =>
    js(`(function () { var c = document.querySelector('.code.small'); return c && c.textContent || null; })()`),
  );
  log('wifi: hosting at ' + address);
  adb('forward', 'tcp:47700', 'tcp:47613');
  const socket = net.connect(47700, '127.0.0.1');
  const link = tcpLink(socket);
  const robot = player(link);
  socket.on('connect', () => link.onState({ up: true, text: 'Connected' }));
  await boardReady();
  await sleep(1000);
  await move('e2', 'e4');
  await seeMoves(robot, 'e2e4');
  robot.move('e7', 'e5');
  await seeBoard(AFTER_E4_E5);
  screenshot('wifi-host');
  robot.close();
  await until('the result', () => has('You won'));
  log('wifi hosting: ok');
}

async function wifiJoin() {
  let robot;
  const server = net.createServer((socket) => {
    const link = tcpLink(socket);
    robot = player(link, { host: { tc: { base: 600, inc: 0 }, color: 'w' } });
    link.onState({ up: true, text: 'Connected' });
  });
  await new Promise((resolve) => server.listen(47613, '0.0.0.0', resolve));
  await home();
  await tap('.mode', 'Nearby');
  await tap('.chip', 'Join');
  await tap('button', 'Find games');
  await tap('input');
  sh('input text 10.0.2.2'); // this computer, seen from the emulator
  await tap('button', 'Connect');
  await boardReady();
  await until('the robot', () => robot && robot.canMove('w'));
  robot.move('e2', 'e4');
  await sleep(1000);
  await move('e7', 'e5', 'b');
  await seeMoves(robot, 'e2e4 e7e5');
  await seeBoard(AFTER_E4_E5_FLIPPED);
  screenshot('wifi-join');
  robot.close();
  server.close();
  log('wifi joining: ok');
}

// ---------------- reporting

/** Sends the screenshots back as annotations, the one place the results can be read from. */
function report() {
  if (!screens.length) return;
  execFileSync('montage', [...screens, '-tile', 'x1', '-geometry', '240x+6+6', '-quality', '55', 'screens.jpg']);
  const data = execFileSync('base64', ['-w0', 'screens.jpg']).toString();
  const size = 60000;
  const count = Math.ceil(data.length / size);
  for (let i = 0; i < count; i++) console.log(`::notice title=screens ${i + 1}/${count}::${data.slice(i * size, (i + 1) * size)}`);
}

function appLog() {
  return adb('logcat', '-d', '-v', 'brief', '-s', 'P2Pawn:D', 'chromium:I', 'AndroidRuntime:E')
    .toString()
    .split('\n')
    .filter((line) => !line.startsWith('---'));
}

const annotation = (lines) => lines.join('\n').replace(/%/g, '%25').replace(/\r/g, '').replace(/\n/g, '%0A');

let failed = false;
try {
  sh('settings put global hide_error_dialogs 1');
  sh('input keyevent 82');
  adb('install', '-r', 'app/build/outputs/apk/debug/app-debug.apk');
  adb('logcat', '-c');
  sh(`am start -W -n ${PACKAGE}/io.github.jakariatanjim_svg.p2pawn.MainActivity`);
  await connectPage();
  await until('the home screen', () => js(`document.querySelectorAll('.home .mode').length === 4`), 60000);
  log(await js('navigator.userAgent'));
  await sleep(2000);
  origin = findWebView();
  screenshot('home');
  await samePhone();
  await https();
  await friend();
  await wifiHost();
  await wifiJoin();
} catch (error) {
  failed = true;
  console.log('::error title=Test::' + annotation([String(error.stack || error)]));
  try {
    screenshot('failure');
    log('page text: ' + (await js('document.body.textContent.slice(0, 600)')));
  } catch (ignored) {
    log('could not look at the screen: ' + ignored.message);
  }
}
const lines = appLog();
const problems = lines.filter((line) => /Uncaught|FATAL|AndroidRuntime/.test(line));
if (problems.length) {
  failed = true;
  console.log('::error title=App errors::' + annotation(problems.slice(0, 40)));
}
if (failed) console.log('::error title=App log::' + annotation(lines.slice(-60)));
report();
process.exit(failed ? 1 : 0);
