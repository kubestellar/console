#!/usr/bin/env node
/**
 * Block-aware Web Storage guard scanner for the Auto-QA state-patterns check.
 *
 * Replaces the line-oriented grep the `focus_state_patterns` step used for
 * "localStorage usage without try/catch" (kubestellar/console#25967, the
 * gate that let #25913 close with the class still open):
 *
 *   grep -rn "localStorage\.\(get\|set\)Item" src/ | grep -v "try\|catch" | head -15
 *
 * That shape had four blind spots the issue names:
 *
 *   1. `removeItem` never matched — every unguarded removeItem site (the
 *      analytics opt-out path, `web/src/lib/analytics-consent.ts`) was
 *      invisible to the gate.
 *   2. `sessionStorage` never matched — the pre-render UTM write and the
 *      chunk-reload recovery keys were invisible.
 *   3. The `grep -v "try\|catch"` filter is line-level: a storage call
 *      inside a multi-line `try {` block whose `try` sits on an earlier
 *      line was reported (false positive), while a bare "try"/"catch" word
 *      anywhere on the call's own line suppressed the finding even when
 *      the call is not actually guarded (false negative).
 *   4. The result was capped at `head -15` and included `__tests__`
 *      fixtures, which are jsdom-backed and cannot throw on storage denial.
 *
 * This scanner finds every `(localStorage|sessionStorage).(getItem|setItem|
 * removeItem)` call site and decides GUARDED with a brace walk, the same
 * move the ARIA scan made from fixed-line-window greps (#25907) and the
 * keyboard/theme scans made from tag-blind greps (#23748/#25690):
 *
 *   - the call sits inside a `try {` block (brace-depth-walked from each
 *     `try {` up to its matching `}`, ignoring braces inside strings and
 *     template literals) that carries a catch or finally arm;
 *   - the enclosing statement is a call to the repo's safe wrappers
 *     (`safeGet`/`safeSet`/`safeRemove`/`safeGetJSON`/`safeSetJSON` from
 *     web/src/lib/safeLocalStorage.ts) — those wrap the access in
 *     try/catch by design;
 *   - the file IS safeLocalStorage.ts — the wrapper's own try/catch is
 *     the guard;
 *   - a `try {` on a preceding line covers the call (the grep's intent,
 *     minus its line-level blindness).
 *
 * Test fixtures (`__tests__/`, `*.test.*`, `*.spec.*`, `*.stories.*`) are
 * skipped by the walker: they run under jsdom, where storage never throws.
 *
 * Usage: node scripts/web-storage-scan.mjs [srcDir] [--max N]
 * Exit code is always 0; the workflow decides what to do with findings.
 */

import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';

const STORAGE_CALL_PATTERN = /\b(?:localStorage|sessionStorage)\.(?:getItem|setItem|removeItem)\b/g;
const SAFE_WRAPPER_PATTERN = /\b(?:safeGet|safeSet|safeRemove|safeGetJSON|safeSetJSON|safeSessionGet|safeSessionSet|safeSessionRemove|safeStorage)\s*\(/;
const SAFE_WRAPPER_FILE_PATTERN = /(^|\/)safeLocalStorage\.(ts|tsx|js|jsx)$/;
const TRY_BLOCK_START_PATTERN = /\btry\s*\{/g;
const CATCH_OR_FINALLY_PATTERN = /\b(?:catch|finally)\s*[\({]/;
const DEFAULT_MAX_FINDINGS = 50;
const SKIP_FILE_PATTERN = /(\.test\.[a-z]+$|\.spec\.[a-z]+$|\.stories\.[a-z]+$|\/__tests__\/|\/node_modules\/)/;

export const FINDING_KIND = Object.freeze({
  UNGUARDED_STORAGE: 'unguarded-storage',
});

function lineOf(source, index) {
  let line = 1;
  for (let i = 0; i < index; i++) if (source[i] === '\n') line++;
  return line;
}

/**
 * Collect the [start, end) ranges of every `try { ... }` block that carries a
 * catch or finally arm. Braces inside strings and template literals are
 * ignored so `try { setItem(`a${'}'}`) }` does not end the block early.
 */
function collectTryBlocks(source) {
  const blocks = [];
  TRY_BLOCK_START_PATTERN.lastIndex = 0;
  let match;
  while ((match = TRY_BLOCK_START_PATTERN.exec(source)) !== null) {
    // Skip try keywords inside strings/comments: advance only real ones by
    // walking quotes to the match first.
    if (isInsideStringOrComment(source, match.index)) continue;
    let depth = 0;
    let quote = null;
    let i = match.index + match[0].length - 1; // at the '{'
    for (; i < source.length; i++) {
      const ch = source[i];
      if (quote) {
        if (ch === '\\') i++;
        else if (ch === quote) quote = null;
        continue;
      }
      // Line comments: an apostrophe in prose ("user's.") must not open a
      // quote state that swallows the block's closing brace (the walker
      // mis-read logoutCleanup.ts:56 as unguarded this way). Skip to the
      // next line instead.
      if (ch === '/' && source[i + 1] === '/') {
        const nl = source.indexOf('\n', i);
        if (nl === -1) break; // comment runs to EOF; block cannot close
        i = nl; // the loop's i++ moves past the newline
        continue;
      }
      if (ch === '/' && source[i + 1] === '*') {
        const close = source.indexOf('*/', i);
        if (close === -1) break; // unterminated block comment
        i = close + 1; // past the '*/'
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        quote = ch;
        continue;
      }
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) break;
      }
    }
    if (depth !== 0) continue; // unbalanced; give up on this try
    const start = match.index + match[0].length;
    const end = i; // index of the closing '}'
    const tail = source.slice(end, end + 40);
    // The try block itself may be followed by its catch/finally, or the
    // catch may sit on the same line after the closing brace.
    if (CATCH_OR_FINALLY_PATTERN.test(tail)) {
      blocks.push([start, end]);
    }
  }
  return blocks;
}

/** True when index sits inside a quoted string or line/block comment. */
function isInsideStringOrComment(source, index) {
  let quote = null;
  let i = 0;
  while (i < index) {
    const ch = source[i];
    if (quote) {
      if (ch === '\\') i += 2;
      else if (ch === quote) { quote = null; i++; }
      else i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; i++; continue; }
    if (ch === '/' && source[i + 1] === '/') {
      const nl = source.indexOf('\n', i);
      if (nl === -1 || nl >= index) return true;
      i = nl + 1;
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      const close = source.indexOf('*/', i);
      if (close === -1 || close + 2 > index) return true;
      i = close + 2;
      continue;
    }
    i++;
  }
  return quote !== null;
}

export function scanSource(source, file = '<stdin>') {
  const findings = [];
  const lines = source.split('\n');
  const isWrapperFile = SAFE_WRAPPER_FILE_PATTERN.test(file);
  const tryBlocks = isWrapperFile ? [] : collectTryBlocks(source);

  STORAGE_CALL_PATTERN.lastIndex = 0;
  let match;
  while ((match = STORAGE_CALL_PATTERN.exec(source)) !== null) {
    if (isInsideStringOrComment(source, match.index)) continue;
    const line = lineOf(source, match.index);
    const lineText = lines[line - 1] || '';

    // A preceding-line `try {` covers the call (the grep's intent, kept).
    const prevText = lines[line - 2] || '';
    if (/\btry\s*\{/.test(prevText)) continue;

    // Guarded: brace walk says the call sits inside a try block that has a
    // catch/finally arm. A bare "try"/"catch" word on the same line is NOT
    // a guard unless the walk agrees — the #25967 false-negative arm.
    if (tryBlocks.some(([start, end]) => match.index >= start && match.index < end)) continue;

    // Guarded: the safe wrappers own their own try/catch.
    if (SAFE_WRAPPER_PATTERN.test(lineText)) continue;

    findings.push({
      kind: FINDING_KIND.UNGUARDED_STORAGE,
      file,
      line,
      storage: match[0],
      snippet: lineText.trim(),
    });
  }
  return findings;
}

function* walkSources(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry !== 'node_modules') yield* walkSources(full);
    } else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(full) && !SKIP_FILE_PATTERN.test(full)) {
      yield full;
    }
  }
}

export function scanDirectory(srcDir, cwd = process.cwd()) {
  const findings = [];
  for (const file of walkSources(srcDir)) {
    findings.push(...scanSource(readFileSync(file, 'utf8'), relative(cwd, file)));
  }
  return findings;
}

export function formatFindings(findings, max = DEFAULT_MAX_FINDINGS) {
  const rows = findings.filter(f => f.kind === FINDING_KIND.UNGUARDED_STORAGE);
  if (rows.length === 0) return '';
  const shown = rows.slice(0, max).map(f => `${f.file}:${f.line}: ${f.storage} — ${f.snippet}`);
  const more = rows.length > max ? `\n... and ${rows.length - max} more` : '';
  return `### Unguarded Web Storage access (no try/catch)\n\`\`\`\n${shown.join('\n')}${more}\n\`\`\`\n\n`;
}

function parseArgs(argv) {
  const opts = { srcDir: 'src', max: DEFAULT_MAX_FINDINGS };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--max') opts.max = Number(argv[++i]) || DEFAULT_MAX_FINDINGS;
    else opts.srcDir = arg;
  }
  return opts;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const opts = parseArgs(process.argv.slice(2));
  process.stdout.write(formatFindings(scanDirectory(opts.srcDir), opts.max));
}
