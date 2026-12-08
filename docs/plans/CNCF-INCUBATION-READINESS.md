# CNCF Incubation Readiness

> **Status**: Active checklist — refreshed 2026-12-08
> **Scope**: KubeStellar Console (a subproject of KubeStellar, CNCF Sandbox) applying for CNCF Incubating
> **Source of criteria**: the CNCF TOC's incubation application template (`cncf/toc`, `.github/ISSUE_TEMPLATE/template-incubation-application.md`) and the [adopter definition FAQ](https://github.com/cncf/toc/blob/main/FAQ.md)
> **Purpose**: one place that answers, criterion by criterion, where Console stands today, what evidence exists, and which issue tracks the remaining work. This is the durable successor to the closed tracker #4072, updated for post-v0.4.0 reality.

---

## How to read this document

Each row cites the criterion as the CNCF template states it, records the current Console status, and links the tracker that owns any remaining work. Status values:

- ✅ **Ready** — evidence exists today and is linkable
- 🟡 **In progress** — a tracker exists and work is underway
- ⚠️ **At risk** — the criterion is currently unmet or strained, with or without a tracker

The application should not be filed while any **required** row is ⚠️ without a dated plan. This document records state; it does not make rulings — roster and governance decisions belong to the Maintainer Committee.

## Adoption (required)

| Criterion | Status | Evidence / tracker |
| --- | --- | --- |
| Publicly documented list of adopters, which may indicate adoption level | ✅ | `ADOPTERS.md`: 13 install-mission entries plus depth-tier tables (Production / Development / Evaluation) |
| Used in appropriate capacity by ≥3 independent direct or transitive adopters | ⚠️ | The 13 adopter entries are install-mission (integration-verified) adopters; the tier tables are empty. The CNCF adopter definition asks for organizations that *use* the project, not organizations whose project has an install mission. Tracker: #25542 (the campaign outcome; the rendered 12-thread messages are on `main` at `docs/outreach/campaign-25476-messages.md` awaiting maintainer posting). Succession: #25280 closed on the preparation merge #25285, its successor #25476 closed the same way on the messages-file merge #25534, so #25542 is the outcome tracker |
| 5-7 adopter interviews submitted via the CNCF questionnaire before due-diligence assignment | ⚠️ | No interviews exist; this is owner-run outreach after the depth-tier table populates. Depends on #25542 outcomes |
| TOC verification of adopters | — | TOC-side; follows the interview submissions |

## Governance and maintainers (required)

| Criterion | Status | Evidence / tracker |
| --- | --- | --- |
| Clear and discoverable project governance documentation | ✅ | `GOVERNANCE.md` defers to `GOVERNANCE-CONSOLE.md` in `kubestellar/kubestellar`; values, committee, ladder, and decision-making are documented |
| Governance is up to date with actual project activities | ⚠️ | The governing doc's Current Maintainers table lists one maintainer while `OWNERS` and `SECURITY_CONTACTS` list four; three of the four have had no console participation since April-June 2026. Tracker: #25304 |
| Governance documents vendor-neutrality of project direction | ⚠️ | Documented in the governing doc, but the active-maintainer roster is currently one person at one organization. Tracker: #25304 |
| Decision-making on leadership, contribution acceptance, CNCF requests, and governance changes documented | ✅ | Governing doc sections: Maintainer Committee, Decision-Making, Amendments |
| Roles/sub-teams assigned, onboarded, and removed (e.g. Security Response Team) | ✅ | Governing doc: Security Response Team section; `SECURITY_CONTACTS` |
| Complete maintainer lifecycle (roles, onboarding, offboarding, emeritus) | ⚠️ | Onboarding and removal are documented; no emeritus status exists, and no process runs the inactivity check. Tracker: #25304 |
| Demonstrated use of the maintainer lifecycle with outcomes | ⚠️ | Additions happened (April 2026: eeshaanSA #4334, nupurshivani #4583) but no offboarding or emeritus outcome has ever been exercised. Tracker: #25304 |
| Maintainer affiliations current, with a 30-day update policy | ⚠️ | Affiliations appear in the closed tracker #4072 but not in the governing doc's maintainer table; no 30-day policy is written down. Tracker: #25304 |
| Complete maintainer list: names, contacts, domain, affiliation | ⚠️ | Split across the governing doc (incomplete) and `OWNERS` (no affiliations). Tracker: #25304 |
| A number of active maintainers appropriate to the project's size and scope | ⚠️ | One active maintainer for a repository merging 266 PRs in 30 days. Tracker: #25304 |
| Code and doc ownership in GitHub matches documented governance roles | ⚠️ | `OWNERS` (4 approvers) contradicts the governing doc (1 maintainer). Tracker: #25304 |
| Code of Conduct adopted and cross-linked | ✅ | `CODE_OF_CONDUCT.md`; cross-linked from governance docs |
| Subprojects listed | ✅ | Console is itself a subproject of KubeStellar; the governing doc lists the subproject family |

## Contributors and community (required)

| Criterion | Status | Evidence / tracker |
| --- | --- | --- |
| Contributor ladder with multiple roles | ✅ | KubeStellar Contributor Ladder with Console-specific roles (Contributor, Org Member, Reviewer, Maintainer); monthly review record in `docs/COMMUNITY.md` since 2026-12-04 |
| Clearly defined process to submit issues or changes | ✅ | `CONTRIBUTING.md`, `docs/README.md` |
| ≥1 public communications channel | ✅ | #kubestellar-dev Slack, dev mailing list |
| All communication channels listed, non-public ones justified | 🟡 | `docs/COMMUNITY.md` lists the channels; the non-public list and justification is not called out separately |
| Up-to-date public meeting scheduler / CNCF calendar integration | 🟡 | `docs/COMMUNITY.md` describes community calls; CNCF calendar integration unverified |
| Documentation of how to contribute | ✅ | `CONTRIBUTING.md` + `CLAUDE.md` + docs index |
| Contributor activity and recruitment demonstrated | 🟡 | ~13 distinct human authors in the last 30 days (one 66-PR contributor plus recurring and first-time authors); the bot share of merges remains high. Trackers: #25234 (triage SLA), ladder-review record for advancement |

## Adoption evidence and metrics (required)

| Criterion | Status | Evidence / tracker |
| --- | --- | --- |
| Production-quality usage metrics where applicable | 🟡 | `docs/ADOPTION-METRICS.md`: 15 public-API fields collected and dated by `scripts/collect-adoption-metrics.mjs` (first snapshot 2026-12-05); the GA4 collector arm (`scripts/collect-adoption-metrics-ga4.mjs`, #25328) and the Dashboard Engagement emitters (#25356) have landed, but no workflow runs the collector, so every GA4-defined field is still `_TBD_`. 71 `_TBD_` fields remain: the GA4-defined ones (unblockable by the monthly workflow #25288's folded spec carries) plus the owner-access ones (community channels, telemetry, distribution matrix, token-gated registry counts). Trackers: #25288 (monthly schedule + first run) |

## Engineering principles (required)

| Criterion | Status | Evidence / tracker |
| --- | --- | --- |
| Established and documented principles | ✅ | Architecture docs, test-coverage architecture, AI quality-assurance model in `docs/` |
| Versioning scheme, roadmap, and history of releases | ✅ | v0.4.0 released 2026-12-05; nightly/weekly/production channels documented in `docs/SUPPORT.md`; `ROADMAP.md` maintained |
| Security: 3rd-party security audit | ⚠️ | No audit requested; two earlier trackers (#17585, #18207) closed without the request being made. Scope inventory for the request: Go backend (`pkg/`), web frontend (`web/`), Netlify Functions (`web/netlify/functions/`), kc-agent (`pkg/agent/`), workflow surface (`.github/workflows/`), with `docs/security/SELF-ASSESSMENT.md` as the self-assessment artifact. Tracker: #25297 (owner action: open the CNCF audit request) |
| Security: self-assessment current with the feature surface | ✅ | `docs/security/SELF-ASSESSMENT.md` refreshed 2026-12-06 (PR #25374): the December 2026 scope refresh added the v0.4 actors and trust boundaries (Drasi connections, kagenti A2A client, llm-d EPP cards) and the Google Analytics 4 data flow, so the assessment now covers the feature surface an audit would examine; the TAG-Security review (April 2026) predates this scope |
| OpenSSF best-practices badge | ✅ | Silver (100%) — bestpractices.dev project 12343 |
| Public builds and CI | ✅ | 12-shard coverage, nightly E2E, CodeQL, Scorecard in `.github/workflows/` |

## Suggested (not blocking, but reviewed)

| Criterion | Status | Evidence / tracker |
| --- | --- | --- |
| Governance Review completed before application | — | Not started; would be run by CNCF TAG Contributor Strategy on request |
| Governance iterated as experience accrues | 🟡 | Governing doc created 2026-07-02, touched once since (link fix); the ladder review (2026-12-04) is the first iteration signal |
| TAG engagement on technical architecture | ✅ | TAG-Security demo and self-assessment review, April 2026 (cncf/toc#2106) |

## Critical path

The binding gates in dependency order:

1. **Maintainer bench** (#25304) — currently at risk on six required governance criteria at once; every other governance row resolves through it.
2. **Adopter depth** (#25542) — the follow-up template, thread table, and the 12 rendered per-thread messages have landed (`docs/outreach/adopter-tier-followup-template.md`, `docs/outreach/campaign-25476-messages.md`); the posting on the 12 engagement threads is a human action and has not happened, so the tier tables are still empty. They must carry ≥3 independent adopters using Console (not install missions), and 5-7 interview candidates must exist before due diligence. (#25280 tracked the preparation half and closed on #25285's merge; #25476 tracked the outcome and closed on the messages-file merge #25534's closing keyword; #25542 is the successor tracker for the outcome.)
3. **Adoption metrics fill** (#25288) — the monthly workflow that runs the landed GA4 collector (spec folded in that tracker; needs a workflows-capable lane), its first run, and the owner-access fields.
4. **Third-party security audit** (#25297) — owner action to request; scheduled quarters ahead, so it must be requested before the other gates close, not after.
5. **Contributor onboarding** (#25234) — the SLA automation the RFC specifies.

Items 2-5 already have trackers; item 1 was untracked until #25304. The application window is not a date on the roadmap — it is the day the last ⚠️ in this document resolves.

## Relationship to the roadmap

`ROADMAP.md` Near-Term names the same gates (adoption metrics, adopters program, contributor onboarding) plus the CNCF incubation preparation line in Mid-Term. This document is the criterion-level view beneath that line: where the roadmap says what to do, this says how a CNCF reviewer will check it. Update this document whenever a tracker it cites closes or a status changes; the date in the header records the last refresh.

## Non-goals

- This document does not decide maintainer roster questions (#25304 carries the owner ruling).
- It does not collect metrics; `docs/ADOPTION-METRICS.md` and its collector do that.
- It does not replace the CNCF application itself — the application is filed by project leadership in `cncf/toc`.
