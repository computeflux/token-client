#!/bin/sh
# Token Client Server 开发启动脚本（Linux / macOS）
#
# 按 README / release 的构建方式构建前端与 server 二进制：
#   CGO_ENABLED=1 go build -tags server,production -trimpath \
#     -ldflags "-X token-wails/app.currentVersion=dev -w -s" -o bin/token-client-server-dev .
# 然后启动 HTTP 服务（默认 http://127.0.0.1:8080）。
# 默认监听 Go / 前端源码变更，自动重新构建并重启服务。
#
# 用法:
#   ./hack/dev-server.sh                # 监听变更，自动重建并重启
#   ./hack/dev-server.sh --no-watch     # 只构建并运行一次
#   ./hack/dev-server.sh --no-frontend  # 跳过前端构建（复用已有 frontend/dist）
#   ./hack/dev-server.sh --port 8081
#   ./hack/dev-server.sh --host 0.0.0.0
#   ./hack/dev-server.sh --help
#
# 环境变量:
#   WAILS_SERVER_HOST   监听地址（默认 0.0.0.0，可用 --host 覆盖）
#   WAILS_SERVER_PORT   监听端口（默认 8080，可用 --port 覆盖）
#   NPM                 包管理器命令（默认 npm）

set -eu

ROOT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
cd "$ROOT_DIR"

HOST="${WAILS_SERVER_HOST:-0.0.0.0}"
PORT="${WAILS_SERVER_PORT:-8080}"
PKG="${NPM:-npm}"

BIN_DIR="bin"
BIN_NAME="token-client-server-dev"
BIN="$BIN_DIR/$BIN_NAME"

WATCH=1
BUILD_FRONTEND=1
SERVER_PID=""
STAMP=""

usage() {
  cat <<'EOF'
Token Client Server 开发启动脚本（Linux / macOS）

用法:
  ./hack/dev-server.sh [选项]

选项:
  --no-watch        只构建并运行一次，不监听文件变更
  --no-frontend     跳过前端构建，复用已有 frontend/dist
  --host HOST       监听地址（默认 127.0.0.1）
  --port PORT       监听端口（默认 8080）
  -h, --help        显示帮助

环境变量:
  WAILS_SERVER_HOST  监听地址
  WAILS_SERVER_PORT  监听端口
  NPM                包管理器命令（默认 npm）

说明:
  构建方式与发布一致：go build -tags server,production -trimpath
  -ldflags "-X token-wails/app.currentVersion=dev -w -s"
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --no-watch)
      WATCH=0
      shift
      ;;
    --no-frontend)
      BUILD_FRONTEND=0
      shift
      ;;
    --host)
      [ $# -ge 2 ] || { echo "ERROR: --host requires a value" >&2; exit 1; }
      HOST="$2"
      shift 2
      ;;
    --port)
      [ $# -ge 2 ] || { echo "ERROR: --port requires a value" >&2; exit 1; }
      PORT="$2"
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

stop_server() {
  if [ -n "$SERVER_PID" ]; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
    SERVER_PID=""
  fi
}

cleanup() {
  stop_server
  if [ -n "$STAMP" ]; then
    rm -f "$STAMP"
    STAMP=""
  fi
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

require_command() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "ERROR: $1 not found. $2" >&2
    exit 1
  fi
}

check_linux_build_deps() {
  # Wails 的 Linux 构建（含 server 模式）需要这些 pkg-config 开发库（见 release.yml）。
  if [ "$(uname -s 2>/dev/null || echo unknown)" != "Linux" ]; then
    return 0
  fi
  if ! command -v pkg-config >/dev/null 2>&1; then
    echo "ERROR: pkg-config not found; install it first." >&2
    exit 1
  fi
  if ! pkg-config --exists gtk4 webkitgtk-6.0 libsoup-3.0 gio-unix-2.0 glib-2.0 2>/dev/null; then
    echo "ERROR: missing Wails Linux build dependencies (pkg-config: gtk4 webkitgtk-6.0 libsoup-3.0 gio-unix-2.0 glib-2.0)." >&2
    echo "  Debian/Ubuntu:" >&2
    echo "    sudo apt-get install -y libgtk-4-dev libwebkitgtk-6.0-dev libsoup-3.0-dev libglib2.0-dev libadwaita-1-dev pkg-config" >&2
    echo "  See .github/workflows/release.yml for the full dependency list." >&2
    exit 1
  fi
}

generate_bindings() {
  if [ "$BUILD_FRONTEND" != "1" ]; then
    return 0
  fi
  if ! command -v wails3 >/dev/null 2>&1; then
    return 0
  fi
  echo "==> Generating frontend bindings..."
  if ! wails3 generate bindings -clean=true; then
    echo "WARN: binding generation failed; continuing with existing frontend/bindings" >&2
  fi
}

build_frontend() {
  if [ "$BUILD_FRONTEND" != "1" ]; then
    return 0
  fi
  if [ ! -d frontend/node_modules ]; then
    echo "==> Installing frontend dependencies..."
    (cd frontend && "$PKG" install) || return 1
  fi
  echo "==> Building frontend..."
  (cd frontend && "$PKG" run build) || return 1
}

build_server() {
  echo "==> Building server binary ($BIN)..."
  mkdir -p "$BIN_DIR"
  CGO_ENABLED=1 go build -tags server,production -trimpath \
    -ldflags "-X token-wails/app.currentVersion=dev -w -s" \
    -o "$BIN" . || return 1
}

start_server() {
  echo "==> Starting server at http://$HOST:$PORT"
  WAILS_SERVER_HOST="$HOST" WAILS_SERVER_PORT="$PORT" "$BIN" &
  SERVER_PID=$!
}

bindings_signature() {
  find frontend/bindings -type f -exec cksum {} + 2>/dev/null | sort
}

changed_go_files() {
  find . \
    -path ./frontend -prune -o \
    -path ./bin -prune -o \
    -path ./.git -prune -o \
    -path ./node_modules -prune -o \
    -type f \
    \( -name '*.go' -o -name 'go.mod' -o -name 'go.sum' \) \
    ! -name '*_test.go' \
    -newer "$STAMP" -print 2>/dev/null
}

changed_frontend_files() {
  find frontend \
    -path frontend/node_modules -prune -o \
    -path frontend/dist -prune -o \
    -type f \
    -newer "$STAMP" -print 2>/dev/null
}

require_command go "请先安装 Go。"
check_linux_build_deps
if [ "$BUILD_FRONTEND" = "1" ]; then
  require_command "$PKG" "请先安装 Node.js / npm，或设置 NPM 指定包管理器。"
fi
if [ "$BUILD_FRONTEND" != "1" ] && [ ! -f frontend/dist/index.html ]; then
  echo "ERROR: frontend/dist/index.html not found; run without --no-frontend first." >&2
  exit 1
fi

echo "==> Token Client server dev"
generate_bindings
if ! build_frontend; then
  echo "ERROR: frontend build failed." >&2
  exit 1
fi
if ! build_server; then
  echo "ERROR: server build failed." >&2
  exit 1
fi
start_server

if [ "$WATCH" != "1" ]; then
  echo "==> Press Ctrl+C to stop."
  wait "$SERVER_PID" || true
  SERVER_PID=""
  exit 0
fi

STAMP="$(mktemp "${TMPDIR:-/tmp}/token-client-dev-server.XXXXXX")"
touch "$STAMP"
echo "==> Watching for changes (Ctrl+C to stop)..."

while :; do
  sleep 1

  if [ -n "$SERVER_PID" ] && ! kill -0 "$SERVER_PID" 2>/dev/null; then
    wait "$SERVER_PID" 2>/dev/null || true
    SERVER_PID=""
    echo "==> Server exited; waiting for changes to rebuild and restart..." >&2
  fi

  go_changed="$(changed_go_files)"
  fe_changed="$(changed_frontend_files)"
  if [ -z "$go_changed" ] && [ -z "$fe_changed" ]; then
    continue
  fi

  if [ -n "$go_changed" ]; then
    echo "==> Go changes detected:"
    printf '%s\n' "$go_changed" | sed 's/^/    /'

    old_sig="$(bindings_signature)"
    generate_bindings
    if [ "$(bindings_signature)" != "$old_sig" ]; then
      fe_changed="bindings"
    fi
  fi
  if [ -n "$fe_changed" ]; then
    echo "==> Frontend changes detected."
  fi

  if [ -n "$fe_changed" ]; then
    if ! build_frontend; then
      echo "ERROR: frontend build failed; waiting for next change..." >&2
      touch "$STAMP"
      continue
    fi
  fi
  if ! build_server; then
    echo "ERROR: server build failed; waiting for next change..." >&2
    touch "$STAMP"
    continue
  fi

  stop_server
  start_server
  touch "$STAMP"
done
