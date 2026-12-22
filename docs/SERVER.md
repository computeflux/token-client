# Token Client Server

Server 模式为无 GUI 的 HTTP 服务（Wails `-tags server,production`），默认监听 `127.0.0.1:8080`。

## 一键安装

### Linux / macOS

```bash
curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/install-server.sh | sh
```

### Windows（PowerShell）

```powershell
irm https://raw.githubusercontent.com/computeflux/token-client/main/hack/install-server.ps1 | iex
```

安装脚本会自动：

1. 识别系统与架构，下载对应的 server 资产：
   - Linux：`token-client-server-linux-amd64` / `token-client-server-linux-arm64`
   - macOS：`token-client-server-darwin-universal`
   - Windows：`token-client-server-windows-amd64.exe`
2. 下载并校验 `SHA256SUMS`（校验失败直接中止）。
3. 安装到可执行路径：
   - Linux / macOS：`~/.local/bin/token-client-server`
   - Windows：`%LOCALAPPDATA%\Programs\token-client\bin\token-client-server.exe`（并加入用户 PATH）

## 可选参数 / 环境变量

Linux / macOS：

```bash
# 指定版本
curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/install-server.sh | sh -s -- --version v0.0.21

# 指定安装目录
TOKEN_CLIENT_INSTALL_DIR=/opt/token-client curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/install-server.sh | sh

# 自定义下载源（镜像 / 内网测试）
TOKEN_CLIENT_RELEASE_BASE_URL=http://mirror.example.com/token-client sh hack/install-server.sh
```

Windows：

```powershell
$env:TOKEN_CLIENT_VERSION = "v0.0.21"
$env:TOKEN_CLIENT_INSTALL_DIR = "C:\tools\token-client"
irm https://raw.githubusercontent.com/computeflux/token-client/main/hack/install-server.ps1 | iex
```

## 卸载

### Linux / macOS

```bash
curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/uninstall-server.sh | sh
```

自定义安装目录时传入相同目录：

```bash
TOKEN_CLIENT_INSTALL_DIR=/opt/token-client \
  curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/uninstall-server.sh | sh
```

### Windows（PowerShell）

```powershell
irm https://raw.githubusercontent.com/computeflux/token-client/main/hack/uninstall-server.ps1 | iex
```

Windows 卸载会停止正在运行的 `token-client-server` 进程、删除 `token-client-server.exe`、从用户 `PATH` 移除安装目录，并在目录为空时清理目录。

## 运行

```bash
token-client-server
# 打开 http://127.0.0.1:8080
```

可配置监听地址与端口（Wails server 环境变量）：

```bash
WAILS_SERVER_HOST=0.0.0.0 WAILS_SERVER_PORT=8080 token-client-server
```

> 注意：server 模式当前跳转登录回调只允许本机 / 局域网地址（`localhost`、`127.0.0.0/8`、
> `10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`169.254.0.0/16`、`::1`、`fc00::/7`、`fe80::/10`）。
> 通过非本机 / 非局域网地址访问时，页面会自动弹出 API Key 登录弹窗：填写 ComputeFlux 平台 API Key
> 即可使用全部功能（校验通过后以 `authMode: apikey` 保存）。弹窗可关闭，关闭后本地模型、厂商 Key 等功能不受影响；
> 之后可在「算力共享」页的登录横幅重新打开弹窗。
> 如暴露到公网，请放在带鉴权的反向代理后面。

## 开发模式（本地调试）

本地开发可使用启动脚本 `hack/dev-server.sh`（Linux / macOS），构建方式与发布一致
（`go build -tags server,production -trimpath ...`），并默认监听源码变更，自动重新构建并重启服务：

```bash
./hack/dev-server.sh
# 或
task dev:server
```

常用参数：

```bash
./hack/dev-server.sh --no-watch     # 只构建并运行一次，不监听变更
./hack/dev-server.sh --no-frontend  # 跳过前端构建，复用已有 frontend/dist
./hack/dev-server.sh --port 8081    # 指定监听端口
./hack/dev-server.sh --host 0.0.0.0 # 指定监听地址
./hack/dev-server.sh --help
```

环境变量：`WAILS_SERVER_HOST`（默认 `127.0.0.1`）、`WAILS_SERVER_PORT`（默认 `8080`）。

说明：

- 需要 Go 与 Node.js / npm；Linux 上需安装 Wails 的 CGO/GTK 构建依赖（同桌面端构建），
  缺失时脚本会提示安装命令（如 `sudo apt-get install -y libgtk-4-dev libwebkitgtk-6.0-dev libsoup-3.0-dev libglib2.0-dev libadwaita-1-dev pkg-config`）。
- 监听源码变更：前端源码变化时重新构建前端；Go 变更时重新编译并重启 server
  （如已安装 `wails3` CLI，还会自动重新生成前端 bindings，bindings 变化时一并重建前端）。
  编译失败时保持旧服务运行，等待下次修改。
