module token-wails

go 1.26.3

require (
	github.com/computeflux/tee-provider v0.0.0
	github.com/libp2p/go-yamux/v5 v5.1.0
	github.com/wailsapp/wails/v3 v3.0.0-alpha2.103
)

replace github.com/computeflux/tee-provider => ../tee-node

replace github.com/wailsapp/wails/v3 => ../wails-patched

require (
	github.com/adrg/xdg v0.5.3 // indirect
	github.com/coder/websocket v1.8.14 // indirect
	github.com/ebitengine/purego v0.9.1 // indirect
	github.com/go-ole/go-ole v1.3.0 // indirect
	github.com/godbus/dbus/v5 v5.2.2 // indirect
	github.com/google/uuid v1.6.0 // indirect
	github.com/jchv/go-winloader v0.0.0-20250406163304-c1995be93bd1 // indirect
	github.com/libp2p/go-buffer-pool v0.1.0 // indirect
	github.com/mattn/go-colorable v0.1.14 // indirect
	github.com/mattn/go-isatty v0.0.20 // indirect
	github.com/wailsapp/wails/webview2 v1.0.24 // indirect
	golang.org/x/sys v0.45.0 // indirect
)

// replace github.com/wailsapp/wails/v2 v2.12.0 => /home/wetee/go/pkg/mod
