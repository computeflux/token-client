#!/bin/sh
# Token Client Server 一键安装脚本（Linux / macOS）
#
# 用法:
#   curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/install-server.sh | sh
#
# 可选环境变量:
#   TOKEN_CLIENT_VERSION=vX.Y.Z        指定版本（默认 latest）
#   TOKEN_CLIENT_INSTALL_DIR=...       安装目录（默认 $HOME/.local/bin）
#   TOKEN_CLIENT_RELEASE_BASE_URL=...  自定义下载源（镜像/测试）
#
# 也可传参:
#   --version vX.Y.Z
#   --dir /path/to/dir
#   --help

set -eu

REPO="computeflux/token-client"
BIN_NAME="token-client-server"

VERSION="${TOKEN_CLIENT_VERSION:-}"
INSTALL_DIR="${TOKEN_CLIENT_INSTALL_DIR:-$HOME/.local/bin}"
RELEASE_BASE_URL="${TOKEN_CLIENT_RELEASE_BASE_URL:-}"

usage() {
  cat <<'EOF'
Token Client Server installer (Linux / macOS)

Usage:
  curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/install-server.sh | sh

Options:
  --version vX.Y.Z    Install a specific release version (default: latest)
  --dir DIR           Install directory (default: $HOME/.local/bin)
  -h, --help          Show this help

Environment:
  TOKEN_CLIENT_VERSION
  TOKEN_CLIENT_INSTALL_DIR
  TOKEN_CLIENT_RELEASE_BASE_URL
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --version)
      [ $# -ge 2 ] || { echo "ERROR: --version requires a value" >&2; exit 1; }
      VERSION="$2"
      shift 2
      ;;
    --dir)
      [ $# -ge 2 ] || { echo "ERROR: --dir requires a value" >&2; exit 1; }
      INSTALL_DIR="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "ERROR: unknown argument: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

OS_NAME="$(uname -s 2>/dev/null || echo unknown)"
case "$OS_NAME" in
  Linux) OS="linux" ;;
  Darwin) OS="darwin" ;;
  *)
    echo "ERROR: unsupported OS: $OS_NAME (Windows 请使用 hack/install-server.ps1)" >&2
    exit 1
    ;;
esac

if [ "$OS" = "darwin" ]; then
  ASSET="token-client-server-darwin-universal"
else
  ARCH_NAME="$(uname -m 2>/dev/null || echo unknown)"
  case "$ARCH_NAME" in
    x86_64|amd64) ARCH="amd64" ;;
    arm64|aarch64) ARCH="arm64" ;;
    *)
      echo "ERROR: unsupported architecture: $ARCH_NAME" >&2
      exit 1
      ;;
  esac
  ASSET="token-client-server-linux-$ARCH"
fi

if [ -n "$VERSION" ]; then
  case "$VERSION" in
    v*) ;;
    *) VERSION="v$VERSION" ;;
  esac
fi

if [ -n "$RELEASE_BASE_URL" ]; then
  BASE_URL="${RELEASE_BASE_URL%/}"
elif [ -n "$VERSION" ]; then
  BASE_URL="https://github.com/$REPO/releases/download/$VERSION"
else
  BASE_URL="https://github.com/$REPO/releases/latest/download"
fi

download() {
  url="$1"
  dest="$2"
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL --retry 3 --retry-delay 1 -o "$dest" "$url"
  elif command -v wget >/dev/null 2>&1; then
    wget -qO "$dest" "$url"
  else
    echo "ERROR: curl or wget is required" >&2
    exit 1
  fi
}

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print $1}'
  elif command -v openssl >/dev/null 2>&1; then
    openssl dgst -sha256 -r "$1" | awk '{print $1}'
  else
    echo "ERROR: no sha256 tool found (need sha256sum, shasum or openssl)" >&2
    exit 1
  fi
}

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/token-client-server-install.XXXXXX")"
cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup 0 1 2 15

echo "==> Downloading $ASSET ..."
download "$BASE_URL/$ASSET" "$TMP_DIR/$ASSET"
echo "==> Downloading SHA256SUMS ..."
download "$BASE_URL/SHA256SUMS" "$TMP_DIR/SHA256SUMS"

EXPECTED="$(
  awk -v f="$ASSET" '
    {
      name = $2
      sub(/^\*/, "", name)
      sub(/^\.\//, "", name)
      if (name == f) {
        print tolower($1)
        exit
      }
    }
  ' "$TMP_DIR/SHA256SUMS"
)"
if [ -z "$EXPECTED" ]; then
  echo "ERROR: SHA256SUMS has no entry for $ASSET" >&2
  exit 1
fi

ACTUAL="$(sha256_of "$TMP_DIR/$ASSET" | tr 'A-F' 'a-f')"
if [ "$ACTUAL" != "$EXPECTED" ]; then
  echo "ERROR: SHA256 mismatch for $ASSET" >&2
  echo "  expected: $EXPECTED" >&2
  echo "  actual:   $ACTUAL" >&2
  exit 1
fi
echo "==> SHA256 verified"

mkdir -p "$INSTALL_DIR"
TMP_DEST="$INSTALL_DIR/.$BIN_NAME.tmp.$$"
cp "$TMP_DIR/$ASSET" "$TMP_DEST"
chmod 755 "$TMP_DEST"
mv -f "$TMP_DEST" "$INSTALL_DIR/$BIN_NAME"

echo ""
echo "==> Installed $BIN_NAME to $INSTALL_DIR/$BIN_NAME"
case ":${PATH:-}:" in
  *":$INSTALL_DIR:"*) ;;
  *)
    echo "Note: $INSTALL_DIR is not in PATH."
    echo "      Add it with: export PATH=\"$INSTALL_DIR:\$PATH\""
    ;;
esac
echo "Run: $INSTALL_DIR/$BIN_NAME   (default: http://127.0.0.1:8080)"
