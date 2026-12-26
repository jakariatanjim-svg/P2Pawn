// Picks the version a build gets from the repository's tags and releases. Tags
// are the only record of versions; nothing is committed back.
//
// Writes "version=1.2.3" to $GITHUB_OUTPUT. OVERRIDE sets the version by hand.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const repo = process.env.GITHUB_REPOSITORY;
const override = (process.env.OVERRIDE || '').trim();

function fail(message) {
  console.log(`::error::${message}`);
  process.exit(1);
}

const api = (path, jq, ...flags) =>
  execFileSync('gh', ['api', ...flags, path, '--jq', jq], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

// A version always has three numbers. An old two-part tag is still read, so it
// can be compared, but nothing ever writes one again.
/** "v1.2.3", or the older "v1.2", as three numbers; null for any other tag. */
function parse(tag) {
  const match = /^v(\d+)\.(\d+)(?:\.(\d+))?$/.exec(tag);
  return match && [Number(match[1]), Number(match[2]), Number(match[3] || 0)];
}

const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const label = (version) => version.join('.');

/** One step up. The middle and last numbers run 0-9 and carry over; the first has no limit. */
function step([major, minor, patch]) {
  if (patch < 9) return [major, minor, patch + 1];
  return minor < 9 ? [major, minor + 1, 0] : [major + 1, 0, 0];
}

let tags = [];
let latest = null;
try {
  tags = api(`repos/${repo}/git/matching-refs/tags/v`, '.[].ref', '--paginate')
    .split('\n')
    .map((ref) => parse(ref.replace('refs/tags/', '')))
    .filter(Boolean);
  try {
    latest = parse(api(`repos/${repo}/releases/latest`, '.tag_name'));
  } catch (error) {
    if (!String(error.stderr).includes('HTTP 404')) throw error; // 404: no release yet
  }
} catch (error) {
  console.log(String(error.stderr || error));
  fail('Could not read the tags and releases from GitHub. Run the workflow again.');
}

const highest = [...tags].sort(compare).pop();
let version;
if (override) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(override);
  version = match && match.slice(1).map(Number);
  if (!version || version[1] > 9 || version[2] > 9 || !version.some(Boolean)) {
    fail('Write the version override like 2.0.0; the middle and last numbers are one digit each, 0 to 9.');
  }
  if (tags.some((tag) => compare(tag, version) === 0)) {
    fail(`v${label(version)} already exists. Pick a version that has not been used.`);
  }
  if (highest && compare(version, highest) < 0) {
    console.log(
      `::warning::v${label(version)} is lower than v${label(highest)}. Phones with the newer version will not be offered it.`,
    );
  }
} else {
  // The latest release is the baseline, so an override carries on from itself.
  const baseline = latest || highest;
  version = baseline ? step(baseline) : [1, 0, 0];
  while (tags.some((tag) => compare(tag, version) === 0)) version = step(version);
}

console.log(`Version ${label(version)}`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${label(version)}\n`);
