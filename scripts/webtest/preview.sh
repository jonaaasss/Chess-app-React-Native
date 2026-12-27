#!/bin/bash
# The app preview for Jonas (an artifact on claude.ai): the web test build
# (scripts/webtest/build.sh) made to run from any folder, with demo data.
# Builds into web-build/preview (gitignored); publish that folder with the
# artifacts publish_files tool (every file, `as` = its path in the folder).
# - Paths become relative: the artifact is not served at the site root.
# - The bundle becomes app.js (names starting with _ are reserved there).
# - scripts/webtest/demo-store.json (make-demo-store.js) is loaded into the app's store on the
#   first visit, and again whenever its contents change (the preview is a
#   sandbox: what Jonas changes there is then replaced).
# The Lichess explorer, Google sign-in, backups and App updates don't work in
# an artifact (it may only reach its own files).
set -e
cd "$(dirname "$0")/../.."
SRC=web-build/site
OUT=web-build/preview
[ -f "$SRC/index.html" ] || { echo "Run scripts/webtest/build.sh first"; exit 1; }
rm -rf "$OUT"
cp -r "$SRC" "$OUT"
rm -f "$OUT/metadata.json"
# Names starting with _ are reserved on the artifact server: the bundle
# moves from _expo/static/js/web/ to app.js.
BUNDLE=$(ls "$OUT"/_expo/static/js/web/*.js | head -1)
sed 's#"/assets/#"./assets/#g; s#"/engine/#"./engine/#g' "$BUNDLE" > "$OUT/app.js"
rm -rf "$OUT/_expo"
SEED=none
if [ -f scripts/webtest/demo-store.json ]; then
  cp scripts/webtest/demo-store.json "$OUT/demo-store.json"
  SEED=$(sha1sum scripts/webtest/demo-store.json | cut -c1-12)
fi
node scripts/webtest/preview-html.js "$OUT/index.html" "$SEED"
echo "Preview ready in $OUT ($(find "$OUT" -type f | wc -l) files, $(du -sh "$OUT" | cut -f1))"
