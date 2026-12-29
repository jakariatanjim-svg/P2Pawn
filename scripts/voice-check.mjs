// Temporary voice check: runs the real call settings from web/src/play/turn.ts
// in headless Chrome on a GitHub runner, then makes two calls between two
// browser pages, one that may use any path and one that must use a relay.
// Every step is printed as a log line, so the workflow run shows what happened.
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const ORIGIN = 'https://voice-check.test';

const bundle = await build({
  entryPoints: ['web/src/play/turn.ts'],
  bundle: true,
  format: 'iife',
  globalName: 'Turn',
  write: false,
  target: 'es2022',
});
const turnCode = bundle.outputFiles[0].text;

const harness = `
function waitGathering(pc) {
  return new Promise((resolve) => {
    if (pc.iceGatheringState === 'complete') return resolve();
    const timer = setTimeout(resolve, 20000);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') { clearTimeout(timer); resolve(); }
    });
  });
}

window.vc = {
  async offer(policy) {
    const servers = await Turn.iceServers();
    this.pc = new RTCPeerConnection({ iceServers: servers, iceTransportPolicy: policy });
    this.remote = null;
    this.pc.ontrack = (e) => { this.remote = e.track; this.remoteStreams = e.streams.length; };
    const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
    mic.getTracks().forEach((t) => this.pc.addTrack(t, mic));
    await this.pc.setLocalDescription(await this.pc.createOffer());
    await waitGathering(this.pc);
    return this.pc.localDescription.toJSON();
  },
  async answer(desc, policy) {
    const servers = await Turn.iceServers();
    this.pc = new RTCPeerConnection({ iceServers: servers, iceTransportPolicy: policy });
    this.remote = null;
    this.pc.ontrack = (e) => { this.remote = e.track; this.remoteStreams = e.streams.length; };
    await this.pc.setRemoteDescription(desc);
    const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
    mic.getTracks().forEach((t) => this.pc.addTrack(t, mic));
    await this.pc.setLocalDescription(await this.pc.createAnswer());
    await waitGathering(this.pc);
    return this.pc.localDescription.toJSON();
  },
  async finish(desc) {
    await this.pc.setRemoteDescription(desc);
  },
  async report() {
    const stats = await this.pc.getStats();
    const out = { received: 0, pair: null, gathered: this.pc.iceGatheringState, connection: this.pc.connectionState, track: !!this.remote, streams: this.remoteStreams || 0 };
    const byId = new Map();
    stats.forEach((s) => byId.set(s.id, s));
    stats.forEach((s) => {
      if (s.type === 'inbound-rtp' && s.kind === 'audio') out.received += s.bytesReceived || 0;
      if (s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded') {
        out.pair = (byId.get(s.localCandidateId) || {}).candidateType + ' to ' + (byId.get(s.remoteCandidateId) || {}).candidateType;
      }
    });
    return out;
  },
  async probe(server, policy) {
    const pc = new RTCPeerConnection({ iceServers: [server], iceTransportPolicy: policy });
    const types = {};
    const errors = [];
    pc.onicecandidate = (e) => {
      if (e.candidate) types[e.candidate.type || 'unknown'] = (types[e.candidate.type || 'unknown'] || 0) + 1;
    };
    pc.onicecandidateerror = (e) => errors.push(e.errorCode + ' ' + (e.errorText || ''));
    pc.createDataChannel('probe');
    await pc.setLocalDescription(await pc.createOffer());
    await waitGathering(pc);
    pc.close();
    return { types, errors };
  },
};
`;

const html = `<!doctype html><html><body><script>${turnCode}</script><script>${harness}</script></body></html>`;

// Every line goes to the run log and, as a notice, to the annotations, which
// are the part of a run that can be read back without the log file.
const lines = [];
function log(line) {
  console.log(line);
  lines.push(line);
}
process.on('unhandledRejection', (error) => {
  console.log('::error::' + (error && error.stack ? error.stack : String(error)));
});

async function openPage(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.route(ORIGIN + '/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: html }),
  );
  page.on('pageerror', (error) => log('  page error: ' + error.message));
  await page.goto(ORIGIN + '/');
  return page;
}

async function relayProbes(page) {
  const servers = await page.evaluate(async () => Turn.iceServers());
  log('Servers the app would offer: ' + servers.length);
  for (const server of servers) {
    const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
    for (const url of urls) {
      const policy = url.startsWith('stun:') ? 'all' : 'relay';
      const result = await page.evaluate(
        ([u, s, p]) => vc.probe({ urls: u, username: s.username, credential: s.credential }, p),
        [url, server, policy],
      );
      const found = Object.entries(result.types).map(([k, v]) => k + ' x' + v).join(', ') || 'none';
      const errors = result.errors.length ? ' errors: ' + result.errors.join('; ') : '';
      log('  ' + policy + ' ' + url + ' -> candidates: ' + found + errors);
    }
  }
}

async function call(browser, policy) {
  const a = await openPage(browser);
  const b = await openPage(browser);
  const offer = await a.evaluate((p) => vc.offer(p), policy);
  const answer = await b.evaluate(([d, p]) => vc.answer(d, p), [offer, policy]);
  await a.evaluate((d) => vc.finish(d), answer);
  await new Promise((resolve) => setTimeout(resolve, 8000));
  const left = await a.evaluate(() => vc.report());
  const right = await b.evaluate(() => vc.report());
  log('Call with policy ' + policy + ':');
  log('  caller:   connection ' + left.connection + ', audio received ' + left.received + ' bytes, path ' + left.pair + ', remote track ' + left.track + ' (streams ' + left.streams + ')');
  log('  answerer: connection ' + right.connection + ', audio received ' + right.received + ' bytes, path ' + right.pair + ', remote track ' + right.track + ' (streams ' + right.streams + ')');
  const ok = left.received > 0 && right.received > 0;
  log('  result: ' + (ok ? 'sound flows both ways' : 'NO SOUND in one or both directions'));
  await a.context().close();
  await b.context().close();
  return ok;
}

let failed = false;
let browser = null;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  });
  log('Browser started: ' + browser.version());
  log('::group::Relay and address servers');
  const probePage = await openPage(browser);
  await relayProbes(probePage);
  log('::endgroup::');

  log('::group::Calls');
  const started = Date.now();
  const anyPath = await call(browser, 'all');
  const relayOnly = await call(browser, 'relay');
  log('Calls took ' + Math.round((Date.now() - started) / 1000) + ' seconds in total.');
  log('::endgroup::');
  failed = !anyPath || !relayOnly;
} catch (error) {
  log('::error::' + (error && error.stack ? error.stack : String(error)));
  failed = true;
} finally {
  if (browser) await browser.close();
  // GitHub keeps only a few notices per step, so the lines go in as a few long ones.
  let chunk = '';
  const send = () => {
    if (chunk) console.log('::notice title=Voice check::' + chunk);
    chunk = '';
  };
  for (const line of lines) {
    if (line.startsWith('::')) continue;
    if (chunk.length + line.length > 2500) send();
    chunk += (chunk ? ' | ' : '') + line.trim();
  }
  send();
}

if (failed) process.exit(1);
