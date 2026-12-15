import { buildSync } from 'esbuild';
import { rolldown } from 'rolldown';
import { describe, expect, it } from 'vitest';
import { detectPolyfills } from './main.js';

function esbuild(contents: string, target: string): string {
  const { outputFiles } = buildSync({
    stdin: { contents, resolveDir: process.cwd() },
    bundle: true,
    format: 'esm',
    minify: true,
    target,
    write: false,
  });
  return outputFiles.map((file) => file.text).join('');
}

// The bundler behind tsdown and Vite
async function bundleWithRolldown(
  contents: string,
  target: string,
  minify = true,
): Promise<string> {
  const bundle = await rolldown({
    input: 'entry',
    plugins: [
      {
        name: 'entry',
        resolveId: (id) =>
          id === 'entry' ? `${process.cwd()}/entry.js` : null,
        load: (id) => (id.endsWith('/entry.js') ? contents : null),
      },
    ],
    transform: { target },
  });
  const { output } = await bundle.generate({ minify });
  await bundle.close();
  return output
    .map((file) => (file.type === 'chunk' ? file.code : ''))
    .join('');
}

const SYNTAX: [code: string, featureIds: string[]][] = [
  [
    'export class Counter { static #start = 0; static is(counter) { return counter.#start === 0; } }',
    ['class-syntax'],
  ],
  [
    'export async function load(url) { return (await fetch(url)).body; }',
    ['async-await'],
  ],
  [
    'export async function* pages(url) { while (url) { const page = await load(url); yield page; url = page.next; } }',
    ['async-generators'],
  ],
  [
    'export async function print(stream) { for await (const chunk of stream) console.log(chunk); }',
    ['async-await', 'async-iterators'],
  ],
  [
    'export class Counter { #count = 0; get() { return this.#count; } set(count) { this.#count = count; } }',
    ['class-syntax'],
  ],
  [
    'export class Counter { #add(n) { return n + 1; } add(n) { return this.#add(n); } }',
    ['class-syntax'],
  ],
  ['export const omitId = ({ id, ...rest }) => [id, rest];', ['destructuring']],
  [
    'export function read(file) { using handle = file.open(); return handle.read(); }',
    ['explicit-resource-management'],
  ],
  ['export const merge = (a, b) => ({ ...a, id: 1, ...b });', ['spread']],
];

describe('detectPolyfills with lowered syntax', () => {
  it.each(SYNTAX)('detects %s lowered by esbuild', (code, featureIds) => {
    expect(detectPolyfills(esbuild(code, 'es2015'))).toEqual(
      new Set(featureIds),
    );
  });

  it.each(SYNTAX)(
    'detects %s lowered by rolldown',
    async (code, featureIds) => {
      expect(detectPolyfills(await bundleWithRolldown(code, 'es2015'))).toEqual(
        new Set(featureIds),
      );
    },
  );

  it.each(SYNTAX)(
    'detects %s lowered by rolldown without minifying',
    async (code, featureIds) => {
      expect(
        detectPolyfills(await bundleWithRolldown(code, 'es2015', false)),
      ).toEqual(new Set(featureIds));
    },
  );

  // TypeScript inlines the helpers of `tslib` unless `importHelpers` is set
  it.each([
    ['__awaiter', 'async-await'],
    ['__asyncGenerator', 'async-generators'],
    ['__asyncValues', 'async-iterators'],
    ['__classPrivateFieldGet', 'class-syntax'],
    ['__classPrivateFieldSet', 'class-syntax'],
    ['__rest', 'destructuring'],
    ['__disposeResources', 'explicit-resource-management'],
  ])("detects TypeScript's %s", (helper, featureId) => {
    const source = esbuild(`export { ${helper} } from 'tslib';`, 'esnext');

    expect(detectPolyfills(source)).toEqual(new Set([featureId]));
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

  it("detects esbuild's async generators once terser inlines the symbol", () => {
    const source =
      'h[a="asyncIterator",(l=Symbol[a])?l:Symbol.for("Symbol."+a)]=()=>h;';

    expect(detectPolyfills(source)).toEqual(new Set(['async-generators']));
  });

  it.each(SYNTAX)('detects nothing in %s when it is native', async (code) => {
    expect(detectPolyfills(esbuild(code, 'esnext'))).toEqual(new Set());
    expect(detectPolyfills(await bundleWithRolldown(code, 'esnext'))).toEqual(
      new Set(),
    );
  });

  it.each([
    'export function* all(lists) { for (const list of lists) yield* list; }',
    'export function run(fn) { return new Promise((resolve) => { const it = fn(); (function step(value) { const next = it.next(value); next.done ? resolve(next.value) : Promise.resolve(next.value).then(step, (error) => it.throw(error)); })(); }); }',
    'export function reset(state, defaults, kept) { for (const key in defaults) if (kept.indexOf(key) === -1) state[key] = defaults[key]; }',
    'export function pick(source, keys) { const picked = {}; for (const key in source) if (keys.indexOf(key) !== -1) picked[key] = source[key]; return picked; }',
    'export const link = (h, a, b, c, d, e) => h("a", { rel: "next" }, a, b, c, d, e);',
    'export const links = (h, a, b, c) => h("p", null, "next", a, b, "more", c);',
    'export function copy(source) { const target = {}; for (const key in source) if (Object.prototype.hasOwnProperty.call(source, key)) target[key] = source[key]; return target; }',
    'export class List { items = []; [Symbol.asyncIterator]() { return this; } return(value) { this.done = true; return { value }; } }',
  ])('detects nothing in %s, which lowers nothing', (code) => {
    expect(detectPolyfills(esbuild(code, 'es2015'))).toEqual(new Set());
  });
});
