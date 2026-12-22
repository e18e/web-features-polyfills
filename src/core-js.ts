import type { SgNode } from '@ast-grep/napi';
import { coreJsPolyfills } from './core-js-lookups.js';
import { addPolyfill } from './polyfills.js';
import type { CoreJsPolyfill, Polyfills } from './types.js';

// What a core-js export helper call installs: methods on `target`, or globals
// when `target` is missing
export interface ExportCall {
  target?: string;
  keys: string[];
}

const unquote = (text: string): string => text.replace(/^['"]|['"]$/g, '');

const keyOf = (node: SgNode): string =>
  unquote(node.is('pair') ? (node.field('key')?.text() ?? '') : node.text());

// Finds core-js export helper calls, which survive bundling and minification,
// e.g. `$({ target: 'Array', proto: true }, { at: function at() {} })` or
// `o({global:!0},{structuredClone:...})`
export function findExportCalls(root: SgNode): ExportCall[] {
  const calls: ExportCall[] = [];
  for (const call of root.findAll({
    rule: { pattern: '$EXPORT($OPTIONS, $METHODS)' },
  })) {
    const options = call.getMatch('OPTIONS');
    const methods = call.getMatch('METHODS');
    if (!options?.is('object') || !methods?.is('object')) continue;
    const option = new Map(
      options
        .children()
        .filter((child) => child.is('pair'))
        .map((pair) => [keyOf(pair), pair.field('value')?.text() ?? '']),
    );
    const keys = methods
      .children()
      .filter(
        (child) =>
          child.is('pair') || child.is('shorthand_property_identifier'),
      )
      .map(keyOf);
    const target = option.get('target');
    if (target && /^['"]/.test(target)) {
      calls.push({ target: unquote(target), keys });
    } else if (['true', '!0'].includes(option.get('global') ?? '')) {
      calls.push({ keys });
    }
  }
  return calls;
}

const exportKey = (target: string | undefined, key: string): string =>
  `${target ?? 'globalThis'}.${key}`;

const polyfillByExport = new Map<string, CoreJsPolyfill>();
const polyfillsByModule = new Map<string, CoreJsPolyfill[]>();
for (const polyfill of coreJsPolyfills) {
  const { module, target, key } = polyfill;
  polyfillByExport.set(exportKey(target, key), polyfill);
  const existing = polyfillsByModule.get(module) ?? [];
  polyfillsByModule.set(module, [...existing, polyfill]);
}

// An unbundled import of a core-js module, e.g.
// `require("core-js/modules/es.array.at.js")` as injected by
// `@babel/preset-env`
const MODULE_IMPORT = /^["']core-js\/modules\/([\w.-]+?)(?:\.js)?["']$/;

// Detects features polyfilled by core-js, bundled or not
export function detectCoreJs(root: SgNode): Polyfills {
  const found: Polyfills = new Map();
  for (const { target, keys } of findExportCalls(root)) {
    for (const key of keys) {
      const polyfill = polyfillByExport.get(exportKey(target, key));
      if (polyfill) addPolyfill(found, polyfill.featureId, polyfill.compatKey);
    }
  }
  for (const string of root.findAll({
    rule: { kind: 'string', regex: 'core-js/modules/' },
  })) {
    const module = MODULE_IMPORT.exec(string.text())?.[1];
    const polyfillsForModule = polyfillsByModule.get(module ?? '') ?? [];
    for (const { featureId, compatKey } of polyfillsForModule) {
      addPolyfill(found, featureId, compatKey);
    }
  }
  return found;
}
