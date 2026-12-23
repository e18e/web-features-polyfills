import { writeFileSync } from 'node:fs';
import { features } from 'web-features';

const OUTPUT = new URL('../../src/shims-lookups.ts', import.meta.url);

const GLOBAL = 'globalThis';
const STATIC_SUFFIX = '_static';

// Compat key segments which are real JS names, e.g. `replaceAll` or
// `MAX_SAFE_INTEGER`, as opposed to descriptive subfeatures such as
// `secure_context_required`
const NAME = /^(?:[A-Za-z$][A-Za-z0-9$]*|[A-Z][A-Z0-9_]*)$/;

// Compat keys of members a shim can install, most specific namespace first
const NAMESPACES = ['javascript.builtins.', 'api.'];

// `Window` attributes the platform lets a page set, so writing to one is
// ordinary code rather than a shim, e.g. `window.location = '/login'`
const SETTABLE_WINDOW_MEMBERS = new Set([
  'location',
  'name',
  'opener',
  'status',
]);

const withoutStatic = (key: string): string =>
  key.endsWith(STATIC_SUFFIX) ? key.slice(0, -STATIC_SUFFIX.length) : key;

const shims = new Map<string, Map<string, [string, string]>>();

function add(
  target: string,
  key: string,
  featureId: string,
  compatKey: string,
): void {
  if (!NAME.test(target) || !NAME.test(withoutStatic(key))) return;
  const members = shims.get(target) ?? new Map<string, [string, string]>();
  if (!members.has(key)) members.set(key, [featureId, compatKey]);
  shims.set(target, members);
}

for (const namespace of NAMESPACES) {
  for (const [featureId, feature] of Object.entries(features)) {
    if (feature.kind !== 'feature') continue;
    for (const compatKey of feature.compat_features ?? []) {
      if (!compatKey.startsWith(namespace)) continue;
      const [target, member, ...rest] = compatKey
        .slice(namespace.length)
        .split('.');
      if (!target || rest.length > 0) continue;
      if (!member) {
        add(GLOBAL, target, featureId, compatKey);
        continue;
      }
      const key = withoutStatic(member);
      // `Array.Array` is the constructor, which the global covers
      if (key === target) continue;
      // Keeps the suffix, since `Response.json` is both static and not
      add(target, member, featureId, compatKey);
      // Members of `Window` are globals, e.g. `requestIdleCallback`
      if (target === 'Window' && !SETTABLE_WINDOW_MEMBERS.has(key)) {
        add(GLOBAL, key, featureId, compatKey);
      }
    }
  }
}

const sorted = Object.fromEntries(
  [...shims]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([target, members]) => [
      target,
      Object.fromEntries(
        [...members].toSorted(([a], [b]) => a.localeCompare(b)),
      ),
    ]),
);

writeFileSync(
  OUTPUT,
  `// Members of built-ins which a shim can install, by target then key, mapped
// to the web feature they belong to and their compat key. Globals are members
// of \`${GLOBAL}\`.
export const shims: Record<
  string,
  Record<string, readonly [featureId: string, compatKey: string]>
> = ${JSON.stringify(sorted)} as const;
`,
);
