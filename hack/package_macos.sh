#!/bin/bash
set -e

# ============================================================
#  Token Client macOS 打包脚本 (Wails v3)
#  产出: build/token-client-${VERSION}.dmg (分发给用户)
# ============================================================

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

APP_NAME="Token Client"
BINARY_NAME="token-client"

if [ -z "$VERSION" ]; then
    VERSION=$(git describe --tags --always --dirty 2>/dev/null || echo "1.0.0")
    VERSION=${VERSION#v}
fi

DMG_NAME="build/token-client-${VERSION}.dmg"
BUILD_DIR="bin"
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

command -v go      >/dev/null 2>&1 || err "需要 go，请先安装: brew install go"
command -v node    >/dev/null 2>&1 || err "需要 node，请先安装: brew install node"
command -v npm     >/dev/null 2>&1 || err "需要 npm"

if ! command -v wails3 >/dev/null 2>&1; then
    warn "wails3 未安装，正在安装..."
    go install github.com/wailsapp/wails/v3/cmd/wails3@latest
fi

if ! command -v create-dmg >/dev/null 2>&1; then
    warn "create-dmg 未安装，正在安装..."
    brew install create-dmg
fi

log "环境检查通过"

# ── 2. 检查依赖 ──────────────────────────────────────────

if [ ! -d "../tee-node" ]; then
    err "../tee-node not found (required by go.mod replace)"
fi

# ── 3. 安装前端依赖 ──────────────────────────────────────

log "安装前端依赖..."
cd frontend
npm install --silent
cd ..
log "前端依赖安装完成"

# ── 4. 构建 Wails (universal 二进制 + .app 打包) ─────────

log "编译 macOS universal 二进制并打包 .app..."

# Wails v3 使用 Taskfile:
#   darwin:package         → 单架构构建 + .app 打包 + 签名
#   darwin:package:universal → universal (arm64+amd64) + .app 打包 + 签名
APP_VERSION="$VERSION" wails3 task darwin:package:universal

if [ ! -d "$APP_BUNDLE" ]; then
    err "编译失败: 未找到 $APP_BUNDLE"
fi

log ".app 已生成: $APP_BUNDLE"

# ── 5. 生成 dmg ──────────────────────────────────────────

log "生成 $DMG_NAME ..."

mkdir -p build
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
