#!/bin/bash
set -e

# ============================================================
#  Token Client macOS 打包脚本
#  产出: build/token-client.dmg (分发给用户)
# ============================================================

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

APP_NAME="Token Client"
BINARY_NAME="token-client"
DMG_NAME="token-client.dmg"
BUILD_DIR="build/bin"
APP_BUNDLE="$BUILD_DIR/$BINARY_NAME.app"

log()  { echo -e "${GREEN}[✓]${NC} $1"; }
warn() { echo -e "${YELLOW}[!]${NC} $1"; }
err()  { echo -e "${RED}[✗]${NC} $1"; exit 1; }

echo ""
echo "  Token Client — macOS 打包"
echo "  =========================="
echo ""

# ── 1. 检查环境 ──────────────────────────────────────────

log "检查环境..."

command -v go    >/dev/null 2>&1 || err "需要 go，请先安装: brew install go"
command -v node  >/dev/null 2>&1 || err "需要 node，请先安装: brew install node"
command -v npm   >/dev/null 2>&1 || err "需要 npm"

if ! command -v wails >/dev/null 2>&1; then
    warn "wails 未安装，正在安装..."
    go install github.com/wailsapp/wails/v2/cmd/wails@latest
fi

if ! command -v create-dmg >/dev/null 2>&1; then
    warn "create-dmg 未安装，正在安装..."
    brew install create-dmg
fi

log "环境检查通过"

# ── 2. 构建前端 ──────────────────────────────────────────

log "构建前端..."
cd frontend
npm install --silent
npm run build
cd ..
log "前端构建完成"

# ── 3. 编译 Wails (universal 二进制) ─────────────────────

log "编译 macOS universal 二进制..."

if [ ! -d "../tee-node" ]; then
    err "../tee-node not found (required by go.mod)"
fi

# Wails 需要项目根目录有 appicon.png 才能嵌入图标
cp -f build/appicon.png appicon.png 2>/dev/null || true

CGO_ENABLED=1 wails build -platform darwin/universal

if [ ! -d "$APP_BUNDLE" ]; then
    err "编译失败: 未找到 $APP_BUNDLE"
fi

log "编译完成: $APP_BUNDLE"

# ── 3.5. 生成 ICNS 图标 ────────────────────────────────

log "生成 Dock 图标..."
mkdir -p AppIcon.iconset
sips -z 16 16     build/appicon.png --out AppIcon.iconset/icon_16x16.png
sips -z 32 32     build/appicon.png --out AppIcon.iconset/icon_16x16@2x.png
sips -z 32 32     build/appicon.png --out AppIcon.iconset/icon_32x32.png
sips -z 64 64     build/appicon.png --out AppIcon.iconset/icon_32x32@2x.png
sips -z 128 128   build/appicon.png --out AppIcon.iconset/icon_128x128.png
sips -z 256 256   build/appicon.png --out AppIcon.iconset/icon_128x128@2x.png
sips -z 256 256   build/appicon.png --out AppIcon.iconset/icon_256x256.png
sips -z 512 512   build/appicon.png --out AppIcon.iconset/icon_256x256@2x.png
sips -z 512 512   build/appicon.png --out AppIcon.iconset/icon_512x512.png
iconutil -c icns AppIcon.iconset -o AppIcon.icns
cp AppIcon.icns "$APP_BUNDLE/Contents/Resources/"
rm -rf AppIcon.iconset AppIcon.icns
log "图标已嵌入"

# ── 4. Ad-hoc 代码签名 ───────────────────────────────────

log "ad-hoc 签名..."
codesign --force --deep --sign - "$APP_BUNDLE"
log "签名完成"

# ── 5. 生成 dmg ──────────────────────────────────────────

log "生成 $DMG_NAME ..."

rm -f "$DMG_NAME"

create-dmg \
    --volname "$APP_NAME" \
    --window-pos 200 120 \
    --window-size 500 320 \
    --icon-size 80 \
    --icon "$BINARY_NAME.app" 120 140 \
    --app-drop-link 370 140 \
    "$DMG_NAME" \
    "$APP_BUNDLE"

log "dmg 已生成: $DMG_NAME"

# ── 6. 完成 ──────────────────────────────────────────────

SIZE=$(du -sh "$DMG_NAME" | cut -f1)

echo ""
echo "  ${GREEN}打包完成${NC}"
echo "  =========================="
echo "  文件: $DMG_NAME ($SIZE)"
echo "  架构: Intel + Apple Silicon (universal)"
echo "  签名: ad-hoc (用户首次需右键打开)"
echo ""
echo "  分发给用户的操作说明:"
echo "    1. 打开 $DMG_NAME"
echo "    2. 右键 Token Client.app → 打开"
echo "    3. 拖入 Applications 文件夹"
echo ""
