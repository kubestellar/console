# Outreach Templates

Ready-to-paste message templates for community engagement campaigns. Each
template names the issue that tracks its campaign and states who is allowed to
send it; agents do not post to external repositories or channels.

| Campaign | Template | Tracked by |
| --- | --- | --- |
| Adopter depth-tier follow-up | [adopter-tier-followup-template.md](adopter-tier-followup-template.md) | #25542 |
| GitHub Discussions seeds | [discussions-seed-template.md](discussions-seed-template.md) | #25417 |

The adopter depth-tier campaign's 12 per-thread messages, rendered from the
template and re-verified against each thread, are in
[campaign-25476-messages.md](campaign-25476-messages.md); posting them on the
external threads is a maintainer action. The campaign's outcome is tracked by
#25542 (the second successor: #25280 and #25476 each closed on a preparation
merge — #25285 and #25534 respectively — while the tier tables stayed empty).

The tier definitions and evidence criteria referenced by these templates live
in [ADOPTERS.md](../../ADOPTERS.md).

## Filing rule: the good-first-issue queue floor

Every outreach series this lane files must apply the `good first issue`
label to each issue **at filing time**, and the open labeled queue must
never drop below **3 issues** when a series lands. CONTRIBUTING.md's
"Where to Start" section points every newcomer at that label query, so an
empty queue is the on-ramp going dark even though the label exists
(#26545 closed on its record half while the queue emptied; #26663 is the
recurrence that made this rule a standing contract). The measured backlog
this floor draws from: INVENTORY.md rows without a `docs/components/`
page plus the config-driven card types no INVENTORY row covers; the
component-doc coverage gate (`.github/workflows/component-doc-coverage.yml`)
is the source of truth for the documented count, not a hand re-measure.

Filing checklist for the next series:

1. Pick the next undocumented set from the suite order the ROADMAP or
   INVENTORY names (the v0.4 order was: the llm-d cards, then the drasi
   suite, then the remaining INVENTORY sections).
2. File one issue per card, each with the `good first issue` label applied
   in the same request, a verified spec against current `main` (registry
   line, manifest index, dashboard placements, tests), and a three-file
   deliverable shape (page + README row + changelog fragment in the same
   PR).
3. Pass `--no-consolidate --override-reason "<why this is a standalone
   per-card issue>"` on every create: the fold machinery consolidates
   issues that cite a shared file, and every correctly-written series
   issue cites one (the template, `INVENTORY.md`, the coverage gate, or
   the docs-index gate). Without the flag the second filing onwards folds
   onto the first (seven occurrences recorded on the advisory report
   #25468: TEMPLATE.md, shared component paths, `check-docs-index-drift.sh`,
   `INVENTORY.md`, `check-component-doc-coverage.sh`); with it the issue
   opens standalone and the reason is recorded in the relay's request
   log.
4. After filing, count the open labeled issues: if fewer than 3 remain
   open (conversion is the funnel working, not the floor failing), file
   the next series before closing the tracker.

