package main

import (
	_ "embed"
	"time"

	"fyne.io/systray"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

//go:embed frontend/src/assets/images/chain.png
var trayPNG []byte

func (a *App) startTray() {
	go func() {
		time.Sleep(3 * time.Second)

		systray.Run(func() {
			systray.SetIcon(trayPNG)
			systray.SetTitle("Token Proxy")
			systray.SetTooltip("Token Proxy")

			mShow := systray.AddMenuItem("Show Window", "Restore")
			systray.AddSeparator()
			mQuit := systray.AddMenuItem("Quit", "Exit")

			go func() {
				for range mShow.ClickedCh {
					go runtime.WindowShow(a.ctx)
				}
			}()
			go func() {
				for range mQuit.ClickedCh {
					systray.Quit()
				}
			}()
		}, func() {
			runtime.Quit(a.ctx)
		})
	}()
}
