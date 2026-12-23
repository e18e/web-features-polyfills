import type { SgNode } from '@ast-grep/napi';
import { addPolyfill } from './polyfills.js';
import { shims } from './shims-lookups.js';
import type { Polyfills } from './types.js';

const GLOBAL = 'globalThis';
const GLOBAL_OBJECTS = new Set([GLOBAL, 'window', 'self', 'global']);
const PROTOTYPE = 'prototype';
const STATIC_SUFFIX = '_static';

const featuresByTarget = new Map(
  Object.entries(shims).map(([target, members]) => [
    target,
    new Map(Object.entries(members)),
  ]),
);
const globals =
  featuresByTarget.get(GLOBAL) ?? new Map<string, readonly [string, string]>();
const memberKeys = new Set<string>();
for (const members of featuresByTarget.values()) {
  for (const key of members.keys()) {
    memberKeys.add(
      key.endsWith(STATIC_SUFFIX) ? key.slice(0, -STATIC_SUFFIX.length) : key,
    );
  }
}

const oneOf = (names: Iterable<string>): string =>
  `(?:${[...names].map((name) => name.replaceAll('$', '\\$')).join('|')})`;

// Matches a member access which starts at one of `names`, so that ast-grep
// skips the many assignments to local variables natively
const startsAt = (names: Iterable<string>): string => `^${oneOf(names)}[.\\[]`;

const BUILT_INS = [...GLOBAL_OBJECTS, ...featuresByTarget.keys()];

const unquote = (text: string): string => text.replace(/^['"]|['"]$/g, '');

// The last name of a member access, e.g. `at` for `Array.prototype.at` or
// `Array.prototype["at"]`
function keyOf(node: SgNode): string | undefined {
  if (node.is('member_expression')) return node.field('property')?.text();
  const index = node.is('subscript_expression') ? node.field('index') : null;
  return index?.is('string') ? unquote(index.text()) : undefined;
}

// The names of the properties which an object literal defines
const propertiesOf = (object: SgNode): string[] =>
  object.children().flatMap((child) => {
    const name = child.is('pair')
      ? child.field('key')
      : child.is('method_definition')
        ? child.field('name')
        : child.is('shorthand_property_identifier')
          ? child
          : null;
    return name ? [unquote(name.text())] : [];
  });

// The object literal which `node` is, or which it wraps in a call, e.g.
// `descriptors({ Temporal })`
const objectOf = (node: SgNode): SgNode | undefined =>
  node.is('object')
    ? node
    : node
        .field('arguments')
        ?.children()
        .find((argument) => argument.is('object'));

// Calls which copy every member onto any target, including a global object
const COPIERS = new Set(['defineProperties', 'assign']);

// The names of a member access, e.g. `['Array', 'prototype', 'at']`
function pathOf(node: SgNode | null): string[] | undefined {
  if (!node) return undefined;
  if (node.is('identifier')) return [node.text()];
  const object = pathOf(node.field('object'));
  const key = keyOf(node);
  return object && key !== undefined ? [...object, key] : undefined;
}

// The feature and compat key of the member at `path`, which is a global when
// it is read straight from a global object, e.g. `window.fetch`
function featureOf(path: string[]): readonly [string, string] | undefined {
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
  const members = featuresByTarget.get(target);
  // Compat keys only mark the static members of web APIs, so `Array.from` has
  // no suffix
  return rest.length === 1
    ? (members?.get(`${key}${STATIC_SUFFIX}`) ?? members?.get(key))
    : members?.get(key);
}

const FUNCTIONS = [
  'function_declaration',
  'function_expression',
  'arrow_function',
  'generator_function',
  'generator_function_declaration',
  'method_definition',
];
const isFunction = (node: SgNode): boolean =>
  FUNCTIONS.some((kind) => node.is(kind));

// The function which `node` runs in, if any
const scopeOf = (node: SgNode): SgNode | undefined =>
  node.ancestors().find(isFunction);

const expressionsOf = (node: SgNode | null): SgNode[] =>
  node?.children().filter((child) => child.isNamed() && !child.is('comment')) ??
  [];

const unwrap = (node: SgNode): SgNode => {
  const [inner] = node.is('parenthesized_expression')
    ? expressionsOf(node)
    : [];
  return inner ? unwrap(inner) : node;
};

// The function which a call runs in place, e.g. `(function () {})()`
function calledFunctionOf(call: SgNode): SgNode | undefined {
  const callee = call.field('function');
  const fn = callee ? unwrap(callee) : undefined;
  return fn && isFunction(fn) ? fn : undefined;
}

const isFunctionLike = (node: SgNode): boolean =>
  isFunction(node) || node.is('class') || node.is('identifier');

// Whether a function has its own variable or parameter called `name`
function declares(fn: SgNode, name: string): boolean {
  const named = (node: SgNode | null): boolean =>
    node?.is('identifier') === true && node.text() === name;
  if (named(fn.field('parameter'))) return true;
  if (expressionsOf(fn.field('parameters')).some(named)) return true;
  return fn
    .findAll({
      rule: {
        any: [
          { kind: 'variable_declarator' },
          { kind: 'function_declaration' },
          { kind: 'class_declaration' },
        ],
        has: { field: 'name', regex: `^${oneOf([name])}$` },
      },
    })
    .some((node) => scopeOf(node)?.id() === fn.id());
}

const LOGICAL = new Set(['||', '&&', '??']);

// The expressions which `node` can evaluate to, e.g. `self` and `global` for
// `typeof self < 'u' ? self : global`
function resultsOf(node: SgNode | null): SgNode[] {
  if (!node) return [];
  const value = unwrap(node);
  if (value.is('ternary_expression')) {
    return [
      ...resultsOf(value.field('consequence')),
      ...resultsOf(value.field('alternative')),
    ];
  }
  if (value.is('binary_expression')) {
    return LOGICAL.has(value.field('operator')?.text() ?? '')
      ? [...resultsOf(value.field('left')), ...resultsOf(value.field('right'))]
      : [];
  }
  const fn = value.is('call_expression') ? calledFunctionOf(value) : undefined;
  if (!fn) return [value];
  return fn
    .findAll({ rule: { kind: 'return_statement' } })
    .filter((statement) => scopeOf(statement)?.id() === fn.id())
    .flatMap((statement) => resultsOf(expressionsOf(statement)[0] ?? null));
}

const GLOBAL_OBJECT = `\\b(?:${[...GLOBAL_OBJECTS].join('|')})\\b`;

// The kinds of function which can be called in place, e.g. `(function () {})()`
const IIFE_FUNCTIONS = [
  { kind: 'function_expression' },
  { kind: 'arrow_function' },
  { kind: 'generator_function' },
];

// Detects the features of built-in members which `root` installs by hand, e.g.
// `Array.prototype.at = ...`, `Object.defineProperty(globalThis, 'fetch', ...)`
// or `define(Array.prototype, { at: ... })`
export function detectShims(root: SgNode): Polyfills {
  const found: Polyfills = new Map();

  // One search for every shape, since each search walks the whole tree
  const matches = root.findAll({
    rule: {
      any: [
        {
          any: [
            { kind: 'assignment_expression' },
            // `Promise.withResolvers ??= ...`
            { kind: 'augmented_assignment_expression' },
          ],
          has: { field: 'left', regex: startsAt(BUILT_INS) },
        },
        { pattern: '$FN($TARGET, $MEMBERS)' },
        { pattern: '$FN($TARGET, $MEMBERS, $$$)' },
        {
          kind: 'variable_declarator',
          has: { field: 'value', regex: `${GLOBAL_OBJECT}|\\.${PROTOTYPE}$` },
        },
        // `(function (root) { ... })(self)`
        {
          kind: 'call_expression',
          // `all` runs in order, so the cheap check on the callee runs first
          all: [
            {
              has: {
                field: 'function',
                any: [
                  ...IIFE_FUNCTIONS,
                  {
                    kind: 'parenthesized_expression',
                    has: { any: IIFE_FUNCTIONS },
                  },
                ],
              },
            },
            { has: { field: 'arguments', regex: GLOBAL_OBJECT } },
          ],
        },
        // `var self = this` or `class Node {}`
        {
          kind: 'identifier',
          regex: `^${oneOf(BUILT_INS)}$`,
          any: [
            { inside: { kind: 'variable_declarator', field: 'name' } },
            { inside: { kind: 'function_declaration', field: 'name' } },
            { inside: { kind: 'class_declaration', field: 'name' } },
            { inside: { kind: 'formal_parameters' } },
            { inside: { kind: 'arrow_function', field: 'parameter' } },
          ],
        },
      ],
    },
    constraints: {
      MEMBERS: {
        any: [
          { kind: 'string' },
          { kind: 'object' },
          { kind: 'call_expression' },
        ],
      },
    },
  });

  // Built-in names which the bundle gives to something of its own
  const declared = new Set(
    matches.filter((node) => node.is('identifier')).map((node) => node.text()),
  );

  // Variables which hold a global object or the prototype of a built-in, as
  // the path they stand for, by the function they belong to
  const scopes = new Map<
    number | undefined,
    { node: SgNode; aliases: Map<string, string[]> }
  >();
  const aliasNames = new Set<string>();
  const alias = (
    scope: SgNode | undefined,
    name: SgNode | null | undefined,
    path: string[],
  ): void => {
    if (!name?.is('identifier')) return;
    const { node, aliases } = scopes.get(scope?.id()) ?? {
      node: scope ?? root,
      aliases: new Map<string, string[]>(),
    };
    scopes.set(scope?.id(), { node, aliases: aliases.set(name.text(), path) });
    aliasNames.add(name.text());
  };
  // The path which `name` stands for where `node` is, looking outwards through
  // the functions around it until one declares the name as something else
  const aliasOf = (node: SgNode, name: string): string[] | undefined => {
    for (const scope of [...node.ancestors().filter(isFunction), undefined]) {
      const path = scopes.get(scope?.id())?.aliases.get(name);
      if (path) return path;
      if (scope && declares(scope, name)) return undefined;
    }
    return undefined;
  };
  // The names of a member access once its alias is replaced, e.g.
  // `['Element', 'prototype', 'closest']` for `proto.closest`
  const resolve = (node: SgNode | null): string[] | undefined => {
    const path = pathOf(node);
    const [name, ...rest] = path ?? [];
    if (!node || name === undefined) return path;
    const aliased = aliasNames.has(name) ? aliasOf(node, name) : undefined;
    if (aliased) return [...aliased, ...rest];
    return declared.has(name) ? undefined : path;
  };
  const isGlobalObject = (node: SgNode | null): boolean =>
    resolve(node)?.every((name) => GLOBAL_OBJECTS.has(name)) ?? false;
  const canBeGlobalObject = (node: SgNode | null): boolean =>
    resultsOf(node).some(isGlobalObject);

  const add = (target: SgNode | null, key: string | undefined): void => {
    if (key === undefined || !memberKeys.has(key)) return;
    const path = resolve(target);
    const feature = path && featureOf([...path, key]);
    if (feature) addPolyfill(found, ...feature);
  };

  for (const node of matches) {
    if (node.is('identifier')) continue;
    const left = node.field('left');
    if (left) {
      add(left.field('object'), keyOf(left));
      continue;
    }
    if (node.is('variable_declarator')) {
      const value = node.field('value');
      const path = value && resolve(unwrap(value));
      if (canBeGlobalObject(value)) {
        alias(scopeOf(node), node.field('name'), [GLOBAL]);
      } else if (
        path?.at(-1) === PROTOTYPE &&
        featuresByTarget.has(path.at(-2) ?? '')
      ) {
        alias(scopeOf(node), node.field('name'), path);
      }
      continue;
    }
    const called = calledFunctionOf(node);
    if (called) {
      // `root => {}` has a lone `parameter` rather than `parameters`
      const lone = called.field('parameter');
      const parameters = lone
        ? [lone]
        : expressionsOf(called.field('parameters'));
      const values = expressionsOf(node.field('arguments'));
      for (const [index, parameter] of parameters.entries()) {
        if (canBeGlobalObject(values[index] ?? null)) {
          alias(called, parameter, [GLOBAL]);
        }
      }
      continue;
    }
    const fn = node.getMatch('FN');
    const target = node.getMatch('TARGET');
    const members = node.getMatch('MEMBERS');
    if (!fn || !target || !members) continue;
    const name = fn.is('identifier') ? fn.text() : keyOf(fn);
    if (members.is('string')) {
      const key = unquote(members.text());
      const value = expressionsOf(node.field('arguments'))[2];
      // `define(Array.prototype, 'at', function () {})`. On a global object
      // only constructors count, since `on(window, 'scroll', handler)` looks
      // the same
      const isDefinition =
        name === 'defineProperty' ||
        (value !== undefined &&
          isFunctionLike(value) &&
          (!isGlobalObject(target) || /^[A-Z]/.test(key)));
      if (isDefinition) add(target, key);
      continue;
    }
    // A helper given a global object could be anything, e.g.
    // `track(window, { Event: 'click' })`
    if (isGlobalObject(target) && !COPIERS.has(name ?? '')) continue;
    const object = objectOf(members);
    if (!object) continue;
    for (const key of propertiesOf(object)) add(target, key);
  }

  // `root.fetch = ...`, which the search above skips as a local assignment
  for (const { node: scope, aliases } of scopes.values()) {
    for (const node of scope.findAll({
      rule: {
        any: [
          { kind: 'assignment_expression' },
          { kind: 'augmented_assignment_expression' },
        ],
        has: { field: 'left', regex: startsAt(aliases.keys()) },
      },
    })) {
      const left = node.field('left');
      if (left) add(left.field('object'), keyOf(left));
    }
  }

  return found;
}
