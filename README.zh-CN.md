# Token Client

<p align="right">
  <a href="./README.md">English</a> |
  <strong>简体中文</strong> |
  <a href="./README.ja.md">日本語</a> |
  <a href="./README.ko.md">한국어</a> |
  <a href="./README.ru.md">Русский</a> |
  <a href="./README.de.md">Deutsch</a>
</p>

AI 模型转发代理客户端：支持桌面端（Wails 窗口）与 Server 模式（无 GUI，HTTP 服务），
可通过 Chrome 扩展或 API 转发模型请求到本地/远端模型后端。

## 安装

选择其中一种安装模式：**桌面客户端**（GUI）或 **Server 模式**（无界面 HTTP 服务）。

### 方式一：桌面客户端（GUI）

从 [GitHub Releases](https://github.com/computeflux/token-client/releases) 下载对应平台安装包：

- **Linux（Debian / Ubuntu）**：下载 `token-client_<version>_amd64.deb`（或 `arm64.deb`）并安装：
  ```bash
  sudo apt install ./token-client_<version>_amd64.deb
  ```
- **Linux（便携版）**：下载 `token-client-linux-amd64`（或 `arm64`），然后运行：
  ```bash
  chmod +x token-client-linux-amd64
  ./token-client-linux-amd64
  ```
- **macOS**：下载 `token-client-darwin-universal.dmg`，打开并将 `token-client.app` 拖入
  Applications（或使用 `.zip`）。
- **Windows**：下载 `token-client-windows-amd64.exe` 并运行。

桌面端内置自动更新。

### 方式二：Server 模式（无界面 HTTP 服务）

#### 一键安装

Linux / macOS：

```bash
curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/install-server.sh | sh
```

Windows（PowerShell）：

```powershell
irm https://raw.githubusercontent.com/computeflux/token-client/main/hack/install-server.ps1 | iex
```

安装完成后运行：

```bash
token-client-server
```

默认监听 `http://127.0.0.1:8080`（可用 `WAILS_SERVER_HOST` / `WAILS_SERVER_PORT` 修改）。

安装脚本会按系统/架构下载对应 Release 资产并校验 `SHA256SUMS`：
`token-client-server-linux-{amd64,arm64}`、`token-client-server-darwin-universal`、
`token-client-server-windows-amd64.exe`。

更多参数（指定版本、安装目录、自定义下载源）及卸载方式见 [docs/SERVER.md](./docs/SERVER.md)。

#### 一键卸载

Linux / macOS：

```bash
curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/uninstall-server.sh | sh
```

Windows（PowerShell）：

```powershell
irm https://raw.githubusercontent.com/computeflux/token-client/main/hack/uninstall-server.ps1 | iex
```

## 文档

- [自动升级机制](./docs/UPDATE.md)
- [Server 模式安装与卸载](./docs/SERVER.md)

## 开发与构建

```bash
# 前端
cd frontend && npm install && npm run build

# 桌面端
CGO_ENABLED=1 go build -tags production -trimpath \
  -ldflags "-X token-wails/app.currentVersion=dev -w -s" -o bin/token-client .

# Server 模式
CGO_ENABLED=1 go build -tags server,production -trimpath \
  -ldflags "-X token-wails/app.currentVersion=dev -w -s" -o bin/token-client-server .
```
