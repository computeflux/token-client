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

> 注意：server 模式当前登录回调只允许本机 / 局域网地址（`localhost`、`127.0.0.0/8`、
> `10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`169.254.0.0/16`、`::1`、`fc00::/7`、`fe80::/10`）。
> 如暴露到公网，请放在带鉴权的反向代理后面。
