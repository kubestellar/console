/**
 * Unit tests for scripts/theme-swatch-scan.mjs.
 *
 * The ui-design focus day's inline-color check previously used a
 * line-oriented grep (`grep -rn "style={{" | grep -iE "background|color"`),
 * which matched the style line alone and never saw the
 * `bg-current bg-clip-padding` className on a neighbouring line of the same
 * JSX tag — so it re-flagged the theme-aware swatch form PR #25146 landed as
 * the fix for #25145, re-filing the class as #25690. These tests pin the
 * tag-aware behaviour so that false-positive class cannot regress.
 *
 * Runner: node:test, run from the repo root with
 *   node --test scripts/__tests__/theme-swatch-scan.test.mjs
 * The root scripts/ tree is outside web/vite.config.ts's vitest include,
 * so vitest cannot collect it (see pre-merge-gate.yml "Repo scripts unit
 * tests"); node --test needs no web/ install, matching how auto-qa.yml
 * runs the other repo-script suites.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { FINDING_KIND, findTagEnd, formatFindings, scanSource } from '../theme-swatch-scan.mjs';

const files = findings => findings.map(f => f.file);

// ── findTagEnd ───────────────────────────────────────────────────────────────

test('findTagEnd does not close the tag on a `>` inside a template literal', () => {
  const src = '<div style={{ backgroundImage: `linear-gradient(90deg, a > b)` }}>x</div>';
  const end = findTagEnd(src, '<div'.length);
  assert.equal(src.slice(0, end), '<div style={{ backgroundImage: `linear-gradient(90deg, a > b)` }}>');
});

test('findTagEnd does not close the tag on a `>` inside a ternary in braces', () => {
  const src = '<div style={{ color: a > b ? c : d }}>x</div>';
  const end = findTagEnd(src, '<div'.length);
  assert.equal(src.slice(0, end), '<div style={{ color: a > b ? c : d }}>');
});

// ── scanSource: the #25690 false-positive class ──────────────────────────────

test('does not flag the theme-aware swatch form PR #25146 landed (className on a neighbouring line)', () => {
  const findings = scanSource(`
    <div
      className="w-2.5 h-2.5 shrink-0 rounded-full border border-foreground/50 bg-current bg-clip-padding"
      style={{ color: segment.color }}
    />
  `);
  assert.deepEqual(findings, []);
});

test('does not flag the same-line swatch form (marketplace theme preview)', () => {
  const findings = scanSource(`
    <div className="w-3 h-3 rounded-full border border-foreground/50 bg-current bg-clip-padding" style={{ color }} />
  `);
  assert.deepEqual(findings, []);
});

test('does not flag a cn() className whose bg-current sits in a template arm', () => {
  const findings = scanSource(`
    <div
      className={cn(
        'w-3 h-3 rounded-sm border border-border/20 transition-transform hover:scale-125',
        day.value > 0 ? 'bg-current' : 'bg-secondary',
      )}
      style={{ color: day.value > 0 ? getScaleColor(colors, day.value / maxVal) : undefined }}
    />
  `);
  assert.deepEqual(findings, []);
});

test('does not flag a CSS-custom-property class form (acmm badge preview)', () => {
  const findings = scanSource(`
    <span
      className="px-1.5 flex items-center bg-(--acmm-badge-color) text-neutral-950"
      style={{ '--acmm-badge-color': rightColor } as CSSProperties}
    >
      L{level}
    </span>
  `);
  assert.deepEqual(findings, []);
});

test('does not flag a style value that reads var(--...)', () => {
  const findings = scanSource(`
    <div style={{ color: 'var(--progress-color)' }}>x</div>
  `);
  assert.deepEqual(findings, []);
});

test('does not flag an element carrying an ai-quality-ignore marker on the preceding line', () => {
  const findings = scanSource(`
    <div>
      {/* ai-quality-ignore: data palette */}
      <span style={{ color: DATA_COLORS[metric] }}>x</span>
    </div>
  `);
  assert.deepEqual(findings, []);
});

// ── scanSource: true positives stay reported ─────────────────────────────────

test('reports a plain inline background color with no theme-aware form', () => {
  const findings = scanSource(`
    <div className="w-3 h-3 rounded-full" style={{ backgroundColor: color }} />
  `);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, FINDING_KIND.INLINE_COLOR);
});

test('reports an inline color even when the tag spans several lines', () => {
  const findings = scanSource(`
    <div
      key={i}
      className="legend-dot"
      style={{
        backgroundColor: item.color,
      }}
    />
  `);
  assert.equal(findings.length, 1);
});

test('ignores style attributes with no colour property', () => {
  const findings = scanSource(`
    <div style={{ width: '50%', zIndex: 10 }} />
  `);
  assert.deepEqual(findings, []);
});

test('ignores aria-hidden elements', () => {
  const findings = scanSource(`
    <div aria-hidden="true" style={{ color: '#ff0000' }} />
  `);
  assert.deepEqual(findings, []);
});

test('ignores test files is scanDirectory behaviour, not scanSource', () => {
  // scanSource has no filename filter by design (SKIP_FILE_PATTERN is
  // applied by scanDirectory); this pins that contract so moving the filter
  // into scanSource is a deliberate change, not a silent one.
  const findings = scanSource('<div style={{ color: "#fff" }} />', 'Fixture.test.tsx');
  assert.equal(findings.length, 1);
});

// ── formatFindings ───────────────────────────────────────────────────────────

test('formatFindings renders the section header the workflow expects', () => {
  const out = formatFindings([{ kind: FINDING_KIND.INLINE_COLOR, file: 'src/a.tsx', line: 1, tag: 'div', snippet: '<div>' }]);
  assert.match(out, /### Inline color styles \(won't adapt to dark mode\)/);
  assert.match(out, /src\/a\.tsx:1: <div> <div>/);
});

test('formatFindings returns empty output for no findings', () => {
  assert.equal(formatFindings([]), '');
});
