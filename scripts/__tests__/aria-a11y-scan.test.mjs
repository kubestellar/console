/**
 * Unit tests for scripts/aria-a11y-scan.mjs.
 *
 * The accessibility focus scan previously used line-oriented grep, so
 * multiline aria-label and alt attributes were reported as missing.
 *
 * Runner: node:test, run from the repo root with
 *   node --test scripts/__tests__/aria-a11y-scan.test.mjs
 * The root scripts/ tree is outside web/vite.config.ts's vitest include,
 * so vitest cannot collect it (see pre-merge-gate.yml "Repo scripts unit
 * tests"); node --test needs no web/ install, matching how auto-qa.yml
 * runs the other repo-script suites.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { FINDING_KIND, formatFindings, scanSource } from '../aria-a11y-scan.mjs';

const kinds = findings => findings.map(f => f.kind);

// ── scanSource: multiline attributes ─────────────────────────────────────────

test('scanSource does not flag a button whose aria-label is on a later line', () => {
  const findings = scanSource(`
    <button
      type="button"
      aria-label="Close"
    >
      <X />
    </button>
  `, 'Example.tsx');

  assert.deepEqual(findings, []);
});

test('scanSource does not flag an image whose alt attribute is on a later line', () => {
  const findings = scanSource(`
    <img
      src={logoUrl}
      alt="Project logo"
    />
  `, 'Example.tsx');

  assert.deepEqual(findings, []);
});

test('scanSource does not flag a button with visible text content', () => {
  assert.deepEqual(scanSource('<button>Save changes</button>', 'Example.tsx'), []);
});

test('scanSource does not flag a button whose text comes from a JSX expression', () => {
  assert.deepEqual(scanSource("<button>{t('common.save')}</button>", 'Example.tsx'), []);
});

// ── scanSource: true positives ───────────────────────────────────────────────

test('scanSource flags an icon-only button without an accessible name', () => {
  const findings = scanSource('<button type="button"><X /></button>', 'Example.tsx');

  assert.deepEqual(kinds(findings), [FINDING_KIND.BUTTON_NAME]);
  assert.equal(findings[0].line, 1);
});

test('scanSource accepts title as the accessible name fallback', () => {
  assert.deepEqual(scanSource('<button title="Close"><X /></button>', 'Example.tsx'), []);
});

test('scanSource accepts aria-labelledby as an accessible name', () => {
  assert.deepEqual(scanSource('<button aria-labelledby="close-label"><X /></button>', 'Example.tsx'), []);
});

test('scanSource flags an image without alt text', () => {
  const findings = scanSource('<img src={logoUrl} />', 'Example.tsx');

  assert.deepEqual(kinds(findings), [FINDING_KIND.IMAGE_ALT]);
});

test('scanSource ignores aria-hidden controls and images', () => {
  assert.deepEqual(scanSource(`
    <button aria-hidden="true"><X /></button>
    <img aria-hidden="true" src={decorative} />
  `, 'Example.tsx'), []);
});

// ── formatFindings ───────────────────────────────────────────────────────────

test('formatFindings groups findings by accessibility rule', () => {
  const findings = scanSource('<button><X /></button><img src={logoUrl} />', 'Example.tsx');
  const output = formatFindings(findings);

  assert.ok(output.includes('### Buttons missing an accessible name'));
  assert.ok(output.includes('### Images without alt text'));
});
