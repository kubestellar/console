# Session: scanner gfi-queue-floor (issue 26663 criterion 2)

- Issue kubestellar/console#26663 (GFI queue empty again; strategist-filed).
- Criteria state at start: 1 met (three seeds #26667/#26668/#26669 open,
  labeled, converting - two assigned to outside contributors within the hour),
  3 landed (ROADMAP re-point via merged #26664), 2 missing (the filing
  contract carrier).
- Landed criterion 2 as a "Filing rule: the good-first-issue queue floor"
  section in docs/outreach/README.md: label at filing time, never fewer than
  3 open labeled issues when a series lands, the measured backlog named
  (INVENTORY rows without a page + config-driven types), the component-doc
  coverage gate named as the source of truth, and a three-step filing
  checklist for the next series.
- docs/outreach/README.md is exempt from the changelog-fragment gate
  (docs/*.md outside components/integrations), so no fragment needed.
- PR carries Closes #26663: with the contract on main, all three criteria
  have their carriers and the tracker's work is done.
