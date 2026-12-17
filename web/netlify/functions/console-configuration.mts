/**
 * /api/console-configuration Netlify Function — serves the same JSON shape
 * as the Go backend's GET /api/console-configuration
 * (pkg/api/handlers/consoleconfig), so the frontend's cluster-defaults
 * merge (web/src/lib/consoleConfiguration.ts) works identically on
 * console.kubestellar.io, preview deploys, and local dev.
 *
 * On Netlify there is no cluster and no reconciler, so this function
 * serves the checked-in demo declaration
 * (deploy/demo/consoleconfiguration-demo.yaml, the unified demo skeleton
 * manifest the contract's Phase 2 exit criterion names): the static
 * snapshot a fresh browser would see if that declaration were applied to
 * a live cluster. The Go route serves the reconciler's resolved
 * snapshot instead; both carry hasActiveDeclaration=true with the same
 * field names, and the parity test in __tests__/console-configuration.test.ts
 * holds the two shapes together.
 *
 * CORS: uses the project-wide allowlist via _shared/cors (same as every
 * other console-consumed function; see _shared/cors.ts for the OWASP ZAP
 * rationale).
 */
import { buildCorsHeaders, handlePreflight } from "./_shared/cors";

const CORS_OPTIONS = { methods: "GET, OPTIONS" };

/** Mirrors the Go route's response struct
 * (pkg/api/handlers/consoleconfig). KEEP IN SYNC — the parity test
 * catches drift. */
const DEMO_RESPONSE = {
  hasActiveDeclaration: true,
  dashboards: {
    gitops: {
      id: "gitops",
      cards: [
        {
          id: "gitops-flux-status",
          cardType: "flux_status",
          position: { w: 6, h: 3, x: 0, y: 0 },
        },
        {
          id: "gitops-argocd-applications",
          cardType: "argocd_applications",
          position: { w: 6, h: 3, x: 6, y: 0 },
        },
        {
          id: "gitops-gitops-drift",
          cardType: "gitops_drift",
          position: { w: 6, h: 3, x: 0, y: 3 },
        },
        {
          id: "gitops-argocd-health",
          cardType: "argocd_health",
          position: { w: 6, h: 3, x: 6, y: 3 },
        },
      ],
    },
  },
  presets: {
    acmm: { id: "acmm", enabled: true, pinned: false },
  },
  settings: {
    theme: "dark",
    aiMode: "assistant",
    defaultDashboard: "gitops",
    tourCompleted: false,
    refreshIntervalSeconds: 30,
  },
  missionControl: {
    groupByController: true,
    showSyncState: true,
  },
  sourceName: "console",
  sourceGeneration: 1,
};

export default async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return handlePreflight(req, CORS_OPTIONS);
  }

  if (req.method !== "GET") {
    return new Response(JSON.stringify({ error: "method not allowed" }), {
      status: 405,
      headers: {
        "Content-Type": "application/json",
        Allow: "GET, OPTIONS",
        ...buildCorsHeaders(req, CORS_OPTIONS),
      },
    });
  }

  return new Response(JSON.stringify(DEMO_RESPONSE), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=60, s-maxage=300",
      ...buildCorsHeaders(req, CORS_OPTIONS),
    },
  });
};
