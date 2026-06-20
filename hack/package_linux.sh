#!/bin/bash
set -e

# ============================================================
#  Token Client Linux .deb 打包脚本 (Wails v3)
#  依赖: dpkg-deb (apt install dpkg-dev)
#  产出: token-client_1.0.0_amd64.deb
# ============================================================

APP="token-client"
BINARY="token-client"
BUILD_BIN="bin/$BINARY"

if [ -z "$VERSION" ]; then
    VERSION=$(git describe --tags --always --dirty 2>/dev/null || echo "1.0.0")
    VERSION=${VERSION#v}
fi
# dpkg 要求版本号以数字开头，纯 commit hash 需要加前缀
if ! echo "$VERSION" | grep -q '^[0-9]'; then
    VERSION="0.0.0-$VERSION"
fi
ARCH="amd64"
DEB_NAME="${APP}_${VERSION}_${ARCH}"
DEB_DIR="build/$DEB_NAME"

rm -rf ./bin

echo "==> Packaging $APP v$VERSION ($ARCH)"

# ── 1. 检查依赖 ──────────────────────────────────────────

if [ ! -d "../tee-node" ]; then
    echo "ERROR: ../tee-node not found (required by go.mod replace directive)"
    echo "Please clone tee-node to ../tee-node first:"
    echo "  git clone <tee-node-url> ../tee-node"
    exit 1
fi

# ── 2. 编译 ──────────────────────────────────────────────

if [ ! -f "$BUILD_BIN" ]; then
    echo "Binary not found, building..."
    cd frontend && npm install --silent && npm run build && cd ..
    cp -f build/appicon.png appicon.png 2>/dev/null || true
    CGO_ENABLED=1 wails3 build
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
Depends: libgtk-4-1, libwebkitgtk-6.0-4, libadwaita-1-0
Maintainer: Token Proxy Team
Description: Token Client - AI model forwarding proxy
 Token Client is a desktop application that provides
 local forwarding proxies for AI model backends.
 .
 Supports Ollama, vLLM, LM Studio, and llama.cpp.
EOF

# ── 5. .desktop 文件 ────────────────────────────────────

cat > "$DEB_DIR/usr/share/applications/org.wails.token_client.desktop" << EOF
[Desktop Entry]
Name=Token Client
Comment=AI Model Forwarding Proxy
Exec=/usr/bin/$BINARY %u
Icon=$APP
Type=Application
Categories=Utility;Network;
MimeType=x-scheme-handler/compute-flux-token-client;
Terminal=false
StartupWMClass=org.wails.token_client
StartupNotify=true
EOF

# ── 6. DEBIAN postinst ───────────────────────────────────

cat > "$DEB_DIR/DEBIAN/postinst" << EOF
#!/bin/bash
set -e
# Remove old desktop files from previous installs to avoid duplicate launchers
rm -f /usr/share/applications/token-client.desktop
for user_home in /home/*; do
    if [ -d "\$user_home/.local/share/applications" ]; then
        rm -f "\$user_home/.local/share/applications/token-client.desktop"
    fi
done
if [ -d "\$HOME/.local/share/applications" ]; then
    rm -f "\$HOME/.local/share/applications/token-client.desktop"
fi
if [ -x "\$(command -v update-desktop-database)" ]; then
    update-desktop-database /usr/share/applications
fi
if [ -x "\$(command -v update-icon-caches)" ]; then
    update-icon-caches /usr/share/icons/hicolor
elif [ -x "\$(command -v gtk-update-icon-cache)" ]; then
    gtk-update-icon-cache -f /usr/share/icons/hicolor
fi
exit 0
EOF
chmod 755 "$DEB_DIR/DEBIAN/postinst"

# ── 7. DEBIAN postrm ─────────────────────────────────────

cat > "$DEB_DIR/DEBIAN/postrm" << EOF
#!/bin/bash
set -e
if [ "\$1" = "remove" ] || [ "\$1" = "purge" ]; then
    rm -f /usr/share/applications/token-client.desktop
    if [ -x "\$(command -v update-desktop-database)" ]; then
        update-desktop-database /usr/share/applications
    fi
fi
exit 0
EOF
chmod 755 "$DEB_DIR/DEBIAN/postrm"

# ── 8. 打包 ─────────────────────────────────────────────

dpkg-deb --build "$DEB_DIR" "build/$DEB_NAME.deb"
rm -rf "$DEB_DIR"

echo ""
echo "  Done: build/$DEB_NAME.deb"
echo ""
echo "  Install:"
echo "    sudo dpkg -i build/$DEB_NAME.deb"
echo "    sudo apt install -f   # auto-install deps if needed"
echo ""
echo "  Update desktop database:"
echo "    update-desktop-database ~/.local/share/applications/"
echo ""
echo "  Run:"
echo "    $BINARY           # or from app menu"
