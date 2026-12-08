import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const siteDir = path.join(root, 'site');
const runtimeFile = path.join(root, 'src/generated/runtime.ts');
const APP_LIMIT = 250 * 1024;
const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));

async function readRuntime() {
  const generated = await readFile(runtimeFile, 'utf8');
  const match = /^export const RUNTIME_JS = ([\s\S]*);\s*$/.exec(generated);
  if (match === null) {
    throw new Error(`Could not read RUNTIME_JS from ${runtimeFile}`);
  }
  return JSON.parse(match[1]);
}

async function ensureRuntime() {
  try {
    return await readRuntime();
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
    execFileSync(process.execPath, [path.join(root, 'scripts/build.mjs'), '--runtime-only'], {
      cwd: root,
      stdio: 'inherit',
    });
    return readRuntime();
  }
}

async function buildApp() {
  const result = await build({
    entryPoints: [path.join(root, 'web/app.ts')],
    outdir: siteDir,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2020',
    splitting: true,
    minify: true,
    loader: { '.md': 'text' },
    define: { __ANYTOX_VERSION__: JSON.stringify(version) },
    entryNames: 'app',
    chunkNames: 'chunks/[name]-[hash]',
    metafile: true,
    logLevel: 'info',
  });

  const inputs = Object.keys(result.metafile.inputs);
  const linkedom = inputs.filter((input) => /(^|[\\/])linkedom([\\/]|$)/.test(input));
  if (linkedom.length > 0) {
    throw new Error(`linkedom must not be in the web bundle: ${linkedom.join(', ')}`);
  }

  await writeThirdPartyLicenses(inputs);

  const app = Object.entries(result.metafile.outputs).find(
    ([file]) => file === 'app.js' || file.endsWith('/app.js') || file.endsWith('\\app.js'),
  );
  if (app === undefined) {
    throw new Error('app.js was not emitted');
  }
  const size = app[1].bytes;
  console.log(`site/app.js: ${(size / 1024).toFixed(1)} KB minified`);
  if (size > APP_LIMIT) {
    throw new Error(`site/app.js is ${(size / 1024).toFixed(1)} KB, over the 250 KB target`);
  }
}

function packageDirs(inputs) {
  const dirs = new Set();
  for (const input of inputs) {
    const match = /^(.*?node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+)/.exec(input);
    if (match) dirs.add(path.resolve(root, match[1]));
  }
  return [...dirs].sort();
}

async function licenseTexts(dir) {
  const texts = [];
  for (const sub of ['.', 'dist/licenses']) {
    let names = [];
    try {
      names = await readdir(path.join(dir, sub));
    } catch {
      continue;
    }
    for (const name of names.filter((n) => /^(licen[cs]e|notice|copying)/i.test(n)).sort()) {
      texts.push(await readFile(path.join(dir, sub, name), 'utf8'));
    }
  }
  return texts;
}

async function writeThirdPartyLicenses(inputs) {
  const sections = [];
  for (const dir of packageDirs(inputs)) {
    const pkg = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'));
    const texts = await licenseTexts(dir);
    if (texts.length === 0) {
      throw new Error(`No license file found for bundled package ${pkg.name}`);
    }
    sections.push([`${pkg.name} ${pkg.version} (${pkg.license})`, ...texts].join('\n\n'));
  }
  const body = ['Third-party software included in this web app.', ...sections].join(`\n\n${'-'.repeat(72)}\n\n`);
  await writeFile(path.join(siteDir, 'THIRD_PARTY_LICENSES.txt'), `${body}\n`);
}

async function main() {
  await rm(siteDir, { recursive: true, force: true });
  await mkdir(siteDir, { recursive: true });

  const runtime = await ensureRuntime();
  const hash = createHash('sha256').update(runtime).digest('base64');

  const template = await readFile(path.join(root, 'web/index.html'), 'utf8');
  await writeFile(path.join(siteDir, 'index.html'), template.replaceAll('__RUNTIME_HASH__', hash));
  await cp(path.join(root, 'web/app.css'), path.join(siteDir, 'app.css'));

  await buildApp();
}

await main();
