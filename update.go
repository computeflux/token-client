package main

import (
	"context"
	"log"
	"time"

	"github.com/wailsapp/wails/v3/pkg/updater"
	"github.com/wailsapp/wails/v3/pkg/updater/providers/github"
)

// currentVersion 在构建时通过 -ldflags "-X main.currentVersion=vX.Y.Z" 注入。
// "dev" 表示开发构建（跳过自动更新检查）。
var currentVersion = "dev"

// updateRepo 是 GitHub Releases 更新源（owner/repo）。
const updateRepo = "computeflux/token-client"

// updateCheckInterval 后台自动检查更新的间隔。
const updateCheckInterval = 6 * time.Hour

// initUpdater 初始化自动升级。必须在 application.New 之后、Run 之前调用。
func initUpdater() {
	if currentVersion == "dev" {
		log.Printf("[UPDATE] dev build, auto-update disabled")
		return
	}

	gh, err := github.New(github.Config{
		Repository:    updateRepo,
		ChecksumAsset: "SHA256SUMS",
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

	if err := wailsApp.Updater.Init(updater.Config{
		CurrentVersion: ver,
		Providers:      []updater.Provider{gh},
		CheckInterval:  updateCheckInterval,
	}); err != nil {
		log.Printf("[UPDATE] updater init failed: %v", err)
		return
	}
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
	go func() {
		if err := wailsApp.Updater.CheckAndInstall(context.Background()); err != nil {
			log.Printf("[UPDATE] check failed: %v", err)
		}
	}()
	return map[string]any{"ok": true, "message": "checking"}
}
