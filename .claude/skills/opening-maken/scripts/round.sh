#!/usr/bin/env bash
# One evaluation round: generate every test opening (or one with --only <id>),
# generate again with --strict (recorded answers only, for repeatability), then
# score with --compare and a Stockfish check of 20 positions per opening.
#   bash .claude/skills/opening-maken/scripts/round.sh r33
#   bash .claude/skills/opening-maken/scripts/round.sh r33 --only scotch-nf6-combo
# Output: web-build/eval-runs/<run>/ (and <run>b/ for the strict copy).
# Takes about 15 minutes for the whole set; ends with FINISHED or CRASHED.
set -uo pipefail
cd "$(dirname "$0")/../../../.."
R="$1"
shift
rm -rf "web-build/eval-runs/$R" "web-build/eval-runs/${R}b"
bash scripts/eval/run.sh generate --out "web-build/eval-runs/$R" "$@" || { echo "CRASHED generate"; exit 1; }
bash scripts/eval/run.sh generate --strict --out "web-build/eval-runs/${R}b" "$@" || { echo "CRASHED strict"; exit 1; }
bash scripts/eval/run.sh score --run "web-build/eval-runs/$R" --compare "web-build/eval-runs/${R}b" --engine-check 20 || { echo "CRASHED score"; exit 1; }
echo FINISHED
