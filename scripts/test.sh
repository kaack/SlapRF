#!/usr/bin/env bash
# Runs the full SlapRF Go unit test suite
set -euo pipefail
cd "$(dirname "$0")/.."

echo "Verifying i18n YAML catalogs & multilingual docs parity..."
go run ./cmd/i18n-check

echo "Running SlapRF unit tests..."
go test -v -ldflags="-s -w" ./...
