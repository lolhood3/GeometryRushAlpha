import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

/**
 * Rules of the button system that can be read off the style sheets. What a
 * button looks like on screen is checked by `npm run visual`.
 */
const dir = join(import.meta.dirname, '../src/ui/styles');
const css = readdirSync(dir).filter((f) => f.endsWith('.css')).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
/** Every `selector { declarations }` pair, media queries flattened. */
const rules: Array<{ selector: string; body: string }> = [];
for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) rules.push({ selector: m[1]!.trim(), body: m[2]!.trim() });
const bodyOf = (selector: string) => rules.filter((r) => r.selector.split(',').some((s) => s.trim() === selector)).map((r) => r.body).join(' ');
const value = (selector: string, prop: string) => [...bodyOf(selector).matchAll(new RegExp(`(?:^|;|\\s)${prop}\\s*:\\s*([^;]+)`, 'g'))].map((m) => m[1]!.trim());

test('cut corners and a border are never used together: the cut slices the border off the slanted edges', () => {
  const both = rules.filter((r) => /clip-path\s*:\s*polygon/.test(r.body) && /(?:^|;|\s)border(?:-width|-style)?\s*:\s*(?!0\b|none\b)/.test(r.body));
  assert.deepEqual(both.map((r) => r.selector), []);
});

test('an icon button is built on the shared chamfer, edge and fill, like a panel', () => {
  assert.ok(rules.some((r) => r.selector.split(',').map((s) => s.trim()).includes('.icon-btn') && /clip-path/.test(r.body) && /isolation\s*:\s*isolate/.test(r.body)), 'no shared chamfer rule for .icon-btn');
  assert.ok(value('.icon-btn::before', 'background').length > 0, '.icon-btn has no fill');
});

test('every button variant has an edge and a fill at rest', () => {
  for (const variant of ['.btn', '.btn--primary', '.btn--quiet', '.btn--danger']) {
    for (const v of value(variant, 'background')) assert.ok(!/^(transparent|none)$/.test(v), `${variant} has no edge: background ${v}`);
    for (const v of value(`${variant}::before`, 'background')) assert.ok(!/^(transparent|none)$/.test(v), `${variant} has no fill: background ${v}`);
  }
  assert.ok(value('.btn--quiet', 'background').length > 0 && value('.btn--quiet::before', 'background').length > 0);
});

test('a level tab keeps its name and progress line inside it', () => {
  assert.ok(value('.level-tab', 'grid-template-columns').every((v) => v.includes('minmax(0, 1fr)')), 'the middle column of .level-tab must be able to shrink');
  assert.ok(value('.level-tab__body', 'grid-template-columns').some((v) => v === 'minmax(0, 1fr)'), '.level-tab__body needs a column that can shrink');
  assert.ok(value('.levels__rail', 'align-items').every((v) => v !== 'start'), 'tabs in the sideways rail must share one height');
});

test('a press shows on every control', () => {
  assert.ok(rules.some((r) => /^:where\(button:active/.test(r.selector) && /filter\s*:/.test(r.body)), 'the shared pressed state is missing');
});

test('a level tab shows its percentage or tick at every size', () => {
  const hidden = rules.filter((r) => r.selector.split(',').some((x) => x.trim() === '.level-tab__state') && /display\s*:\s*none/.test(r.body));
  assert.deepEqual(hidden.map((r) => r.selector), [], 'the state of a level tab is hidden somewhere');
});

test('the results panel is held to the height of the screen, and its lists are what give way', () => {
  const capped = [...css.matchAll(/@media\s*([^{]+)\{((?:[^{}]|\{[^{}]*\})*)\}/g)].filter((m) => /\.results__panel\s*\{[^}]*max-height\s*:/.test(m[2]!)).map((m) => m[1]!.trim());
  assert.ok(capped.some((q) => /min-height/.test(q)), 'no height limit on a tall screen');
  assert.ok(capped.some((q) => /max-height/.test(q) && /min-width/.test(q)), 'no height limit on a short, wide screen');
  assert.ok(value('.results__main > .rewards', 'flex').length > 0 && value('.results__side > .next', 'overflow-y').includes('auto'), 'the rewards and the goals must be able to shrink and scroll');
});

