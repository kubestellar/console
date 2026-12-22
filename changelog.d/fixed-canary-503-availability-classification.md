- The live canary failure classifier no longer mis-files a live-site 5xx
  outage as an auth regression: when an authenticated canary poll (the
  signed-cookie `/api/me` validation) expects 200 and the live site answers
  503, the failure-issue workflow now classifies it as `live-site-unavailable`
  with its own tracker instead of reopening the auth-boundary tracker, and the
  tracker says the diagnosis needs console-live cluster access (issues #26330,
  #26343). A 401 on the same poll still classifies as auth-boundary, and
  route-selective 503 evidence from the promote workflow keeps its existing
  rate-limit/network buckets.
