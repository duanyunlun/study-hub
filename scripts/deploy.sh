#!/usr/bin/env bash
set -euo pipefail

# study-hub Starter Tier (no-build) deployment script for Google Cloud Run
# Usage:
#   ./scripts/deploy.sh              # full build (frontend + auth-gate) + prune + deploy
#   ./scripts/deploy.sh --skip-build # deploy existing dist/ + lib/ + server.js directly

PROJECT_ID="${GCP_PROJECT_ID:-responsible-imagery-l4flp}"
SERVICE_NAME="${CLOUD_RUN_SERVICE:-study-hub}"
REGION="${CLOUD_RUN_REGION:-us-west2}"
SKIP_BUILD=0

for arg in "$@"; do
  case "$arg" in
    --skip-build) SKIP_BUILD=1 ;;
    *)
      echo "Unknown option: $arg" >&2
      echo "Usage: $0 [--skip-build]" >&2
      exit 1
      ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$REPO_ROOT"

if [ "$SKIP_BUILD" -eq 0 ]; then
  echo "[1/3] Installing dev+prod dependencies and building..."
  npm ci --include=dev
  npm run build
  echo "[2/3] Pruning devDependencies for lightweight Cloud Run upload..."
  npm prune --omit=dev
else
  echo "[1/2] Skipping build (--skip-build); verifying dist/index.html exists..."
  if [ ! -f "dist/index.html" ]; then
    echo "Error: dist/index.html not found. Run without --skip-build first." >&2
    exit 1
  fi
fi

echo "[Deploy] Uploading to Cloud Run [$SERVICE_NAME] ($REGION, project=$PROJECT_ID)..."
CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud alpha run deploy "$SERVICE_NAME" \
  --project="$PROJECT_ID" \
  --source . \
  --no-build \
  --base-image=nodejs22 \
  --run-upload \
  --region="$REGION" \
  --allow-unauthenticated \
  --max=1 \
  --no-cpu-boost \
  --labels=managed-by=antigravity \
  --quiet

echo "[Done] Deployed $SERVICE_NAME to $REGION."
