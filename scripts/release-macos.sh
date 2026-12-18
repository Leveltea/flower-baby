#!/bin/zsh
set -euo pipefail
setopt null_glob

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_VERSION="${APP_VERSION:-$(cat "$ROOT_DIR/VERSION" 2>/dev/null | tr -d '[:space:]' || echo "0.4.0")}"
DIST_DIR="$ROOT_DIR/dist"
DMG_NAME="flower-baby-v${APP_VERSION}-macOS-arm64.dmg"
DMG_PATH="$DIST_DIR/$DMG_NAME"
DMG_STAGE="$ROOT_DIR/.dmg-stage"

"$ROOT_DIR/scripts/build-macos.sh"

rm -rf "$DMG_STAGE" "$DMG_PATH" "$DIST_DIR"/小花宝-v*-macOS-arm64.zip
mkdir -p "$DMG_STAGE"
cp -R "$DIST_DIR/小花宝.app" "$DMG_STAGE/"
ln -s /Applications "$DMG_STAGE/Applications"

echo "5/5 Packaging macOS DMG installer: $DMG_NAME..."
hdiutil create \
  -volname "小花宝 v${APP_VERSION}" \
  -srcfolder "$DMG_STAGE" \
  -ov \
  -format UDZO \
  "$DMG_PATH"

rm -rf "$DMG_STAGE"
echo "Release DMG ready: $DMG_PATH"
echo "Upload this DMG to GitHub Release tag v${APP_VERSION} on Leveltea/flower-baby!"
