/**
 * Unit tests for scripts/gen-rewards-types.mjs
 *
 * Covers the pure Go-source parsers and TS renderers used by the RFC #8862
 * Phase 1 codegen (pkg/rewards/tiers.go -> web/src/types/rewards.generated.ts).
 *
 * The drift-check CLI (`node scripts/gen-rewards-types.mjs --check`) already
 * catches Go/TS divergence in CI (.github/workflows/rewards-types-drift.yml).
 * These tests catch a different failure mode: the generator itself silently
 * mis-parsing the Go source and producing plausible-but-wrong TS. Any change
 * to the parser regex or the split/render logic must not break these.
 *
 * Runner: node:test, run from the repo root with
 *   node --test scripts/__tests__/gen-rewards-types.test.mjs
 * The root scripts/ tree is outside web/vite.config.ts's vitest include,
 * so vitest cannot collect it (see pre-merge-gate.yml "Repo scripts unit
 * tests"); node --test needs no web/ install, matching how auto-qa.yml
 * runs the other repo-script suites.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractSliceBody,
  extractScoringConstants,
  splitStructLiterals,
  parseStructLiteral,
  renderTier,
  renderFile,
} from '../gen-rewards-types.mjs';

// ── extractSliceBody ─────────────────────────────────────────────────────────

test('extractSliceBody extracts everything between the ContributorLevels start marker and closing brace', () => {
  const src = [
    'package rewards',
    '',
    'var ContributorLevels = []Tier{',
    '\t{Rank: 1, Name: "Observer"},',
    '\t{Rank: 2, Name: "Explorer"},',
    '}',
    '',
  ].join('\n');
  const body = extractSliceBody(src);
  assert.ok(body.includes('Observer'));
  assert.ok(body.includes('Explorer'));
  // Trailing `\n}\n` sentinel is stripped off.
  assert.equal(body.endsWith('}\n'), false);
});

test('extractSliceBody throws with a descriptive error when the start marker is missing', () => {
  assert.throws(
    () => extractSliceBody('package rewards\n'),
    /Could not find 'var ContributorLevels = \[\]Tier\{/,
  );
});

test('extractSliceBody throws when the closing brace on its own line is missing', () => {
  // Start marker present but no `\n}\n` sentinel after it.
  const src = 'var ContributorLevels = []Tier{ some garbage without terminator';
  assert.throws(() => extractSliceBody(src), /Could not find end of ContributorLevels slice/);
});

// ── extractScoringConstants ──────────────────────────────────────────────────

test('extractScoringConstants extracts every `Points<Name> = <int>` constant', () => {
  const src = `
    const (
      PointsBugIssue     = 300
      PointsFeatureIssue = 100
      PointsPRMerged     = 500
    )
  `;
  const constants = extractScoringConstants(src);
  assert.deepEqual(constants, [
    { name: 'BugIssue', value: 300 },
    { name: 'FeatureIssue', value: 100 },
    { name: 'PRMerged', value: 500 },
  ]);
});

test('extractScoringConstants returns an empty array when no matching constants are present', () => {
  assert.deepEqual(extractScoringConstants('package rewards\n'), []);
});

test('extractScoringConstants parses numeric values as integers, not strings', () => {
  const constants = extractScoringConstants('PointsFoo = 42');
  assert.equal(constants.length, 1);
  assert.equal(constants[0].value, 42);
  assert.equal(typeof constants[0].value, 'number');
});

// ── splitStructLiterals ──────────────────────────────────────────────────────

test('splitStructLiterals splits a well-formed slice body into individual struct-literal bodies', () => {
  // Depth-1 body is the contents between (not including) the outer braces.
  const body = `
    {Rank: 1, Name: "Observer"},
    {Rank: 2, Name: "Explorer"},
  `;
  const literals = splitStructLiterals(body);
  assert.equal(literals.length, 2);
  assert.ok(literals[0].includes('Observer'));
  assert.ok(literals[1].includes('Explorer'));
});

test('splitStructLiterals returns an empty array for a body with no struct literals', () => {
  assert.deepEqual(splitStructLiterals(''), []);
  assert.deepEqual(splitStructLiterals('   \n   '), []);
});

test('splitStructLiterals does not double-emit when depth drops in and out multiple times', () => {
  // Three top-level literals — each parsed exactly once.
  const body = '{a},{b},{c}';
  assert.deepEqual(splitStructLiterals(body), ['a', 'b', 'c']);
});

// ── parseStructLiteral ───────────────────────────────────────────────────────

const validBody = `
  Rank:        1,
  Name:        "Observer",
  Icon:        "Telescope",
  IconPath:    "m19 11-8-8",
  MinCoins:    0,
  Color:       "gray",
  BgClass:     "bg-gray-500/20",
  TextClass:   "text-muted-foreground",
  BorderClass: "border-gray-500/30",
`;

test('parseStructLiteral parses a well-formed tier literal into a ts-field-keyed object', () => {
  assert.deepEqual(parseStructLiteral(validBody), {
    rank: 1,
    name: 'Observer',
    icon: 'Telescope',
    iconPath: 'm19 11-8-8',
    minCoins: 0,
    color: 'gray',
    bgClass: 'bg-gray-500/20',
    textClass: 'text-muted-foreground',
    borderClass: 'border-gray-500/30',
  });
});

test('parseStructLiteral handles escaped double quotes inside a string field', () => {
  const body = validBody.replace('"Observer"', '"Obs \\"quoted\\" erver"');
  const parsed = parseStructLiteral(body);
  // Escape sequences are preserved verbatim — JSON.stringify at render time
  // re-escapes them, so the generator round-trips faithfully.
  assert.equal(parsed.name, 'Obs \\"quoted\\" erver');
});

test('parseStructLiteral throws when a required field is missing entirely', () => {
  const missingRank = validBody.replace(/Rank:\s*1,\n/, '');
  assert.throws(() => parseStructLiteral(missingRank), /Field Rank not found/);
});

test('parseStructLiteral throws when a string field carries an int literal', () => {
  // Swap Name's quoted string for a bare integer to trip the string/int
  // discriminator in the parser.
  const bad = validBody.replace('"Observer"', '42');
  assert.throws(() => parseStructLiteral(bad), /Field Name expected string literal, got number/);
});

test('parseStructLiteral throws when an int field carries a quoted string', () => {
  const bad = validBody.replace('Rank:        1,', 'Rank:        "1",');
  assert.throws(() => parseStructLiteral(bad), /Field Rank expected integer literal, got string/);
});

test('parseStructLiteral parses negative integer values', () => {
  const negative = validBody.replace('MinCoins:    0,', 'MinCoins:    -5,');
  assert.equal(parseStructLiteral(negative).minCoins, -5);
});

// ── renderTier ───────────────────────────────────────────────────────────────

const tier = {
  rank: 1,
  name: 'Observer',
  icon: 'Telescope',
  iconPath: 'm19 11',
  minCoins: 0,
  color: 'gray',
  bgClass: 'bg-gray-500/20',
  textClass: 'text-muted-foreground',
  borderClass: 'border-gray-500/30',
};

test('renderTier renders every field with the expected TS-object-literal shape', () => {
  const out = renderTier(tier);
  assert.ok(out.includes('rank: 1,'));
  assert.ok(out.includes('name: "Observer",'));
  assert.ok(out.includes('minCoins: 0,'));
  assert.ok(out.includes('borderClass: "border-gray-500/30",'));
  // 4-space indent inside the object; opening/closing braces at 2-space
  // (matches the existing checked-in generated file).
  assert.equal(out.startsWith('  {\n'), true);
  assert.equal(out.endsWith('\n  }'), true);
});

test('renderTier JSON-escapes special characters in string fields', () => {
  const withQuote = { ...tier, name: 'a"b' };
  const out = renderTier(withQuote);
  // The literal " must appear as \" so the emitted TS parses.
  assert.ok(out.includes('name: "a\\"b",'));
});

test('renderTier renders numeric fields as bare numbers (no quotes)', () => {
  const out = renderTier({ ...tier, minCoins: 1500 });
  assert.ok(out.includes('minCoins: 1500,'));
  assert.ok(!out.includes('minCoins: "1500"'));
});

// ── renderFile ───────────────────────────────────────────────────────────────

const tiers = [
  {
    rank: 1,
    name: 'Observer',
    icon: 'Telescope',
    iconPath: 'p',
    minCoins: 0,
    color: 'gray',
    bgClass: 'b',
    textClass: 't',
    borderClass: 'r',
  },
];
const constants = [{ name: 'BugIssue', value: 300 }];

test('renderFile starts with the DO-NOT-EDIT header comment', () => {
  const out = renderFile(tiers, constants);
  assert.equal(out.startsWith('// Code generated by scripts/gen-rewards-types.mjs — DO NOT EDIT.'), true);
});

test('renderFile emits the ContributorLevel type import from ./rewards.contributorLevel', () => {
  const out = renderFile(tiers, constants);
  assert.ok(out.includes("import type { ContributorLevel } from './rewards.contributorLevel'"));
});

test('renderFile emits the CONTRIBUTOR_LEVELS_GENERATED export with the tier list', () => {
  const out = renderFile(tiers, constants);
  assert.ok(out.includes('export const CONTRIBUTOR_LEVELS_GENERATED: ContributorLevel[] = ['));
  assert.ok(out.includes('name: "Observer",'));
});

test('renderFile emits the GITHUB_SCORING_GENERATED const with each Points* value', () => {
  const out = renderFile(tiers, constants);
  assert.ok(out.includes('export const GITHUB_SCORING_GENERATED = {'));
  assert.ok(out.includes('BugIssue: 300,'));
  assert.ok(out.includes('} as const'));
});

test('renderFile emits with a stable, deterministic ordering (renders the same twice)', () => {
  // Guards against Map/Set iteration order regressions — if the codegen
  // ever became order-dependent, the drift check would flap silently.
  assert.equal(renderFile(tiers, constants), renderFile(tiers, constants));
});
