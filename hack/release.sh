#!/bin/bash
set -e

# ============================================================
#  Token Client 自动升级发布脚本
#  在对应平台运行，构建该平台的"便携二进制"资产（updater 直接替换目标），
#  生成 SHA256SUMS，可选发布 GitHub Release。
#
#  用法:
#    ./hack/release.sh              # 构建当前平台资产 + 更新 SHA256SUMS
#    ./hack/release.sh --publish    # 构建后创建 GitHub Release
#    VERSION=1.2.3 ./hack/release.sh --publish   # 指定版本
#
#  资产命名（wails updater 默认按 GOOS+GOARCH 子串匹配）:
#    token-client-linux-amd64
#    token-client-windows-amd64.exe
#    token-client-darwin-universal.zip   (内含 .app)
# ============================================================

SOURCE="$0"
while [ -h "$SOURCE" ]; do
    DIR="$( cd -P "$( dirname "$SOURCE"  )" && pwd  )"
    SOURCE="$(readlink "$SOURCE")"
    [[ $SOURCE != /*  ]] && SOURCE="$DIR/$SOURCE"
done
DIR="$( cd -P "$( dirname "$SOURCE"  )" && pwd  )"
cd "$DIR/../"

PUBLISH=false
[ "$1" = "--publish" ] && PUBLISH=true

# ── 版本 ────────────────────────────────────────────────
if [ -z "$VERSION" ]; then
    if [ -f "$DIR/.version" ]; then
        VERSION="$(cat "$DIR/.version" | tr -d '[:space:]')"
    fi
fi
if [ -z "$VERSION" ]; then
    VERSION=$(git describe --tags --always 2>/dev/null | sed 's/^v//' || echo "0.0.1")
fi
VERSION="${VERSION#v}"
echo "==> Release version: $VERSION"

OS=$(uname -s)
ASSET=""
SUMS_FILE="bin/SHA256SUMS"

# ── 构建前端 ────────────────────────────────────────────
if [ ! -d frontend/dist ]; then
    echo "==> Building frontend..."
    (cd frontend && npm install --silent && npm run build)
fi

# ── 按平台构建 ──────────────────────────────────────────
case "$OS" in
    Linux)
        ASSET="token-client-linux-amd64"
        echo "==> Building $ASSET (CGO)..."
        CGO_ENABLED=1 go build -tags production -trimpath \
            -ldflags "-X main.currentVersion=$VERSION -w -s" \
            -o "bin/$ASSET" .
        ;;
    Darwin)
        echo "==> Building .app (wails3 darwin:package)..."
        APP_VERSION="$VERSION" wails3 task darwin:package
        APP_BUNDLE="bin/token-client.app"
        [ -d "$APP_BUNDLE" ] || { echo "ERROR: $APP_BUNDLE not found"; exit 1; }
        ASSET="token-client-darwin-universal.zip"
        echo "==> Zipping $ASSET ..."
        (cd bin && rm -f "$ASSET" && zip -qr "$ASSET" token-client.app)
        ;;
    MINGW*|MSYS*|CYGWIN*)
        ASSET="token-client-windows-amd64.exe"
        echo "==> Building $ASSET ..."
        go build -tags production -trimpath \
            -ldflags "-X main.currentVersion=$VERSION -w -s" \
            -o "bin/$ASSET" .
        ;;
    *)
        echo "ERROR: unsupported OS: $OS"
        exit 1
        ;;
esac

[ -f "bin/$ASSET" ] || { echo "ERROR: bin/$ASSET not found"; exit 1; }
echo "==> Asset: bin/$ASSET"

# ── SHA256SUMS（追加合并多平台产物） ────────────────────
mkdir -p bin
touch "$SUMS_FILE"
# 移除本资产旧条目，保留其他平台
grep -v "  $ASSET\$" "$SUMS_FILE" > "$SUMS_FILE.tmp" 2>/dev/null || true
mv "$SUMS_FILE.tmp" "$SUMS_FILE"
(cd bin && sha256sum "$ASSET") >> "$SUMS_FILE"
echo "==> SHA256SUMS updated:"
cat "$SUMS_FILE"

# ── 发布 ────────────────────────────────────────────────
if [ "$PUBLISH" = "true" ]; then
    command -v gh >/dev/null 2>&1 || { echo "ERROR: gh CLI not found (install: https://cli.github.com)"; exit 1; }
    TAG="v$VERSION"
    if gh release view "$TAG" >/dev/null 2>&1; then
        echo "==> Release $TAG exists, uploading assets..."
        gh release upload "$TAG" "bin/$ASSET" --clobber
        gh release upload "$TAG" "$SUMS_FILE" --clobber
    else
        echo "==> Creating release $TAG ..."
        gh release create "$TAG" \
            --title "v$VERSION" \
            --notes "Token Client v$VERSION" \
            "bin/$ASSET" "$SUMS_FILE"
    fi
    echo "==> Published: $TAG"
fi

echo ""
echo "  Done."
echo "  在多平台分别运行本脚本收集资产后，SHA256SUMS 合并所有平台产物。"
echo "  发布: ./hack/release.sh --publish"
