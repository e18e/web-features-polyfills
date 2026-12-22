import type { Polyfills } from './types.js';

// Records that `compatKey` of the feature `featureId` is polyfilled
export function addPolyfill(
  found: Polyfills,
  featureId: string,
  compatKey: string,
): void {
  const compatKeys = found.get(featureId) ?? new Set<string>();
  found.set(featureId, compatKeys.add(compatKey));
}
