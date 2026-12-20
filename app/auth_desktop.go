//go:build !server

package app

import (
	"net/http"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// isServerMode 表示当前为桌面端构建。
func isServerMode() bool { return false }

// AuthCallbackMiddleware 在桌面端不做任何拦截。
func AuthCallbackMiddleware(_ *App) application.Middleware {
	return func(next http.Handler) http.Handler { return next }
}
