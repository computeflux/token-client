# Token Client

<p align="right">
  <a href="./README.md">English</a> |
  <a href="./README.zh-CN.md">简体中文</a> |
  <a href="./README.ja.md">日本語</a> |
  <strong>한국어</strong> |
  <a href="./README.ru.md">Русский</a> |
  <a href="./README.de.md">Deutsch</a>
</p>

AI 모델 포워딩 프록시 클라이언트: 데스크톱 앱(Wails 창)과 Server 모드(GUI 없는 HTTP 서비스)를 지원하며, Chrome 확장 프로그램 또는 API를 통해 모델 요청을 로컬/원격 모델 백엔드로 전달합니다.

## Server 모드 원라인 설치

### Linux / macOS

```bash
curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/install-server.sh | sh
```

### Windows(PowerShell)

```powershell
irm https://raw.githubusercontent.com/computeflux/token-client/main/hack/install-server.ps1 | iex
```

설치 후 실행:

```bash
token-client-server
```

기본적으로 `http://127.0.0.1:8080`에서 수신 대기합니다(`WAILS_SERVER_HOST` / `WAILS_SERVER_PORT`로 변경 가능).

설치 스크립트는 OS/아키텍처를 감지하여 해당 릴리스 자산을 다운로드하고 `SHA256SUMS`를 검증합니다:
`token-client-server-linux-{amd64,arm64}`, `token-client-server-darwin-universal`, `token-client-server-windows-amd64.exe`.

추가 옵션(특정 버전, 설치 디렉터리, 사용자 지정 다운로드 소스) 및 제거 방법은 [docs/SERVER.md](./docs/SERVER.md)를 참조하세요.

### 원라인 제거

Linux / macOS:

```bash
curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/uninstall-server.sh | sh
```

Windows(PowerShell):

```powershell
irm https://raw.githubusercontent.com/computeflux/token-client/main/hack/uninstall-server.ps1 | iex
```

## 데스크톱 클라이언트

데스크톱 설치 프로그램과 실행 파일은 [GitHub Releases](https://github.com/computeflux/token-client/releases)에서 확인할 수 있습니다.

## 문서

- [자동 업데이트](./docs/UPDATE.md)
- [Server 모드 설치 및 제거](./docs/SERVER.md)

## 개발 및 빌드

```bash
# 프론트엔드
cd frontend && npm install && npm run build

# 데스크톱
CGO_ENABLED=1 go build -tags production -trimpath \
  -ldflags "-X token-wails/app.currentVersion=dev -w -s" -o bin/token-client .

# Server 모드
CGO_ENABLED=1 go build -tags server,production -trimpath \
  -ldflags "-X token-wails/app.currentVersion=dev -w -s" -o bin/token-client-server .
```
