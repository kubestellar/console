/**
 * Unit tests for scripts/touch-target-scan.mjs.
 *
 * The Auto-QA touch-target check previously used line-oriented grep, so it
 * matched small icon-size classes (w-3 h-3) inside buttons that already
 * carry the 44px touch-target classes, and matched test-file mocks. Every
 * site in #25485 was compliant, yet the check re-filed the same issue on
 * every run because it runs on every Auto-QA run, not just focus days.
 *
 * Runner: node:test, run from the repo root with
 *   node --test scripts/__tests__/touch-target-scan.test.mjs
 * The root scripts/ tree is outside web/vite.config.ts's vitest include,
 * so vitest cannot collect it (see pre-merge-gate.yml "Repo scripts unit
 * tests"); node --test needs no web/ install, matching how auto-qa.yml
 * runs the other repo-script suites.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { FINDING_KIND, formatFindings, scanSource } from '../touch-target-scan.mjs';

const kinds = findings => findings.map(f => f.kind);

// ── scanSource: compliant controls are not flagged ──────────────────────────

test('scanSource does not flag a button carrying the shared touch-target classes', () => {
  const findings = scanSource(
    '<button onClick={open} className="p-1.5 min-h-11 min-w-11 rounded-lg"><Plus className="w-3 h-3" /></button>',
    'Example.tsx');

  assert.deepEqual(findings, []);
});

test('scanSource does not flag a button whose small icon class sits inside a compliant target', () => {
  // The exact false-positive shape from #25485: w-3 h-3 icon inside min-h-11.
  const findings = scanSource(
    '<button onClick={() => setShowGrant(true)} className="min-h-11 min-w-11"><Plus className="w-3 h-3" /></button>',
    'Example.tsx');

  assert.deepEqual(findings, []);
});

test('scanSource does not flag a button using the TOUCH_TARGET_SIZE_CLASS constant', () => {
  const findings = scanSource(
    "<button onClick={go} className={cn('flex items-center px-3 py-2', TOUCH_TARGET_SIZE_CLASS)}><X /></button>",
    'Example.tsx');

  assert.deepEqual(findings, []);
});

test('scanSource does not flag an arbitrary 44px minimum class', () => {
  assert.deepEqual(
    scanSource('<button onClick={close} className="p-3 min-h-[44px] min-w-[44px]"><X className="w-4 h-4" /></button>', 'Example.tsx'),
    []);
});

test('scanSource does not flag a button sized h-12 or larger', () => {
  assert.deepEqual(
    scanSource('<button onClick={go} className="h-12 w-12"><X /></button>', 'Example.tsx'),
    []);
});

test('scanSource does not flag a text-labeled button (component size is a design decision)', () => {
  assert.deepEqual(
    scanSource('<button onClick={go} className="px-2 py-1 text-xs">Save</button>', 'Example.tsx'),
    []);
});

test('scanSource does not flag a button whose label comes from an expression', () => {
  assert.deepEqual(
    scanSource("<button onClick={go} className=\"px-2 py-1\">{t('common.save')}</button>", 'Example.tsx'),
    []);
});

test('scanSource does not flag disabled or aria-hidden controls', () => {
  assert.deepEqual(
    scanSource('<button disabled onClick={go}><X /></button>', 'Example.tsx'), []);
  assert.deepEqual(
    scanSource('<button aria-hidden="true" onClick={go}><X /></button>', 'Example.tsx'), []);
});

test('scanSource does not flag a multi-line button whose min-h class is on a later line', () => {
  const findings = scanSource(`
    <button
      type="button"
      onClick={() => setShowGrant(true)}
      className="min-h-11 min-w-11"
    >
      <Plus className="w-3 h-3" />
    </button>
  `, 'Example.tsx');

  assert.deepEqual(findings, []);
});

test('scanSource does not flag a Button component wrapped around an interactive inner element', () => {
  // onClick inside a handler body is not a new target.
  assert.deepEqual(
    scanSource('<button onClick={() => drill("x")} className="px-3 py-2 min-h-11"><Icon /></button>', 'Example.tsx'),
    []);
});

// ── scanSource: true positives ───────────────────────────────────────────────

test('scanSource flags an unpadded icon-only button', () => {
  const findings = scanSource(
    '<button onClick={close} aria-label="Close"><X className="w-4 h-4" /></button>',
    'Example.tsx');

  assert.deepEqual(kinds(findings), [FINDING_KIND.ICON_ONLY_SMALL]);
  assert.equal(findings[0].line, 1);
  assert.equal(findings[0].tag, 'button');
});

test('scanSource flags a w-4 h-4 icon-only button (16px target)', () => {
  const findings = scanSource(
    '<button type="button" onClick={add} className="w-4 h-4 flex items-center justify-center" aria-label="Add"><Plus className="w-2.5 h-2.5" /></button>',
    'Example.tsx');

  assert.deepEqual(kinds(findings), [FINDING_KIND.ICON_ONLY_SMALL]);
});

test('scanSource flags an icon-only shared Button with !p-0 padding override', () => {
  const findings = scanSource(`
    <Button
      type="button"
      onClick={() => setShowBadge(false)}
      variant="ghost"
      size="sm"
      icon={<X className="w-3.5 h-3.5" />}
      className="ml-auto !p-0"
      aria-label="Close"
    />
  `, 'Example.tsx');

  assert.deepEqual(kinds(findings), [FINDING_KIND.ICON_ONLY_SMALL]);
  assert.equal(findings[0].tag, 'Button');
});

test('scanSource flags an icon-only anchor without a size class', () => {
  const findings = scanSource(
    '<a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink className="w-3.5 h-3.5" /></a>',
    'Example.tsx');

  assert.deepEqual(kinds(findings), [FINDING_KIND.ICON_ONLY_SMALL]);
});

// ── formatFindings ──────────────────────────────────────────────────────────

test('formatFindings renders a markdown section with file:line and snippet', () => {
  const findings = scanSource('<button onClick={close}><X /></button>', 'Example.tsx');
  const out = formatFindings(findings);

  assert.match(out, /### Icon-only controls without a 44px touch target/);
  assert.match(out, /Example\.tsx:1: <button>/);
});

test('formatFindings caps the list and reports the remainder', () => {
  const many = Array.from({ length: 20 }, (_, i) =>
    ({ kind: FINDING_KIND.ICON_ONLY_SMALL, file: `F${i}.tsx`, line: 1, tag: 'button', snippet: '<button' }));
  const out = formatFindings(many, 15);

  assert.match(out, /and 5 more/);
});

test('formatFindings returns empty output when there are no findings', () => {
  assert.equal(formatFindings([]), '');
});
