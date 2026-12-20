//go:build server

package app

import (
	"log"
	"net/http"
	"net/url"
	"strings"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// isServerMode 表示当前为 server 构建（无 GUI，纯 HTTP 服务）。
// server 模式下登录需要跳转到 dapp，授权后回调当前 HTTP 服务。
func isServerMode() bool { return true }

// AuthCallbackMiddleware 是 server 模式资源服务中间件：
// 记录浏览器访问来源 origin（用于拼接授权回调地址），并接管 /auth/callback。
func AuthCallbackMiddleware(ins *App) application.Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/" || r.URL.Path == "/index.html" {
				if origin := requestOrigin(r); origin != "" {
					ins.setServerOrigin(origin)
				}
			}
			if r.URL.Path == "/auth/callback" {
				w.Header().Set("Cache-Control", "no-store")
				w.Header().Set("Referrer-Policy", "no-referrer")
				ins.handleAuthCallbackHTTP(w, r)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func requestOrigin(r *http.Request) string {
	host := strings.TrimSpace(firstCSV(r.Header.Get("X-Forwarded-Host")))
	if host == "" {
		host = r.Host
	}
	if host == "" {
		return ""
	}
	scheme := strings.TrimSpace(firstCSV(r.Header.Get("X-Forwarded-Proto")))
	if scheme == "" {
		if r.TLS != nil {
			scheme = "https"
		} else {
			scheme = "http"
		}
	}
	if scheme != "http" && scheme != "https" {
		scheme = "http"
	}
	return scheme + "://" + host
}

func firstCSV(s string) string {
	if i := strings.IndexByte(s, ','); i >= 0 {
		return s[:i]
	}
	return s
}

func (a *App) setServerOrigin(origin string) {
	if origin == "" {
		return
	}
	a.mu.Lock()
	a.serverOrigin = origin
	a.mu.Unlock()
}

// handleAuthCallbackHTTP 处理 server 模式下浏览器从 dapp 授权后的 /auth/callback 回调。
func (a *App) handleAuthCallbackHTTP(w http.ResponseWriter, r *http.Request) {
	if err := a.processAuthCallback(r.URL.String()); err != nil {
		log.Printf("[AUTH] callback failed: %v", err)
		http.Redirect(w, r, "/?auth_error="+url.QueryEscape(err.Error()), http.StatusFound)
		return
	}
	http.Redirect(w, r, "/", http.StatusFound)
}
