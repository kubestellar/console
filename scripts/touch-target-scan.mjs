#!/usr/bin/env node
/**
 * Touch-target scanner for the Auto-QA UI-design check.
 *
 * Replaces the line-oriented grep heuristic that filed #25485 and its nine
 * closed predecessors on already-compliant code. The grep had two defects:
 * it matched small *icon-size* classes (w-3 h-3) inside buttons that already
 * carry the 44px touch-target classes (min-h-11 min-w-11 /
 * TOUCH_TARGET_SIZE_CLASS), and it matched test-file mocks as if they were
 * shipped UI. Every site listed in #25485 was compliant, but the check runs
 * on every Auto-QA run (4x daily), so the same issue kept being re-filed.
 *
 * This scanner tokenises each complete opening JSX tag (brace- and
 * quote-aware, so onClick={() => x()} does not terminate the tag early) and
 * reports only the shape the WCAG 2.5.5 guidance names as the real risk:
 * an icon-only control - a <button>/<a>/*Button/*Link whose body is one or
 * more elements/expressions with no visible text - whose own attribute
 * block establishes no >= 44px target (Tailwind 11 = 44px) in either
 * dimension:
 *
 *   - icon-only-small: tag has no min-h-11+ / h-11+ / size-11+ /
 *     min-w-11+ / w-11+ / [44px]+ class, no TOUCH_TARGET_* constant, and
 *     the element body renders no text content.
 *
 * Skipped: aria-hidden controls and disabled controls (no pointer user can
 * hit them), test/spec/story files, and self-closing tags. Text-labeled
 * buttons are not reported: the shared ui/Button SIZE_MAP's heights are a
 * component-level design decision, not a per-site gap this check can see.
 *
 * Usage: node scripts/touch-target-scan.mjs [srcDir] [--max N] [--json]
 * Exit code is always 0; the workflow decides what to do with findings.
 */

import { readdirSync, readFileSync, statSync } from 'fs'
import { join, relative } from 'path'

/** Native elements that are pointer-operable targets. */
const NATIVE_TARGET_TAGS = new Set(['a', 'button'])

/** Component name patterns that wrap a native <button>/<a>. */
const COMPONENT_TARGET_PATTERN = /(^|[a-z])(Button|Link)$/

const ARIA_HIDDEN_PATTERN = /\baria-hidden\s*=\s*(\{?\s*["']?true["']?\s*\}?|\{true\})/
const DISABLED_PATTERN = /\bdisabled(\s*=|\s|>)/
const CLICK_OR_HREF_PATTERN = /\b(onClick|href)\s*=/
const TAG_START_PATTERN = /<([A-Za-z][A-Za-z0-9_.]*)(?=[\s/>])/g
const DEFAULT_MAX_FINDINGS = 15
const SKIP_FILE_PATTERN = /(\.test\.tsx?$|\.spec\.tsx?$|\.stories\.tsx?$|\/__tests__\/|\/__mocks__\/|\/node_modules\/)/

/**
 * A class token that establishes a >= 44px target in some dimension.
 * Tailwind's numeric scale is 0.25rem steps, so 11 = 44px; 11..99 covers
 * 44px..396px, and [44px]..[99px] arbitrary values likewise.
 */
export const TARGET_SIZE_PATTERN = new RegExp(
  [
    'TOUCH_TARGET_',                                  // shared constants (lib/constants/ui.ts)
    '(?:min-)?[hw]-(?:1[1-9]|[2-9][0-9])\\b',        // h-11, min-h-11, w-11 ... h-99
    '(?:min-)?size-(?:1[1-9]|[2-9][0-9])\\b',        // size-11 ... size-99
    '(?:min-)?[hw]-\\[(?:4[4-9]|[5-9][0-9])px\\]',   // min-h-[44px], w-[56px] ...
  ].join('|'),
)

export const FINDING_KIND = Object.freeze({
  ICON_ONLY_SMALL: 'icon-only-small',
})

/**
 * Return the index just past the `>` that closes the opening JSX tag
 * starting at `start`, or -1 if the tag never closes. Skips over `{...}`
 * expressions (tracking nesting) and quoted strings so `=>` inside
 * handlers is ignored.
 */
export function findTagEnd(source, start) {
  let depth = 0
  let quote = null
  for (let i = start; i < source.length; i++) {
    const ch = source[i]
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = null
      continue
    }
    if (depth > 0) {
      if (ch === '{') depth++
      else if (ch === '}') depth--
      else if (ch === '"' || ch === "'" || ch === '`') quote = ch
      continue
    }
    if (ch === '{') depth = 1
    else if (ch === '"' || ch === "'") quote = ch
    else if (ch === '>') return i + 1
  }
  return -1
}

/** Return the index just past the `}` that closes the expression at `start`. */
function findExpressionEnd(source, start) {
  let depth = 0
  let quote = null
  for (let i = start; i < source.length; i++) {
    const ch = source[i]
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) return i + 1
    } else if (ch === '"' || ch === "'" || ch === '`') quote = ch
  }
  return -1
}

function lineOf(source, index) {
  let line = 1
  for (let i = 0; i < index; i++) if (source[i] === '\n') line++
  return line
}

function isTargetTag(tag) {
  return NATIVE_TARGET_TAGS.has(tag) || COMPONENT_TARGET_PATTERN.test(tag)
}

/**
 * Whether the element body renders visible text. Mirrors the aria scanner's
 * hasAccessibleContent: JSX expressions may render text, so any expression
 * counts as text; literal whitespace-only text between tags does not.
 */
export function hasVisibleText(body) {
  let text = ''
  let hasExpression = false
  for (let i = 0; i < body.length;) {
    if (body.startsWith('{/*', i)) {
      const commentEnd = body.indexOf('*/}', i + 3)
      i = commentEnd === -1 ? body.length : commentEnd + 3
      continue
    }
    if (body[i] === '<') {
      const tagEnd = findTagEnd(body, i + 1)
      if (tagEnd !== -1) {
        i = tagEnd
        continue
      }
    }
    if (body[i] === '{') {
      const expressionEnd = findExpressionEnd(body, i)
      if (expressionEnd !== -1) {
        hasExpression = true
        i = expressionEnd
        continue
      }
    }
    text += body[i++]
  }
  return hasExpression || /\S/.test(text)
}

/**
 * Scan one TSX source string. Returns an array of
 * `{ kind, file, line, tag, snippet }` findings.
 */
export function scanSource(source, file = '<stdin>') {
  const findings = []
  TAG_START_PATTERN.lastIndex = 0
  let match
  while ((match = TAG_START_PATTERN.exec(source)) !== null) {
    const tag = match[1]
    if (!isTargetTag(tag)) continue

    const openingTagEnd = findTagEnd(source, match.index + match[0].length)
    if (openingTagEnd === -1) break
    const attrs = source.slice(match.index + match[0].length, openingTagEnd - 1)
    TAG_START_PATTERN.lastIndex = openingTagEnd

    // A component tag is only a target when it carries an interactive signal
    // (onClick or href); an icon component named e.g. ExternalLink is not a
    // control. Native <button>/<a> are targets by definition.
    if (!NATIVE_TARGET_TAGS.has(tag) && !CLICK_OR_HREF_PATTERN.test(attrs)) continue

    if (ARIA_HIDDEN_PATTERN.test(attrs)) continue
    if (DISABLED_PATTERN.test(attrs)) continue
    if (TARGET_SIZE_PATTERN.test(attrs)) continue

    // A self-closing tag has no body, so it renders no text: the icon-only
    // shape the check targets. For paired tags, skip any body that renders
    // text; text-labeled controls are a component design decision.
    const closingTag = source.indexOf(`</${tag}>`, openingTagEnd)
    const body = closingTag === -1 ? '' : source.slice(openingTagEnd, closingTag)
    if (hasVisibleText(body)) continue

    const line = lineOf(source, match.index)
    const rawLine = source.split('\n')[line - 1]
    // Skip tags inside template-literal strings (e.g. an HTML badge snippet
    // assigned to a variable): JSX does not parse them, they render as text.
    if (rawLine.slice(0, match.index).includes('`')) continue
    const snippet = rawLine.trim()
    findings.push({ kind: FINDING_KIND.ICON_ONLY_SMALL, file, line, tag, snippet })
  }
  return findings
}

function* walkTsx(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (entry !== 'node_modules') yield* walkTsx(full)
    } else if (full.endsWith('.tsx') && !SKIP_FILE_PATTERN.test(full)) {
      yield full
    }
  }
}

export function scanDirectory(srcDir, cwd = process.cwd()) {
  const findings = []
  for (const file of walkTsx(srcDir)) {
    findings.push(...scanSource(readFileSync(file, 'utf8'), relative(cwd, file)))
  }
  return findings
}

/** Render findings in the same markdown shape the workflow already posts. */
export function formatFindings(findings, max = DEFAULT_MAX_FINDINGS) {
  const sections = [
    [FINDING_KIND.ICON_ONLY_SMALL, 'Icon-only controls without a 44px touch target'],
  ]
  let out = ''
  for (const [kind, title] of sections) {
    const rows = findings.filter(f => f.kind === kind)
    if (rows.length === 0) continue
    const shown = rows.slice(0, max).map(f => `${f.file}:${f.line}: <${f.tag}> ${f.snippet}`)
    const more = rows.length > max ? `\n... and ${rows.length - max} more` : ''
    out += `### ${title}\n\`\`\`\n${shown.join('\n')}${more}\n\`\`\`\n\n`
  }
  return out
}

function parseArgs(argv) {
  const opts = { srcDir: 'src', max: DEFAULT_MAX_FINDINGS, json: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--json') opts.json = true
    else if (arg === '--max') opts.max = Number(argv[++i]) || DEFAULT_MAX_FINDINGS
    else opts.srcDir = arg
  }
  return opts
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const opts = parseArgs(process.argv.slice(2))
  const findings = scanDirectory(opts.srcDir)
  if (opts.json) {
    process.stdout.write(JSON.stringify(findings, null, 2) + '\n')
  } else {
    process.stdout.write(formatFindings(findings, opts.max))
  }
}
