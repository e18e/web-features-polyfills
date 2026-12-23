import { parse, Lang } from '@ast-grep/napi';
import { detectCoreJs } from './core-js.js';
import { addPolyfill } from './polyfills.js';
import { detectShims } from './shims.js';
import { detectSyntax } from './syntax.js';
import type { Detector, Polyfills } from './types.js';

export { coreJsPolyfills } from './core-js-lookups.js';
export type { CoreJsPolyfill, Polyfills } from './types.js';

const detectors: Detector[] = [detectCoreJs, detectShims, detectSyntax];

// Returns the compat key of everything polyfilled in `source`, typically the
// output of a bundler, by the id of the web feature it belongs to. The keys of
// lowered syntax are candidates, see `Polyfills`
export function detectPolyfills(source: string): Polyfills {
  const root = parse(Lang.JavaScript, source).root();
  const found: Polyfills = new Map();
  for (const detect of detectors) {
    for (const [featureId, compatKeys] of detect(root)) {
      for (const compatKey of compatKeys) {
        addPolyfill(found, featureId, compatKey);
      }
    }
  }
  return found;
}
