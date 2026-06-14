# Token Client — Linux 部署指南

## 项目简介

Token Proxy 是一个基于 Wails v2 的桌面应用，提供模型转发代理功能。
前端：React + TypeScript + Tailwind CSS v4  
后端：Go

---

## 自动构建

每次推送 `v*` 标签（如 `v1.0.0`）或手动触发 Workflow 时，GitHub Actions 自动编译三个平台：

| 平台 | 产物 |
|------|------|
| Linux amd64 | `token-client_*.deb` + `token-client`（二进制） |
| macOS universal | `token-client.dmg`（ad-hoc 签名） |
| Windows amd64 | `token-client.exe` |

下载方式：GitHub 仓库 → Actions → 最近的 Build → Artifacts。

---

## 一、用户安装（已编译好的二进制）

如果你拿到的是已经编译好的 `token-client` 可执行文件，只需安装运行时库即可运行。

### 系统要求

- **操作系统**：Linux（推荐 Ubuntu 22.04+ / Debian 12+）
- **架构**：amd64

### 安装

**方式一：.deb 包（推荐）**

```bash
sudo dpkg -i token-client_1.0.0_amd64.deb
# .deb 自动声明依赖，如有缺失：
sudo apt install -f
```

安装后可通过应用菜单或终端 `token-client` 启动。

**方式二：免安装运行**

```bash
chmod +x token-client
./token-client
```

此方式需要手动安装运行时依赖：

```bash
sudo apt install -y \
  libgtk-3-0 \
  libwebkit2gtk-4.1-0 \
  libayatana-appindicator3-1 \
  librsvg2-2
```

```bash
# Fedora
sudo dnf install gtk3 webkit2gtk4.1 libappindicator-gtk3 librsvg2
```

```bash
# Arch Linux
sudo pacman -S gtk3 webkit2gtk-4.1 libappindicator-gtk3 librsvg
```

> **注意**：以上是运行时库（不带 `-dev`），体积小，只需这些即可运行。

###（可选）Docker

如果使用容器的模型管理功能（Ollama 等），需要安装 Docker：

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
# 重新登录后生效
```

### 运行

```bash
chmod +x token-client
./token-client
```

首次启动会打开登录页面，登录后即可使用。

---

## 二、开发者编译

以下是从源码编译所需的完整环境。

### 安装系统依赖（编译用，带 -dev）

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

```bash
# Fedora
sudo dnf install gcc-c++ pkgconf-pkg-config gtk3-devel webkit2gtk4.1-devel libappindicator-gtk3-devel librsvg2-devel

# Arch Linux
sudo pacman -S base-devel gtk3 webkit2gtk-4.1 libappindicator-gtk3 librsvg
```

### 安装 Go

需要 Go 1.21+。

```bash
wget https://go.dev/dl/go1.24.5.linux-amd64.tar.gz
sudo rm -rf /usr/local/go
sudo tar -C /usr/local -xzf go1.24.5.linux-amd64.tar.gz
echo 'export PATH=$PATH:/usr/local/go/bin' >> ~/.bashrc
echo 'export PATH=$PATH:$HOME/go/bin' >> ~/.bashrc
source ~/.bashrc

go version
```

### 安装 Node.js

需要 Node.js 18+。

```bash
# 使用 nvm（推荐）
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
source ~/.bashrc
nvm install 22
nvm use 22

# 或者使用 NodeSource
# curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
# sudo apt install -y nodejs

node --version
npm --version
```

### 安装 Wails CLI

```bash
go install github.com/wailsapp/wails/v2/cmd/wails@latest

wails version
wails doctor    # 可选，检查环境
```

### 获取代码

```bash
git clone <仓库地址> token-client
cd token-client
```

> **注意**：项目依赖 `tee-node` 模块（`go.mod` 中 `replace github.com/computeflux/tee-provider => ../tee-node`）。
> 编译前请确保 `../tee-node` 目录存在：
> ```bash
> git clone <tee-node-url> ../tee-node
> ```

### 编译

```bash
cd frontend
npm install
npm run build
cd ..

# 编译可执行文件
CGO_ENABLED=1 wails build -tags webkit2_41
```

产物：`build/bin/token-client`

### 开发模式

```bash
CGO_ENABLED=1 wails dev -tags webkit2_41
```

---

## 三、配置说明

应用配置已硬编码在 `app_config.go` 中：

| 常量 | 值 | 说明 |
|------|-----|------|
| `defaultGatewayAddr` | `test-api.computeflux.ai:19000` | 网关地址 |
| `defaultAPIBaseURL` | `https://test-api.computeflux.ai:88` | API 基础地址 |
| `defaultLoginURL` | `https://test.computeflux.ai/login` | 登录页面地址 |

如需修改，编辑 `app_config.go` 后重新编译。

模型后端配置保存在 `~/.config/token-client/model_backends.json`，由应用自动管理。

---

## 四、依赖对照

| 依赖 | 编译时需要 | 运行时需要 |
|------|-----------|-----------|
| `build-essential` | ✅ | ❌ |
| `pkg-config` | ✅ | ❌ |
| `libgtk-3-dev` / `libgtk-3-0` | `-dev` | `-0` |
| `libwebkit2gtk-4.1-dev` / `libwebkit2gtk-4.1-0` | `-dev` | `-0` |
| `libayatana-appindicator3-dev` / `libayatana-appindicator3-1` | `-dev` | `-1` |
| `librsvg2-dev` / `librsvg2-2` | `-dev` | `-2` |
| Go | ✅ | ❌ |
| Node.js / npm | ✅ | ❌ |
| Wails CLI | ✅ | ❌ |
| Docker | ❌ | 可选 |

---

## 五、目录结构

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

## 六、常见问题

### `libwebkit2gtk-4.1 not found`

```bash
# 检查是否安装了运行时库
ldconfig -p | grep webkit2gtk-4.1

# 检查开发包
pkg-config --cflags webkit2gtk-4.1
```

没有输出说明未安装或安装了错误版本（如 4.0）。

### `CGO_ENABLED=0` 错误

Wails 需要 CGO，编译时必须设置 `CGO_ENABLED=1`。

### 构建时缺少 `tee-node`

请确保 `../tee-node` 目录存在。这是必需依赖，不可删除 `go.mod` 中的 `replace` 指令。

```bash
git clone <tee-node-url> ../tee-node
```

### 窗口无法启动 / GTK 错误

确保 `libgtk-3-0` 运行时库已安装，并检查 `XDG_RUNTIME_DIR` 环境变量（Wayland/X11 会话自动设置）。

### Docker 权限不足

```bash
sudo usermod -aG docker $USER
# 注销重新登录
```
