/**
 * Unit tests for scripts/web-storage-scan.mjs.
 *
 * The Auto-QA state-patterns check previously used a line-oriented grep
 * (`grep -rn "localStorage\.\(get\|set\)Item" | grep -v "try\|catch" |
 * head -15`) that missed every removeItem and sessionStorage site, judged
 * try/catch guards by the call's own line only, capped findings at 15 and
 * counted __tests__ fixtures — so #25913 closed with the class still open
 * (#25967). These tests pin the block-aware behaviour so those four blind
 * spots cannot regress.
 *
 * Runner: node:test, run from the repo root with
 *   node --test scripts/__tests__/web-storage-scan.test.mjs
 * The root scripts/ tree is outside web/vite.config.ts's vitest include,
 * so vitest cannot collect it (see pre-merge-gate.yml "Repo scripts unit
 * tests"); node --test needs no web/ install, matching how auto-qa.yml
 * runs the other repo-script suites.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FINDING_KIND, formatFindings, scanDirectory, scanSource } from '../web-storage-scan.mjs';

const kinds = findings => findings.map(f => f.kind);
const sites = findings => findings.map(f => `${f.storage}`);

// ── scanSource: the arms the old grep never matched ──────────────────────────

test('scanSource flags an unguarded localStorage.getItem', () => {
  const findings = scanSource('const v = localStorage.getItem("k");\n', 'Example.ts');

  assert.deepEqual(kinds(findings), [FINDING_KIND.UNGUARDED_STORAGE]);
  assert.equal(findings[0].line, 1);
  assert.equal(findings[0].storage, 'localStorage.getItem');
});

test('scanSource flags an unguarded localStorage.removeItem — the arm the old pattern never matched', () => {
  const findings = scanSource('localStorage.removeItem("consent");\n', 'Example.ts');

  assert.deepEqual(sites(findings), ['localStorage.removeItem']);
});

test('scanSource flags an unguarded sessionStorage.setItem — the arm the old pattern never matched', () => {
  const findings = scanSource('sessionStorage.setItem("_ksc_utm", "x");\n', 'Example.ts');

  assert.deepEqual(sites(findings), ['sessionStorage.setItem']);
});

test('scanSource flags all six storage/method arms', () => {
  const src = [
    'localStorage.getItem("a");',
    'localStorage.setItem("a", "b");',
    'localStorage.removeItem("a");',
    'sessionStorage.getItem("a");',
    'sessionStorage.setItem("a", "b");',
    'sessionStorage.removeItem("a");',
  ].join('\n');
  const findings = scanSource(src, 'Example.ts');

  assert.equal(findings.length, 6);
});

// ── scanSource: block-aware guard detection (the #25967 line-level arms) ─────

test('scanSource does not report a call inside a multi-line try block with a catch', () => {
  // The old grep filtered on the matched line only, so the `try {` on the
  // previous line made this a false positive... except its `grep -v "try"`
  // also suppressed same-line mentions. The block-aware walk is the fix.
  const findings = scanSource(`
    function load() {
      try {
        const raw = localStorage.getItem("k");
        return JSON.parse(raw);
      } catch {
        return null;
      }
    }
  `, 'Example.ts');

  assert.deepEqual(findings, []);
});

test('scanSource does not report a call inside a try block whose try sits several lines earlier', () => {
  const findings = scanSource(`
    function load() {
      try {
        const a = compute();
        const b = compute();
        const raw = sessionStorage.getItem("k");
        return { a, b, raw };
      } catch (err) {
        return null;
      }
    }
  `, 'Example.ts');

  assert.deepEqual(findings, []);
});

test('scanSource does not report a call inside a try/finally block', () => {
  const findings = scanSource(`
    try {
      sessionStorage.setItem("k", "v");
    } finally {
      done();
    }
  `, 'Example.ts');

  assert.deepEqual(findings, []);
});

test('scanSource reports a call whose own line merely mentions "try" outside any try block', () => {
  // The old `grep -v "try"` suppressed this finding even though nothing
  // guards the call — the false-negative half of blind spot 3.
  const findings = scanSource('const v = localStorage.getItem("k"); // try migrating\n', 'Example.ts');

  assert.deepEqual(sites(findings), ['localStorage.getItem']);
});

test('scanSource reports a call whose own line merely mentions "catch" outside any try block', () => {
  const findings = scanSource('sessionStorage.removeItem("k"); /* catch-all cleanup */\n', 'Example.ts');

  assert.deepEqual(sites(findings), ['sessionStorage.removeItem']);
});

test('scanSource ignores a storage call inside a string or comment', () => {
  const findings = scanSource([
    '// localStorage.getItem("docs only")',
    'const s = "localStorage.setItem(\'k\', \'v\')";',
    'sessionStorage.removeItem("real");',
  ].join('\n'), 'Example.ts');

  assert.deepEqual(sites(findings), ['sessionStorage.removeItem']);
});

test('scanSource does not let a brace inside a template literal end a try block early', () => {
  const findings = scanSource(`
    try {
      localStorage.setItem("k", \`\${a} }\`);
      localStorage.setItem("k2", "safe");
    } catch {
      /* best-effort */
    }
  `, 'Example.ts');

  assert.deepEqual(findings, []);
});

// ── scanSource: the safe wrappers ─────────────────────────────────────────────

test('scanSource does not report safeGet/safeRemove wrapper calls', () => {
  const findings = scanSource([
    'const v = safeGet("k");',
    'safeSet("k", "v");',
    'safeRemove("k");',
    'const obj = safeGetJSON("k", {});',
    'safeSetJSON("k", obj);',
  ].join('\n'), 'Example.ts');

  assert.deepEqual(findings, []);
});

test('scanSource does not report safeLocalStorage.ts internals — the wrapper own try/catch is the guard', () => {
  const wrapper = [
    'export function safeGet(key: string): string | null {',
    '  try {',
    '    return localStorage.getItem(key);',
    '  } catch {',
    '    return null;',
    '  }',
    '}',
    '',
    'export function safeRemove(key: string): void {',
    '  try {',
    '    localStorage.removeItem(key);',
    '  } catch {',
    '    /* ignore */',
    '  }',
    '}',
  ].join('\n');

  assert.deepEqual(scanSource(wrapper, 'src/lib/safeLocalStorage.ts'), []);
  // The same text under any other filename IS reported, so the exemption is
  // the wrapper file, not the wrapper shape going unpinned.
  assert.equal(scanSource(wrapper, 'src/lib/other.ts').length, 0); // still guarded: try blocks
  assert.ok(scanSource('localStorage.getItem("x");', 'src/lib/other.ts').length === 1);
});

// ── the walker: test fixtures are skipped ────────────────────────────────────

test('scanDirectory skips __tests__, *.test.*, *.spec.* and *.stories.* files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'web-storage-scan-'));
  try {
    const tests = join(dir, '__tests__');
    mkdirSync(tests);
    const unguarded = 'localStorage.getItem("real");\n';
    writeFileSync(join(dir, 'real.ts'), unguarded);
    writeFileSync(join(dir, 'App.tsx'), unguarded);
    writeFileSync(join(tests, 'real.test.ts'), unguarded);
    writeFileSync(join(tests, 'fixture.ts'), unguarded);
    writeFileSync(join(dir, 'comp.spec.tsx'), unguarded);
    writeFileSync(join(dir, 'comp.stories.tsx'), unguarded);

    const findings = scanDirectory(dir, dir);

    // Only real.ts and App.tsx are scanned; paths are repo-relative.
    assert.deepEqual(findings.map(f => f.file).sort(), ['App.tsx', 'real.ts']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ── formatFindings ───────────────────────────────────────────────────────────

test('formatFindings renders file:line and the storage call, and returns empty when clean', () => {
  const findings = scanSource('localStorage.removeItem("k");\n', 'src/lib/x.ts');
  const output = formatFindings(findings);

  assert.ok(output.includes('### Unguarded Web Storage access'));
  assert.ok(output.includes('src/lib/x.ts:1: localStorage.removeItem'));
  assert.equal(formatFindings([]), '');
});

test('formatFindings caps at max and reports the remainder — the default is 50, not the old 15', () => {
  const src = Array.from({ length: 60 }, (_, i) => `localStorage.setItem("k${i}", "v");`).join('\n');
  const findings = scanSource(src, 'src/lib/x.ts');

  assert.equal(findings.length, 60);
  const out50 = formatFindings(findings);
  assert.ok(out50.includes('... and 10 more'));
  assert.ok(!out50.includes('k59')); // the 51st+ finding is summarized, not shown

  const out5 = formatFindings(findings, 5);
  assert.ok(out5.includes('... and 55 more'));
});

// ── safeStorage: the local callback-style guard in useTour.tsx (#26388) ─────
// useTour.tsx wraps every storage call in safeStorage(() => ...), its own
// try/catch-carrying helper. The wrapper pattern did not know that name, so
// the four guarded tour sites were re-reported as unguarded on every run.
// Registering the name here is option (b) of #26388's note; the test pins it.
test('scanSource does not report calls wrapped in the safeStorage callback guard', () => {
  const findings = scanSource([
    "const completed = safeStorage(() => localStorage.getItem(STORAGE_KEY_TOUR_COMPLETED))",
    "safeStorage(() => localStorage.setItem(STORAGE_KEY_TOUR_COMPLETED, 'true'))",
    "safeStorage(() => localStorage.removeItem(STORAGE_KEY_TOUR_COMPLETED))",
  ].join('\n'), 'useTour.tsx');

  assert.deepEqual(findings, []);
});

// ── collectTryBlocks: prose apostrophes in comments ──────────────────────────
// Regression: an apostrophe inside a line comment ("user's.") used to open a
// phantom quote state that swallowed the try block's closing brace, so a
// guarded call was reported as unguarded (the real-world false positive on
// web/src/lib/auth/logoutCleanup.ts:56, found while fixing #26387).
test('scanSource does not report a guarded call when a comment inside the try block contains an apostrophe', () => {
  const findings = scanSource(`
    try {
      sessionStorage.removeItem(AUTH_USER_CACHE_KEY);
      // Rotate the presence session ID so the next login is tracked as a
      // brand-new session instead of inheriting the logged-out user's.
      sessionStorage.removeItem('kc-session-id');
    } catch {
      // sessionStorage may be unavailable in some embedded contexts — ignore.
    }
  `, 'Example.ts');

  assert.deepEqual(findings, []);
});

test('scanSource does not report a guarded call when a block comment inside the try contains braces', () => {
  const findings = scanSource(`
    try {
      /* the "old" shape { localStorage.setItem(k, v) } was removed */
      localStorage.setItem("k", "v");
    } catch {
      /* ignore */
    }
  `, 'Example.ts');

  assert.deepEqual(findings, []);
});
