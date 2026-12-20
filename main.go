package main

import (
	"embed"
	"os"
	"strings"
	"token-wails/app"

	"github.com/wailsapp/wails/v3/pkg/application"
)

//go:embed all:frontend/dist
var assets embed.FS

var (
	wailsApp  *application.App
	windowRef application.Window
)

//go:embed build/appicon.png
var appIcon []byte

func main() {
	// Linux 系统安装（如 deb 的 /usr/bin）不可写时，迁移到用户目录后 exec 启动。
	app.EnsureWritableExecutable()

	// Disable WebKitGTK sandbox in development to avoid bubblewrap permission issues.
	// See: https://wiki.gnome.org/Projects/WebKitGTK/Sandboxing
	if os.Getenv("WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS") == "" {
		os.Setenv("WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS", "1")
	}

	ins := app.NewApp()

	wailsApp = application.New(application.Options{
		Name:        "Token Client",
		Description: "AI Model Forwarding Proxy",
		Icon:        appIcon,
		Services: []application.Service{
			application.NewService(ins),
		},
		Assets: application.AssetOptions{
			Handler:    application.AssetFileServerFS(assets),
			Middleware: app.AuthCallbackMiddleware(ins),
		},
		Mac: application.MacOptions{
			// 将应用设置为“附件/后台”模式，不依赖传统前台主窗口
			ActivationPolicy: application.ActivationPolicyAccessory,
			ApplicationShouldTerminateAfterLastWindowClosed: false,
		},
		SingleInstance: &application.SingleInstanceOptions{
			UniqueID: "compute-flux-token-client",
			OnSecondInstanceLaunch: func(data application.SecondInstanceData) {
				for _, arg := range data.Args {
					if app.IsLaunchURL(arg) {
						// 应用已运行时再次启动，恢复窗口
						if windowRef != nil {
							windowRef.Show()
						}
						return
					}
					if strings.HasPrefix(arg, "compute-flux-token-client://") {
						ins.HandleAuthCallback(arg)
						return
					}
				}
			},
		},
	})

	// 还原上次窗口尺寸；无记录/非法时用默认值，小于最短尺寸的钳到最短尺寸
	winW, winH := app.LoadWindowSize()
	if winW <= 0 || winH <= 0 {
		winW, winH = app.DefaultWindowWidth, app.DefaultWindowHeight
	}
	if winW < app.MinWindowWidth {
		winW = app.MinWindowWidth
	}
	if winH < app.MinWindowHeight {
		winH = app.MinWindowHeight
	}

	windowRef = wailsApp.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:          "Token Client",
		Width:          winW,
		Height:         winH,
		MinWidth:       app.MinWindowWidth, // 最小宽高：原生约束，拖拽 resize 时由系统层强制
		MinHeight:      app.MinWindowHeight,
		Frameless:      true,
		BackgroundType: application.BackgroundTypeTransparent,
		Mac: application.MacWindow{
			Backdrop: application.MacBackdropTransparent,
		},
		Linux: application.LinuxWindow{
			WindowIsTranslucent: true,
		},
	})

	app.InitUpdater(wailsApp, windowRef)
	app.StartTray(wailsApp, windowRef)
	ins.Startup(wailsApp, windowRef)

	err := wailsApp.Run()
	if err != nil {
		println("Error:", err.Error())
	}
}
