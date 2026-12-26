/**
 * LLM-d card chunk split (issue #25883).
 *
 * The cards-aiml-llmd chunk grew past the 300KB Auto-QA threshold (407KB at
 * run 49661930105) because its cards' framer-motion imports had no second
 * output chunk to share the motion modules with, so rolldown inlined all 263
 * motion modules into the card chunk. vite.config.ts now splits the folder
 * into its two independent card families (monitoring and benchmark); both
 * import framer-motion, so the motion modules materialize as motion-vendor
 * and each family chunk stays under the threshold.
 *
 * The vite rules alone were not enough: while both card registries loaded
 * the single llmd/index.ts barrel through one dynamic import, rolldown kept
 * that barrel's whole static subtree in a single async chunk (perf run
 * 49717127223: 329 modules, 385 KB in cards-aiml-llmd) regardless of the
 * rules. The registries now import the two family entry modules
 * (llmd/monitor.ts and llmd/bench.ts) directly, so each family's subtree
 * forms its own async chunk.
 *
 * This suite pins the split configuration so it cannot silently regress:
 * the two rules must exist, must not both match any file in the folder
 * (the first match wins, so an overlap would silently re-merge families),
 * every non-test file must be claimed by one of the three llmd rules, and
 * the registries must load the family entries instead of the folder barrel.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "fs";
import { resolve, join } from "path";

const webRoot = resolve(__dirname, "..");
const viteConfig = readFileSync(
  resolve(__dirname, "../../vite.config.ts"),
  "utf-8",
);

function ruleNeedles(chunkName: string): string[] {
  const m = viteConfig.match(
    new RegExp(`\\['${chunkName}', \\[([^\\]]*)\\]\\]`),
  );
  expect(
    m,
    `manualChunks rule '${chunkName}' must exist in vite.config.ts`,
  ).toBeTruthy();
  return [...m![1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
}

/** Collect every non-test source file under components/cards/llmd. */
function llmdFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        if (entry !== "__tests__") walk(full);
        continue;
      }
      if (/\.(ts|tsx)$/.test(entry) && !/\.test\./.test(entry)) {
        out.push("/src/" + full.slice(webRoot.length + 1).replace(/\\/g, "/"));
      }
    }
  };
  walk(join(webRoot, "components", "cards", "llmd"));
  return out;
}

describe("llmd chunk split", () => {
  const monitor = ruleNeedles("cards-aiml-llmd-monitor");
  const bench = ruleNeedles("cards-aiml-llmd-bench");

  it("splits the folder into a monitoring family and a benchmark family", () => {
    expect(monitor.length).toBeGreaterThan(0);
    expect(bench.length).toBeGreaterThan(0);
    // The monitoring rule must own the flow/KV-cache/EPP files, the benchmark
    // rule the nightly/benchmark dashboard files.
    expect(monitor.some((n) => n.includes("LLMdFlow"))).toBe(true);
    expect(monitor.some((n) => n.includes("KVCacheMonitor"))).toBe(true);
    expect(monitor.some((n) => n.includes("epp-routing/"))).toBe(true);
    expect(bench.some((n) => n.includes("Benchmark"))).toBe(true);
    expect(bench.some((n) => n.includes("NightlyE2E"))).toBe(true);
    expect(bench.some((n) => n.includes("ParetoFrontier"))).toBe(true);
  });

  it("has no file matched by both rules (first match wins, overlap would re-merge)", () => {
    const overlaps = llmdFiles().filter(
      (f) =>
        monitor.some((n) => f.startsWith(n)) &&
        bench.some((n) => f.startsWith(n)),
    );
    expect(
      overlaps,
      `files matched by both llmd rules: ${overlaps.join(", ")}`,
    ).toEqual([]);
  });

  it("claims every llmd source file by exactly one of the three rules", () => {
    const catchAll = "/src/components/cards/llmd/";
    const uncovered = llmdFiles().filter(
      (f) =>
        !monitor.some((n) => f.startsWith(n)) &&
        !bench.some((n) => f.startsWith(n)) &&
        !f.startsWith(catchAll),
    );
    // Everything is under the folder, so this can only fail if a needle points
    // outside it; kept as a guard for future rule edits.
    expect(uncovered).toEqual([]);
    // Any future file that matches neither family falls to the cards-aiml-llmd
    // catch-all; pin that it still exists and comes last.
    const monitorIdx = viteConfig.indexOf("['cards-aiml-llmd-monitor'");
    const benchIdx = viteConfig.indexOf("['cards-aiml-llmd-bench'");
    const catchAllIdx = viteConfig.indexOf("['cards-aiml-llmd', [");
    expect(catchAllIdx).toBeGreaterThan(monitorIdx);
    expect(catchAllIdx).toBeGreaterThan(benchIdx);
  });

  it("names the two family entry modules after their family rules", () => {
    // monitor.ts and bench.ts are the async chunk entries the registries
    // import; if either fell through to the cards-aiml-llmd catch-all, both
    // families would share one manual chunk name and merge back into a
    // single chunk.
    expect(
      monitor.some((n) => n === "/src/components/cards/llmd/monitor"),
    ).toBe(true);
    expect(bench.some((n) => n === "/src/components/cards/llmd/bench")).toBe(
      true,
    );
  });

  it("has family entry modules exporting the cards their family rule claims", () => {
    const monitorEntry = readFileSync(
      resolve(__dirname, "../components/cards/llmd/monitor.ts"),
      "utf-8",
    );
    const benchEntry = readFileSync(
      resolve(__dirname, "../components/cards/llmd/bench.ts"),
      "utf-8",
    );
    // The monitoring family entry owns the flow/KV-cache/EPP/PD/insights cards.
    for (const name of [
      "LLMdFlow",
      "KVCacheMonitor",
      "EPPRouting",
      "EPPHealthCard",
      "ModelEndpointHealthCard",
      "PDDisaggregation",
      "LLMdAIInsights",
      "LLMdConfigurator",
    ]) {
      expect(monitorEntry, `monitor.ts must export ${name}`).toContain(
        `export { ${name} }`,
      );
    }
    // The benchmark family entry owns the nightly/benchmark dashboard cards.
    for (const name of [
      "NightlyE2EStatus",
      "BenchmarkHero",
      "ParetoFrontier",
      "HardwareLeaderboard",
      "LatencyBreakdown",
      "ThroughputComparison",
      "PerformanceTimeline",
      "ResourceUtilization",
    ]) {
      expect(benchEntry, `bench.ts must export ${name}`).toContain(
        `export { ${name} }`,
      );
    }
  });

  it("loads the family entries, never the whole-folder barrel, from the registries", () => {
    // While a registry dynamic-imports llmd/index.ts, rolldown keeps the
    // barrel's whole static subtree in one async chunk no matter what the
    // vite rules say (perf run 49717127223). Every registry that loads llmd
    // cards must load the family entry modules instead. The dead
    // cardRegistry.ai.ts split was removed (its llmd rows duplicated
    // cardRegistry.aiml.ts's, which carries the live registration), so this
    // walk enumerates the live domain registries that reference the family
    // entries rather than naming files by hand.
    const registries = readdirSync(join(__dirname, "../components/cards"))
      .filter((name) =>
        /^cardRegistry\.(core|compliance|multiTenancy|observability|aiml|gitops|misc|quantum)\.ts$/.test(
          name,
        ),
      )
      .filter((name) => {
        const source = readFileSync(
          join(__dirname, "../components/cards", name),
          "utf-8",
        );
        return source.includes("llmd/monitor") || source.includes("llmd/bench");
      });
    expect(
      registries,
      "cardRegistry.aiml.ts must load the llmd family entries (lost them?)",
    ).toContain("cardRegistry.aiml.ts");
    for (const registry of registries) {
      const source = readFileSync(
        resolve(__dirname, "../components/cards", registry),
        "utf-8",
      );
      expect(
        source,
        `${registry} must not import the llmd folder barrel`,
      ).not.toContain("import('./llmd')");
      expect(
        source,
        `${registry} must import the monitoring family entry`,
      ).toContain("import('./llmd/monitor')");
      expect(
        source,
        `${registry} must import the benchmark family entry`,
      ).toContain("import('./llmd/bench')");
    }
  });
});
