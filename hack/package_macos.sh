#!/bin/bash
set -e

# ============================================================
#  Token Proxy macOS 打包脚本
#  产出: build/token-proxy.dmg (分发给用户)
# ============================================================

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

APP_NAME="Token Proxy"
BINARY_NAME="token-wails"
DMG_NAME="token-proxy.dmg"
BUILD_DIR="build/bin"
APP_BUNDLE="$BUILD_DIR/$BINARY_NAME.app"

log()  { echo -e "${GREEN}[✓]${NC} $1"; }
warn() { echo -e "${YELLOW}[!]${NC} $1"; }
err()  { echo -e "${RED}[✗]${NC} $1"; exit 1; }

echo ""
echo "  Token Proxy — macOS 打包"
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

# 如果有 tee-node 依赖问题，取消下面这行的注释
# sed -i '' '/replace github.com\/computeflux\/tee-provider/d' go.mod

CGO_ENABLED=1 wails build -platform darwin/universal

if [ ! -d "$APP_BUNDLE" ]; then
    err "编译失败: 未找到 $APP_BUNDLE"
fi

log "编译完成: $APP_BUNDLE"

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
    --background none \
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
echo "    2. 右键 $APP_NAME.app → 打开"
echo "    3. 拖入 Applications 文件夹"
echo ""
