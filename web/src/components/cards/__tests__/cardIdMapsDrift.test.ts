/**
 * Card id-map drift gate.
 *
 * The console's card-type id is maintained by NINE hand-written parallel
 * maps, and only two pairs are derived by tests today:
 *
 *   1. CARD_COMPONENTS      cardRegistry.{core,compliance,...}.ts (merged by
 *                           cardRegistry.index.ts) + descriptor cards
 *                           - pinned self-consistently by
 *                           cardRegistryManifest.test.ts against
 *                           card-registry-manifest.json
 *   2. CARD_CONFIGS         src/config/cards/cardConfigRegistry.ts
 *   3. UNIFIED_CARD_TYPE_KEYS  src/config/cards/cardTypeKeys.ts
 *                           - pinned to CARD_CONFIGS by
 *                             config/cards/__tests__/card-type-keys.test.ts
 *   4. CARD_TITLES          cardTitles.ts
 *   5. CARD_DESCRIPTIONS    cardDescriptions.ts
 *   6. CARD_CATALOG         dashboard/shared/cardCatalog.ts (the "Add Card"
 *                           browse UI; its header comment says "you MUST
 *                           also add it here, otherwise ... users won't be
 *                           able to discover it")
 *   7. CARD_ICONS           cardIcons.ts
 *   8. WIDGET_CARDS         lib/widgets/widgetRegistry.ts (the widget-export
 *                           modal)
 *   9. i18n titles          src/locales/en/cards.json (t(`titles.${type}`))
 *
 * Nothing compares 2-9 against each other or against 1, so the maps drift
 * independently. Live instances at the gate's landing (verified on main
 * 8c102b68):
 *
 *   - agentic_detection_runs has a config, a component, a catalog entry and
 *     an i18n title, but NO component registration in any live domain
 *     registry (its registration survived only in the dead cardRegistry.ai.ts
 *     the knip baseline tolerated until that split was deleted; the live
 *     cardRegistry.aiml.ts now registers it), so adding it from the browse UI
 *     rendered "Unknown card type".
 *   - acmm_balance was removed from the registries in #8426 (the dashboard
 *     loader even filters it from saved layouts) but its CARD_CATALOG row
 *     still advertises it in the browse UI.
 *   - helm_releases is a WIDGET_CARDS entry with a CARD_TITLES row, an icon
 *     and a preview case, but no component registration and no unified
 *     config: the export modal offers a card the dashboard cannot render.
 *   - namespace_analysis / rbac_overview / quality_dashboard keep CARD_TITLES
 *     rows (and icons) for cards that exist nowhere else.
 *
 * This suite derives every map's id set from source (the same
 * readFileSync-with-pin approach cardWiringInvariants.test.ts and
 * card-type-keys.test.ts use) and fails when any map references an id no
 * other map knows, or when the catalog advertises a card no renderer can
 * draw. Deliberate exceptions live in the allowlists below, each with a
 * reason, reviewed like .github/api-surface-parity-allowlist.txt.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join, resolve } from "path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = resolve(__dirname, "../../../..");

function read(relPath: string): string {
  return readFileSync(join(SRC_ROOT, relPath), "utf8");
}

// ── Map derivations ─────────────────────────────────────────────────────────
// Each extractor is pinned to the map's own declaration so a renamed or
// reshaped map fails loudly here instead of silently reading as empty.

function topLevelObjectKeys(text: string, declStart: string): Set<string> {
  const start = text.indexOf(declStart);
  if (start === -1) {
    throw new Error(`cardIdMapsDrift: declaration not found: ${declStart}`);
  }
  // Start the brace walk at the initializer's own `{`, skipping any braces in
  // the declared type (e.g. Record<string, { icon: ... }>).
  const assignIdx = text.indexOf("= {", start);
  if (assignIdx === -1) {
    throw new Error(
      `cardIdMapsDrift: no object initializer after: ${declStart}`,
    );
  }
  const body = text.slice(assignIdx + 2);
  let depth = 0;
  let end = -1;
  for (let i = 0; i < body.length; i++) {
    if (body[i] === "{") depth++;
    else if (body[i] === "}") {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  if (end === -1) {
    throw new Error(`cardIdMapsDrift: unbalanced braces after: ${declStart}`);
  }
  return new Set(
    [...body.slice(0, end).matchAll(/^ {2}'?([a-z][a-z0-9_]*)'?:/gm)].map(
      (m) => m[1],
    ),
  );
}

/** CARD_TITLES / CARD_DESCRIPTIONS: `key: 'value',` rows. */
function mapLiteralKeys(text: string, declStart: string): Set<string> {
  const keys = topLevelObjectKeys(text, declStart);
  if (keys.size === 0) {
    throw new Error(`cardIdMapsDrift: no keys extracted for ${declStart}`);
  }
  return keys;
}

/** CARD_CATALOG: every `{ type: 'x', ... }` row inside the catalog literal. */
function catalogTypeIds(): Set<string> {
  const text = read("src/components/dashboard/shared/cardCatalog.ts");
  const start = text.indexOf("export const CARD_CATALOG");
  const end = text.indexOf("} as const", start);
  if (start === -1 || end === -1) {
    throw new Error("cardIdMapsDrift: CARD_CATALOG declaration not found");
  }
  const ids = new Set(
    [...text.slice(start, end).matchAll(/type: '([a-z][a-z0-9_]*)'/g)].map(
      (m) => m[1],
    ),
  );
  if (ids.size < 100) {
    throw new Error(
      `cardIdMapsDrift: CARD_CATALOG extraction implausibly small (${ids.size} ids)`,
    );
  }
  return ids;
}

/** WIDGET_CARDS: keys of the WIDGET_CARDS literal only (not STATS/TEMPLATES). */
function widgetCardIds(): Set<string> {
  const text = read("src/lib/widgets/widgetRegistry.ts");
  const start = text.indexOf("export const WIDGET_CARDS");
  const end = text.indexOf("export const WIDGET_STATS");
  if (start === -1 || end === -1 || end < start) {
    throw new Error("cardIdMapsDrift: WIDGET_CARDS block not found");
  }
  const ids = new Set(
    [...text.slice(start, end).matchAll(/^ {2}([a-z][a-z0-9_]*): \{/gm)].map(
      (m) => m[1],
    ),
  );
  if (ids.size === 0) {
    throw new Error("cardIdMapsDrift: WIDGET_CARDS extraction empty");
  }
  return ids;
}

/** i18n titles: keys of the `titles` object in the en locale. */
function i18nTitleIds(): Set<string> {
  const parsed = JSON.parse(read("src/locales/en/cards.json")) as {
    titles: Record<string, unknown>;
  };
  if (!parsed.titles || Object.keys(parsed.titles).length === 0) {
    throw new Error("cardIdMapsDrift: en/cards.json has no titles object");
  }
  return new Set(Object.keys(parsed.titles));
}

function manifestIds(): Set<string> {
  const parsed = JSON.parse(
    read("src/components/cards/card-registry-manifest.json"),
  ) as { cardTypes: string[] };
  return new Set(parsed.cardTypes);
}

// ── Derived sets ─────────────────────────────────────────────────────────────

const componentIds = manifestIds();
const configIds = cardTypeKeyIds();
/** UNIFIED_CARD_TYPE_KEYS: a quoted string array, not an object literal. */
function cardTypeKeyIds(): Set<string> {
  const text = read("src/config/cards/cardTypeKeys.ts");
  const start = text.indexOf("export const UNIFIED_CARD_TYPE_KEYS");
  const end = text.indexOf("\n]", start);
  if (start === -1 || end === -1) {
    throw new Error(
      "cardIdMapsDrift: UNIFIED_CARD_TYPE_KEYS declaration not found",
    );
  }
  const ids = new Set(
    [...text.slice(start, end).matchAll(/'([a-z][a-z0-9_]*)'/g)].map(
      (m) => m[1],
    ),
  );
  if (ids.size < 100) {
    throw new Error(
      `cardIdMapsDrift: UNIFIED_CARD_TYPE_KEYS extraction implausibly small (${ids.size})`,
    );
  }
  return ids;
}
const titleIds = mapLiteralKeys(
  read("src/components/cards/cardTitles.ts"),
  "export const CARD_TITLES",
);
const descriptionIds = mapLiteralKeys(
  read("src/components/cards/cardDescriptions.ts"),
  "export const CARD_DESCRIPTIONS",
);
const iconIds = topLevelObjectKeys(
  read("src/components/cards/cardIcons.ts"),
  "export const CARD_ICONS",
);
const catalogIds = catalogTypeIds();
const widgetIds = widgetCardIds();
const i18nIds = i18nTitleIds();

// ── Allowlists (deliberate divergences, each with a reason) ─────────────────

/**
 * dynamic_card is the single generic renderer for runtime-registered custom
 * cards: it is a real component but has no fixed title/description/config of
 * its own (its content is per-user-card).
 */
const RENDERABLE_NO_METADATA = new Set(["dynamic_card"]);

/**
 * Catalog rows that intentionally advertise ids outside the registry:
 *   - custom_query: the suggestion generator's fallback row; the modal
 *     replaces it with the real metric card config at insert time.
 */
const CATALOG_ONLY = new Set(["custom_query"]);

/**
 * Cards rendered by the component registry but deliberately absent from the
 * unified config registry (component-only cards, e.g. benchmark_hero) are NOT
 * listed here: the invariant below compares against the UNION of component
 * and config ids, so component-only cards pass without an entry.
 */

describe("card id-map drift gate", () => {
  it("every map is non-empty (extraction pins)", () => {
    expect(componentIds.size).toBeGreaterThan(100);
    expect(configIds.size).toBeGreaterThan(100);
    expect(titleIds.size).toBeGreaterThan(100);
    expect(descriptionIds.size).toBeGreaterThan(100);
    expect(catalogIds.size).toBeGreaterThan(100);
    expect(iconIds.size).toBeGreaterThan(50);
    expect(widgetIds.size).toBeGreaterThan(5);
    expect(i18nIds.size).toBeGreaterThan(50);
  });

  it("CARD_TITLES rows all point at a known card", () => {
    const known = new Set([...componentIds, ...configIds]);
    const ghost = [...titleIds].filter((id) => !known.has(id));
    expect(ghost, "CARD_TITLES keys with no component and no config").toEqual(
      [],
    );
  });

  it("CARD_DESCRIPTIONS rows all point at a known card", () => {
    const known = new Set([...componentIds, ...configIds]);
    const ghost = [...descriptionIds].filter((id) => !known.has(id));
    expect(
      ghost,
      "CARD_DESCRIPTIONS keys with no component and no config",
    ).toEqual([]);
  });

  it("CARD_ICONS rows all point at a known card", () => {
    const known = new Set([...componentIds, ...configIds]);
    const ghost = [...iconIds].filter((id) => !known.has(id));
    expect(ghost, "CARD_ICONS keys with no component and no config").toEqual(
      [],
    );
  });

  it("every CARD_CATALOG row is renderable (component or unified config)", () => {
    const known = new Set([...componentIds, ...configIds]);
    const ghost = [...catalogIds].filter(
      (id) => !known.has(id) && !CATALOG_ONLY.has(id),
    );
    expect(
      ghost,
      'CARD_CATALOG rows the browse UI offers but no renderer can draw (DashboardCards renders "Unknown card type")',
    ).toEqual([]);
  });

  it("every WIDGET_CARDS entry is renderable", () => {
    const known = new Set([...componentIds, ...configIds]);
    const ghost = [...widgetIds].filter((id) => !known.has(id));
    expect(
      ghost,
      "WIDGET_CARDS entries the export modal offers but no renderer can draw",
    ).toEqual([]);
  });

  it("every unified config id is renderable (component registered)", () => {
    // The inverse direction: a config whose card no renderer can draw
    // passes the loader's hasUnifiedConfig filter and renders "Unknown card
    // type" once placed. dynamic_card is the deliberate exception (the
    // generic renderer IS its component).
    const ghost = [...configIds].filter(
      (id) => !componentIds.has(id) && !RENDERABLE_NO_METADATA.has(id),
    );
    expect(
      ghost,
      "CARD_CONFIGS entries with no registered component (the loader accepts them, then DashboardCards cannot render them)",
    ).toEqual([]);
  });

  it("registered components do not drift out of the i18n title set silently", () => {
    // Advisory-strength invariant: i18n titles lag the registry by design
    // (fallbacks exist: t() falls back to CARD_TITLES, then the raw id), so
    // this does not require parity. It only fails when an i18n title names a
    // card that exists nowhere - a stale translation row.
    const known = new Set([...componentIds, ...configIds]);
    const ghost = [...i18nIds].filter((id) => !known.has(id));
    expect(
      ghost,
      "i18n en/cards.json title keys with no card anywhere",
    ).toEqual([]);
  });
});
