// @vitest-environment node
/**
 * @vitest-environment node
 *
 * Tests for console-configuration.mts. Three concerns:
 *
 * 1. Response shape — the frontend cluster-defaults merge
 *    (web/src/lib/consoleConfiguration.ts) consumes specific keys
 *    (hasActiveDeclaration, dashboards, presets, settings,
 *    missionControl). A regression in any of them breaks the merge on
 *    console.kubestellar.io.
 * 2. Parity with the Go route — the wire contract lives in
 *    pkg/api/handlers/consoleconfig/consoleconfig.go; this test reads
 *    that file and asserts the JSON tags the .mts response uses all
 *    exist on the Go side, so the two twins cannot drift.
 * 3. Demo declaration parity — the served snapshot mirrors
 *    deploy/demo/consoleconfiguration-demo.yaml; the test parses the
 *    manifest and checks the dashboard/preset/settings defaults agree.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { makeNetlifyRequest, readJson } from "./netlify-handler-helpers";
import handler from "../console-configuration.mts";

const PATH = "/api/console-configuration";

interface ConsoleConfigurationResponse {
  hasActiveDeclaration: boolean;
  dashboards: Record<string, { id: string; cards: Array<{ id: string; cardType: string; position: { w: number; h: number } }> }>;
  presets: Record<string, { id: string; enabled: boolean; pinned?: boolean }>;
  settings: {
    theme?: string;
    aiMode?: string;
    defaultDashboard?: string;
    tourCompleted?: boolean;
    refreshIntervalSeconds?: number;
  };
  missionControl: { groupByController?: boolean; showSyncState?: boolean };
  sourceName: string;
  sourceGeneration: number;
}

describe("console-configuration response shape", () => {
  it("returns 200 with JSON body on GET", async () => {
    const res = await handler(makeNetlifyRequest(PATH));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/application\/json/);
  });

  it("rejects non-GET methods with 405", async () => {
    const res = await handler(new Request("https://example.test" + PATH, { method: "POST" }));
    expect(res.status).toBe(405);
  });

  it("hasActiveDeclaration true (demo declaration is active on Netlify)", async () => {
    const res = await handler(makeNetlifyRequest(PATH));
    const body = await readJson<ConsoleConfigurationResponse>(res);
    expect(body.hasActiveDeclaration).toBe(true);
  });

  it("serves the gitops dashboard default with card placements", async () => {
    const res = await handler(makeNetlifyRequest(PATH));
    const body = await readJson<ConsoleConfigurationResponse>(res);
    expect(body.dashboards.gitops).toBeDefined();
    expect(body.dashboards.gitops.id).toBe("gitops");
    expect(body.dashboards.gitops.cards.length).toBeGreaterThan(0);
    for (const card of body.dashboards.gitops.cards) {
      expect(card.cardType).toMatch(/^[a-z0-9_]+$/);
      expect(card.position.w).toBeGreaterThan(0);
      expect(card.position.h).toBeGreaterThan(0);
    }
  });

  it("serves first-visit settings defaults (theme, aiMode, defaultDashboard, tour, refresh)", async () => {
    const res = await handler(makeNetlifyRequest(PATH));
    const body = await readJson<ConsoleConfigurationResponse>(res);
    expect(typeof body.settings.theme).toBe("string");
    expect(typeof body.settings.aiMode).toBe("string");
    expect(typeof body.settings.defaultDashboard).toBe("string");
    expect(typeof body.settings.tourCompleted).toBe("boolean");
    expect(typeof body.settings.refreshIntervalSeconds).toBe("number");
  });

  it("carries source attribution (sourceName, sourceGeneration)", async () => {
    const res = await handler(makeNetlifyRequest(PATH));
    const body = await readJson<ConsoleConfigurationResponse>(res);
    expect(body.sourceName).toBe("console");
    expect(body.sourceGeneration).toBeGreaterThan(0);
  });
});

describe("parity with the Go route", () => {
  const goSource = readFileSync(
    resolve(__dirname, "../../../../pkg/api/handlers/consoleconfig/consoleconfig.go"),
    "utf-8",
  );

  it("every JSON key the .mts response uses exists as a Go json tag", () => {
    // The Go response struct is the wire contract; if a tag is renamed
    // there, this twin silently serves a key nobody reads.
    const requiredTags = [
      "hasActiveDeclaration",
      "dashboards",
      "presets",
      "settings",
      "missionControl",
      "sourceName",
      "sourceGeneration",
      "appliedAt",
      "storageKeyOverride",
      "cardType",
      "defaultDashboard",
      "tourCompleted",
      "refreshIntervalSeconds",
      "groupByController",
      "showSyncState",
    ];
    for (const tag of requiredTags) {
      expect(goSource).toContain(`json:"${tag}`);
    }
  });

  it("Go route registers the same path this function serves", () => {
    const routesSource = readFileSync(
      resolve(__dirname, "../../../../pkg/api/routes_gitops.go"),
      "utf-8",
    );
    expect(routesSource).toContain('"/console-configuration"');
  });
});

describe("parity with the demo declaration manifest", () => {
  it("serves the manifest's dashboard, preset and settings defaults", async () => {
    const manifest = readFileSync(
      resolve(__dirname, "../../../../deploy/demo/consoleconfiguration-demo.yaml"),
      "utf-8",
    );
    const res = await handler(makeNetlifyRequest(PATH));
    const body = await readJson<ConsoleConfigurationResponse>(res);

    // Dashboard ids in the manifest appear in the response.
    expect(manifest).toContain("id: gitops");
    expect(body.dashboards.gitops).toBeDefined();

    // Preset entries in the manifest appear in the response.
    expect(manifest).toContain("id: acmm");
    expect(body.presets.acmm).toBeDefined();
    expect(body.presets.acmm.enabled).toBe(true);

    // Settings defaults agree with the manifest's declared values.
    expect(manifest).toContain(`defaultDashboard: ${body.settings.defaultDashboard}`);
    expect(manifest).toContain(`theme: ${body.settings.theme}`);
  });
});
