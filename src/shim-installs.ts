import type { SgNode } from '@ast-grep/napi';
import { shims } from './shims.js';

const GLOBAL = 'globalThis';
const GLOBAL_OBJECTS = new Set([GLOBAL, 'window', 'self', 'global']);
const PROTOTYPE = 'prototype';

const featuresByTarget = new Map(
  Object.entries(shims).map(([target, members]) => [
    target,
    new Map(Object.entries(members)),
  ]),
);
const globals = featuresByTarget.get(GLOBAL) ?? new Map<string, string>();
const memberKeys = new Set<string>();
for (const members of featuresByTarget.values()) {
  for (const key of members.keys()) memberKeys.add(key);
}

// Matches a member access which starts at one of `names`, so that ast-grep
// skips the many assignments to local variables natively
const startsAt = (names: Iterable<string>): string =>
  `^(?:${[...names].map((name) => name.replaceAll('$', '\\$')).join('|')})[.\\[]`;

const BUILT_IN = startsAt([...GLOBAL_OBJECTS, ...featuresByTarget.keys()]);

const unquote = (text: string): string => text.replace(/^['"]|['"]$/g, '');

// The last name of a member access, e.g. `at` for `Array.prototype.at` or
// `Array.prototype["at"]`
function keyOf(node: SgNode): string | undefined {
  if (node.is('member_expression')) return node.field('property')?.text();
  const index = node.is('subscript_expression') ? node.field('index') : null;
  return index?.is('string') ? unquote(index.text()) : undefined;
}

// The names of a member access, e.g. `['Array', 'prototype', 'at']`
function pathOf(node: SgNode | null): string[] | undefined {
  if (!node) return undefined;
  if (node.is('identifier')) return [node.text()];
  const object = pathOf(node.field('object'));
  const key = keyOf(node);
  return object && key !== undefined ? [...object, key] : undefined;
}

// The feature of the member at `path`, which is a global when it is read
// straight from a global object, e.g. `window.fetch`
function featureOf(path: string[]): string | undefined {
  const start = path.findIndex((name) => !GLOBAL_OBJECTS.has(name));
  if (start === -1) return undefined;
  const [target, ...rest] = path.slice(start);
  if (!target) return undefined;
  if (rest.length === 0) return start > 0 ? globals.get(target) : undefined;
  const [member, prototypeMember] = rest;
  const key =
    rest.length === 1
      ? member
      : rest.length === 2 && member === PROTOTYPE
        ? prototypeMember
        : undefined;
  if (key === undefined || key === PROTOTYPE) return undefined;
  return featuresByTarget.get(target)?.get(key);
}

// Finds the features of built-in members which `root` installs by hand, e.g.
// `Array.prototype.at = ...` or `Object.defineProperty(globalThis, 'fetch', ...)`
export function findShimmedFeatures(root: SgNode): Set<string> {
  const found = new Set<string>();
  const add = (target: SgNode | null, key: string | undefined): void => {
    if (key === undefined || !memberKeys.has(key)) return;
    const path = pathOf(target);
    const featureId = path && featureOf([...path, key]);
    if (featureId) found.add(featureId);
  };

  // One search for every shape, since each search walks the whole tree
  for (const node of root.findAll({
    rule: {
      any: [
        {
          any: [
            { kind: 'assignment_expression' },
            // `Promise.withResolvers ??= ...`
            { kind: 'augmented_assignment_expression' },
          ],
          has: { field: 'left', regex: BUILT_IN },
        },
        { pattern: '$_.defineProperty($TARGET, $KEY, $$$)' },
      ],
    },
    constraints: { KEY: { kind: 'string' } },
  })) {
    const left = node.field('left');
    if (left) {
      add(left.field('object'), keyOf(left));
    } else {
      add(node.getMatch('TARGET'), unquote(node.getMatch('KEY')?.text() ?? ''));
    }
  }

  return found;
}
