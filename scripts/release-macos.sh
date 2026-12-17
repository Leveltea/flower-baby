#!/bin/zsh
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_VERSION="${APP_VERSION:-$(cat "$ROOT_DIR/VERSION" 2>/dev/null | tr -d '[:space:]' || echo "0.3.0")}"
DIST_DIR="$ROOT_DIR/dist"
ZIP_NAME="小花宝-v${APP_VERSION}-macOS-arm64.zip"
ZIP_PATH="$DIST_DIR/$ZIP_NAME"

"$ROOT_DIR/scripts/build-macos.sh"

rm -f "$ZIP_PATH"
echo "5/5 Packaging distributable archive: $ZIP_NAME..."
ditto -c -k --sequesterRsrc --keepParent "$DIST_DIR/小花宝.app" "$ZIP_PATH"

echo "Release package ready: $ZIP_PATH"
echo "Upload this ZIP to GitHub Release tag v${APP_VERSION} on Leveltea/flower-baby so existing users get automatic update alerts!"
