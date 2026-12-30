- fixed the console-live promote's deployer RBAC pre-flight sweep reading the
  empty core apiGroup as its own tab-separated field: bash's `read` collapsed
  it and asked `kubectl auth can-i` about ungrantable `.nodes`-style
  resources, printing 36 phantom missing pairs that the owner grant could
  never clear; the sweep now qualifies the resource in the python heredoc
  (bare form for the core group) and reads two fields, so the missing list
  is the real 94-pair set the Dec-19 escalation refusal named (issue #21087)
