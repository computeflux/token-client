# Token Client

<p align="right">
  <a href="./README.md">English</a> |
  <a href="./README.zh-CN.md">简体中文</a> |
  <a href="./README.ja.md">日本語</a> |
  <a href="./README.ko.md">한국어</a> |
  <a href="./README.ru.md">Русский</a> |
  <strong>Deutsch</strong>
</p>

Client-Proxy für die Weiterleitung von KI-Modellanfragen: unterstützt eine Desktop-App (Wails-Fenster) und den Server-Modus (HTTP-Dienst ohne GUI) und leitet Modellanfragen über die Browser-Erweiterung oder API an lokale bzw. entfernte Modell-Backends weiter.

## Installation

Wählen Sie einen Modus: **Desktop-Client** (GUI) oder **Server-Modus** (HTTP-Dienst ohne Oberfläche).

### Option 1: Desktop-Client (GUI)

Laden Sie den Installer für Ihre Plattform von
[GitHub Releases](https://github.com/computeflux/token-client/releases) herunter:

- **Linux (Debian / Ubuntu)**: `token-client_<version>_amd64.deb` (oder `arm64.deb`) herunterladen und installieren:
  ```bash
  sudo apt install ./token-client_<version>_amd64.deb
  ```
- **Linux (portable)**: `token-client-linux-amd64` (oder `arm64`) herunterladen und ausführen:
  ```bash
  chmod +x token-client-linux-amd64
  ./token-client-linux-amd64
  ```
- **macOS**: `token-client-darwin-universal.dmg` herunterladen, öffnen und `token-client.app` in den
  Programme-Ordner ziehen (oder die `.zip` verwenden).
- **Windows**: `token-client-windows-amd64.exe` herunterladen und ausführen.

Desktop-Builds unterstützen automatische Updates innerhalb der App.

### Option 2: Server-Modus (HTTP-Dienst ohne Oberfläche)

#### Installation mit einem Befehl

Linux / macOS:

```bash
curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/install-server.sh | sh
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/computeflux/token-client/main/hack/install-server.ps1 | iex
```

Nach der Installation ausführen:

```bash
token-client-server
```

Standardmäßig lauscht er auf `http://127.0.0.1:8080` (änderbar über `WAILS_SERVER_HOST` / `WAILS_SERVER_PORT`).

Das Installationsskript erkennt Betriebssystem/Architektur, lädt das passende Release-Asset herunter und prüft `SHA256SUMS`:
`token-client-server-linux-{amd64,arm64}`, `token-client-server-darwin-universal`, `token-client-server-windows-amd64.exe`.

Weitere Optionen (bestimmte Version, Installationsverzeichnis, eigener Download-Server) und Deinstallationshinweise stehen in [docs/SERVER.md](./docs/SERVER.md).

#### Deinstallation mit einem Befehl

Linux / macOS:

```bash
curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/uninstall-server.sh | sh
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/computeflux/token-client/main/hack/uninstall-server.ps1 | iex
```

## Dokumentation

- [Automatische Updates](./docs/UPDATE.md)
- [Server-Modus: Installation und Deinstallation](./docs/SERVER.md)

## Entwicklung & Build

```bash
# Frontend
cd frontend && npm install && npm run build

# Desktop
CGO_ENABLED=1 go build -tags production -trimpath \
  -ldflags "-X token-wails/app.currentVersion=dev -w -s" -o bin/token-client .

# Server-Modus
CGO_ENABLED=1 go build -tags server,production -trimpath \
  -ldflags "-X token-wails/app.currentVersion=dev -w -s" -o bin/token-client-server .
```
