import { buildSync } from 'esbuild';
import { features } from 'web-features';
import { describe, expect, it } from 'vitest';
import { coreJsPolyfills, detectPolyfills } from './main.js';

function bundle(contents: string): string {
  const { outputFiles } = buildSync({
    stdin: { contents, resolveDir: process.cwd() },
    bundle: true,
    minify: true,
    write: false,
  });
  return outputFiles.map((file) => file.text).join('');
}

describe('detectPolyfills', () => {
  it('detects core-js polyfills in a minified bundle', () => {
    const source = bundle(`
      import 'core-js/actual/array/at';
      import 'core-js/actual/promise/with-resolvers';
      import 'core-js/actual/promise/finally';
      import 'core-js/actual/string/replace-all';
      import 'core-js/actual/structured-clone';
    `);

    expect([...detectPolyfills(source)]).toEqual(
      expect.arrayContaining([
        'array-at',
        'promise-finally',
        'promise-withresolvers',
        'string-replaceall',
        'structured-clone',
      ]),
    );
  });

  it('detects nothing in a bundle which uses features without polyfills', () => {
    const source = bundle(`
      console.log([1].at(0), 'a'.replaceAll('a', 'b'), structuredClone({}));
      Promise.withResolvers().promise.finally(() => {});
    `);

    expect(detectPolyfills(source)).toEqual(new Set());
  });

  it('detects core-js modules imported by unbundled code', () => {
    const source = `require("core-js/modules/es.array.at.js");
import "core-js/modules/es.string.replace-all";`;

    expect(detectPolyfills(source)).toEqual(
      new Set(['array-at', 'string-replaceall']),
    );
  });

  it('detects quoted keys', () => {
    const source = 'o({target:"Promise",proto:!0},{"finally":function(){}});';

    expect(detectPolyfills(source)).toEqual(new Set(['promise-finally']));
  });
});

// A helper which installs members, as shim packages have
const DEFINE =
  'function define(o, m) { for (const k in m) o[k] = m[k]; return o; }';

describe('detectPolyfills with shims', () => {
  it.each([
    [
      'if (!Array.prototype.at) { Array.prototype.at = function () {}; }',
      'array-at',
    ],
    ['String.prototype["replaceAll"] = function () {};', 'string-replaceall'],
    ['Object.hasOwn = function () {};', 'object-hasown'],
    ['Promise.withResolvers ??= function () {};', 'promise-withresolvers'],
    ['globalThis.structuredClone = function () {};', 'structured-clone'],
    [
      'window.requestIdleCallback = window.requestIdleCallback || function () {};',
      'requestidlecallback',
    ],
    ['window.Array.prototype.flat = function () {};', 'array-flat'],
    [
      'Object.defineProperty(Array.prototype, "flat", { value() {} });',
      'array-flat',
    ],
    [
      'Object.defineProperty(globalThis, "AbortController", { value: class {} });',
      'aborting',
    ],
    [
      'Object.defineProperties(String.prototype, { replaceAll: { value() {} } });',
      'string-replaceall',
    ],
    [
      'Object.assign(globalThis, { structuredClone() {} });',
      'structured-clone',
    ],
    [`${DEFINE} define(Array.prototype, { at() {} });`, 'array-at'],
    [`${DEFINE} define(Object, { hasOwn: function () {} });`, 'object-hasown'],
    [
      'function descriptors(m) { for (const k in m) m[k] = { value: m[k] }; return m; } Object.defineProperties(globalThis, descriptors({ Temporal: {} }));',
      'temporal',
    ],
  ])('detects %s', (code, featureId) => {
    expect(detectPolyfills(bundle(code))).toEqual(new Set([featureId]));
  });

  it.each([
    `${DEFINE} class Foo {} define(Foo.prototype, { at() {} });`,
    `${DEFINE} define(window, { URL: "/api", Event: "click" });`,
    'class Foo {} Foo.prototype.at = function () {}; console.log(Foo);',
    'const api = {}; api.fetch = function () {}; console.log(api);',
    'export const Promise = globalThis.Promise; export const at = [].at;',
    'Array.prototype.notAFeature = function () {};',
    'window.location = "/login"; window.name = "popup"; window.opener = null;',
  ])('detects nothing in %s', (code) => {
    expect(detectPolyfills(bundle(code))).toEqual(new Set());
  });
});

describe('coreJsPolyfills', () => {
  it('only maps to existing web features', () => {
    const missing = coreJsPolyfills.filter(
      ({ featureId }) => features[featureId]?.kind !== 'feature',
    );

    expect(missing).toEqual([]);
  });
});
