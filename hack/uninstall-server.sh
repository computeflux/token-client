#!/bin/sh
# Token Client Server 一键卸载脚本（Linux / macOS）
#
# 用法:
#   curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/uninstall-server.sh | sh
#
# 可选环境变量:
#   TOKEN_CLIENT_INSTALL_DIR=...  安装目录（默认 $HOME/.local/bin）
#
# 也可传参:
#   --dir /path/to/dir
#   --help

set -eu

BIN_NAME="token-client-server"
INSTALL_DIR="${TOKEN_CLIENT_INSTALL_DIR:-$HOME/.local/bin}"

usage() {
  cat <<'EOF'
Token Client Server uninstaller (Linux / macOS)

Usage:
  curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/uninstall-server.sh | sh

Options:
  --dir DIR    Install directory (default: $HOME/.local/bin)
  -h, --help   Show this help

Environment:
  TOKEN_CLIENT_INSTALL_DIR
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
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

TARGET="$INSTALL_DIR/$BIN_NAME"

if [ ! -e "$TARGET" ]; then
  echo "==> $BIN_NAME is not installed at $TARGET (nothing to do)"
  exit 0
fi

rm -f "$TARGET"
# 清理安装脚本可能遗留的临时文件
rm -f "$INSTALL_DIR/.$BIN_NAME.tmp."* 2>/dev/null || true

echo "==> Removed $TARGET"
echo "Note: if $BIN_NAME is currently running, stop it manually."
