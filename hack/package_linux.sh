#!/bin/bash
set -e

# ============================================================
#  Token Proxy Linux .deb 打包脚本
#  依赖: dpkg-deb (apt install dpkg-dev)
#  产出: token-proxy_1.0.0_amd64.deb
# ============================================================

APP="token-proxy"
BINARY="token-wails"
BUILD_BIN="build/bin/$BINARY"

VERSION=$(git describe --tags --always --dirty 2>/dev/null || echo "1.0.0")
VERSION=${VERSION#v}
ARCH="amd64"
DEB_NAME="${APP}_${VERSION}_${ARCH}"
DEB_DIR="build/$DEB_NAME"

echo "==> Packaging $APP v$VERSION ($ARCH)"

# ── 1. 检查二进制 ──────────────────────────────────────

if [ ! -f "$BUILD_BIN" ]; then
    echo "Binary not found, building..."
    cd frontend && npm install --silent && npm run build && cd ..
    sed -i '/replace github.com\/computeflux\/tee-provider/d' go.mod
    CGO_ENABLED=1 wails build -platform linux/amd64 -tags webkit2_41
fi

[ -f "$BUILD_BIN" ] || { echo "ERROR: $BUILD_BIN not found"; exit 1; }

# ── 2. 构建 deb 目录结构 ────────────────────────────────

rm -rf "$DEB_DIR"
mkdir -p "$DEB_DIR/DEBIAN"
mkdir -p "$DEB_DIR/usr/bin"
mkdir -p "$DEB_DIR/usr/share/applications"

cp "$BUILD_BIN" "$DEB_DIR/usr/bin/$BINARY"
chmod 755 "$DEB_DIR/usr/bin/$BINARY"

# ── 3. DEBIAN/control ───────────────────────────────────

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
Description: Token Proxy - AI model forwarding proxy
 Token Proxy is a desktop application that provides
 local forwarding proxies for AI model backends.
 .
 Supports Ollama, vLLM, LM Studio, and llama.cpp.
EOF

# ── 4. .desktop 文件 ────────────────────────────────────

cat > "$DEB_DIR/usr/share/applications/$APP.desktop" << EOF
[Desktop Entry]
Name=Token Proxy
Comment=AI Model Forwarding Proxy
Exec=/usr/bin/$BINARY
Type=Application
Categories=Utility;Network;
Terminal=false
EOF

# ── 5. 打包 ─────────────────────────────────────────────

dpkg-deb --build "$DEB_DIR" "build/$DEB_NAME.deb"
rm -rf "$DEB_DIR"

echo ""
echo "  Done: build/$DEB_NAME.deb"
echo ""
echo "  Install:"
echo "    sudo dpkg -i build/$DEB_NAME.deb"
echo "    sudo apt install -f   # auto-install deps if needed"
echo ""
echo "  Run:"
echo "    token-wails           # or from app menu"
