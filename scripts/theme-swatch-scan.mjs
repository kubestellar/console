#!/usr/bin/env node
/**
 * Theme-aware inline-color scanner for the Auto-QA ui-design focus day.
 *
 * Replaces the line-oriented `grep -rn "style={{" | grep -iE "background|color"`
 * heuristic that re-flagged its own sanctioned output (#25690): the theme-aware
 * swatch form PR #25146 landed — `className="... bg-current bg-clip-padding ..."`
 * with `style={{ color: <data-driven color> }}` — keeps a data-series color
 * (chart segment, saved-filter dot, theme preview) while the fill follows the
 * current theme through `currentColor`. The className usually sits on a
 * neighbouring line of the same opening tag, so a line-oriented grep reported
 * the style line without ever seeing the theme-aware half (the same class of
 * multiline-tag false positive as #23748, fixed for ARIA by #25096).
 *
 * This scanner tokenises each opening JSX tag (brace- and quote-aware, so
 * `style={{ ... }}` and `className={cn(...)}` do not terminate the tag early)
 * and reports a `style` attribute carrying a colour property ONLY when the
 * same tag is not theme-aware:
 *
 *   - theme-aware: the className contains `bg-current` (fill follows the
 *     theme's currentColor) or reads a CSS custom property (`bg-(--...)`,
 *     `text-(--...)`), or the style value itself is `var(--...)`-driven;
 *   - sanctioned data colors: the element carries an `ai-quality-ignore`
 *     comment on its own line or the value is a hex/rgb literal the separate
 *     contrast check owns.
 *
 * Usage: node scripts/theme-swatch-scan.mjs [srcDir] [--max N]
 * Exit code is always 0; the workflow decides what to do with findings.
 */

import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';

const TAG_START_PATTERN = /<([A-Za-z][A-Za-z0-9_.]*)(?=[\s/>])/g;
const CLASSNAME_PATTERN = /className\s*=\s*["'{]/;
const CSS_VAR_CLASS_PATTERN = /\b(?:bg|text|border|from|to|via)-\(--[a-z0-9-]+\)/i;
const BG_CURRENT_PATTERN = /\bbg-current\b/;
const ARIA_HIDDEN_PATTERN = /\baria-hidden\s*=\s*(\{?\s*["']?true["']?\s*\}?|\{true\})/;
const DEFAULT_MAX_FINDINGS = 15;
const SKIP_FILE_PATTERN = /(\.test\.tsx$|\.spec\.tsx$|\/__tests__\/|\/node_modules\/)/;

export const FINDING_KIND = Object.freeze({
  INLINE_COLOR: 'inline-color',
});

/**
 * Return the index just past the `>` that closes the opening JSX tag starting
 * at `start`, or -1 if the tag never closes. Braces and quoted strings may
 * contain `>` and must not terminate the tag.
 */
export function findTagEnd(source, start) {
  let braceDepth = 0;
  let quote = null;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (braceDepth > 0) {
      if (ch === '{') braceDepth++;
      else if (ch === '}') braceDepth--;
      else if (ch === '"' || ch === "'" || ch === '`') quote = ch;
      continue;
    }
    if (ch === '{') braceDepth = 1;
    else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '>') return i + 1;
  }
  return -1;
}

/**
 * Extract the string-literal and template contents of a `className` attribute
 * value: `className="a b"`, `className={cn('a b', cond && 'c')}`, or the
 * class-value tail of `cn(...)` ternaries. Returns '' when absent.
 */
function classNameText(attrs) {
  const match = CLASSNAME_PATTERN.exec(attrs);
  if (!match) return '';
  // Collect every quoted string after className= up to the style attribute —
  // enough to see `bg-current bg-clip-padding` in both literal and cn() forms.
  return attrs.slice(match.index, match.index + 400);
}

function lineOf(source, index) {
  let line = 1;
  for (let i = 0; i < index; i++) if (source[i] === '\n') line++;
  return line;
}

function scanSource(source, file = '<stdin>') {
  const findings = [];
  TAG_START_PATTERN.lastIndex = 0;
  let match;
  while ((match = TAG_START_PATTERN.exec(source)) !== null) {
    const attrsStart = match.index + match[0].length;
    const end = findTagEnd(source, attrsStart);
    if (end === -1) break;
    const attrs = source.slice(attrsStart, end - 1);
    TAG_START_PATTERN.lastIndex = end;

    if (ARIA_HIDDEN_PATTERN.test(attrs)) continue;

    const styleMatch = /style\s*=\s*\{/.exec(attrs);
    if (!styleMatch) continue;
    // Only style attributes carrying a colour-ish property are in scope.
    if (!/\b(background|backgroundColor|color|borderColor|fill|stroke|textShadow|boxShadow)\s*:/.test(attrs)) continue;

    const classes = classNameText(attrs);
    // Theme-aware forms: fill follows the theme via currentColor, or the
    // class reads a CSS custom property.
    if (BG_CURRENT_PATTERN.test(classes)) continue;
    if (CSS_VAR_CLASS_PATTERN.test(classes)) continue;
    // Style value itself is theme-driven (a CSS variable) — the old grep's
    // `var(--` skip, kept.
    if (/var\(--/.test(attrs)) continue;

    // Sanctioned data colors: an `ai-quality-ignore` marker on this element's
    // line or the preceding line.
    const line = lineOf(source, match.index);
    const lines = source.split('\n');
    const windowText = [lines[line - 2], lines[line - 1]].join('\n');
    if (/ai-quality-ignore/.test(windowText)) continue;

    findings.push({
      kind: FINDING_KIND.INLINE_COLOR,
      file,
      line,
      tag: match[1],
      snippet: lines[line - 1].trim(),
    });
  }
  return findings;
}

export { scanSource };

function* walkTsx(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry !== 'node_modules') yield* walkTsx(full);
    } else if (full.endsWith('.tsx') && !SKIP_FILE_PATTERN.test(full)) {
      yield full;
    }
  }
}

export function scanDirectory(srcDir, cwd = process.cwd()) {
  const findings = [];
  for (const file of walkTsx(srcDir)) {
    findings.push(...scanSource(readFileSync(file, 'utf8'), relative(cwd, file)));
  }
  return findings;
}

export function formatFindings(findings, max = DEFAULT_MAX_FINDINGS) {
  let out = '';
  const rows = findings.filter(f => f.kind === FINDING_KIND.INLINE_COLOR);
  if (rows.length === 0) return out;
  const shown = rows.slice(0, max).map(f => `${f.file}:${f.line}: <${f.tag}> ${f.snippet}`);
  const more = rows.length > max ? `\n... and ${rows.length - max} more` : '';
  out += `### Inline color styles (won't adapt to dark mode)\n\`\`\`\n${shown.join('\n')}${more}\n\`\`\`\n\n`;
  return out;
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
