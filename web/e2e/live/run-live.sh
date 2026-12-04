#!/usr/bin/env bash
# Live lane: build the SPA, start an isolated workbench, drive it with Playwright, stop it.
#
#   cd web && npm run test:e2e:live
#
# VIGIL_E2E_RUN_ID overrides the generated run id. Evidence lands in
# <repo>/.verify/evidence/<run-id>/; Playwright traces and videos in
# <repo>/.verify/run/<run-id>/playwright/.

set -euo pipefail

WEB_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ROOT="$(git -C "$WEB_DIR" rev-parse --show-toplevel)"
VERIFYCTL="$ROOT/.claude/skills/verify-workbench-service/verifyctl.sh"
RUN_ID="${VIGIL_E2E_RUN_ID:-live-$(date +%Y%m%d-%H%M%S)-$$}"
RUN_DIR="$ROOT/.verify/run/$RUN_ID"
EVIDENCE_DIR="$ROOT/.verify/evidence/$RUN_ID"

mkdir -p "$EVIDENCE_DIR"

cleanup() {
  local status=$?
  set +e
  "$VERIFYCTL" stop "$RUN_ID" >/dev/null 2>&1
  echo "evidence: $EVIDENCE_DIR"
  if [[ $status -ne 0 ]]; then
    echo "run dir kept: $RUN_DIR"
    echo "evidence dir: $EVIDENCE_DIR"
  fi
  exit "$status"
}
trap cleanup EXIT

echo "==> build SPA"
(cd "$WEB_DIR" && npm run build)

echo "==> start isolated instance ($RUN_ID)"
"$VERIFYCTL" start "$RUN_ID"

set -a
# shellcheck disable=SC1090
source "$RUN_DIR/env.sh"
set +a

export VIGIL_E2E_BASE_URL="$VIGIL_PUBLIC_ORIGIN"
export VIGIL_E2E_PASSWORD="$VIGIL_ADMIN_PASSWORD"
export VIGIL_E2E_RUN_ID="$RUN_ID"
export VIGIL_E2E_EVIDENCE_DIR="$EVIDENCE_DIR"
export VIGIL_E2E_ARTIFACTS_DIR="$RUN_DIR/playwright"

echo "==> playwright (live)"
cd "$WEB_DIR"
./node_modules/.bin/playwright test --config=playwright.live.config.ts
