.DEFAULT_GOAL := build
OUT := $(CURDIR)/dist/chrome-mv3

node_modules: package.json pnpm-lock.yaml
	pnpm install
	@touch node_modules

.PHONY: build dev check clean

## Type-check, build, print the folder to load in chrome://extensions
build: node_modules
	pnpm compile
	pnpm build
	@echo
	@echo "Load unpacked from: $(OUT)"

## Dev server with HMR (opens a dev Chrome)
dev: node_modules
	pnpm dev

## Type-check and tree sanity checks
check: node_modules
	pnpm compile
	pnpm check:tree
	pnpm check:github

clean:
	rm -rf dist .output .wxt

.PHONY: e2e
## Smoke test in a throwaway Chromium profile (builds first)
e2e: build
	node scripts/e2e.mjs
