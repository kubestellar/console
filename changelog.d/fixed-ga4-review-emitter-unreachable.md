- Annotated the "Marketplace reviews submitted" GA4 adoption-metrics row as
  unmeasurable and stopped the weekly collector querying it: the event's
  only call sites (`emitMarketplaceReviewSubmitted`) live in the marketplace
  v2 community-review panel that no route renders, so no user can ever
  submit a review through the product and every query on the event returns
  empty - which the collector's `sumMetric` would have written as a
  measured-looking zero into the CNCF incubation evidence, the exact
  fabricated-zero shape the `ksc_marketplace_item_viewed` row was annotated
  to avoid. The emitter-liveness drift test in the collector's suite gained
  the reachability dimension it was missing (a call site in a component no
  import chain from `src/main.tsx` reaches is not a live call site - the
  blind spot that let the dead panel's references pass as "live"), so the
  next refactor that orphans a doc-named event behind an unmounted
  component fails the suite instead of arming another fabricated zero.
