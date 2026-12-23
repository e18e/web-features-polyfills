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

    const expected = new Map([
      ['array-at', new Set(['javascript.builtins.Array.at'])],
      ['promise-finally', new Set(['javascript.builtins.Promise.finally'])],
      [
        'promise-withresolvers',
        new Set(['javascript.builtins.Promise.withResolvers']),
      ],
      ['string-replaceall', new Set(['javascript.builtins.String.replaceAll'])],
      ['structured-clone', new Set(['api.structuredClone'])],
    ]);
    // core-js brings in its dependencies too, e.g. `Promise` itself
    const found = [...detectPolyfills(source)].filter(([featureId]) =>
      expected.has(featureId),
    );

    expect(new Map(found)).toEqual(expected);
  });

  it('detects nothing in a bundle which uses features without polyfills', () => {
    const source = bundle(`
      console.log([1].at(0), 'a'.replaceAll('a', 'b'), structuredClone({}));
      Promise.withResolvers().promise.finally(() => {});
    `);

    expect(detectPolyfills(source)).toEqual(new Map());
  });

  it('detects core-js modules imported by unbundled code', () => {
    const source = `require("core-js/modules/es.array.at.js");
import "core-js/modules/es.string.replace-all";`;

    expect(detectPolyfills(source)).toEqual(
      new Map([
        ['array-at', new Set(['javascript.builtins.Array.at'])],
        [
          'string-replaceall',
          new Set(['javascript.builtins.String.replaceAll']),
        ],
      ]),
    );
  });

  it('detects quoted keys', () => {
    const source = 'o({target:"Promise",proto:!0},{"finally":function(){}});';

    expect(detectPolyfills(source)).toEqual(
      new Map([
        ['promise-finally', new Set(['javascript.builtins.Promise.finally'])],
      ]),
    );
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
      'javascript.builtins.Array.at',
    ],
    [
      'String.prototype["replaceAll"] = function () {};',
      'string-replaceall',
      'javascript.builtins.String.replaceAll',
    ],
    [
      'Object.hasOwn = function () {};',
      'object-hasown',
      'javascript.builtins.Object.hasOwn',
    ],
    [
      'Promise.withResolvers ??= function () {};',
      'promise-withresolvers',
      'javascript.builtins.Promise.withResolvers',
    ],
    [
      'globalThis.structuredClone = function () {};',
      'structured-clone',
      'api.structuredClone',
    ],
    [
      'window.requestIdleCallback = window.requestIdleCallback || function () {};',
      'requestidlecallback',
      'api.Window.requestIdleCallback',
    ],
    [
      'window.Array.prototype.flat = function () {};',
      'array-flat',
      'javascript.builtins.Array.flat',
    ],
    [
      'Object.defineProperty(Array.prototype, "flat", { value() {} });',
      'array-flat',
      'javascript.builtins.Array.flat',
    ],
    [
      'Object.defineProperty(globalThis, "AbortController", { value: class {} });',
      'aborting',
      'api.AbortController',
    ],
    [
      'Object.defineProperties(String.prototype, { replaceAll: { value() {} } });',
      'string-replaceall',
      'javascript.builtins.String.replaceAll',
    ],
    [
      'Object.assign(globalThis, { structuredClone() {} });',
      'structured-clone',
      'api.structuredClone',
    ],
    ['Response.json = function () {};', 'fetch', 'api.Response.json_static'],
    ['Response.prototype.json = function () {};', 'fetch', 'api.Response.json'],
    [
      'Array.from = function () {};',
      'array-from',
      'javascript.builtins.Array.from',
    ],
    [
      `${DEFINE} define(Array.prototype, { at() {} });`,
      'array-at',
      'javascript.builtins.Array.at',
    ],
    [
      `${DEFINE} define(Object, { hasOwn: function () {} });`,
      'object-hasown',
      'javascript.builtins.Object.hasOwn',
    ],
    [
      'function descriptors(m) { for (const k in m) m[k] = { value: m[k] }; return m; } Object.defineProperties(globalThis, descriptors({ Temporal: {} }));',
      'temporal',
      'javascript.builtins.Temporal',
    ],
    [
      'var root = typeof globalThis < "u" && globalThis || typeof self < "u" && self || {}; root.fetch || (root.fetch = function () {});',
      'fetch',
      'api.fetch',
    ],
    [
      '(function (root) { root.AbortController = class {}; })(typeof self < "u" ? self : global);',
      'aborting',
      'api.AbortController',
    ],
    ['(root => { root.fetch = function () {}; })(self);', 'fetch', 'api.fetch'],
    [
      'var root = (function () { if (typeof self < "u") return self; return window; })(); root.Promise = function () {};',
      'promise',
      'javascript.builtins.Promise',
    ],
    [
      '(function (root) { var proto = root.Element.prototype; proto.closest = function () {}; })(window);',
      'dom',
      'api.Element.closest',
    ],
    [
      `${DEFINE} var proto = String.prototype; define(proto, { replaceAll() {} });`,
      'string-replaceall',
      'javascript.builtins.String.replaceAll',
    ],
    [
      'function define(o, k, v) { Object.defineProperty(o, k, { value: v }); } define(Array.prototype, "at", function () {});',
      'array-at',
      'javascript.builtins.Array.at',
    ],
    [
      'function define(o, k, v) { Object.defineProperty(o, k, { value: v }); } function Shim() {} define(self, "Map", Shim);',
      'map',
      'javascript.builtins.Map',
    ],
    [
      '(function (root) { (function () { root.AbortController = class {}; })(); })(self);',
      'aborting',
      'api.AbortController',
    ],
  ])('detects %s', (code, featureId, compatKey) => {
    expect(detectPolyfills(bundle(code))).toEqual(
      new Map([[featureId, new Set([compatKey])]]),
    );
  });

  it.each([
    `${DEFINE} class Foo {} define(Foo.prototype, { at() {} });`,
    `${DEFINE} define(window, { URL: "/api", Event: "click" });`,
    'class Foo {} Foo.prototype.at = function () {}; console.log(Foo);',
    'const api = {}; api.fetch = function () {}; console.log(api);',
    'export const Promise = globalThis.Promise; export const at = [].at;',
    'Array.prototype.notAFeature = function () {};',
    'URL.prototype.canParse = function () {};',
    'window.location = "/login"; window.name = "popup"; window.opener = null;',
    'var api = (function () { function page() { return window; } return { page }; })(); api.fetch = function () {};',
    'class Foo {} var proto = Foo.prototype; proto.at = function () {}; console.log(Foo);',
    'function on(o, k, f) { o.addEventListener(k, f); } on(window, "scroll", function () {}); on(window, "focus", console.log);',
    'function has(o, k) { return k in o; } console.log(has(Array.prototype, "at"));',
  ])('detects nothing in %s', (code) => {
    expect(detectPolyfills(bundle(code))).toEqual(new Map());
  });

  it('detects nothing through a parameter which shadows an alias', () => {
    // Not bundled, since a minifier would give the two a different name
    const source = `
      var root = window;
      function request(root) { root.fetch = function () {}; }
      request({});
    `;

    expect(detectPolyfills(source)).toEqual(new Map());
  });

  it('detects nothing through a variable which shadows an alias', () => {
    const source = `
      (function (root) {
        function request() { var root = {}; root.fetch = function () {}; }
        request();
      })(self);
    `;

    expect(detectPolyfills(source)).toEqual(new Map());
  });

  it.each([
    'function Tree(parent) { var self = this; self.parent = parent; self.close = function () {}; }',
    'class Node {} Node.prototype.contains = function () {};',
    'function Promise() {} Promise.allSettled = function () {};',
    'function track(window) { window.fetch = function () {}; }',
    'const Headers = (init) => init; Headers.prototype.getSetCookie = function () {};',
  ])('detects nothing in %s, which declares the name', (code) => {
    // Not bundled, since a minifier would rename what the code declares
    expect(detectPolyfills(code)).toEqual(new Map());
  });

  it('detects a global which is installed from a declaration of the same name', () => {
    const source = 'function Promise() {} globalThis.Promise = Promise;';

    expect(detectPolyfills(source)).toEqual(
      new Map([['promise', new Set(['javascript.builtins.Promise'])]]),
    );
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
