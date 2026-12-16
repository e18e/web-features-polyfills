import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync, transformSync } from 'esbuild';
import { rolldown } from 'rolldown';

// Lowers every file in `fixtures/syntax/source` with each build tool, so that
// a change in what they leave in a bundle shows up in the diff

const TARGET = 'es2015';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FIXTURES = path.join(ROOT, 'fixtures/syntax');
const SOURCE = path.join(FIXTURES, 'source');

const names = readdirSync(SOURCE);
const sources = names.map((name) => path.join(SOURCE, name));

const minified = (name: string): string => name.replace(/\.js$/, '.min.js');

for (const tool of ['esbuild', 'rolldown', 'typescript']) {
  rmSync(path.join(FIXTURES, tool), { recursive: true, force: true });
}

for (const minify of [false, true]) {
  buildSync({
    entryPoints: sources,
    outdir: path.join(FIXTURES, 'esbuild'),
    outExtension: { '.js': minify ? '.min.js' : '.js' },
    bundle: true,
    format: 'esm',
    minify,
    target: TARGET,
  });
}

await Promise.all(
  names.map(async (name) => {
    const bundle = await rolldown({
      input: path.join(SOURCE, name),
      transform: { target: TARGET },
    });
    const file = path.join(FIXTURES, 'rolldown', name);
    await bundle.write({ file });
    await bundle.write({ file: minified(file), minify: true });
    await bundle.close();
  }),
);

const typescript = path.join(FIXTURES, 'typescript');
execFileSync(
  path.join(ROOT, 'node_modules/.bin/tsc'),
  [
    '--ignoreConfig',
    '--allowJs',
    '--noCheck',
    ...['--target', TARGET],
    ...['--module', 'esnext'],
    ...['--lib', 'esnext'],
    ...['--outDir', typescript],
    ...sources,
  ],
  { stdio: 'inherit' },
);
// TypeScript has no minifier of its own
for (const name of names) {
  const code = readFileSync(path.join(typescript, name), 'utf8');
  writeFileSync(
    path.join(typescript, minified(name)),
    transformSync(code, { minify: true }).code,
  );
}
