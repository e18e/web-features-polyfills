import type { SgNode } from '@ast-grep/napi';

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
