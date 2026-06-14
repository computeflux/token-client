package main

import (
	"embed"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

//go:embed all:frontend/dist
var assets embed.FS

func main() {
	app := NewApp()

	// app.startTray()

	err := wails.Run(&options.App{
		Title:     "Token Client",
		Width:     960,
		Height:    640,
		MinWidth:  600,
		MinHeight: 400,
		Frameless: true,
		SingleInstanceLock: &options.SingleInstanceLock{
			UniqueId: "token-client-app",
			OnSecondInstanceLaunch: func(data options.SecondInstanceData) {
				runtime.WindowShow(app.ctx)
			},
		},
		AssetServer: &assetserver.Options{
			Assets: assets,
		},
		BackgroundColour: &options.RGBA{R: 0, G: 0, B: 0, A: 0},
		OnStartup:        app.startup,
		Bind: []interface{}{
			app,
		},
	})

	if err != nil {
		println("Error:", err.Error())
	}
}
