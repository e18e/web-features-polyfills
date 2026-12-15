import { parse, Lang } from '@ast-grep/napi';
import { detectCoreJs } from './core-js.js';
import { findShimmedFeatures } from './shim-installs.js';
import type { Detector } from './types.js';

export { coreJsPolyfills } from './core-js-lookups.js';
export type { CoreJsPolyfill } from './types.js';

const detectors: Detector[] = [detectCoreJs, findShimmedFeatures];

// Returns the id of every web feature polyfilled in `source`, typically the
// output of a bundler
export function detectPolyfills(source: string): Set<string> {
  const root = parse(Lang.JavaScript, source).root();
  const found = new Set<string>();
  for (const detect of detectors) {
    for (const featureId of detect(root)) found.add(featureId);
  }
  return found;
}
