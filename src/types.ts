import type { SgNode } from '@ast-grep/napi';

// Returns the id of every web feature which one kind of polyfill, e.g.
// core-js, provides in the parsed source
export type Detector = (root: SgNode) => Set<string>;

// A method or property that a core-js module installs, e.g. `at` on `Array`
// for `es.array.at`. `target` is missing when the module installs a global,
// e.g. `structuredClone` for `web.structured-clone`.
export interface CoreJsPolyfill {
  module: string;
  featureId: string;
  target?: string;
  key: string;
}
