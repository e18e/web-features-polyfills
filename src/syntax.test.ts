import { readFileSync } from 'node:fs';
import { buildSync } from 'esbuild';
import { describe, expect, it } from 'vitest';
import { detectPolyfills } from './main.js';

const fixture = (file: string): string =>
  readFileSync(new URL(`../fixtures/syntax/${file}`, import.meta.url), 'utf8');

function bundle(contents: string): string {
  const { outputFiles } = buildSync({
    stdin: { contents, resolveDir: process.cwd() },
    bundle: true,
    format: 'esm',
    minify: true,
    target: 'es2015',
    write: false,
  });
  return outputFiles.map((file) => file.text).join('');
}

// Lowered by `npm run generate-fixtures`
const FIXTURES: [name: string, featureIds: string[]][] = [
  ['async-function', ['async-await']],
  ['async-generator', ['async-generators']],
  ['for-await', ['async-await', 'async-iterators']],
  ['nullish-coalescing', ['nullish-coalescing']],
  ['object-rest', ['destructuring']],
  ['object-spread', ['spread']],
  ['optional-chaining', ['object-object']],
  ['private-field', ['class-syntax']],
  ['private-method', ['class-syntax']],
  ['static-private-field', ['class-syntax']],
  ['using', ['explicit-resource-management']],
];

// TypeScript lowers object spread to `Object.assign`, which is ordinary code
const isOrdinaryCode = (tool: string, name: string): boolean =>
  tool === 'typescript' && name === 'object-spread';

describe('detectPolyfills with lowered syntax', () => {
  describe.each(['esbuild', 'rolldown', 'typescript'])('by %s', (tool) => {
    it.each(FIXTURES)('detects %s', (name, featureIds) => {
      const expected = new Set(isOrdinaryCode(tool, name) ? [] : featureIds);

      expect(detectPolyfills(fixture(`${tool}/${name}.js`))).toEqual(expected);
      expect(detectPolyfills(fixture(`${tool}/${name}.min.js`))).toEqual(
        expected,
      );
    });
  });

  it.each(FIXTURES)('detects nothing in the source of %s', (name) => {
    expect(detectPolyfills(fixture(`source/${name}.js`))).toEqual(new Set());
  });

  // SWC's helpers, where they differ from the ones rolldown uses
  it.each([
    [
      'function AsyncGenerator(gen) { if (typeof gen.return !== "function") this.return = undefined; }',
      'async-generators',
    ],
    [
      'function get(receiver, map) { if (!map.has(receiver)) throw new TypeError("attempted to get private field on non-instance"); return map.get(receiver); }',
      'class-syntax',
    ],
    [
      'function spread(target) { for (var i = 1; i < arguments.length; i++) { var source = arguments[i] != null ? arguments[i] : {}; } return target; }',
      'spread',
    ],
  ])('detects %s', (code, featureId) => {
    expect(detectPolyfills(code)).toEqual(new Set([featureId]));
  });

  it("detects esbuild's spread once Oxc minifies it", () => {
    const source =
      's=(e,t)=>{for(var n in t||={})i.call(t,n)&&o(e,n,t[n]);return e};';

    expect(detectPolyfills(source)).toEqual(new Set(['spread']));
  });

  it("detects TypeScript's optional chaining once terser reorders it", () => {
    const source = 'null===(e=user.address)||void 0===e?void 0:e.city;';

    expect(detectPolyfills(source)).toEqual(new Set(['object-object']));
  });

  it("detects esbuild's optional chaining once terser reorders it", () => {
    const source = 'null==(e=user.address)?void 0:e.city;';

    expect(detectPolyfills(source)).toEqual(new Set(['object-object']));
  });

  it("detects TypeScript's nullish coalescing once terser reorders it", () => {
    const source = 'null!==(e=user.name)&&void 0!==e?e:"anonymous";';

    expect(detectPolyfills(source)).toEqual(new Set(['nullish-coalescing']));
  });

  it.each([
    'var n;return null==(n=i.value)?"":n;',
    'var r;return null==(r=e.getAttribute(t))?void 0:r;',
  ])('detects nothing in %s, from jQuery which terser minified', (code) => {
    expect(detectPolyfills(code)).toEqual(new Set());
  });

  it("detects esbuild's async generators once terser inlines the symbol", () => {
    const source =
      'h[a="asyncIterator",(l=Symbol[a])?l:Symbol.for("Symbol."+a)]=()=>h;';

    expect(detectPolyfills(source)).toEqual(new Set(['async-generators']));
  });

  it.each([
    'export function* all(lists) { for (const list of lists) yield* list; }',
    'export function run(fn) { return new Promise((resolve) => { const it = fn(); (function step(value) { const next = it.next(value); next.done ? resolve(next.value) : Promise.resolve(next.value).then(step, (error) => it.throw(error)); })(); }); }',
    'export function reset(state, defaults, kept) { for (const key in defaults) if (kept.indexOf(key) === -1) state[key] = defaults[key]; }',
    'export function pick(source, keys) { const picked = {}; for (const key in source) if (keys.indexOf(key) !== -1) picked[key] = source[key]; return picked; }',
    'export const link = (h, a, b, c, d, e) => h("a", { rel: "next" }, a, b, c, d, e);',
    'export const nameOf = (user) => user == null ? undefined : user.name;',
    'export function idOf(url) { let match; return (match = /id=(.+)/.exec(url)) === null ? "" : match[1]; }',
    'export function idOf(url) { let match; return (match = /id=(.+)/.exec(url)) === null ? undefined : match[1]; }',
    'export const nameOf = (name) => name != null ? name : "anonymous";',
    'export const nameOf = (user) => { const name = user.name; return name == null ? "anonymous" : name; };',
    'export const links = (h, a, b, c) => h("p", null, "next", a, b, "more", c);',
    'export function extend(a, b) { for (const key in b || (b = {})) if (Object.prototype.hasOwnProperty.call(b, key)) a[key] = b[key]; return a; }',
    'export function setAll(node, props, set) { for (const key in props || (props = {})) set(node, key, props[key]); }',
    'export function copy(source) { const target = {}; for (const key in source) if (Object.prototype.hasOwnProperty.call(source, key)) target[key] = source[key]; return target; }',
    'export class List { items = []; [Symbol.asyncIterator]() { return this; } return(value) { this.done = true; return { value }; } }',
  ])('detects nothing in %s, which lowers nothing', (code) => {
    expect(detectPolyfills(bundle(code))).toEqual(new Set());
  });
});
