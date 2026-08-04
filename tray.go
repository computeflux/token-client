package main

import (
	"context"
	_ "embed"
	"log"

	"github.com/wailsapp/wails/v3/pkg/application"
)

//go:embed frontend/src/assets/images/chain.png
var trayPNG []byte

// startTray 创建系统托盘（由 main 在应用启动、Run 之前同步调用，
// 避免异步 goroutine 与 app.Run 竞态导致托盘用空图标/空菜单创建）。
func startTray(wailsApp *application.App) {
	log.Printf("[TRAY] starting system tray")

	tray := wailsApp.SystemTray.New()

	// On macOS, adds transparent padding so the icon fits nicely in the menu bar.
	// On Windows/Linux, returns the icon as-is.
	tray.SetIcon(prepareTrayIcon(trayPNG))

	menu := application.NewMenu()
	menu.Add("Show Window").OnClick(func(ctx *application.Context) {
		windowRef.Show()
	})
	if currentVersion != "dev" {
		menu.Add("Check for Updates…").OnClick(func(ctx *application.Context) {
			go func() {
				if err := wailsApp.Updater.CheckAndInstall(context.Background()); err != nil {
					log.Printf("[UPDATE] check failed: %v", err)
				}
			}()
		})
	}
	menu.AddSeparator()
	menu.Add("Quit").OnClick(func(ctx *application.Context) {
		wailsApp.Quit()
	})

	tray.SetMenu(menu)
}
