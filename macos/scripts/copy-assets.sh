#!/bin/sh
# Copies the Android page into the app bundle. Xcode runs this on the Mac.
set -eu
SRC="${SRCROOT}/../app/src/main/assets"
DEST="${TARGET_BUILD_DIR}/${UNLOCALIZED_RESOURCES_FOLDER_PATH}/assets"
if [ ! -d "$SRC" ]; then
  echo "missing web assets: $SRC" >&2
  exit 1
fi
rm -rf "$DEST"
mkdir -p "$DEST"
cp -R "$SRC/." "$DEST/"
find "$DEST" -type f ! -name '*.html' ! -name '*.css' ! -name '*.js' ! -name '*.woff2' ! -name '*.tsv' ! -name '*.txt' -delete
find "$DEST" -type d -empty -delete
test -f "$DEST/index.html"
test -f "$DEST/app.js"
test -f "$DEST/core.js"
test -f "$DEST/oui.tsv"
test -f "$DEST/fonts/geist-latin.woff2"
