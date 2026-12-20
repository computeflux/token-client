# Token Client

<p align="right">
  <a href="./README.md">English</a> |
  <a href="./README.zh-CN.md">简体中文</a> |
  <a href="./README.ja.md">日本語</a> |
  <a href="./README.ko.md">한국어</a> |
  <strong>Русский</strong> |
  <a href="./README.de.md">Deutsch</a>
</p>

Клиент-прокси для пересылки запросов к AI-моделям: поддерживает настольное приложение (окно Wails) и режим Server (HTTP-сервис без GUI); пересылает запросы к моделям на локальные или удалённые бэкенды через расширение Chrome или API.

## Установка

Выберите один из режимов: **Desktop-клиент** (GUI) или **Server** (HTTP-сервис без интерфейса).

### Вариант 1: Desktop-клиент (GUI)

Скачайте установщик для вашей платформы со страницы [GitHub Releases](https://github.com/computeflux/token-client/releases):

- **Linux (Debian / Ubuntu)**: скачайте `token-client_<version>_amd64.deb` (или `arm64.deb`) и установите:
  ```bash
  sudo apt install ./token-client_<version>_amd64.deb
  ```
- **Linux (портативная версия)**: скачайте `token-client-linux-amd64` (или `arm64`) и запустите:
  ```bash
  chmod +x token-client-linux-amd64
  ./token-client-linux-amd64
  ```
- **macOS**: скачайте `token-client-darwin-universal.dmg`, откройте и перетащите `token-client.app` в
  Applications (или используйте `.zip`).
- **Windows**: скачайте `token-client-windows-amd64.exe` и запустите.

Настольные сборки поддерживают автоматическое обновление внутри приложения.

### Вариант 2: Server-режим (HTTP-сервис без интерфейса)

#### Однострочная установка

Linux / macOS:

```bash
curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/install-server.sh | sh
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/computeflux/token-client/main/hack/install-server.ps1 | iex
```

После установки запустите:

```bash
token-client-server
```

По умолчанию прослушивает `http://127.0.0.1:8080` (можно изменить через `WAILS_SERVER_HOST` / `WAILS_SERVER_PORT`).

Установщик определяет ОС/архитектуру, скачивает соответствующий файл релиза и проверяет `SHA256SUMS`:
`token-client-server-linux-{amd64,arm64}`, `token-client-server-darwin-universal`, `token-client-server-windows-amd64.exe`.

Больше параметров (конкретная версия, каталог установки, пользовательский источник загрузки) и инструкция по удалению — в [docs/SERVER.md](./docs/SERVER.md).

#### Однострочное удаление

Linux / macOS:

```bash
curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/uninstall-server.sh | sh
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/computeflux/token-client/main/hack/uninstall-server.ps1 | iex
```

## Документация

- [Автоматическое обновление](./docs/UPDATE.md)
- [Установка и удаление Server-режима](./docs/SERVER.md)

## Разработка и сборка

```bash
# Фронтенд
cd frontend && npm install && npm run build

# Настольное приложение
CGO_ENABLED=1 go build -tags production -trimpath \
  -ldflags "-X token-wails/app.currentVersion=dev -w -s" -o bin/token-client .

# Режим Server
CGO_ENABLED=1 go build -tags server,production -trimpath \
  -ldflags "-X token-wails/app.currentVersion=dev -w -s" -o bin/token-client-server .
```
