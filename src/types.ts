import type { SgNode } from '@ast-grep/napi';

// The compat keys polyfilled in a source, by the id of the web feature each
// belongs to, e.g. `object-object` → `javascript.operators.optional_chaining`.
// For lowered syntax the keys are candidates, at least one of which was lowered,
// since build tools share helpers between forms, e.g. private fields and methods
export type Polyfills = Map<string, Set<string>>;

export type Detector = (root: SgNode) => Polyfills;

// A method or property that a core-js module installs, e.g. `at` on `Array`
// for `es.array.at`. `target` is missing when the module installs a global,
// e.g. `structuredClone` for `web.structured-clone`.
export interface CoreJsPolyfill {
  module: string;
  featureId: string;
  compatKey: string;
  target?: string;
  key: string;
}
