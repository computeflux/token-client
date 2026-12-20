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

## Server 模式一键安装

### Linux / macOS

```bash
curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/install-server.sh | sh
```

### Windows（PowerShell）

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

### 一键卸载

Linux / macOS：

```bash
curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/uninstall-server.sh | sh
```

Windows（PowerShell）：

```powershell
irm https://raw.githubusercontent.com/computeflux/token-client/main/hack/uninstall-server.ps1 | iex
```

## 桌面客户端

桌面端安装包与可执行文件见 [GitHub Releases](https://github.com/computeflux/token-client/releases)。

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
