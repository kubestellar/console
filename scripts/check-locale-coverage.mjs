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
 *   5. Missing keys are listed (capped) with --verbose.
 *   6. --check also fails when any locale's EN-IDENTICAL value count
 *      (present string values byte-identical to the English reference
 *      value for the same key) rises above its LOCALE_VALUE_CEILING
 *      (see below); the ceiling starts at each locale's measured state
 *      so the check lands green and only tightens as translations
 *      land. This is the #26029 regression class: #26019 swapped the
 *      Resource Usage card to its own keys and synced the zh values of
 *      that pair to English, regressing previously-translated strings
 *      while the key-presence floor stayed green — a key exists in the
 *      locale, so `present` counts it, but its value is an English
 *      copy, so the key is not actually translated.
 *
 * Usage:
 *   node scripts/check-locale-coverage.mjs [--check] [--verbose] [--markdown]
 *
 *   --check    fail (exit 1) when any locale is below the floor or
 *              above its value-identity ceiling
 *   --verbose  list the first MISSING_LIST_CAP missing keys per locale
 *   --markdown emit the table in Markdown (for doc updates)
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

// The EN-IDENTICAL value ceiling: the maximum number of PRESENT string
// values per locale that may be byte-identical to the English reference
// value for the same key (non-empty after trim). The baseline is high —
// most present keys are pending translation and fall back by value — so
// a hard "no identical values" rule is not viable; instead the count is
// ratcheted per locale, exactly like LOCALE_COVERAGE_FLOOR ratchets
// `present` (#25406). It starts at the measured state on main at the
// time this landed (2026-12-17, per locale) so the check is green today
// and only tightens:
//
//   - a key-swap edit that copies English placeholder values into a
//     translated locale (the #26019/#26029 failure mode) raises the
//     count above the ceiling and fails;
//   - translations landing lower the count and allow the ceiling to be
//     lowered in the same PR;
//   - the English reference changing its own wording does not move the
//     count unless it makes a value become identical (or stop being
//     identical) to a locale's copy, which is exactly the state the
//     arm exists to surface.
const LOCALE_VALUE_CEILING = {
  de: 5179,
  es: 5176,
  fr: 5176,
  hi: 5171,
  it: 5176,
  ja: 5177,
  pt: 5176,
  zh: 5059,
}

// The reference locale (fallbackLng in web/src/lib/i18n.ts).
const REFERENCE_LOCALE = 'en'

function usageError(msg) {
  console.error(`check-locale-coverage: ${msg}`)
  console.error('usage: node scripts/check-locale-coverage.mjs [--check] [--verbose] [--markdown]')
  process.exit(2)
}

const args = process.argv.slice(2)
const CHECK = args.includes('--check')
const VERBOSE = args.includes('--verbose')
const MARKDOWN = args.includes('--markdown')
for (const a of args) {
  if (!['--check', '--verbose', '--markdown'].includes(a)) {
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
  const keys = new Set()
  for (const f of files) {
    let parsed
    try {
      parsed = JSON.parse(readFileSync(join(dir, f), 'utf8'))
    } catch (err) {
      console.error(`check-locale-coverage: malformed locale file web/src/locales/${locale}/${f}: ${err.message}`)
      process.exit(1)
    }
    for (const k of Object.keys(flatten(parsed, f.replace(/\.json$/, '')))) {
      keys.add(k)
    }
  }
  return keys
}

// Flattened key -> value for a locale, so the en-identical arm can
// compare VALUES against the reference (loadLocaleKeys above only
// reports the key set). Malformed JSON is handled the same way.
function loadLocaleValues(locale) {
  const dir = join(LOCALES_DIR, locale)
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'))
  const values = {}
  for (const f of files) {
    let parsed
    try {
      parsed = JSON.parse(readFileSync(join(dir, f), 'utf8'))
    } catch (err) {
      console.error(`check-locale-coverage: malformed locale file web/src/locales/${locale}/${f}: ${err.message}`)
      process.exit(1)
    }
    Object.assign(values, flatten(parsed, f.replace(/\.json$/, '')))
  }
  return values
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
const referenceValues = loadLocaleValues(REFERENCE_LOCALE)

const locales = []
for (const locale of localeDirs) {
  if (locale === REFERENCE_LOCALE) continue
  const keys = loadLocaleKeys(locale)
  const values = loadLocaleValues(locale)
  const missing = [...referenceKeys].filter((k) => !keys.has(k))
  const extra = [...keys].filter((k) => !referenceKeys.has(k))
  // En-identical: present string values that are byte-identical to the
  // English reference value for the same key (non-empty after trim) —
  // the key exists but is not actually translated (#26029 class).
  let enIdentical = 0
  for (const k of keys) {
    const v = values[k]
    if (typeof v === 'string' && v.trim() && v === referenceValues[k]) enIdentical++
  }
  locales.push({ locale, present: keys.size - extra.length, missing: missing.length, missingKeys: missing, extra: extra.length, enIdentical })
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

if (MARKDOWN) {
  lines.push(`| Locale group | Locales | Keys present | Missing | Coverage | En-identical values |`)
  lines.push(`| --- | --- | --- | --- | --- | --- |`)
  lines.push(`| ${REFERENCE_LOCALE} (reference) | - | ${referenceCount} | 0 | 100% | - |`)
} else {
  lines.push(`check-locale-coverage: reference ${REFERENCE_LOCALE} carries ${referenceCount} keys`)
}

const belowFloor = []
const aboveCeiling = []
for (const g of groups.sort((a, b) => b.locales.length - a.locales.length)) {
  const l = g.sample
  const label = g.locales.length === 1 ? l.locale : g.locales.join(', ')
  // Locales in one group share a key set, not values; report the
  // en-identical count of each member, not the group's sample, since
  // translation state differs per locale even where key coverage is
  // identical (zh carries ~120 more translations than its group-mates).
  const members = g.locales.length === 1 ? [l] : g.locales.map((m) => locales.find((x) => x.locale === m))
  if (MARKDOWN) {
    lines.push(`| ${label} | ${g.locales.length} | ${l.present} | ${l.missing} | ${fmtPct(l.present)} | ${members.map((m) => `${m.locale} ${m.enIdentical}`).join(', ')} |`)
  } else {
    lines.push(`  ${label}: ${l.present}/${referenceCount} present (${fmtPct(l.present)}), ${l.missing} missing${l.extra > 0 ? `, ${l.extra} extra` : ''}, en-identical ${members.map((m) => `${m.locale} ${m.enIdentical}`).join(', ')}`)
  }
  if (VERBOSE && l.missing > 0) {
    const shown = l.missingKeys.slice(0, MISSING_LIST_CAP)
    lines.push(`    missing (first ${shown.length} of ${l.missing}): ${shown.join(', ')}`)
  }
  if (l.present < LOCALE_COVERAGE_FLOOR) {
    belowFloor.push({ label, present: l.present })
  }
  // An unknown locale (not in the ceiling table) has no ratchet yet:
  // fail its --check at ANY en-identical value so adding a locale
  // requires choosing a ceiling deliberately.
  for (const m of members) {
    const ceiling = LOCALE_VALUE_CEILING[m.locale]
    if (ceiling === undefined) {
      if (m.enIdentical > 0) {
        aboveCeiling.push({ label: m.locale, enIdentical: m.enIdentical, ceiling: 'no ceiling defined (add the locale to LOCALE_VALUE_CEILING)' })
      }
    } else if (m.enIdentical > ceiling) {
      aboveCeiling.push({ label: m.locale, enIdentical: m.enIdentical, ceiling })
    }
  }
}

const report = lines.join('\n')
console.log(report)

if (CHECK) {
  if (belowFloor.length > 0) {
    console.error(`check-locale-coverage: ${belowFloor.length} locale group(s) below the coverage floor (present < ${LOCALE_COVERAGE_FLOOR}):`)
    for (const b of belowFloor) {
      console.error(`  ${b.label}: ${b.present} present`)
    }
    process.exit(1)
  }
  if (aboveCeiling.length > 0) {
    console.error(`check-locale-coverage: ${aboveCeiling.length} locale(s) above the en-identical value ceiling (en-identical > LOCALE_VALUE_CEILING):`)
    for (const c of aboveCeiling) {
      console.error(`  ${c.label}: ${c.enIdentical} en-identical (ceiling: ${c.ceiling})`)
    }
    process.exit(1)
  }
  console.log(`check-locale-coverage: OK - every locale group is at or above the floor (present >= ${LOCALE_COVERAGE_FLOOR}) and every locale is at or below its en-identical value ceiling`)
}
