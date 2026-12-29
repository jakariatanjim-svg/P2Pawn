// Bundles web/ into app/src/main/assets/web, which the APK ships and the
// preview serves. esbuild bundles; SWC lowers everything to ES5 so the app also
// runs in the WebView that Android 5.0 came with (Chrome 37).
import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform as swc } from '@swc/core';
import * as esbuild from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'web');
const out = path.join(root, 'app/src/main/assets/web');
// The workflows pass the version and commit in; package.json only stands in for
// local builds.
const version =
  process.env.APP_VERSION || JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).version;
const commit = (process.env.GITHUB_SHA || '').slice(0, 7);
const TARGETS = 'chrome >= 37';

const es5 = {
  name: 'es5',
  setup(build) {
    build.onLoad({ filter: /\.[cm]?[jt]s$/ }, async (args) => {
      if (args.path.includes(`${path.sep}node_modules${path.sep}core-js${path.sep}`)) return undefined;
      const code = await readFile(args.path, 'utf8');
      // Only polyfills.ts pulls in polyfills, expanded to what TARGETS lacks.
      const env = args.path.endsWith('polyfills.ts')
        ? { targets: TARGETS, mode: 'entry', coreJs: '3.52' }
        : { targets: TARGETS };
      const result = await swc(code, {
        filename: args.path,
        swcrc: false,
        isModule: 'unknown',
        jsc: { parser: { syntax: args.path.endsWith('.ts') ? 'typescript' : 'ecmascript' } },
        env,
      });
      return { contents: result.code, loader: 'js' };
    });
  },
};

/** Old WebViews lack CSS variables, so write their values in place. */
async function buildCss() {
  const css = await readFile(path.join(source, 'static/style.css'), 'utf8');
  const variables = new Map();
  const rules = css.replace(/:root\s*\{([^}]*)\}/, (_, body) => {
    for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) variables.set(name, value.trim());
    return '';
  });
  const inlined = rules.replace(/var\((--[\w-]+)\)/g, (_, name) => {
    if (!variables.has(name)) throw new Error(`Unknown CSS variable ${name}`);
    return variables.get(name);
  });
  const result = await esbuild.transform(inlined, { loader: 'css', minify: true, target: 'chrome37' });
  await writeFile(path.join(out, 'app.css'), result.code);
}

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await Promise.all([
  esbuild.build({
    absWorkingDir: root,
    entryPoints: ['web/src/main.ts'],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es5',
    minify: true,
    outfile: path.join(out, 'app.js'),
    define: { __VERSION__: JSON.stringify(version), __COMMIT__: JSON.stringify(commit) },
    plugins: [es5],
    logLevel: 'warning',
  }),
  buildCss(),
  cp(path.join(source, 'static/pieces'), path.join(out, 'pieces'), { recursive: true }),
  cp(path.join(source, 'static/engine'), path.join(out, 'engine'), { recursive: true }),
  cp(path.join(source, 'static/fonts'), path.join(out, 'fonts'), { recursive: true }),
  cp(path.join(source, 'static/avatars'), path.join(out, 'avatars'), { recursive: true }),
  cp(path.join(source, 'static/engines'), path.join(out, 'engines'), { recursive: true }),
  cp(path.join(source, 'static/banners'), path.join(out, 'banners'), { recursive: true }),
  // The pack itself is bundled into app.js (see web/src/play/pack.ts); only the
  // licence notice is shipped as a file.
  cp(path.join(source, 'static/puzzles/NOTICE.txt'), path.join(out, 'puzzles/NOTICE.txt')),
  // The page that hands over what was saved under the app's old file address.
  // MainActivity opens it from android_asset/migrate.html, one level above web/.
  cp(path.join(source, 'static/migrate.html'), path.join(root, 'app/src/main/assets/migrate.html')),
]);
// Stamp the bundle with its own hash, so a new build is always a new URL and
// no cached copy from an earlier build can be served in its place.
const stampSrc = (await readFile(path.join(out, 'app.js'), 'utf8')) + (await readFile(path.join(out, 'app.css'), 'utf8'));
let stamp = 0x811c9dc5;
for (let i = 0; i < stampSrc.length; i++) {
  stamp ^= stampSrc.charCodeAt(i);
  stamp = Math.imul(stamp, 0x01000193) >>> 0;
}
const v = stamp.toString(16).padStart(8, '0');
const html = (await readFile(path.join(source, 'static/index.html'), 'utf8'))
  .replace('src="app.js"', 'src="app.js?v=' + v + '"')
  .replace('href="app.css"', 'href="app.css?v=' + v + '"');
await writeFile(path.join(out, 'index.html'), html);
const jsBytes = (await stat(path.join(out, 'app.js'))).size;
const cssBytes = (await stat(path.join(out, 'app.css'))).size;
console.log(`  app.js ${Math.round(jsBytes / 1024)} KB, app.css ${Math.round(cssBytes / 1024)} KB`);
console.log(`Built web ${version} into ${path.relative(root, out)}`);
