package main

import (
	"embed"
	"net/url"
	"os"
	"strings"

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

// isLaunchURL 判断是否为恢复窗口的 launch/lanch 协议 URL
func isLaunchURL(rawURL string) bool {
	parsed, err := url.Parse(rawURL)
	if err != nil {
		return false
	}
	return parsed.Scheme == "compute-flux-token-client" && (parsed.Host == "launch" || parsed.Host == "lanch")
}

func main() {
	// Disable WebKitGTK sandbox in development to avoid bubblewrap permission issues.
	// See: https://wiki.gnome.org/Projects/WebKitGTK/Sandboxing
	if os.Getenv("WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS") == "" {
		os.Setenv("WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS", "1")
	}

	app := NewApp()

	wailsApp = application.New(application.Options{
		Name:        "Token Client",
		Description: "AI Model Forwarding Proxy",
		Icon:        appIcon,
		Services: []application.Service{
			application.NewService(app),
		},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(assets),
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
					if isLaunchURL(arg) {
						// 应用已运行时再次启动，恢复窗口
						if windowRef != nil {
							windowRef.Show()
						}
						return
					}
					if strings.HasPrefix(arg, "compute-flux-token-client://") {
						app.handleAuthCallback(arg)
						return
					}
				}
			},
		},
	})

	initUpdater()

	startTray(wailsApp)

	windowRef = wailsApp.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:          "Token Client",
		Width:          800,
		Height:         540,
		MinWidth:       600,
		MinHeight:      400,
		Frameless:      true,
		BackgroundType: application.BackgroundTypeTransparent,
		Mac: application.MacWindow{
			Backdrop: application.MacBackdropTransparent,
			// CornerRadius: 10,
		},
	})

	app.startup()

	err := wailsApp.Run()
	if err != nil {
		println("Error:", err.Error())
	}
}
