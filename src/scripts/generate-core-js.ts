import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { parse, Lang } from '@ast-grep/napi';
import { features } from 'web-features';
import { findExportCalls } from '../export-calls.js';
import type { ExportCall } from '../export-calls.js';
import type { CoreJsPolyfill } from '../types.js';

const OUTPUT = new URL('../../src/core-js.ts', import.meta.url);

const require = createRequire(import.meta.url);
const modulesDir = path.join(
  path.dirname(require.resolve('core-js/package.json')),
  'modules',
);

const featureByCompatKey = new Map<string, string>();
for (const [id, feature] of Object.entries(features)) {
  if (feature.kind !== 'feature') continue;
  for (const key of feature.compat_features ?? []) {
    featureByCompatKey.set(key, id);
  }
}

function featureOf({ target }: ExportCall, key: string): string | undefined {
  const compatKeys = target
    ? [
        `javascript.builtins.${target}.${key}`,
        `api.${target}.${key}`,
        `api.${target}.${key}_static`,
      ]
    : [`javascript.builtins.${key}`, `api.${key}`];
  for (const compatKey of compatKeys) {
    const featureId = featureByCompatKey.get(compatKey);
    if (featureId) return featureId;
  }
  return undefined;
}

const polyfills: CoreJsPolyfill[] = [];
for (const file of readdirSync(modulesDir).toSorted()) {
  if (!/^(es|esnext|web)\..+\.js$/.test(file)) continue;
  const module = file.slice(0, -'.js'.length);
  const source = readFileSync(path.join(modulesDir, file), 'utf8');
  const root = parse(Lang.JavaScript, source).root();
  for (const call of findExportCalls(root)) {
    for (const key of call.keys) {
      const featureId = featureOf(call, key);
      if (!featureId) continue;
      polyfills.push(
        call.target
          ? { module, featureId, target: call.target, key }
          : { module, featureId, key },
      );
    }
  }
}

writeFileSync(
  OUTPUT,
  `import type { CoreJsPolyfill } from './types.js';

export const coreJsPolyfills: CoreJsPolyfill[] = ${JSON.stringify(polyfills)};
`,
);
