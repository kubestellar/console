# GitHub Activity

## Purpose

The GitHub Activity card shows pull requests, issues, releases, contributors, and repository statistics for one selected repository on the dashboard. Its repository picker lets users save and switch between repositories; it does not aggregate them into an organization or multi-repository view.

## Data Sources

- **Primary hook:** `useGitHubActivity` uses `useCache` to fetch repository details, open and closed pull requests, recent issues, releases, and contributors. It supplies demo data when live data is unavailable.
- **Request path:** The hook calls `/api/github/repos/{owner}/{repo}` and its `/pulls`, `/issues`, `/releases`, and `/contributors` paths. The console's GitHub proxy forwards allowed read-only requests to `api.github.com` server-side. The browser does not call GitHub directly for this card.
- **Token resolution:** The proxy uses the PAT saved in encrypted server-side settings when present, then the server's `FEEDBACK_GITHUB_TOKEN` (or `GITHUB_TOKEN` alias). An admin can save a PAT through the GitHub Token section in Settings, which posts to `/api/github/token`. The card does not read a token from its config or browser localStorage.
- **Limits and access:** The proxy restricts repository requests to its configured allowlist (`GITHUB_PROXY_REPOS`) and applies a per-user limit of 60 outbound requests per minute, with a burst allowance. A proxy `429` is distinct from GitHub's own rate limit. Operators must allow a repository and provide a token with access to it before using a private repository.
- **Support hooks:** `useGitHubRepoSelection` manages the selected and saved repository names; `useCardData` handles search, sorting, and pagination; `useCardLoadingState` reports loading and refresh status to the card wrapper.

## Props / Configuration

| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `config` | `GitHubActivityConfig` | `undefined` | Optional card configuration. The card uses `timeRange` initially. Its repository picker, or the shared CI/CD repository filter, determines the active repository. |
| `config.repos` | `string[]` | `['kubestellar/console']` | Repository list accepted by `useGitHubActivity`; the hook fetches its first entry. The card passes the currently selected repository to the hook. |
| `config.timeRange` | `'7d' \| '30d' \| '90d' \| '1y'` | `'30d'` | Initial time range for displayed activity. |

The `GitHubActivityConfig` type also declares `org`, `mode`, and `token`, but this card does not use them to aggregate repositories or authenticate requests. Do not put a PAT in card configuration. To add a repository, use the card's repository editor and enter `owner/repo`; an operator may also need to update `GITHUB_PROXY_REPOS` on the server.

## UI States

- **Loading:** `GitHubActivitySkeleton` appears while the first request is loading; `useCardLoadingState` also reports refresh activity to the wrapper.
- **Empty:** The card shows a no-results state when the active view or search has no matching items.
- **Error:** A failed proxy request shows an inline error with a retry action and token configuration guidance. The hook can fall back to demo data when live data is unavailable.

## Logic & Patterns

- **Views:** Tabs show pull requests, issues, releases, and contributors. The stats grid summarizes open and merged PRs, open issues, and stars.
- **Filtering and sorting:** The selected time range filters activity before `useCardData` applies search, sorting, and pagination. The repository picker saves repository names and the current selection in localStorage; it never stores a PAT.
- **Repository data:** The hook fetches open and closed PRs separately, removes pull requests from the issues response, and limits the displayed lists. It gets repository stars and other summary data from the repository response.
- **Registration and UI:** The card is registered in `web/src/components/cards/cardRegistry.misc.ts`, with category `ci-cd` and default width 8 in `web/src/config/cards/github-activity.ts`. `GitHubActivity.tsx` imports `CardSearchInput`, `CardControlsRow`, and `CardPaginationFooter` from `lib/cards/CardComponents`.

## Notes (Optional)

- **Token setup:** Use the GitHub Token section in Settings as an admin, or configure `FEEDBACK_GITHUB_TOKEN` on the server. The token is kept server-side. If a repository fails to load, check its `owner/repo` spelling, proxy allowlist, token access, and the proxy response before retrying.
- **Rate limits:** For a proxy `429`, wait and retry; adding a PAT does not bypass the console's per-user limit. GitHub may separately return its own rate-limit response through the proxy.
- **Scope:** Repository selection is supported. Organization aggregation and combined multi-repository activity are not implemented by this card.
