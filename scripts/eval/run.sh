#!/usr/bin/env bash
# Compiles the evaluation and runs one of its commands (see scripts/eval/main.ts):
#   bash scripts/eval/run.sh generate --out web-build/eval-runs/base
#   bash scripts/eval/run.sh score --run web-build/eval-runs/base --compare web-build/eval-runs/base2
set -euo pipefail
cd "$(dirname "$0")/../.."
npx tsc -p scripts/eval/tsconfig.json >/dev/null || { npx tsc -p scripts/eval/tsconfig.json; exit 1; }
export NODE_USE_ENV_PROXY=1
exec node --max-old-space-size=4096 -r ./scripts/eval/hook.js web-build/eval-build/scripts/eval/main.js "$@"
