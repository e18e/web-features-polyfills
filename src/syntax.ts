import type { Rule, SgNode } from '@ast-grep/napi';
import { addPolyfill } from './polyfills.js';
import type { Polyfills } from './types.js';

// Code which a build tool adds to a bundle when it lowers modern syntax
interface SyntaxHelper {
  featureId: string;
  compatKeys: string[];
  rule: Rule;
}

const contains = (rule: Rule): Rule => ({ has: { stopBy: 'end', ...rule } });

// The text of a string or a template literal, since some minifiers turn one
// into the other
const text = (regex: string): Rule => ({ kind: 'string_fragment', regex });

const FUNCTION: Rule = {
  any: [
    { kind: 'function_declaration' },
    { kind: 'function_expression' },
    { kind: 'arrow_function' },
  ],
};

// Matches a node whose closest function matches `rule`
const inFunction = (rule: Rule): Rule => ({
  inside: { stopBy: FUNCTION, all: [FUNCTION, rule] },
});

// Compares a value with null while keeping it in a variable. TypeScript uses
// `===`, always with a second check for undefined
const NULL_CHECK: Rule = {
  any: [
    { pattern: '($TEMP = $VALUE) == null' },
    { pattern: 'null == ($TEMP = $VALUE)' },
    { pattern: '($TEMP = $VALUE) === null || $TEMP === void 0' },
    { pattern: 'null === ($TEMP = $VALUE) || void 0 === $TEMP' },
  ],
};

const ASYNC_FUNCTIONS = [
  'javascript.statements.async_function',
  'javascript.operators.async_function',
];
const ASYNC_GENERATORS = [
  'javascript.statements.async_generator_function',
  'javascript.operators.async_generator_function',
  'javascript.functions.method_definitions.async_generator_methods',
];
const FOR_AWAIT = ['javascript.statements.for_await_of'];

// Minifiers rename helpers such as `__awaiter`, so these rely on what is left:
// messages, property names and how variables are used
const helpers: SyntaxHelper[] = [
  // esbuild and TypeScript
  {
    featureId: 'async-await',
    compatKeys: ASYNC_FUNCTIONS,
    rule: { pattern: '($GENERATOR = $GENERATOR.apply($$$)).next()' },
  },
  // Babel, Oxc and SWC
  {
    featureId: 'async-await',
    compatKeys: ASYNC_FUNCTIONS,
    rule: {
      ...text('^next$'),
      // The string, then the arguments, then the call
      inside: {
        nthChild: 6,
        inside: {
          inside: {
            pattern:
              '$STEP($GENERATOR, $RESOLVE, $REJECT, $NEXT, $THROW, $KEY, $ARG)',
          },
        },
      },
    },
  },
  // esbuild
  {
    featureId: 'async-generators',
    compatKeys: ASYNC_GENERATORS,
    rule: {
      pattern: '$ITERATOR[$KEY] = () => $ITERATOR',
      ...contains(text('^asyncIterator$')),
    },
  },
  // TypeScript
  {
    featureId: 'async-generators',
    compatKeys: ASYNC_GENERATORS,
    rule: { pattern: '$QUEUE.push([$KEY, $ARG, $RESOLVE, $REJECT]) > 1' },
  },
  // Babel, Oxc and SWC
  {
    featureId: 'async-generators',
    compatKeys: ASYNC_GENERATORS,
    rule: {
      any: [
        { pattern: 'this.return = void 0' },
        { pattern: 'this.return = undefined' },
        { pattern: 'this["return"] = void 0' },
      ],
    },
  },
  // esbuild
  {
    featureId: 'async-iterators',
    compatKeys: FOR_AWAIT,
    rule: {
      pattern:
        '($METHOD = $OBJECT[$SYMBOL($NAME)]) ? $METHOD.call($OBJECT) : $SYNC',
      ...contains(text('^asyncIterator$')),
    },
  },
  // TypeScript, whose helper for async generators has the same message
  {
    featureId: 'async-iterators',
    compatKeys: FOR_AWAIT,
    rule: {
      all: [
        text('^Symbol\\.asyncIterator is not defined'),
        inFunction(
          contains({ pattern: '$METHODS[$KEY] = $SOURCE[$KEY] && $CALL' }),
        ),
      ],
    },
  },
  // Babel, Oxc and SWC
  {
    featureId: 'async-iterators',
    compatKeys: FOR_AWAIT,
    rule: text('^Object is not async iterable'),
  },
  {
    featureId: 'class-syntax',
    compatKeys: [
      'javascript.classes.private_class_fields',
      'javascript.classes.private_class_methods',
    ],
    rule: text(
      'same private (?:member|elements)|private member (?:from|to) an object|private field on non-instance|^Private element is not present',
    ),
  },
  // A loop which copies the other own properties into a new object
  {
    featureId: 'destructuring',
    compatKeys: ['javascript.operators.destructuring.rest_in_objects'],
    rule: {
      kind: 'for_in_statement',
      all: [
        contains({ pattern: '$HAS_OWN.call($SOURCE, $KEY)' }),
        contains({ pattern: '$EXCLUDED.indexOf($KEY)' }),
        contains({ pattern: '$REST[$KEY] = $SOURCE[$KEY]' }),
        inFunction(
          contains({
            kind: 'variable_declarator',
            all: [
              { has: { field: 'name', pattern: '$REST' } },
              { has: { field: 'value', kind: 'object', regex: '^\\{\\}$' } },
            ],
          }),
        ),
      ],
    },
  },
  {
    featureId: 'explicit-resource-management',
    compatKeys: [
      'javascript.statements.using',
      'javascript.statements.await_using',
    ],
    rule: text(
      'suppressed during disposal|^using declarations can only be used',
    ),
  },
  // `(temp = value) != null ? temp : fallback`. Without the assignment it could
  // be handwritten, and so could `null != (temp = value)`, which is what terser
  // makes of some code in jQuery
  {
    featureId: 'nullish-coalescing',
    compatKeys: ['javascript.operators.nullish_coalescing'],
    rule: {
      any: [
        { pattern: '($TEMP = $VALUE) != null ? $TEMP : $FALLBACK' },
        { pattern: '($TEMP = $VALUE) == null ? $FALLBACK : $TEMP' },
        {
          pattern:
            '($TEMP = $VALUE) !== null && $TEMP !== void 0 ? $TEMP : $FALLBACK',
        },
        {
          pattern:
            'null !== ($TEMP = $VALUE) && void 0 !== $TEMP ? $TEMP : $FALLBACK',
        },
      ],
    },
  },
  // Optional chaining, e.g. `(temp = value) == null ? void 0 : temp.key`. A chain
  // can share one condition, e.g. `(temp = a) == null || (temp = temp.b) == null`
  {
    featureId: 'object-object',
    compatKeys: ['javascript.operators.optional_chaining'],
    rule: {
      kind: 'ternary_expression',
      all: [
        { has: { field: 'consequence', pattern: 'void 0' } },
        {
          has: { field: 'condition', any: [NULL_CHECK, contains(NULL_CHECK)] },
        },
        { has: { field: 'alternative', ...contains({ pattern: '$TEMP' }) } },
      ],
    },
  },
  // esbuild
  {
    featureId: 'spread',
    compatKeys: ['javascript.operators.spread.spread_in_object_literals'],
    rule: {
      kind: 'for_in_statement',
      all: [
        {
          any: [
            { has: { field: 'right', pattern: '$SOURCE || ($SOURCE = {})' } },
            // Oxc's minifier
            { has: { field: 'right', pattern: '$SOURCE ||= {}' } },
          ],
        },
        contains({ pattern: '$HAS_OWN.call($SOURCE, $KEY)' }),
        contains({ pattern: '$DEFINE($TARGET, $KEY, $SOURCE[$KEY])' }),
      ],
    },
  },
  // Babel, Oxc and SWC
  {
    featureId: 'spread',
    compatKeys: ['javascript.operators.spread.spread_in_object_literals'],
    rule: {
      any: [
        { pattern: 'arguments[$I] != null ? arguments[$I] : {}' },
        { pattern: 'null != arguments[$I] ? arguments[$I] : {}' },
        { pattern: 'arguments[$I] == null ? {} : arguments[$I]' },
      ],
    },
  },
];

// Detects the features of modern syntax which a build tool lowered for older
// browsers, from the helpers it leaves in the bundle
export function detectSyntax(root: SgNode): Polyfills {
  const found: Polyfills = new Map();
  // One search for every helper, since each search walks the whole tree
  for (const node of root.findAll({
    rule: { any: helpers.map(({ rule }) => rule) },
  })) {
    for (const { featureId, compatKeys, rule } of helpers) {
      if (found.has(featureId) || !node.matches({ rule })) continue;
      for (const compatKey of compatKeys) {
        addPolyfill(found, featureId, compatKey);
      }
    }
  }
  return found;
}
