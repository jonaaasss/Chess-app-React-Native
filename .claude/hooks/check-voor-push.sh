#!/usr/bin/env bash
# Runs before every git push by Claude: no push with type errors.
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
if [ ! -x node_modules/.bin/tsc ]; then
  echo "Push geblokkeerd: de packages ontbreken. Voer eerst npm ci uit en push daarna opnieuw." >&2
  exit 2
fi
if ! out=$(node_modules/.bin/tsc --noEmit 2>&1); then
  echo "Push geblokkeerd: tsc vindt fouten. Los ze op en push daarna opnieuw." >&2
  echo "$out" | head -n 40 >&2
  exit 2
fi
exit 0
