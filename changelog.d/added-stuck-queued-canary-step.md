Added the "Check for stuck queued runs" step to the startup-failure patrol
workflow: the tested stuck-queued-count mode of scripts/startup-failure-patrol.mjs
now runs on every scheduled patrol and files or comments on a deduplicated
workflow-failure issue when runs sit queued past the stuck threshold, so the
run-that-never-starts class has an automated detector instead of a by-hand
backstop (issue #25732).
