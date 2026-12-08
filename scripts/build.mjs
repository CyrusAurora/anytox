import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runtimeOnly = process.argv.includes('--runtime-only');
const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const RUNTIME_LIMIT = 110 * 1024;
const define = { __ANYTOX_VERSION__: JSON.stringify(version) };

async function buildRuntime() {
  const result = await build({
    entryPoints: [path.join(root, 'src/runtime/main.ts')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2020',
    minify: true,
    define,
    write: false,
  });

  const js = result.outputFiles[0].text;
  if (js.length > RUNTIME_LIMIT) {
    throw new Error(`Runtime is ${js.length} bytes; the limit is ${RUNTIME_LIMIT}.`);
  }
  const outDir = path.join(root, 'src/generated');
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, 'runtime.ts'), `export const RUNTIME_JS = ${JSON.stringify(js)};\n`);
}

async function buildPackage() {
  const outDir = path.join(root, 'dist');
  await mkdir(outDir, { recursive: true });

  const shared = {
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    packages: 'external',
    define,
  };

  await build({
    ...shared,
    entryPoints: [path.join(root, 'src/index.ts')],
    outfile: path.join(outDir, 'index.js'),
  });

  const cliOut = path.join(outDir, 'cli.js');
  await build({
    ...shared,
    entryPoints: [path.join(root, 'src/cli.ts')],
    outfile: cliOut,
  });

  const cli = await readFile(cliOut, 'utf8');
  if (!cli.startsWith('#!')) {
    await writeFile(cliOut, `#!/usr/bin/env node\n${cli}`);
  }

  const tsc = path.join(root, 'node_modules/typescript/bin/tsc');
  execFileSync(process.execPath, [tsc, '--emitDeclarationOnly', '-p', 'tsconfig.build.json'], {
    cwd: root,
    stdio: 'inherit',
  });
}

await buildRuntime();
if (!runtimeOnly) {
  await buildPackage();
}
