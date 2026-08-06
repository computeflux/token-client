#!/bin/bash
set -e

# ============================================================
#  Token Client Linux .deb 打包脚本（CI / 本地通用）
#  用法: ./hack/package_deb.sh <源二进制> <版本> <输出目录> [架构]
#  产出: <输出目录>/token-client_<版本>_<架构>.deb
#  依赖: dpkg-deb
# ============================================================

BIN="$1"
VER="$2"
OUT="${3:-build}"
ARCH="${4:-amd64}"

[ -n "$BIN" ] || { echo "ERROR: 缺少源二进制参数"; exit 1; }
[ -n "$VER" ] || { echo "ERROR: 缺少版本参数"; exit 1; }
[ -f "$BIN" ] || { echo "ERROR: 源二进制不存在: $BIN"; exit 1; }

APP="token-client"
DEB_NAME="${APP}_${VER}_${ARCH}"
DEB_DIR="$OUT/$DEB_NAME"
DEB_FILE="$OUT/$DEB_NAME.deb"

echo "==> 打包 $DEB_NAME"

rm -rf "$DEB_DIR"
mkdir -p "$DEB_DIR/DEBIAN"
mkdir -p "$DEB_DIR/usr/bin"
mkdir -p "$DEB_DIR/usr/share/applications"
mkdir -p "$DEB_DIR/usr/share/icons/hicolor/256x256/apps"

cp "$BIN" "$DEB_DIR/usr/bin/$APP"
chmod 755 "$DEB_DIR/usr/bin/$APP"

if [ -f build/appicon.png ]; then
    cp build/appicon.png "$DEB_DIR/usr/share/icons/hicolor/256x256/apps/$APP.png"
fi

SIZE=$(du -sk "$DEB_DIR" | cut -f1)

cat > "$DEB_DIR/DEBIAN/control" << EOF
Package: $APP
Version: $VER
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

cat > "$DEB_DIR/usr/share/applications/org.wails.token_client.desktop" << EOF
[Desktop Entry]
Name=Token Client
Comment=AI Model Forwarding Proxy
Exec=/usr/bin/$APP %u
Icon=$APP
Type=Application
Categories=Utility;Network;
MimeType=x-scheme-handler/compute-flux-token-client;
Terminal=false
StartupWMClass=org.wails.token_client
StartupNotify=true
EOF

cat > "$DEB_DIR/DEBIAN/postinst" << EOF
#!/bin/bash
set -e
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

dpkg-deb --build "$DEB_DIR" "$DEB_FILE" > /dev/null
rm -rf "$DEB_DIR"

echo "==> 完成: $DEB_FILE"
