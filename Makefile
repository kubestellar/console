# KubeStellar Console — developer workflow targets
#
# Usage:
#   make dev       Start OAuth dev mode (Vite HMR + live reload)
#   make update    Pull latest, build everything, restart
#   make build     Build frontend + Go binaries
#   make restart   Restart all processes via startup-oauth.sh
#   make help      Show available targets

.PHONY: help dev build restart update pull lint analytics-ping dashboard-lint check-root-hygiene

SHELL := /bin/bash

# Exact version pins for CI-invoked npx fetches (duplication-check target;
# issue #25319). There is no root package.json, so `npx --yes jscpd`
# resolves whatever the registry serves as `latest` each run — the gate is
# then neither reproducible against .jscpd.json's threshold nor safe from a
# compromised or re-tagged upstream release executing in CI. The same class
# was pinned in kubestellar/console-marketplace scripts/jscpd-ratchet.mjs
# (JSCPD_VERSION 5.4.3). Bump deliberately, re-checking the duplication
# report on the same commit before and after.
JSCPD_VERSION := 5.4.3

# GA4 Measurement Protocol — anonymous "make update" tracking
# The API secret and Measurement ID are non-sensitive (client-side analytics).
# No PII is collected; only a random client ID and the event name.
GA4_MP_API_SECRET := LpGb3fZkSk2q2d_1hJ8Haw
GA4_MP_MEASUREMENT_ID := G-PXWNVQ8D1T

## help: Show this help message
help:
	@echo "Usage: make <target>"
	@echo ""
	@sed -n 's/^## //p' $(MAKEFILE_LIST) | column -t -s ':' | sed 's/^/  /'

## pull: Pull latest changes from main
pull:
	git pull --rebase origin main

## build: Build frontend and Go binaries
build:
	cd web && npm install --prefer-offline && npm run build
	mkdir -p bin
	go build -ldflags "-X github.com/kubestellar/console/pkg/agent.CommitSHA=$$(git rev-parse HEAD) -X github.com/kubestellar/console/pkg/agent.BuildTime=$$(date -u +%Y-%m-%dT%H:%M:%SZ)" -o bin/kc-agent ./cmd/kc-agent
	go build -o bin/console ./cmd/console
	go build -o bin/kc-watcher ./cmd/watcher
	@# Update Homebrew kc-agent if installed
	@if command -v kc-agent >/dev/null 2>&1; then cp bin/kc-agent $$(which kc-agent) 2>/dev/null || true; fi

## restart: Restart all processes (kc-agent, backend, frontend)
restart:
	bash startup-oauth.sh

## analytics-ping: Send anonymous "make update" event to GA4 (fire-and-forget)
analytics-ping:
	@# Anonymous ping — no PII, random client ID per machine, fire-and-forget
	@CID=$$(cat ~/.ksc-analytics-cid 2>/dev/null || (uuidgen | tr '[:upper:]' '[:lower:]' | tee ~/.ksc-analytics-cid)); \
	curl -s -o /dev/null --max-time 3 \
	  'https://www.google-analytics.com/mp/collect?measurement_id=$(GA4_MP_MEASUREMENT_ID)&api_secret=$(GA4_MP_API_SECRET)' \
	  -d "{\"client_id\":\"$$CID\",\"events\":[{\"name\":\"ksc_make_update\",\"params\":{\"install_method\":\"dev\",\"commit_sha\":\"$$(git rev-parse --short HEAD 2>/dev/null || echo unknown)\"}}]}" \
	  2>/dev/null || true

## update: Pull, build, restart, and send anonymous analytics ping
update: pull build restart analytics-ping

## dev: Start OAuth dev mode (Vite HMR + backend + kc-agent)
dev:
	bash startup-oauth.sh --dev

## lint: Run frontend linter
lint:
	cd web && npm run lint

## dashboard-lint: Lint self-observability artifacts (Grafana dashboard JSON +
## Helm-rendered PrometheusRule). Requires jq, yq, helm, and promtool. See
## scripts/lint-dashboards.sh; no CI workflow runs this yet (#23176).
dashboard-lint:
	bash scripts/lint-dashboards.sh

## duplication-check: Run jscpd against pkg/ and cmd/ (Go). CI runs this via
## .github/workflows/duplication-check.yml (kubestellar/console#24660); run
## locally before a refactor PR to confirm a dedup lowers the clone count.
duplication-check:
	npx --yes jscpd@$(JSCPD_VERSION) --config .jscpd.json

## check-root-hygiene: Fail if a tracked top-level file is not on the root
## allowlist in scripts/check-root-files.sh (stray scratch files, #24753). Not
## yet run by CI.
check-root-hygiene:
	bash scripts/check-root-files.sh

## test: Run all Go tests with a hard 5-minute timeout per package
## Prevents zombie agent.test process leaks from ad-hoc test runs
test:
	go test -timeout 5m ./...

## test-agent: Run agent tests only (most likely to leak subprocesses)
test-agent:
	go test -timeout 5m -v ./pkg/agent/...
