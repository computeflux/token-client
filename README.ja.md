# Token Client

<p align="right">
  <a href="./README.md">English</a> |
  <a href="./README.zh-CN.md">简体中文</a> |
  <strong>日本語</strong> |
  <a href="./README.ko.md">한국어</a> |
  <a href="./README.ru.md">Русский</a> |
  <a href="./README.de.md">Deutsch</a>
</p>

AI モデル転送プロキシクライアント：デスクトップ版（Wails ウィンドウ）と Server モード（GUI なしの HTTP サービス）をサポートし、Chrome 拡張機能または API 経由でモデルリクエストをローカル／リモートのモデルバックエンドへ転送します。

## Server モードのワンラインインストール

### Linux / macOS

```bash
curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/install-server.sh | sh
```

### Windows（PowerShell）

```powershell
irm https://raw.githubusercontent.com/computeflux/token-client/main/hack/install-server.ps1 | iex
```

インストール後、実行：

```bash
token-client-server
```

デフォルトでは `http://127.0.0.1:8080` で待ち受けます（`WAILS_SERVER_HOST` / `WAILS_SERVER_PORT` で変更可能）。

インストーラーは OS／アーキテクチャを自動判定し、対応するリリース資産をダウンロードして `SHA256SUMS` を検証します：
`token-client-server-linux-{amd64,arm64}`、`token-client-server-darwin-universal`、`token-client-server-windows-amd64.exe`。

その他のオプション（バージョン指定、インストール先ディレクトリ、カスタムダウンロード先）やアンインストール方法は [docs/SERVER.md](./docs/SERVER.md) を参照してください。

### ワンラインアンインストール

Linux / macOS：

```bash
curl -fsSL https://raw.githubusercontent.com/computeflux/token-client/main/hack/uninstall-server.sh | sh
```

Windows（PowerShell）：

```powershell
irm https://raw.githubusercontent.com/computeflux/token-client/main/hack/uninstall-server.ps1 | iex
```

## デスクトップクライアント

デスクトップ版のインストーラーと実行ファイルは [GitHub Releases](https://github.com/computeflux/token-client/releases) から入手できます。

## ドキュメント

- [自動アップデート](./docs/UPDATE.md)
- [Server モードのインストールとアンインストール](./docs/SERVER.md)

## 開発とビルド

```bash
# フロントエンド
cd frontend && npm install && npm run build

# デスクトップ版
CGO_ENABLED=1 go build -tags production -trimpath \
  -ldflags "-X token-wails/app.currentVersion=dev -w -s" -o bin/token-client .

# Server モード
CGO_ENABLED=1 go build -tags server,production -trimpath \
  -ldflags "-X token-wails/app.currentVersion=dev -w -s" -o bin/token-client-server .
```
