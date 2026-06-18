package main

import (
	_ "embed"
	"log"

	"github.com/wailsapp/wails/v3/pkg/application"
)

//go:embed frontend/src/assets/images/chain.png
var trayPNG []byte

func (a *App) startTray() {
	log.Printf("[TRAY] starting system tray")

	tray := wailsApp.SystemTray.New()

	// On macOS, adds transparent padding so the icon fits nicely in the menu bar.
	// On Windows/Linux, returns the icon as-is.
	tray.SetIcon(prepareTrayIcon(trayPNG))

	menu := application.NewMenu()
	menu.Add("Show Window").OnClick(func(ctx *application.Context) {
		windowRef.Show()
	})
	menu.AddSeparator()
	menu.Add("Quit").OnClick(func(ctx *application.Context) {
		wailsApp.Quit()
	})

	tray.SetMenu(menu)
}
