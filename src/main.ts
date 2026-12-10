import { parse, Lang } from '@ast-grep/napi';
import { coreJsPolyfills } from './core-js.js';
import { findExportCalls } from './export-calls.js';
import { findShimmedFeatures } from './shim-installs.js';

export type { CoreJsPolyfill } from './types.js';
export { coreJsPolyfills };

const exportKey = (target: string | undefined, key: string): string =>
  `${target ?? 'globalThis'}.${key}`;

const featureByExport = new Map<string, string>();
const featuresByModule = new Map<string, string[]>();
for (const { module, featureId, target, key } of coreJsPolyfills) {
  featureByExport.set(exportKey(target, key), featureId);
  featuresByModule.set(module, [
    ...(featuresByModule.get(module) ?? []),
    featureId,
  ]);
}

// An unbundled import of a core-js module, e.g.
// `require("core-js/modules/es.array.at.js")` as injected by
// `@babel/preset-env`
const MODULE_IMPORT = /^["']core-js\/modules\/([\w.-]+?)(?:\.js)?["']$/;

// Returns the id of every web feature polyfilled in `source`, typically the
// output of a bundler
export function detectPolyfills(source: string): Set<string> {
  const root = parse(Lang.JavaScript, source).root();
  const found = new Set<string>();
  for (const { target, keys } of findExportCalls(root)) {
    for (const key of keys) {
      const featureId = featureByExport.get(exportKey(target, key));
      if (featureId) found.add(featureId);
    }
  }
  for (const string of root.findAll({
    rule: { kind: 'string', regex: 'core-js/modules/' },
  })) {
    const module = MODULE_IMPORT.exec(string.text())?.[1];
    for (const featureId of featuresByModule.get(module ?? '') ?? []) {
      found.add(featureId);
    }
  }
  for (const featureId of findShimmedFeatures(root)) found.add(featureId);
  return found;
}
