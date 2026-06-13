# Token Proxy — Linux 部署指南

## 项目简介

Token Proxy 是一个基于 Wails v2 的桌面应用，提供模型转发代理功能。  
前端：React + TypeScript + Tailwind CSS v4  
后端：Go  

---

## 环境要求

### 1. 系统要求

- **操作系统**：Linux（推荐 Ubuntu 22.04+ / Debian 12+）
- **架构**：amd64

### 2. 安装系统依赖

```bash
# Ubuntu / Debian
sudo apt update
sudo apt install -y \
  build-essential \
  pkg-config \
  libgtk-3-dev \
  libwebkit2gtk-4.1-dev \
  libayatana-appindicator3-dev \
  librsvg2-dev
```

> **注意**：必须安装 `libwebkit2gtk-4.1-dev`（4.1 版本），不支持 4.0。

其他发行版：

```bash
# Fedora
sudo dnf install gcc-c++ pkgconf-pkg-config gtk3-devel webkit2gtk4.1-devel libappindicator-gtk3-devel librsvg2-devel

# Arch Linux
sudo pacman -S base-devel gtk3 webkit2gtk-4.1 libappindicator-gtk3 librsvg
```

### 3. 安装 Go

需要 Go 1.21+（项目使用 Go 1.26，建议安装最新稳定版）。

```bash
# 方式一：官方二进制安装
wget https://go.dev/dl/go1.24.5.linux-amd64.tar.gz
sudo rm -rf /usr/local/go
sudo tar -C /usr/local -xzf go1.24.5.linux-amd64.tar.gz
echo 'export PATH=$PATH:/usr/local/go/bin' >> ~/.bashrc
echo 'export PATH=$PATH:$HOME/go/bin' >> ~/.bashrc
source ~/.bashrc

# 验证
go version
```

### 4. 安装 Node.js

需要 Node.js 18+。

```bash
# 方式一：使用 nvm（推荐）
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
source ~/.bashrc
nvm install 22
nvm use 22

# 方式二：使用 NodeSource
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs

# 验证
node --version
npm --version
```

### 5. 安装 Wails CLI

```bash
go install github.com/wailsapp/wails/v2/cmd/wails@latest

# 验证
wails version

# 检查环境是否完整（可选）
wails doctor
```

### 6.（可选）安装 Docker

如果使用容器的模型管理功能（Ollama 等），需要安装 Docker。

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
# 重新登录后生效
```

---

## 获取代码

```bash
git clone <仓库地址> token-client
cd token-client
```

> **注意**：项目依赖本地的 `tee-node` 模块（`go.mod` 中 `replace github.com/computeflux/tee-provider => ../tee-node`），请确保 `../tee-node` 目录存在。  
> 可在 `go.mod` 中删除或修改本行 `replace` 指令以跳过该依赖。

---

## 编译

### 前端构建

```bash
cd frontend
npm install
npm run build
cd ..
```

### 后端构建

```bash
# 完整构建（生成可执行文件）
CGO_ENABLED=1 wails build -tags webkit2_41

# 仅构建 Go 二进制测试
go build -tags webkit2_41 -o /dev/null ./...
```

编译产物位于 `build/bin/token-wails`。

### 开发模式

```bash
# 启动开发模式（前端热更新）
CGO_ENABLED=1 wails dev -tags webkit2_41
```

---

## 运行

```bash
# 直接运行编译产物
./build/bin/token-wails
```

首次启动会打开登录页面，登录后即可使用。

---

## 配置说明

应用配置已硬编码在 `app_config.go` 中：

| 参数 | 值 | 说明 |
|------|-----|------|
| `defaultGatewayAddr` | `test-api.computeflux.ai:19000` | 网关地址 |
| `defaultAPIBaseURL` | `https://test-api.computeflux.ai:88` | API 基础地址 |
| `defaultLoginURL` | `https://test.computeflux.ai/login` | 登录页面地址 |

如需修改，编辑 `app_config.go` 中的常量后重新编译即可。

模型后端配置保存在用户配置目录 `~/.config/token-client/model_backends.json` 中，由应用自动管理。

---

## 目录结构

```
token-client/
├── app.go              # 应用主入口（Wails 生命周期）
├── app_config.go       # 硬编码配置
├── auth.go             # 登录认证
├── main.go             # Wails 启动绑定
├── models.go           # 模型列表查询
├── model_config.go     # 模型后端配置持久化
├── model_gateway.go    # 网关连接管理
├── model_proxy.go      # 本地转发代理
├── docker.go           # Docker 容器管理
├── tray.go             # 系统托盘
├── frontend/           # 前端（React + Vite）
│   ├── src/
│   ├── package.json
│   └── vite.config.ts
├── build/              # 编译产物
├── wails.json          # Wails 项目配置
├── Makefile            # 构建命令
└── go.mod
```

---

## 常见问题

### `libwebkit2gtk-4.1 not found`

确认安装了正确的版本：

```bash
pkg-config --cflags webkit2gtk-4.1
```

如果没有输出，说明未安装或安装了错误版本（如 4.0）。

### `CGO_ENABLED=0` 错误

Wails 需要 CGO，确保使用 `CGO_ENABLED=1`。

### 构建时缺少 `tee-node`

如果不需要 `tee-provider` 依赖，编辑 `go.mod`，删除：
```
replace github.com/computeflux/tee-provider => ../tee-node
```

### 窗口无法启动 / GTK 错误

确保 `libgtk-3-dev` 已安装，并检查 `XDG_RUNTIME_DIR` 环境变量是否正常（通常 Wayland/X11 会话自动设置）。

### Docker 操作权限不足

```bash
sudo usermod -aG docker $USER
# 注销重新登录
```
