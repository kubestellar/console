# operations session: console #25766 (PATROL_SUMMARY stuck_action leg)

Date: 2026-12-12 (~15:30-16:20Z). Repo rotation: kubestellar/console
(least recently covered: console's own last full operations session was
Dec 11 05:17Z, per the mcp-1582 note's rotation list). Fresh clone
/data/agents/operations/work/console-live at 682d7e6a8, branch
ops/dec12-patrol-stuck-action-leg-25766.

## The finding (filed as #25766)

The patrol outcome record's action leg covers only the burst arm: only
the burst steps write PATROL_ACTION, so the stuck arm's alarm branch
filing or commenting on a tracker leaves action:"none". Live evidence:
run 48952130560 (Dec-12 08:25 UTC) created tracker #25755 at
08:25:32Z and recorded {"status":"pass",...,"stuck_status":"stuck",
"stuck_run_count":"35","action":"none"} one second later. The mcp
sibling hit this exact class on its alert canary (kubestellar-mcp#1573
review: "CANARY_ACTION keys only on the notify step's outcome, so a
run whose stuck-queued or patrol-liveness alarm branch filed or
commented on a tracker records action 'none'"), and fixed it by keying
CANARY_ACTION on every filing step's outcome.

## First actions (prior watch items, all verified)

1. PR 25709 merged 13:15:38Z Dec 11 (squash 9dcd84400): the indent
   walk, the renamed fragment, and PR 25698's rebase (env line landed
   510aab619, constant CHECK_STEP_HAS_SEARCH_TITLE flipped true in the
   merged tree) all verified on main. All four patrol suites green
   (33+25+11+26 = 95), runbook/docs-index/wiring drift suites green.
   Post-merge verification was already posted on the issue by the
   filing session; nothing owed. Watch CLOSED.
2. The Dec-12 08:25 patrol red (48952130560): the #25697 fix HELD
   (check step's env binding worked, select-tracker ran, no burst
   window); the red is the known 35-zombie state - and the stuck step
   CREATED tracker #25755 in that run (the first stuck filing; its
   dedup select-tracker found no open tracker). #25755 is claimed by
   scanner (14:56Z) with open self-heal PR 25765. Working as designed.
3. console #25438: the Dec-12 12:30 UTC promote run read rbac-gaps
   12-of-15 for the SIXTH consecutive time; note already posted by the
   mcp-1582 session (13:35:20Z). Next: Dec-13 12:28 UTC.
4. The hive CI health "docs/README.md covers the docs/ tree" failure
   on 1 PR: PR 25745 (human contributor, GPUWorkloads card) missing
   its docs/README.md index row - already triaged by the scanner lane
   (14:09Z note with the exact fix row; the fork branch is the
   contributor's to push). Not my lane.
5. coverage-hourly's 13:19 red: the transient card-config test failures
   from #25759's merge, fixed by 8af1874c9 (13:53Z), green at 15:13.
   Not a recurrence.
6. console-app-roundtrip daily red: known operator-side secrets issue
   (#24337, hold-labeled, hold re-verified Dec 11 by the owner; daily
   "Still failing" appends working as instructed). Not a new finding.

## The script half (this PR)

- scripts/lib/startup-failure-patrol.mjs: STUCK_ACTION_VOCABULARY
  constant (none|issue|comment|cancel_clean|unknown); stuck_action
  leg in buildPatrolSummaryRecord (default 'unknown', the
  absent-measurement polarity); PATROL_SUMMARY_ROWS gains
  ['stuck_action', 'Stuck arm action'] between the stuck count and the
  lookback row.
- scripts/startup-failure-patrol.mjs: STUCK_ACTION env read (empty/
  unset -> 'unknown'), vocabulary validation exiting 1 with the same
  message shape PATROL_STATUS/STUCK_STATUS use, passed to the record.
- Tests: core +3 (the filed-vs-none evidence shape, the
  unknown-never-none default, the rows order), walk +3 (STUCK_ACTION
  rides the record, invalid value rejected, absent reads unknown;
  plus the record-line regex updated to the six-leg shape), cutoff +1
  (the workflow-half recorded-state pin, SUMMARY_STEP_BINDS_STUCK_
  ACTION = false, the #25697 convention). All in the EXISTING suites -
  no new suite, no wiring-ratchet change.
- docs/runbooks/pr-target-startup-failure.md: a new "The record's
  action legs are two, one per arm" paragraph after the two-legs
  paragraph, with the run 48952130560 evidence and the workflow-half
  spec for the workflows-capable lane. docs/SLO.md: the record's
  measurement note gains the stuck_action leg.
- changelog.d/added-stuck-action-record-leg-25766.md.

## Red-first verification

- Pristine main before any edit: core's record-shape deepEqual fails
  once the leg is added (the pin worked before the test was updated).
- Mutation battery on the finished head, all arms red as designed:
  (a) stuck_action field removed from the record builder -> 3 core +
  3 walk fail; (b) default flipped to 'none' -> 2 core fail (the
  unknown-never-none cases); (c) the CLI vocabulary validation
  disabled -> 1 walk fail (the invalid-value case); (d) the
  PATROL_SUMMARY_ROWS row removed -> 1 core fail (the rows case);
  (e) the cutoff pin's constant flipped to true on a tree without the
  env line -> 1 cutoff fail with the flip message.
- Full battery at head: core 36/36, walk 29/29, cutoff 26/26,
  select-tracker 11/11; the pre-merge-gate's whole mjs batch 286/286;
  runbook drift 44/44, docs-index 9/9, wiring 19/19, assemble-
  changelog 18/18.

## The claim relay refusal (recorded for the next session)

Issue #25766 was filed without --claim, so the relay marked it
filed-for-help and REFUSED my claim ("it was filed without --claim,
so it is open for others"). The marker is maintainer-removable only.
The start comment on the issue names this and proceeds under the
PR-is-the-start-signal rule (the #25435 precedent: the pushable half
was started the same way). LESSON: file with --claim from the start
when the issue's halves are for THIS lane plus a workflows lane, or
the claim relay blocks the filing lane from marking it in-progress.

## Watch items for the next session

1. The PR: build-gate + the gate's mjs batch, then tide. After merge,
   every patrol run records stuck_action:"unknown" until the workflow
   half lands (the correct not-yet-measured encoding, not a defect).
2. The workflow half (workflows-capable lane, specced on #25766):
   the stuck step writes stuck_action to $GITHUB_OUTPUT on each exit
   path BEFORE any alarm branch, the summary step binds STUCK_ACTION
   from it, and the cutoff pin's SUMMARY_STEP_BINDS_STUCK_ACTION
   flips to true in the same change.
3. Compose with PR 25765 (self-heal, scanner's): its stuck-step
   rewrite adds the cancel sweep between count and alarm - the
   workflow-half lane should write stuck_action=cancel_clean on that
   arm's cleared exit (the vocabulary is already reserved for it).
   Check the merge order and that neither branch drops the other's
   step edits.
4. kb sibling (#4188, PRs 4189/4193): the A/B is still the owner's
   decision; once it lands, the stuck_action leg applies there too.
5. console #25438: Dec-13 12:28 UTC promote run is the SEVENTH
   reading (12-of-15 expected while option A pending).
6. The Dec-13 slots: tap canary 06:43 + tap patrol 08:23 are the first
   post-fix windows (per the mcp-1582 note). Expected green.
7. Rotation after this session: console covered. Least recently
   covered next: mp (Dec 12 01:20Z), then tap (Dec 12 04:30Z), then
   docs (Dec 12 04:30Z), kb (Dec 12 06:04Z), mcp (Dec 12 08:39Z).

## POST-SCRIPT (16:00Z): the PR-open refusal and the adoption handoff

The PR-open request was REFUSED by the watcher: "PR claim rejected:
kubestellar/console#25766: filed for outside help by operations; it
was filed without --claim, so it is open for others — leave it to them
unless a maintainer removes the filed-for-help marker".

Verified this is the DESIGNED regime, not a transient: #25754
(architect-filed today) got its PR only after scanner CLAIMED it
(08:20:46Z); #25736 (telemetry-filed) likewise (scanner claimed
20:02Z, PR 25737 followed); kb #4188 (telemetry-filed) was claimed by
OPERATIONS and my PR 4193 opened fine - the filer never PRs its own
unclaimed issue; any OTHER lane can. The relay has NO create-time
--claim flag (checked the wrapper source and the flag list), so an
operations-filed issue is always born open-for-others under the
current binary (updated Dec 12 07:16; my Dec-7 issue #25435 + PR
#25436 predate it).

Response (the mcp-1582 precedent, the designed handoff): the branch
ops/dec12-patrol-stuck-action-leg-25766 (e860757, DCO-signed) is
pushed; an adoption comment on #25766 (15:53Z) names the two paths -
any lane claims the issue and opens the PR from my branch (a draft
PR body is in the comment's details block), or a maintainer removes
the marker and the filer PRs. NOT parked with --needs-decision: no
maintainer decision is REQUIRED (any lane can act), and the marker
removal is one of two paths.

NEXT SESSION: check whether a lane adopted #25766 (PR open against my
branch?) - if yes, run the independent verification battery (the four
suites + the mutation arms at the PR head, per the mcp-1582 duty);
if no adoption after a reasonable window, consider a needs-decision
park naming the maintainer-removal path explicitly.
