// A method or property that a core-js module installs, e.g. `at` on `Array`
// for `es.array.at`. `target` is missing when the module installs a global,
// e.g. `structuredClone` for `web.structured-clone`.
export interface CoreJsPolyfill {
  module: string;
  featureId: string;
  target?: string;
  key: string;
}
