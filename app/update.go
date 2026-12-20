package app

import (
	"context"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/updater"
	"github.com/wailsapp/wails/v3/pkg/updater/providers/github"
)

// currentVersion 在构建时通过 -ldflags "-X token-wails/app.currentVersion=vX.Y.Z" 注入。
// "dev" 表示开发构建（跳过自动更新检查）。
var currentVersion = "dev"

// updaterEnabled 表示自动更新已初始化且当前运行位置可写（可安装更新）。
var updaterEnabled atomic.Bool

// updateRepo 是 GitHub Releases 更新源（owner/repo）。
const updateRepo = "computeflux/token-client"

// updateCheckInterval 后台自动检查更新的间隔。
const updateCheckInterval = 6 * time.Hour

// initialUpdateCheckDelay 启动后首次静默检查更新的延迟，等待前端首屏与事件监听就绪。
const initialUpdateCheckDelay = 5 * time.Second

// matchUpdateAsset 自定义资产匹配器：
// wails 默认匹配器要求文件名同时含 platform+arch 子串，而我们的 macOS
// 资产是 universal 二进制（token-client-darwin-universal.zip），匹配不到。
// 这里先按 arch 精确匹配，macOS 再兜底匹配 universal 资产。
func matchUpdateAsset(req updater.CheckRequest, assets []github.ReleaseAsset) int {
	plat := strings.ToLower(req.Platform)
	arch := strings.ToLower(req.Arch)

	// 第一遍：platform + arch 都匹配（标准命名；排除 CLI / server 二进制，
	// 它们独立分发，不参与桌面端自动升级）
	for i, a := range assets {
		name := strings.ToLower(a.Name)
		if strings.HasPrefix(name, "computeflux-cli") || strings.HasPrefix(name, "token-client-server") {
			continue
		}
		if strings.Contains(name, plat) && strings.Contains(name, arch) {
			return i
		}
	}

	// 第二遍：macOS universal 资产兜底（任意架构通用；排除 dmg 安装包、
	// CLI / server 二进制等独立分发资产）
	if plat == "darwin" {
		for i, a := range assets {
			name := strings.ToLower(a.Name)
			if strings.HasPrefix(name, "computeflux-cli") || strings.HasPrefix(name, "token-client-server") {
				continue
			}
			if strings.Contains(name, "darwin") && strings.Contains(name, "universal") &&
				!strings.HasSuffix(name, ".dmg") {
				return i
			}
		}
	}
	return -1
}

// initUpdater 初始化自动升级。必须在 application.New 之后、Run 之前调用。
func InitUpdater(wailsApp *application.App, windowRef application.Window) {
	if currentVersion == "dev" {
		log.Printf("[UPDATE] dev build, auto-update disabled")
		return
	}

	gh, err := github.New(github.Config{
		Repository:    updateRepo,
		ChecksumAsset: "SHA256SUMS",
		AssetMatcher:  matchUpdateAsset,
	})
	if err != nil {
		log.Printf("[UPDATE] github provider init failed: %v", err)
		return
	}

	// 版本不带 v 前缀
	ver := currentVersion
	if len(ver) > 1 && ver[0] == 'v' {
		ver = ver[1:]
	}

	// 更新安装依赖替换当前可执行文件所在目录；不可写时直接禁用自动更新，
	// 避免用户点击升级后 helper 无法替换二进制、主程序已退出导致“崩溃”。
	if !executableDirWritable() {
		log.Printf("[UPDATE] executable directory is not writable, auto-update disabled")
		return
	}

	// 后台检查使用静默 Check()（仅发出 updater 事件给前端提示），不主动弹窗；
	// 用户确认更新后再调用 CheckForUpdates() 打开内置更新窗口。
	if err := wailsApp.Updater.Init(updater.Config{
		CurrentVersion: ver,
		Providers:      []updater.Provider{gh},
	}); err != nil {
		log.Printf("[UPDATE] updater init failed: %v", err)
		return
	}
	updaterEnabled.Store(true)
	go startUpdateCheckLoop(wailsApp)
	log.Printf("[UPDATE] auto-update enabled (current=%s, repo=%s, check every %v)",
		currentVersion, updateRepo, updateCheckInterval)
}

// GetCurrentVersion 返回当前构建版本，供前端展示。
func (a *App) GetCurrentVersion() string {
	return currentVersion
}

// CheckForUpdates 手动检查更新（打开框架内置更新窗口）。
// 前端/tray 菜单调用；CheckAndInstall 阻塞直到完成，需在 goroutine 中执行。
func (a *App) CheckForUpdates() map[string]any {
	if currentVersion == "dev" {
		return map[string]any{"ok": false, "message": "dev build"}
	}
	if !updaterEnabled.Load() {
		return map[string]any{"ok": false, "message": "update not supported for this install location"}
	}
	go runUpdateCheck(a.wailsApp)
	return map[string]any{"ok": true, "message": "checking"}
}

// runUpdateCheck 执行更新检查。
// 单平台发布场景下，其他平台无匹配资产（"no asset for"）不算错误，静默跳过。
func runUpdateCheck(wailsApp *application.App) {
	if !updaterEnabled.Load() {
		log.Printf("[UPDATE] updater disabled for this install location")
		return
	}
	if err := wailsApp.Updater.CheckAndInstall(context.Background()); err != nil {
		if strings.Contains(err.Error(), "no asset for") {
			log.Printf("[UPDATE] latest release has no asset for this platform, skipped")
			return
		}
		log.Printf("[UPDATE] check failed: %v", err)
	}
}

// startUpdateCheckLoop 启动后延迟执行首次静默检查，此后按 updateCheckInterval 周期检查。
func startUpdateCheckLoop(wailsApp *application.App) {
	time.Sleep(initialUpdateCheckDelay)
	for {
		checkForUpdateSilently(wailsApp)
		time.Sleep(updateCheckInterval)
	}
}

// checkForUpdateSilently 调用 Updater.Check()：发现新版本时会发出
// wails:updater:update-available 事件（前端监听并提示），不会主动弹出更新窗口。
func checkForUpdateSilently(wailsApp *application.App) {
	rel, err := wailsApp.Updater.Check(context.Background())
	if err != nil {
		if strings.Contains(err.Error(), "no asset for") {
			log.Printf("[UPDATE] latest release has no asset for this platform, skipped")
			return
		}
		log.Printf("[UPDATE] check failed: %v", err)
		return
	}
	if rel == nil {
		log.Printf("[UPDATE] up to date (current=%s)", currentVersion)
		return
	}
	log.Printf("[UPDATE] update available: %s -> %s", currentVersion, rel.Version)
}

// executableDirWritable 报告当前可执行文件所在目录是否可写。
// Wails updater 的 helper 需要在该目录创建备份并改名替换二进制。
func executableDirWritable() bool {
	exe, err := os.Executable()
	if err != nil {
		return false
	}
	if resolved, err := filepath.EvalSymlinks(exe); err == nil {
		exe = resolved
	}
	f, err := os.CreateTemp(filepath.Dir(exe), ".token-client-write-check-*")
	if err != nil {
		return false
	}
	name := f.Name()
	_ = f.Close()
	_ = os.Remove(name)
	return true
}
