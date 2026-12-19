#!/usr/bin/env node
/**
 * check-locale-coverage.mjs
 *
 * Measures translation-key coverage: how many of English's flattened
 * locale keys each non-English locale carries (console#25400).
 *
 * Why: all eight non-English locales ship identical key sets at 56% of
 * English (4109 of 9375 keys missing in every locale, including core UI
 * strings like common.actions.logout), the renderer falls back to English
 * per-key with no signal, and no existing check sees the gap -
 * scripts/i18n-test.sh audits source for hardcoded English strings (the
 * authoring side), not locale key coverage (the translation side). The
 * ROADMAP's "string-coverage polish, tracked by Auto-QA i18n findings"
 * pointed at a check that cannot see this surface.
 *
 * Contract:
 *   1. English (web/src/locales/en/*.json) is the reference key set;
 *      keys are flattened to dotted paths prefixed by the file's
 *      namespace (cards.some.key).
 *   2. Each non-English locale directory under web/src/locales/ is
 *      compared against that reference: present, missing, percent.
 *   3. Locales sharing an identical key set are reported as one group
 *      (the eight locales share one shape; the table says so rather
 *      than repeating a row eight times).
 *   4. --check exits 1 when any locale's PRESENT-key count falls
 *      below LOCALE_COVERAGE_FLOOR (see below); the floor starts at
 *      the current measured state so the check lands green and only
 *      tightens as translations land. Present — not missing — is the
 *      floored quantity because `missing` moves with the English
 *      reference (#25406): English-first key additions would trip a
 *      missing floor at zero headroom, and English deletions would
 *      silently loosen it.
 *   5. --check also exits 1 when any locale's identical-to-English
 *      VALUE count rises above its LOCALE_VALUE_RATCHET entry (see
 *      below): a present key whose value is byte-identical to the
 *      English reference string is an untranslated placeholder, and
 *      #26029 showed the key-presence gate alone cannot see a
 *      key-swap edit that copies English placeholders into a
 *      translated locale (PR #26019 regressed the zh Resource Usage
 *      empty state with the gate green the whole time).
 *   6. Missing keys are listed (capped) with --verbose.
 *   7. --json emits one machine-readable object (present, missing,
 *      extra, identical, translated) per locale plus the reference
 *      count, so a doc refresh or a collector can consume the
 *      authenticity split without parsing the table (issue #26145:
 *      present-count alone overstates localization state — the
 *      identical-to-English count is the authentic-translation
 *      number a reader of "55.2% coverage" needs beside it).
 *
 * Usage:
 *   node scripts/check-locale-coverage.mjs [--check] [--verbose] [--markdown|--json]
 *
 *   --check    fail (exit 1) when any locale is below the floor
 *   --verbose  list the first MISSING_LIST_CAP missing keys per locale
 *   --markdown emit the table in Markdown (for doc updates)
 *   --json     emit one JSON object on stdout (for doc refreshes and
 *              collectors); mutually exclusive with --markdown
 *
 * Exit codes: 0 ok, 1 below-floor locale or malformed locale file, 2
 * usage error.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(SCRIPT_DIR, '..')
const LOCALES_DIR = join(REPO_ROOT, 'web', 'src', 'locales')

// The floor is the minimum acceptable PRESENT-key count per locale —
// the number of English reference keys the locale carries (missing =
// reference total - present, but only `present` is floored; see
// #25406). It starts at the measured state on main at the time this
// landed (2026-12-07: every non-English locale carries 5266 of 9375
// English keys) so the check is green today and only tightens:
//
//   - a locale that loses a key it had (present drops) fails;
//   - a locale that gains translations (present rises) allows the
//     floor to be raised in the same PR;
//   - the English reference growing (a new source string lands
//     first, the documented English-first workflow) changes NEITHER
//     side's present count, so it stays green — a missing-count
//     floor would have tripped on exactly that state at zero
//     headroom (the fdbf893 class: the kagent.overview key took the
//     measured missing count from 4108 to 4109, onto the floor);
//   - the English reference shrinking lowers `missing` without
//     touching any locale's present count, so it cannot loosen the
//     ratchet either.
// 2026-12-16: 5266 -> 5260. The card id-map drift gate (see
// web/src/components/cards/__tests__/cardIdMapsDrift.test.ts) removed six
// dead card-id rows (helm_releases, namespace_analysis, rbac_overview in
// titles + descriptions) from the English reference AND from every locale
// in the same change - they named cards that exist in no registry, so the
// translations were unreachable. Present drops by exactly those six keys
// in every locale; the floor follows so the ratchet keeps its zero-headroom
// shape (floor = measured present) instead of failing on deliberate
// dead-key removal.
const LOCALE_COVERAGE_FLOOR = 5260

// How many missing keys --verbose lists per locale group.
const MISSING_LIST_CAP = 12

// The value-identity ratchet (issue #26044, the regression class of
// #26029): the maximum acceptable count, per locale, of present
// string values byte-identical to the English reference value for
// the same dotted key (non-empty after trim). Like the floor above
// it starts at the measured state on main (2026-12-17, the same
// probe the issue's table reports) so the check lands green and
// only tightens as translations land:
//
//   - a locale that copies English placeholders into keys that were
//     translated (#26019's failure mode against zh) raises the count
//     above the ratchet and goes red before merge;
//   - translations landing (an identical value becomes a real
//     translation) lower the count, allowing the ratchet to be
//     tightened in the same PR;
//   - an English-side value edit does not move the count for keys
//     already translated, and for placeholder keys it stays
//     identical on both sides (the locale still carries the old
//     English copy, which no longer matches - the count DROPS,
//     loosening nothing because the ratchet is a ceiling).
//
// The count includes only present keys with string values on both
// sides (numbers/booleans are structural, not translation state),
// and only non-empty-after-trim strings: an empty English string
// has no translation to lose.
//
// 2026-12-17 measured: zh 5059, de 5179, es 5176, fr 5176, hi 5171,
// it 5176, ja 5177, pt 5176.
const LOCALE_VALUE_RATCHET = {
  zh: 5059,
  de: 5179,
  es: 5176,
  fr: 5176,
  hi: 5171,
  it: 5176,
  ja: 5177,
  pt: 5176,
}

// The reference locale (fallbackLng in web/src/lib/i18n.ts).
const REFERENCE_LOCALE = 'en'

function usageError(msg) {
  console.error(`check-locale-coverage: ${msg}`)
  console.error('usage: node scripts/check-locale-coverage.mjs [--check] [--verbose] [--markdown|--json]')
  process.exit(2)
}

const args = process.argv.slice(2)
const CHECK = args.includes('--check')
const VERBOSE = args.includes('--verbose')
const MARKDOWN = args.includes('--markdown')
const JSON_MODE = args.includes('--json')
if (MARKDOWN && JSON_MODE) {
  usageError('--markdown and --json are mutually exclusive output formats')
}
for (const a of args) {
  if (!['--check', '--verbose', '--markdown', '--json'].includes(a)) {
    usageError(`unknown argument '${a}'`)
  }
}

function flatten(obj, prefix, out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      flatten(v, key, out)
    } else {
      out[key] = v
    }
  }
  return out
}

function loadLocaleKeys(locale) {
  const dir = join(LOCALES_DIR, locale)
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'))
  const keys = new Map()
  for (const f of files) {
    let parsed
    try {
      parsed = JSON.parse(readFileSync(join(dir, f), 'utf8'))
    } catch (err) {
      console.error(`check-locale-coverage: malformed locale file web/src/locales/${locale}/${f}: ${err.message}`)
      process.exit(1)
    }
    for (const [k, v] of Object.entries(flatten(parsed, f.replace(/\.json$/, '')))) {
      keys.set(k, v)
    }
  }
  return keys
}

// ============================================================================
// Measure
// ============================================================================

const localeDirs = readdirSync(LOCALES_DIR).filter((d) => {
  try {
    return statSync(join(LOCALES_DIR, d)).isDirectory()
  } catch {
    return false
  }
})

if (!localeDirs.includes(REFERENCE_LOCALE)) {
  usageError(`reference locale '${REFERENCE_LOCALE}' not found under web/src/locales/`)
}

const referenceKeys = loadLocaleKeys(REFERENCE_LOCALE)
const referenceCount = referenceKeys.size

// The value-identity probe (#26044): a present key whose value is
// byte-identical to the English reference string (both sides string,
// non-empty after trim) is an untranslated placeholder. Counted per
// locale, floored by LOCALE_VALUE_RATCHET as a ceiling.
function countIdenticalValues(keys) {
  let identical = 0
  for (const [k, v] of keys) {
    if (!referenceKeys.has(k)) continue
    const en = referenceKeys.get(k)
    if (typeof v !== 'string' || typeof en !== 'string') continue
    const t = v.trim()
    if (t === '' || t !== en.trim()) continue
    identical++
  }
  return identical
}

const locales = []
for (const locale of localeDirs) {
  if (locale === REFERENCE_LOCALE) continue
  const keys = loadLocaleKeys(locale)
  const missing = [...referenceKeys.keys()].filter((k) => !keys.has(k))
  const extra = [...keys.keys()].filter((k) => !referenceKeys.has(k))
  const identical = countIdenticalValues(keys)
  locales.push({
    locale,
    present: keys.size - extra.length,
    missing: missing.length,
    missingKeys: missing,
    extra: extra.length,
    identical,
    // #26145: the authentic-translation count. A present key is
    // either byte-identical to English (placeholder) or a real
    // translation, so `translated` is the per-locale number a
    // "coverage" reader actually wants beside the present count.
    translated: keys.size - extra.length - identical,
  })
}

// Group locales by identical coverage shape (same present/missing key
// sets), so the eight-identical-locales case reads as one row.
const groups = []
for (const l of locales) {
  const signature = JSON.stringify([...l.missingKeys].sort())
  const existing = groups.find((g) => g.signature === signature)
  if (existing) {
    existing.locales.push(l.locale)
  } else {
    groups.push({ signature, locales: [l.locale], sample: l })
  }
}

// ============================================================================
// Report
// ============================================================================

const lines = []
const fmtPct = (n) => `${((n / referenceCount) * 100).toFixed(1)}%`

if (JSON_MODE) {
  // The table is the human surface; --json is the machine surface.
  // Skip the header line so stdout is the JSON document alone (the
  // doc-refresh and collector consumers parse stdout directly).
} else if (MARKDOWN) {
  lines.push(`| Locale group | Locales | Keys present | Missing | Coverage | Identical to en |`)
  lines.push(`| --- | --- | --- | --- | --- | --- |`)
  lines.push(`| ${REFERENCE_LOCALE} (reference) | - | ${referenceCount} | 0 | 100% | - |`)
} else {
  lines.push(`check-locale-coverage: reference ${REFERENCE_LOCALE} carries ${referenceCount} keys`)
}

const belowFloor = []
const aboveRatchet = []
for (const g of groups.sort((a, b) => b.locales.length - a.locales.length)) {
  const l = g.sample
  const label = g.locales.length === 1 ? l.locale : g.locales.join(', ')
  if (MARKDOWN) {
    lines.push(`| ${label} | ${g.locales.length} | ${l.present} | ${l.missing} | ${fmtPct(l.present)} | ${l.identical} |`)
  } else if (!JSON_MODE) {
    lines.push(`  ${label}: ${l.present}/${referenceCount} present (${fmtPct(l.present)}), ${l.missing} missing, ${l.identical} identical to en${l.extra > 0 ? `, ${l.extra} extra` : ''}`)
  }
  if (VERBOSE && !JSON_MODE && l.missing > 0) {
    const shown = l.missingKeys.slice(0, MISSING_LIST_CAP)
    lines.push(`    missing (first ${shown.length} of ${l.missing}): ${shown.join(', ')}`)
  }
  if (l.present < LOCALE_COVERAGE_FLOOR) {
    belowFloor.push({ label, present: l.present })
  }
  // The value ratchet is per-locale (each locale carries its own
  // placeholder ceiling), so it is evaluated per locale even
  // when the coverage shape groups several locales into one row.
  for (const locale of g.locales) {
    const measured = locales.find((x) => x.locale === locale).identical
    const ratchet = LOCALE_VALUE_RATCHET[locale]
    // A locale with no ratchet entry (a new locale landing) is not
    // bounded yet: its entry is added at its measured count in the
    // same PR that adds the locale, the way the floor was seeded.
    if (ratchet !== undefined && measured > ratchet) {
      aboveRatchet.push({ locale, measured, ratchet })
    }
  }
}

const report = lines.join('\n')
// In --json mode the lines are empty (header and per-group rows are
// suppressed); printing an empty string would add a stray blank line
// ahead of the JSON document and break single-document parsing.
if (!JSON_MODE) {
  console.log(report)
}

// #26145: machine-readable output. One object per locale (ungrouped:
// grouping is a display concern) carrying both halves of the
// authenticity split, plus the reference count so a consumer can
// derive percentages without re-reading the table. Emitted on stdout
// as a single JSON document; --check verdicts go to stderr.
if (JSON_MODE) {
  const payload = {
    referenceLocale: REFERENCE_LOCALE,
    referenceKeys: referenceCount,
    locales: locales
      .slice()
      .sort((a, b) => a.locale.localeCompare(b.locale))
      .map(({ locale, present, missing, extra, identical, translated }) => ({
        locale,
        present,
        missing,
        extra,
        identical,
        translated,
      })),
  }
  console.log(JSON.stringify(payload, null, 2))
}

if (CHECK) {
  if (belowFloor.length > 0) {
    console.error(`check-locale-coverage: ${belowFloor.length} locale group(s) below the coverage floor (present < ${LOCALE_COVERAGE_FLOOR}):`)
    for (const b of belowFloor) {
      console.error(`  ${b.label}: ${b.present} present`)
    }
    process.exit(1)
  }
  if (aboveRatchet.length > 0) {
    console.error(`check-locale-coverage: ${aboveRatchet.length} locale(s) above the value-identity ratchet (identical-to-en count rose; translations regressed to English placeholders):`)
    for (const a of aboveRatchet) {
      console.error(`  ${a.locale}: ${a.measured} identical to en (ratchet ${a.ratchet})`)
    }
    process.exit(1)
  }
  // The OK verdict goes to stderr in --json mode so stdout stays a
  // single parseable JSON document when both flags combine.
  if (JSON_MODE) {
    console.error(`check-locale-coverage: OK - every locale group is at or above the floor (present >= ${LOCALE_COVERAGE_FLOOR}) and at or below its value ratchet`)
  } else {
    console.log(`check-locale-coverage: OK - every locale group is at or above the floor (present >= ${LOCALE_COVERAGE_FLOOR}) and at or below its value ratchet`)
  }
}
