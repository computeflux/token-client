# 自动升级机制

Token Client 使用 Wails v3 内置 Updater 实现跨平台（Windows / Linux / macOS）自动升级，
更新源为 GitHub Releases。

## 工作流程

1. **版本注入**：构建时通过 `-ldflags "-X main.currentVersion=<版本>"` 注入当前版本
   （dev 构建显示 `dev`，自动跳过更新检查）
2. **检查更新**：
   - 手动：tray 菜单「Check for Updates…」、Dashboard 顶部「检查更新」按钮
   - 自动：启动后每 6 小时后台检查一次（`update.go` 中 `updateCheckInterval`）
3. **发现新版本**：弹出框架内置更新窗口，展示版本号、Release Notes（Markdown）、下载进度
4. **下载与校验**：从 GitHub Releases 下载当前平台资产，对照发布资产中的 `SHA256SUMS`
   校验 SHA-256 摘要（校验失败拒绝安装，fail-closed）
5. **安装与重启**：点击「Restart & Apply」后，Updater 用新二进制原子替换当前可执行文件
   并自动重启（无需额外 helper）

## 发布流程

在**各平台机器**上分别运行（构建该平台资产），收集三平台产物后发布：

```bash
# 1. 各平台构建（Linux / macOS / Windows 各跑一次）
./hack/release.sh

# 2. 确认 bin/SHA256SUMS 已合并三平台条目，然后发布
./hack/release.sh --publish
```

产物命名（Updater 按 GOOS+GOARCH 子串匹配）：

| 平台 | 资产名 |
|------|--------|
| Linux | `token-client-linux-amd64` |
| Windows | `token-client-windows-amd64.exe` |
| macOS | `token-client-darwin-universal.zip`（内含 .app） |

版本号来源优先级：`VERSION` 环境变量 > `hack/.version` > `git describe --tags`。

发布后即生成 GitHub Release `v<版本>`，包含二进制 + `SHA256SUMS`。
**注意**：`SHA256SUMS` 必须与二进制同时发布（同一 Release），不能分开提交，
否则摘要校验会失败（fail-closed）。

## 重要注意事项

### 安装方式与二进制替换
Updater 替换的是**当前运行的可执行文件**，要求目标位置可写：

- **Linux**：deb 安装到 `/usr/bin`（root 所有）时替换会失败。
  自动升级适用于**便携分发**（用户目录运行，如 `~/.local/bin` 或 release 资产直接运行）。
- **macOS**：Gatekeeper 要求替换后的二进制仍然签名且公证。生产发布前必须
  **先签名再打包 zip**（`wails3 task darwin:package` 已处理签名配置）。
- **Windows**：未签名的 exe 可能触发 SmartScreen 警告，建议 Authenticode 签名。

### 版本号规范
- 发布标签：`v1.2.3`（带 v 前缀）
- 代码中 `currentVersion`：`1.2.3`（不带 v，Updater 会去掉标签的 v 前缀）
- 安全更新请使用**新版本号**，避免被用户「跳过此版本」的本地记录自动跳过

### 升级密钥（可选，生产推荐）
`updater.Config.PublicKey` 可嵌入 Ed25519 公钥做签名校验（防篡改）。
当前实现使用 SHA256SUMS 完整性校验；需要防篡改时按
https://v3.wails.io/tutorials/04-self-update-a-wails-app/ 的签名章节接入。

## 相关文件

| 文件 | 作用 |
|------|------|
| `update.go` | Updater 初始化、检查方法、版本注入变量 |
| `main.go` | 启动时调用 `initUpdater()` |
| `tray.go` | tray 菜单「Check for Updates…」 |
| `hack/release.sh` | 构建三平台资产 + SHA256SUMS + GitHub Release |
| `hack/package_linux.sh` / `hack/package_macos.sh` | 现有 deb/dmg 打包（注入版本号） |
| `build/{linux,darwin}/Taskfile.yml` | `-X main.currentVersion={{.APP_VERSION}}` 注入 |
