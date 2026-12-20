# Token Client

<p align="right">
  <strong>English</strong> |
  <a href="./README.zh-CN.md">简体中文</a> |
  <a href="./README.ja.md">日本語</a> |
  <a href="./README.ko.md">한국어</a> |
  <a href="./README.ru.md">Русский</a> |
  <a href="./README.de.md">Deutsch</a>
</p>

AI model forwarding proxy client: supports a desktop app (Wails window) and a headless Server mode
(HTTP service), forwarding model requests to local or remote model backends via the browser extension
or API.

## Installation

Choose either **Desktop Client** (GUI) or **Server Mode** (headless HTTP service).

### Option 1: Desktop Client (GUI)

Download the installer for your platform from
[GitHub Releases](https://github.com/computeflux/token-client/releases):

- **Linux (Debian / Ubuntu)**: download `token-client_<version>_amd64.deb` (or `arm64.deb`) and install:
  ```bash
  sudo apt install ./token-client_<version>_amd64.deb
  ```
- **Linux (portable)**: download `token-client-linux-amd64` (or `arm64`), then run:
  ```bash
  chmod +x token-client-linux-amd64
  ./token-client-linux-amd64
  ```
- **macOS**: download `token-client-darwin-universal.dmg`, open it and drag `token-client.app` to
  Applications (or use the `.zip`).
- **Windows**: download `token-client-windows-amd64.exe` and run it.

Desktop builds include in-app auto-update.

### Option 2: Server Mode (headless HTTP service)

#### One-Line Install

Linux / macOS:

```bash
curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/install-server.sh | sh
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/computeflux/token-client/main/hack/install-server.ps1 | iex
```

After installation, run:

```bash
token-client-server
```

It listens on `http://127.0.0.1:8080` by default (override with `WAILS_SERVER_HOST` / `WAILS_SERVER_PORT`).

The installer detects your OS/architecture, downloads the matching release asset and verifies
`SHA256SUMS`: `token-client-server-linux-{amd64,arm64}`, `token-client-server-darwin-universal`,
`token-client-server-windows-amd64.exe`.

For more options (specific version, install directory, custom download mirror) and uninstall
instructions, see [docs/SERVER.md](./docs/SERVER.md).

#### One-Line Uninstall

Linux / macOS:

```bash
curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/uninstall-server.sh | sh
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/computeflux/token-client/main/hack/uninstall-server.ps1 | iex
```

## Documentation

- [Auto Update](./docs/UPDATE.md)
- [Server Mode Install & Uninstall](./docs/SERVER.md)

## Development & Build

```bash
# Frontend
cd frontend && npm install && npm run build

# Desktop
CGO_ENABLED=1 go build -tags production -trimpath \
  -ldflags "-X token-wails/app.currentVersion=dev -w -s" -o bin/token-client .

# Server mode
CGO_ENABLED=1 go build -tags server,production -trimpath \
  -ldflags "-X token-wails/app.currentVersion=dev -w -s" -o bin/token-client-server .
```
