#!/bin/bash
set -e

# ============================================================
#  Token Client Linux .deb 打包脚本
#  依赖: dpkg-deb (apt install dpkg-dev)
#  产出: token-client_1.0.0_amd64.deb
# ============================================================

APP="token-client"
BINARY="token-client"
BUILD_BIN="build/bin/$BINARY"

VERSION=$(git describe --tags --always --dirty 2>/dev/null || echo "1.0.0")
VERSION=${VERSION#v}
# dpkg 要求版本号以数字开头，纯 commit hash 需要加前缀
if ! echo "$VERSION" | grep -q '^[0-9]'; then
    VERSION="0.0.0-$VERSION"
fi
ARCH="amd64"
DEB_NAME="${APP}_${VERSION}_${ARCH}"
DEB_DIR="build/$DEB_NAME"

echo "==> Packaging $APP v$VERSION ($ARCH)"

# ── 1. 检查依赖 ──────────────────────────────────────────

if [ ! -d "../tee-node" ]; then
    echo "ERROR: ../tee-node not found (required by go.mod replace directive)"
    echo "Please clone tee-node to ../tee-node first:"
    echo "  git clone <tee-node-url> ../tee-node"
    exit 1
fi

# ── 2. 编译（如需要） ────────────────────────────────────

if [ ! -f "$BUILD_BIN" ]; then
    echo "Binary not found, building..."
    cd frontend && npm install --silent && npm run build && cd ..
    # Wails 需要项目根目录有 appicon.png 才能嵌入任务栏图标
    cp -f build/appicon.png appicon.png 2>/dev/null || true
    CGO_ENABLED=1 wails build -platform linux/amd64 -tags webkit2_41
fi

[ -f "$BUILD_BIN" ] || { echo "ERROR: $BUILD_BIN not found"; exit 1; }

# ── 3. 构建 deb 目录结构 ────────────────────────────────

rm -rf "$DEB_DIR"
mkdir -p "$DEB_DIR/DEBIAN"
mkdir -p "$DEB_DIR/usr/bin"
mkdir -p "$DEB_DIR/usr/share/applications"
mkdir -p "$DEB_DIR/usr/share/icons/hicolor/256x256/apps"

cp "$BUILD_BIN" "$DEB_DIR/usr/bin/$BINARY"
chmod 755 "$DEB_DIR/usr/bin/$BINARY"

if [ -f build/appicon.png ]; then
	cp build/appicon.png "$DEB_DIR/usr/share/icons/hicolor/256x256/apps/$APP.png"
fi

# ── 4. DEBIAN/control ───────────────────────────────────

SIZE=$(du -sk "$DEB_DIR" | cut -f1)

cat > "$DEB_DIR/DEBIAN/control" << EOF
Package: $APP
Version: $VERSION
Section: utils
Priority: optional
Architecture: $ARCH
Installed-Size: $SIZE
Depends: libgtk-3-0, libwebkit2gtk-4.1-0, libayatana-appindicator3-1, librsvg2-2
Maintainer: Token Proxy Team
Description: Token Client - AI model forwarding proxy
 Token Client is a desktop application that provides
 local forwarding proxies for AI model backends.
 .
 Supports Ollama, vLLM, LM Studio, and llama.cpp.
EOF

# ── 5. .desktop 文件 ────────────────────────────────────

cat > "$DEB_DIR/usr/share/applications/$APP.desktop" << EOF
[Desktop Entry]
Name=Token Client
Comment=AI Model Forwarding Proxy
Exec=/usr/bin/$BINARY
Icon=$APP
Type=Application
Categories=Utility;Network;
Terminal=false
EOF

# ── 6. 打包 ─────────────────────────────────────────────

dpkg-deb --build "$DEB_DIR" "build/$DEB_NAME.deb"
rm -rf "$DEB_DIR"
rm appicon.png

echo ""
echo "  Done: build/$DEB_NAME.deb"
echo ""
echo "  Install:"
echo "    sudo dpkg -i build/$DEB_NAME.deb"
echo "    sudo apt install -f   # auto-install deps if needed"
echo ""
echo "  Run:"
echo "    token-client           # or from app menu"
