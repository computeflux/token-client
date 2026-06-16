package main

import (
	_ "embed"
	"log"

	"fyne.io/systray"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

//go:embed frontend/src/assets/images/chain.png
var trayPNG []byte

func (a *App) startTray() {
	log.Printf("[TRAY] starting system tray")

	onReady := func() {
		systray.SetTemplateIcon(trayPNG, trayPNG)
		systray.SetTitle("")
		systray.SetTooltip("Token Client")

		mShow := systray.AddMenuItem("Show Window", "Restore")
		systray.AddSeparator()
		mQuit := systray.AddMenuItem("Quit", "Exit")

		go func() {
			for range mShow.ClickedCh {
				runtime.WindowShow(a.ctx)
			}
		}()
		go func() {
			for range mQuit.ClickedCh {
				runtime.Quit(a.ctx)
			}
		}()
	}

	onExit := func() {
		log.Println("[TRAY] exiting")
		runtime.Quit(a.ctx)
	}

	// RunWithExternalLoop avoids calling [NSApp run] (Wails already owns the event loop).
	// The returned start() creates NSStatusBar — it must run on the main thread,
	// so we dispatch it via GCD (see tray_darwin.go).
	start, _ := systray.RunWithExternalLoop(onReady, onExit)
	startSystrayOnMainThread(start)
}
