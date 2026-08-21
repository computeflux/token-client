#!/bin/bash
set -e

# 来源于网络，用于获取当前shell文件的路径
SOURCE="$0"
while [ -h "$SOURCE" ]; do # resolve $SOURCE until the file is no longer a symlink
    DIR="$( cd -P "$( dirname "$SOURCE"  )" && pwd  )"
    SOURCE="$(readlink "$SOURCE")"
    [[ $SOURCE != /*  ]] && SOURCE="$DIR/$SOURCE" # if $SOURCE was a relative symlink, we need to resolve it relative to the path where the symlink file was located
done
DIR="$( cd -P "$( dirname "$SOURCE"  )" && pwd  )"

cd "$DIR/../"

VERSION_FILE="$DIR/.version"
if [ ! -f "$VERSION_FILE" ]; then
    echo "ERROR: version file not found: $VERSION_FILE"
    exit 1
fi

VERSION="$(cat "$VERSION_FILE" | tr -d '[:space:]')"
if [ -z "$VERSION" ]; then
    echo "ERROR: version is empty in $VERSION_FILE"
    exit 1
fi

OSS_BUCKET="oss://compute-flux-test/client"
OS=$(uname -s)
CLI_ARTIFACT=""

echo "==> Publishing test build for $OS, version $VERSION"

# 1. 根据平台自动打包并确定产物路径
case "$OS" in
    Linux)
        APP="token-client"
        ARCH="amd64"
        DEB_NAME="${APP}_${VERSION}_${ARCH}"
        ARTIFACT="build/${DEB_NAME}.deb"
        CLI_ARTIFACT="build/computeflux-cli-${VERSION}"
        export VERSION
        "$DIR/package_linux.sh"

        # Linux 单独编译 CLI 二进制
        echo "==> Building CLI binary: $CLI_ARTIFACT"
        CGO_ENABLED=0 go build -ldflags="-w -s" -o "$CLI_ARTIFACT" ./app/cmd
        ;;
    Darwin)
        ARTIFACT="build/token-client-${VERSION}.dmg"
        export VERSION
        "$DIR/package_macos.sh"
        ;;
    *)
        echo "ERROR: unsupported OS: $OS"
        exit 1
        ;;
esac

if [ ! -f "$ARTIFACT" ]; then
    echo "ERROR: packaged artifact not found: $ARTIFACT"
    exit 1
fi

# 2. 自动上传主产物
echo "==> Uploading $ARTIFACT to $OSS_BUCKET"
ossutil64 -c "$DIR/.config" cp -f "$ARTIFACT" "$OSS_BUCKET/"

# 3. Linux 单独上传 CLI 二进制
if [ -n "$CLI_ARTIFACT" ] && [ -f "$CLI_ARTIFACT" ]; then
    echo "==> Uploading $CLI_ARTIFACT to $OSS_BUCKET"
    ossutil64 -c "$DIR/.config" cp -f "$CLI_ARTIFACT" "$OSS_BUCKET/"
fi

echo ""
echo "  Done: $OSS_BUCKET/$(basename "$ARTIFACT")"
if [ -n "$CLI_ARTIFACT" ]; then
    echo "        $OSS_BUCKET/$(basename "$CLI_ARTIFACT")"
fi
