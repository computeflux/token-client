package main

import (
	"embed"
	"strings"

	"github.com/wailsapp/wails/v3/pkg/application"
)

//go:embed all:frontend/dist
var assets embed.FS

var (
	wailsApp  *application.App
	windowRef application.Window
)

func main() {
	app := NewApp()

	wailsApp = application.New(application.Options{
		Name:        "Token Client",
		Description: "AI Model Forwarding Proxy",
		Services: []application.Service{
			application.NewService(app),
		},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(assets),
		},
		SingleInstance: &application.SingleInstanceOptions{
			UniqueID: "compute-flux-token-client",
			OnSecondInstanceLaunch: func(data application.SecondInstanceData) {
				for _, arg := range data.Args {
					if strings.HasPrefix(arg, "compute-flux-token-client://") {
						app.handleAuthCallback(arg)
						return
					}
				}
			},
		},
	})

	windowRef = wailsApp.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:     "Token Client",
		Width:     960,
		Height:    640,
		MinWidth:  600,
		MinHeight: 400,
		Frameless: true,
	})

	app.startup()

	err := wailsApp.Run()
	if err != nil {
		println("Error:", err.Error())
	}
}
