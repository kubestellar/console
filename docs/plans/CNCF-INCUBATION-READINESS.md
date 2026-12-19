# CNCF Incubation Readiness

> **Status**: Active checklist - refreshed 2026-12-19 (GTR row and gate 4: questionnaire drafted)
> **Scope**: KubeStellar Console (a subproject of KubeStellar, CNCF Sandbox) applying for CNCF Incubating
> **Source of criteria**: the CNCF incubation application template (`cncf/incubation`, `.github/ISSUE_TEMPLATE/template-incubation-application.md`, since the 2026-12-01 move from `cncf/toc`) and the [adopter definition FAQ](https://github.com/cncf/toc/blob/main/FAQ.md)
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
| Used in appropriate capacity by ≥3 independent direct or transitive adopters | ⚠️ | The 13 adopter entries are install-mission (integration-verified) adopters; the tier tables are empty. The CNCF adopter definition asks for organizations that *use* the project, not organizations whose project has an install mission. The depth-tier follow-up campaign is **prepared but declined for now**: the 12 rendered per-thread messages are on `main` (`docs/outreach/campaign-25476-messages.md`), and the maintainer closed its outcome tracker #25542 **not-planned** on 2026-12-08 with the ruling "re-propose with the incident or the repeated instances it would have prevented" — so the gate has no open tracker and no executed outreach. The succession chain #25280 → #25476 → #25542 ended in a deliberate decline, not a dead link: posting the campaign is a maintainer action and re-proposing it needs the evidence the ruling named. Refresher: #25808 |
| 5-7 adopter interviews submitted via the CNCF questionnaire before due-diligence assignment | ⚠️ | No interviews exist; this is owner-run outreach after the depth-tier table populates. Depends on the depth-tier campaign being re-approved (see the row above: #25542 closed not-planned, 2026-12-08) |
| TOC verification of adopters | — | TOC-side; follows the interview submissions |

## Governance and maintainers (required)

| Criterion | Status | Evidence / tracker |
| --- | --- | --- |
| Clear and discoverable project governance documentation | ✅ | `GOVERNANCE.md` defers to `GOVERNANCE-CONSOLE.md` in `kubestellar/kubestellar`; values, committee, ladder, and decision-making are documented |
| Governance is up to date with actual project activities | ✅ | Reconciled 2026-12-08 (PR #25537, the issue #25304 ruling): the governing doc's Current Maintainers table, `OWNERS`, `SECURITY_CONTACTS`, `MAINTAINERS.md`, and the on-call schedule now all list @clubanderson as the one active maintainer, with the three dormant maintainers (MikeSpreitzer, eeshaanSA, nupurshivani) recorded as emeritus in `docs/COMMUNITY.md` with dormancy evidence and a reactivation path |
| Governance documents vendor-neutrality of project direction | 🟡 | Documented in the governing doc, and the roster is now *consistent* rather than contradictory (one maintainer, honestly recorded, post-#25537). The remaining strain is depth: the active roster is one person at one organization for a repository merging ~518 PRs in 30 days (948 commits; re-measured 2026-12-15 on `main`). The ladder review (`docs/COMMUNITY.md`, monthly) is the recruitment mechanism |
| Decision-making on leadership, contribution acceptance, CNCF requests, and governance changes documented | ✅ | Governing doc sections: Maintainer Committee, Decision-Making, Amendments |
| Roles/sub-teams assigned, onboarded, and removed (e.g. Security Response Team) | ✅ | Governing doc: Security Response Team section; `SECURITY_CONTACTS` |
| Complete maintainer lifecycle (roles, onboarding, offboarding, emeritus) | ✅ | Complete since 2026-12-08 (PR #25537): the emeritus role exists (`docs/COMMUNITY.md` "Emeritus maintainers", with dormancy evidence and a re-confirmation reactivation path), and the monthly ladder review now runs the dormancy check over maintainers and reviewers as its downward half |
| Demonstrated use of the maintainer lifecycle with outcomes | ✅ | Exercised 2026-12-08: three dormant maintainers moved to emeritus with per-person dormancy evidence recorded (`docs/COMMUNITY.md` December 2026 addendum), the first emeritus outcome in the project's history — no removal was needed, the reactivation path stays open |
| Maintainer affiliations current, with a 30-day update policy | 🟡 | `MAINTAINERS.md` now carries names, GitHub handles, and affiliations for the active maintainer and the three emeritus (post-#25537). A written 30-day update policy does not exist; the monthly ladder review (`docs/COMMUNITY.md`) is the de-facto cadence |
| Complete maintainer list: names, contacts, domain, affiliation | ✅ | Complete since #25537: `MAINTAINERS.md` (active + emeritus, with affiliations), `OWNERS` (approvers/reviewers), `SECURITY_CONTACTS`, and the governing doc's Current Maintainers table now agree |
| A number of active maintainers appropriate to the project's size and scope | ⚠️ | One active maintainer (@clubanderson) for a repository merging ~518 PRs in 30 days (948 commits; re-measured 2026-12-15 on `main`). The #25304 ruling made the roster honest, not deeper: recruitment is the open work, and the monthly ladder review is its mechanism. No open tracker |
| Code and doc ownership in GitHub matches documented governance roles | ✅ | Reconciled 2026-12-08 (#25537): `OWNERS` (1 approver, 1 reviewer — @clubanderson) matches the governing doc, `MAINTAINERS.md`, and `SECURITY_CONTACTS`; emeritus entries are removed from `OWNERS` with the re-confirmation path recorded in `docs/COMMUNITY.md` |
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
| Production-quality usage metrics where applicable | 🟡 | `docs/ADOPTION-METRICS.md`: 15 public-API fields collected and dated by `scripts/collect-adoption-metrics.mjs` (first snapshot 2026-12-05), whose weekly refresh step landed in PR #25794 (merged 2026-12-14, closing #25749): `adoption-metrics-ga4.yml` (#25488) now runs the public-API arm ahead of the GA4 collector every Monday 08:17 UTC. The collection half is now proven at runtime: after the ESM-resolution fix (#25839, Dec 14), the workflow's Dec-15 04:44 UTC run passed module resolution, completed both collection arms, and rendered the snapshot diff - the owner verified it live and closed its tracker #25838 on that evidence (2026-12-15 04:46Z). That run then failed only publishing (GH006: `main` requires `build-gate` on direct push, #25879), and the PR-publish fix landed the same morning (#25880, merged 05:51Z, pushing a dated `adoption-metrics/refresh-*` branch and opening the PR the required checks gate). The cadence is proven by the first run green through publish (Monday 2026-12-21, or a `workflow_dispatch` dry run before it), which fills the GA4-defined fields; with no open tracker, this row is that watch. 69 exact `_TBD_` table cells remain as of 2026-12-15: the GA4-defined ones plus the owner-access ones (community channels, telemetry, distribution matrix, token-gated registry counts). The doc-honesty drift suite pins the doc's collection-status claims to the workflow state |

## Engineering principles (required)

| Criterion | Status | Evidence / tracker |
| --- | --- | --- |
| Established and documented principles | ✅ | Architecture docs, test-coverage architecture, AI quality-assurance model in `docs/` |
| Versioning scheme, roadmap, and history of releases | ✅ | v0.4.0 released 2026-12-05; nightly/weekly/production channels documented in `docs/SUPPORT.md`; `ROADMAP.md` maintained |
| Security: self-assessment current with the feature surface | ✅ | `docs/security/SELF-ASSESSMENT.md` refreshed 2026-12-06 (PR #25374): the December 2026 scope refresh added the v0.4 actors and trust boundaries (Drasi connections, kagenti A2A client, llm-d EPP cards) and the Google Analytics 4 data flow, so the assessment now covers the feature surface an audit would examine; the TAG-Security review (April 2026) predates this scope |
| Security: enforcing access control rules to secure the code base against attacks (e.g., two-factor authentication enforcement, ACL tools) | 🟡 | **New required criterion (issue #26074), first-pass evidence inventory.** What the repository can already cite: `main` is branch-protected with the `build-gate` required check (direct pushes are rejected, GH006; #25879 records the live rejection), write access to the repo flows through GitHub App-scoped tokens rather than standing personal credentials (the App write gate), and `OWNERS`/`SECURITY_CONTACTS` define the human review and security surfaces. **Needs verifying (owner-visible only):** whether the `kubestellar` GitHub organization enforces 2FA for all members (org settings page), and the org-level ACL posture beyond this repository. The row exists so the due-diligence PR can assert the criterion with named evidence instead of leaving it implicit |
| OpenSSF best-practices badge | ✅ | Silver (100%) — bestpractices.dev project 12343 |
| Public builds and CI | ✅ | 12-shard coverage, nightly E2E, CodeQL, Scorecard in `.github/workflows/` |

## Application process (required)

| Criterion | Status | Evidence / tracker |
| --- | --- | --- |
| Complete a General Technical Review (GTR) | ⚠️ | **New required criterion (issue #26074).** The current template's Required list under Application Process Principles names the GTR; the pre-2026-12-01 criteria this document tracked had no such item. The questionnaire half is now drafted: `docs/plans/CNCF-GTR-DRAFT.md` (issue #26132) answers the Day 0 + Day 1 questions first-pass from citable project documents, records the gaps honestly, and lists the remaining owner steps (review, then request through the CNCF process and record the result link). The GTR itself is a scheduled CNCF process with its own lead time - the same serial-delay shape the third-party audit used to carry: every day unrequested is a day added to the application date. With the draft in hand the owner's request is a review and send, not a start-from-zero writing project |

## Suggested (not blocking, but reviewed)

| Criterion | Status | Evidence / tracker |
| --- | --- | --- |
| Security: joint security assessment with TAG Security and Compliance | — | **Reclassified 2026-12-18 (issue #26074): suggested, not required.** The current template (`cncf/incubation`, since the 2026-12-01 move) lists "Complete a joint security assessment with TAG Security and Compliance" under **Suggested** ("this section may be augmented by a joint-assessment... if completed as a suggested item prior to application"), and a CNCF reviewer confirmed the same reading on the still-open kcp review (cncf/toc#1815, 2026-12-17: "A joint assessment is no longer required for incubation. The current criteria require a security self-assessment"). The required security half is the self-assessment row in the Engineering principles table, which is ✅. The 2026-12-08 option-A decision on #25297 ("open the CNCF audit request now") was made under the old criteria; it remains recorded as a maintainer choice: worth doing for signal, but it no longer blocks the application either way, and no request artifact exists (no CNCF service-desk/tag-security intake link). The scope inventory, if the maintainer still requests it: Go backend (`pkg/`), web frontend (`web/`), Netlify Functions (`web/netlify/functions/`), kc-agent (`pkg/agent/`), workflow surface (`.github/workflows/`). Refresher: #25808 |
| Governance Review completed before application | — | Not started; would be run by CNCF TAG Contributor Strategy on request |
| Governance iterated as experience accrues | 🟡 | Governing doc created 2026-07-02; the ladder review (2026-12-04), the #25304 ruling and its emeritus landing (2026-12-08), and the dormancy check added to the monthly cycle are the first iteration signals |
| TAG engagement on technical architecture | ✅ | TAG-Security demo and self-assessment review, April 2026 (cncf/toc#2106) |

## Critical path

The binding gates in dependency order (state verified 2026-12-18, refresher #25808; the criteria set itself was re-verified against the post-2026-12-01 template in issue #26074):

1. **Maintainer bench** — the honesty half is done: the #25304 ruling (PR #25537, 2026-12-08) reconciled the roster to one active maintainer with three emeritus and added the monthly dormancy check, resolving six governance rows. The **depth half** is open and untracked: one active maintainer for ~518 merges/30 days. The monthly ladder review is the recruitment mechanism; no open tracker carries the recruitment goal.
2. **Adopter depth** — the campaign is prepared (12 rendered messages on `main`, `docs/outreach/campaign-25476-messages.md`) but the maintainer **declined its execution for now**: tracker #25542 was closed not-planned 2026-12-08 with the ruling "re-propose with the incident or the repeated instances it would have prevented". The tier tables remain empty; the gate needs ≥3 independent adopters using Console (not install missions) and 5-7 interview candidates before due diligence. The gate has **no open tracker**; re-proposing the campaign is a maintainer call under that ruling's evidence bar.
3. **Adoption metrics fill** — the weekly refresh workflow `adoption-metrics-ga4.yml` (#25488) runs both arms Mondays 08:17 UTC: the public-API step landed in PR #25794 (merged 2026-12-14, closing #25749). Collection is proven at runtime: the ESM-resolution fix (#25839, Dec 14) was verified by the Dec-15 04:44 UTC run, which passed module resolution, completed both arms, and rendered the snapshot diff - the owner verified it live and closed tracker #25838 on that evidence (04:46Z). Publishing then hit the protected-main rejection every scheduled bot push hits (GH006, #25879), fixed the same morning by #25880 (merged 05:51Z): the workflow now pushes a dated `adoption-metrics/refresh-*` branch and opens the PR the required checks gate, the shape `changelog-fragment-fold.yml` also adopted (#25886). The gate closes on the first run green through publish (Monday 2026-12-21, or a `workflow_dispatch` dry run before it), which fills the GA4-defined `_TBD_` fields; its tracker closed owner-verified, so this line is that watch until then. The owner-access `_TBD_` fields (community channels, telemetry, distribution matrix, registry pulls) remain owner-only. 69 exact `_TBD_` table cells as of 2026-12-15.
4. **General Technical Review (GTR)** - **new required gate (issue #26074).** The current template's Required list under Application Process Principles names the GTR; the pre-2026-12-01 criteria this document tracked had no such item. The questionnaire is drafted (`docs/plans/CNCF-GTR-DRAFT.md`, issue #26132): Day 0 + Day 1 answered first-pass from citable documents with the gaps recorded, so the owner's remaining act is review then request, not authoring. The GTR itself is a scheduled CNCF process with its own lead time, the same serial-delay shape the third-party audit used to carry and now the only quarters-scale lead-time item left: every day unrequested is a day added to the application date. This line is the request's home until the result link lands in the draft and the criterion row above.
5. **Access-control evidence** - the new required Security item (enforcing access control rules; two-factor enforcement and/or ACL tools) is largely satisfiable from existing repo evidence (branch protection with the `build-gate` required check, App-scoped write tokens, `OWNERS`), but the org-level 2FA enforcement question is owner-visible only and needs the verifying pass the criterion row records. Small, but it must be asserted with named evidence in the application.
6. **Contributor onboarding** - delivered: #25234 closed completed (daily `pr-sla-monitor.yml`, weekly `pr-triage-report.yml`, RFC accepted, ROADMAP line records it as delivered).

The third-party security audit **left the critical path** on 2026-12-18 (issue #26074): the current template lists the joint security assessment under Suggested, not Required, and a CNCF reviewer confirmed the reading on cncf/toc#1815. The 2026-12-08 option-A decision on #25297 (open the CNCF audit request now) remains a recorded maintainer choice, still worth executing for signal, but it no longer blocks the application, and its unexecuted state no longer carries the serial-delay warning this document used to attach to it (that warning now belongs to the GTR).

No gate has an open tracker today: gate 3's tracker closed owner-verified on the Dec-15 runtime evidence (#25838), leaving only its first green-through-publish run outstanding, and gates 1 (depth half), 2, 4, and 5 are owner decisions or owner actions without a live tracker, the 2026-12-08 rulings and closures left them that way, so their status lives in this document until a maintainer reopens the work. The application window is not a date on the roadmap; it is the day the last ⚠️ in this document resolves.

## Relationship to the roadmap

`ROADMAP.md` Near-Term names the same gates (adoption metrics, adopters program, contributor onboarding) plus the CNCF incubation preparation line in Mid-Term. This document is the criterion-level view beneath that line: where the roadmap says what to do, this says how a CNCF reviewer will check it. Update this document whenever a tracker it cites closes or a status changes; the date in the header records the last refresh.

## Non-goals

- This document does not decide maintainer roster questions (the #25304 owner ruling is recorded in `docs/COMMUNITY.md` and `MAINTAINERS.md`).
- It does not re-open declined work: the adopter-depth campaign's not-planned ruling (#25542) and the audit-request deferral decision belong to the maintainer; this document only records their state.
- It does not collect metrics; `docs/ADOPTION-METRICS.md` and its collectors do that.
- It does not replace the CNCF application itself — the application is filed by project leadership in `cncf/toc`.
