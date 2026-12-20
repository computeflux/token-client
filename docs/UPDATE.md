# 自动升级机制

Token Client 使用 Wails v3 内置 Updater 实现跨平台（Windows / Linux / macOS）自动升级，
更新源为 GitHub Releases。

## 工作流程

1. **版本注入**：构建时通过 `-ldflags "-X token-wails/app.currentVersion=<版本>"` 注入当前版本
   （dev 构建显示 `dev`，自动跳过更新检查）
2. **检查更新**：
   - 手动：tray 菜单「Check for Updates…」、Dashboard 顶部「检查更新」按钮
   - 自动：启动后每 6 小时后台检查一次（`update.go` 中 `updateCheckInterval`）
3. **发现新版本**：弹出框架内置更新窗口，展示版本号、Release Notes（Markdown）、下载进度
4. **下载与校验**：从 GitHub Releases 下载当前平台资产，对照发布资产中的 `SHA256SUMS`
   校验 SHA-256 摘要（校验失败拒绝安装，fail-closed）
5. **安装与重启**：点击「Restart & Apply」后，Updater 用新二进制原子替换当前可执行文件
   并自动重启（无需额外 helper）

## 发布流程（GitHub Actions 自动构建）

项目已配置 GitHub Actions（`.github/workflows/release.yml`），**push 版本 tag 即自动完成三平台构建与发布**，无需本地构建：

```bash
# 1. 递增版本 + commit + tag + push（一步完成）
./hack/bump_version.sh patch        # 或 minor / major / 1.2.3
```

push 的 `v*` tag 自动触发：
1. **三平台并行构建**（各平台独立 Runner，互不共享文件系统）：
   - ubuntu-latest → `token-client-linux-amd64`（GTK 依赖自动安装）+ `token-client-server-linux-amd64`（server 模式，`-tags server,production`）
   - ubuntu-24.04-arm → `token-client-linux-arm64` + `token-client-server-linux-arm64`
   - macos-latest → `token-client-darwin-universal.zip`（updater 资产）+ `token-client-darwin-universal.dmg`（安装包，create-dmg）+ `token-client-server-darwin-universal`（server 模式，universal）
   - windows-latest → `token-client-windows-amd64.exe` + `token-client-server-windows-amd64.exe`（server 模式）
2. **汇总合并**：下载三平台产物，按资产名合并 `SHA256SUMS`（不丢条目）
3. **发布 Release**：创建/更新 `vX.Y.Z`，上传全部资产 + 合并后的 `SHA256SUMS`

也可在 GitHub Actions 页面手动触发（Actions → Release → Run workflow，使用 `hack/.version` 作为版本号）。

### 单平台补发

只更新某个平台时：在 GitHub Actions 页面手动运行 workflow 即可（重新构建全部平台并覆盖资产，幂等）。
若仅想覆盖单个资产而不改版本号：`gh release upload vX.Y.Z <资产> --clobber`（注意 SHA256SUMS 需同步更新，脚本会自动从 Release 拉取现有条目合并）。

## 重要注意事项

### 安装方式与二进制替换
Updater 替换的是**当前运行的可执行文件**，要求目标位置可写：

- **Linux**：deb 安装到 `/usr/bin`（root 所有）时内置 updater 无法直接替换。
  应用启动时检测到可执行文件目录不可写，会自动把自身复制到
  `~/.local/bin/token-client` 并 `exec` 启动；之后自动升级替换/重启的是用户目录副本，
  从系统路径启动时也会自动转交到用户副本（用户副本更新时会覆盖旧的用户副本）。
  若迁移失败（例如 `HOME` 不可写），自动更新会被禁用，不会在点击升级后退出。
- **其他平台**：可执行文件所在目录不可写时同样禁用自动更新，避免 helper 替换失败后应用消失。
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
| `update.go` | Updater 初始化、检查方法、版本注入变量、自定义资产匹配器 |
| `main.go` | 启动时调用 `EnsureWritableExecutable()`，创建窗口并调用 `InitUpdater()` |
| `app/exec_install_linux.go` | Linux 系统安装不可写时迁移至 `~/.local/bin/token-client` 并 exec 启动 |
| `tray.go` | tray 菜单「Check for Updates…」 |
| `.github/workflows/release.yml` | 三平台并行构建（含 dmg）+ 合并 SHA256SUMS + 发布（push tag 自动触发） |
| `hack/bump_version.sh` | 版本递增 + commit + tag + push |
| `hack/package_linux.sh` / `hack/package_macos.sh` | 现有 deb/dmg 打包（注入版本号） |
| `build/{linux,darwin}/Taskfile.yml` | `-X token-wails/app.currentVersion={{.APP_VERSION}}` 注入 |
