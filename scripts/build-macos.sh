#!/bin/zsh
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
DIST_DIR="$ROOT_DIR/dist"
APP_NAME="小花宝.app"
APP_DIR="$DIST_DIR/$APP_NAME"
CONTENTS_DIR="$APP_DIR/Contents"
MACOS_DIR="$CONTENTS_DIR/MacOS"
RES_DIR="$CONTENTS_DIR/Resources"
BUILD_TMP="$ROOT_DIR/.build-tmp"
APP_VERSION="${APP_VERSION:-$(cat "$ROOT_DIR/VERSION" 2>/dev/null | tr -d '[:space:]' || echo "0.3.0")}"

rm -rf "$APP_DIR" "$BUILD_TMP"
mkdir -p "$MACOS_DIR" "$RES_DIR/web" "$BUILD_TMP"

echo "1/4 Compiling native macOS desktop pet binary..."
swiftc -O -swift-version 5 \
  -framework Cocoa \
  -framework WebKit \
  "$ROOT_DIR/macos/main.swift" \
  -o "$MACOS_DIR/HuabaoPet"

echo "2/4 Copying web UI assets..."
cp -R "$ROOT_DIR/web/"* "$RES_DIR/web/"

echo "3/4 Generating Baby Huabao macOS AppIcon..."
swift "$ROOT_DIR/scripts/generate-icon.swift" "$RES_DIR/AppIcon.icns" "$ROOT_DIR/web/assets/beauty/normal-baby.png"

echo "4/4 Writing Info.plist (v$APP_VERSION)..."
cat > "$CONTENTS_DIR/Info.plist" << EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>zh_CN</string>
  <key>CFBundleDisplayName</key>
  <string>小花宝</string>
  <key>CFBundleExecutable</key>
  <string>HuabaoPet</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundleIdentifier</key>
  <string>com.huabao.desktoppet</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>小花宝</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>${APP_VERSION}</string>
  <key>CFBundleVersion</key>
  <string>1</string>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
  <key>LSUIElement</key>
  <true/>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
EOF

rm -rf "$BUILD_TMP"
echo "5/5 Applying ad-hoc code signature to app bundle..."
codesign --force --deep --sign - "$APP_DIR"
codesign --verify --deep --strict "$APP_DIR"
echo "Build succeeded (signed): $APP_DIR"
