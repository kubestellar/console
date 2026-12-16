/**
 * /api/console-configuration Netlify Function — serves the demo
 * ConsoleConfiguration declaration in the same JSON shape as the Go
 * backend's GET /api/console-configuration (pkg/consoleconfig/served.go,
 * GitOps RFC Track 2 #25377).
 *
 * On console.kubestellar.io the Go backend is not deployed — only the
 * static frontend + Netlify Functions exist. The cluster-backed route
 * serves the reconciler's resolved snapshot in a real deployment; this
 * function serves the checked-in demo declaration
 * (deploy/demo/console-configuration-demo.yaml) so the declarative surface
 * is demonstrable on the hosted preview without a live GitOps toolchain.
 *
 * KEEP IN SYNC with deploy/demo/console-configuration-demo.yaml — the
 * contract suite (scripts/__tests__/consoleconfiguration-crd-contract.test.mjs)
 * fails when the two drift apart.
 *
 * Contract rule 1: everything served here is a cluster-wide DEFAULT. The
 * frontend merges it under browser-local preferences; nothing here is
 * user-scoped and no per-user store is written.
 */
import { buildCorsHeaders, handlePreflight } from "./_shared/cors";

const CORS_OPTIONS = { methods: "GET, OPTIONS" };

/** Mirrors pkg/consoleconfig's APISnapshot shape with the demo declaration's
 * content (dashboard id → the gitops dashboard's per-browser storage key). */
const DEMO_DECLARATION = {
  active: true,
  source: {
    name: "console",
    generation: 1,
    appliedAt: "2026-12-16T00:00:00Z",
  },
  dashboards: [
    {
      id: "gitops",
      storageKey: "kubestellar-unified-gitops-dashboard-v2",
      cards: [
        {
          id: "demo-gitops-drift",
          cardType: "gitops_drift",
          position: { w: 6, h: 3 },
        },
        {
          id: "demo-gitops-flux",
          cardType: "flux_status",
          title: "Flux CD",
          position: { w: 6, h: 3 },
        },
        {
          id: "demo-gitops-argocd",
          cardType: "argocd_applications",
          title: "ArgoCD Applications",
          position: { w: 6, h: 4 },
        },
      ],
    },
  ],
  settings: {
    defaultDashboard: "gitops",
    tourCompleted: true,
    refreshIntervalSeconds: 30,
  },
  missionControl: {
    groupByController: true,
    showSyncState: true,
  },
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

  return new Response(JSON.stringify(DEMO_DECLARATION), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=60, s-maxage=300",
      ...buildCorsHeaders(req, CORS_OPTIONS),
    },
  });
};
