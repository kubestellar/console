// @vitest-environment node
/**
 * @vitest-environment node
 *
 * Tests for console-configuration.mts (GitOps RFC Track 2, #25377). Two
 * concerns:
 *
 * 1. Response shape — the frontend merge in
 *    web/src/lib/consoleConfiguration/clusterDefaults.ts consumes
 *    active/source/dashboards[storageKey]/cards. A regression breaks the
 *    declared-defaults merge on the hosted preview.
 * 2. Parity with deploy/demo/console-configuration-demo.yaml — the manifest
 *    is what a cluster runs, the function is what the preview serves; the
 *    two must carry the same declaration. (The repo-root contract suite
 *    additionally pins the Go/registry wiring.)
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { makeNetlifyRequest, readJson } from "./netlify-handler-helpers";
import handler from "../console-configuration.mts";

const ENDPOINT_PATH = "/api/console-configuration";

interface ConsoleConfigurationResponse {
  active: boolean;
  source?: { name?: string; generation?: number };
  dashboards?: Array<{
    id: string;
    storageKey: string;
    cards: Array<{ id: string; cardType: string; position?: { w: number; h: number } }>;
  }>;
  settings?: Record<string, unknown>;
  missionControl?: Record<string, unknown>;
}

describe("console-configuration response shape", () => {
  it("returns 200 with JSON body", async () => {
    const res = await handler(makeNetlifyRequest(ENDPOINT_PATH));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/application\/json/);
  });

  it("serves an active declaration with source and storage-key-indexed dashboards", async () => {
    const body = await readJson<ConsoleConfigurationResponse>(
      await handler(makeNetlifyRequest(ENDPOINT_PATH)),
    );

    expect(body.active).toBe(true);
    expect(body.source?.name).toBe("console");
    expect(body.dashboards?.length).toBeGreaterThan(0);

    const gitops = body.dashboards?.find((d) => d.id === "gitops");
    expect(gitops).toBeDefined();
    expect(gitops?.storageKey).toBe("kubestellar-unified-gitops-dashboard-v2");
    expect(gitops?.cards.length).toBeGreaterThan(0);
    for (const card of gitops?.cards ?? []) {
      expect(card.id).toBeTruthy();
      expect(card.cardType).toBeTruthy();
      expect(card.position?.w).toBeGreaterThanOrEqual(3);
      expect(card.position?.h).toBeGreaterThanOrEqual(1);
    }
  });

  it("rejects non-GET methods", async () => {
    const res = await handler(
      new Request(`https://example.test${ENDPOINT_PATH}`, { method: "POST" }),
    );
    expect(res.status).toBe(405);
  });
});

describe("parity with the demo manifest", () => {
  /** The demo declaration every preview serves must match the manifest a
   * cluster runs (deploy/demo/console-configuration-demo.yaml). */
  function readManifest(): string {
    return readFileSync(
      resolve(__dirname, "../../../../deploy/demo/console-configuration-demo.yaml"),
      "utf8",
    );
  }

  async function readServedBody(): Promise<ConsoleConfigurationResponse> {
    return readJson<ConsoleConfigurationResponse>(
      await handler(makeNetlifyRequest(ENDPOINT_PATH)),
    );
  }

  it("serves the same card types as the manifest", async () => {
    const manifest = readManifest();
    const body = await readServedBody();

    const manifestCardTypes = [...manifest.matchAll(/cardType: (\S+)/g)].map((m) => m[1]);
    const servedCardTypes = (body.dashboards ?? []).flatMap((d) => d.cards.map((c) => c.cardType));
    expect(servedCardTypes.sort()).toEqual([...new Set(manifestCardTypes)].sort());
  });

  it("serves the same settings keys as the manifest", async () => {
    const manifest = readManifest();
    const body = await readServedBody();

    const settingsBlock = manifest.slice(
      manifest.indexOf("  settings:"),
      manifest.indexOf("  missionControl:"),
    );
    const manifestKeys = [...settingsBlock.matchAll(/^ {4}(\w+):/gm)].map((m) => m[1]);
    expect(Object.keys(body.settings ?? {}).sort()).toEqual(manifestKeys.sort());
  });

  it("serves the same mission control keys as the manifest", async () => {
    const manifest = readManifest();
    const body = await readServedBody();

    const missionBlock = manifest.slice(manifest.indexOf("  missionControl:"));
    const manifestKeys = [...missionBlock.matchAll(/^ {4}(\w+):/gm)].map((m) => m[1]);
    expect(Object.keys(body.missionControl ?? {}).sort()).toEqual(manifestKeys.sort());
  });
});
