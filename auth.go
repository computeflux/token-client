package main

import (
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"sync"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// ── Auth Server ─────────────────────────────────────────────

// AuthServer 本地 HTTP 服务器，用于接收网页登录回调
type AuthServer struct {
	listener net.Listener
	port     int
	server   *http.Server
	mu       sync.Mutex
}

// AuthStatus 返回给前端的登录状态
type AuthStatus struct {
	LoggedIn     bool   `json:"loggedIn"`
	AccessToken  string `json:"accessToken,omitempty"`
	RefreshToken string `json:"refreshToken,omitempty"`
	UserInfo     string `json:"userInfo,omitempty"` // JSON string of user info
	LoginURL     string `json:"loginUrl,omitempty"`
	Port         int    `json:"port"`
}

// userInfo 保存登录后的用户信息
type userInfo struct {
	UserID   string `json:"userId"`
	Username string `json:"username"`
	Email    string `json:"email"`
	Avatar   string `json:"avatar"`
}

// ── Exported Methods (bind to frontend) ────────────────────

// StartLogin 启动本地回调服务器并打开浏览器跳转到登录页
func (a *App) StartLogin(authURL string) AuthStatus {
	// 如果已在运行，直接返回当前状态
	if a.authServer != nil {
		return AuthStatus{
			LoggedIn: a.accessToken != "",
			Port:     a.authServer.port,
			LoginURL: fmt.Sprintf("http://localhost:%d/callback", a.authServer.port),
		}
	}

	// 监听固定端口 40405
	listener, err := net.Listen("tcp", "127.0.0.1:40405")
	if err != nil {
		runtime.LogError(a.ctx, fmt.Sprintf("Failed to start auth server: %v", err))
		return AuthStatus{LoggedIn: false}
	}

	port := listener.Addr().(*net.TCPAddr).Port

	authServer := &AuthServer{
		listener: listener,
		port:     port,
	}

	// 注册回调路由
	mux := http.NewServeMux()

	// /callback — 登录成功后的回调地址
	mux.HandleFunc("/callback", func(w http.ResponseWriter, r *http.Request) {
		accessToken := r.URL.Query().Get("access_token")
		refreshToken := r.URL.Query().Get("refresh_token")

		if accessToken == "" {
			// 也支持从 POST body 或 Authorization header 读取
			if r.Method == "POST" {
				var body map[string]string
				json.NewDecoder(r.Body).Decode(&body)
				accessToken = body["access_token"]
				refreshToken = body["refresh_token"]
			}
		}

		if accessToken == "" {
			http.Error(w, "missing access_token", http.StatusBadRequest)
			return
		}

		a.mu.Lock()
		a.accessToken = accessToken
		a.refreshToken = refreshToken
		a.mu.Unlock()

		// 通知前端登录成功
		runtime.EventsEmit(a.ctx, "auth:login", map[string]string{
			"accessToken":  accessToken,
			"refreshToken": refreshToken,
		})

		// 把应用窗口拉到前台
		runtime.WindowShow(a.ctx)

		// 返回友好的 HTML 页面
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Write([]byte(`<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>登录成功</title>
<style>
  body { font-family: -apple-system, sans-serif; display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0; background: #f5f5f5; }
  .card { background: white; padding: 48px; border-radius: 12px; text-align: center; box-shadow: 0 4px 24px rgba(0,0,0,0.08); }
  h1 { color: #22c55e; margin: 0 0 8px; }
  p { color: #666; }
</style>
</head>
<body>
<div class="card">
  <h1>✓ 登录成功</h1>
  <p>您已成功登录，可以关闭此页面。</p>
</div>
</body>
</html>`))
	})

	authServer.server = &http.Server{
		Handler:      mux,
		ReadTimeout:  10 * time.Second,
		WriteTimeout: 10 * time.Second,
	}

	go func() {
		if err := authServer.server.Serve(listener); err != nil && err != http.ErrServerClosed {
			runtime.LogError(a.ctx, fmt.Sprintf("Auth server error: %v", err))
		}
	}()

	a.authServer = authServer

	// 构建完整的登录 URL
	callbackURL := fmt.Sprintf("http://localhost:%d/callback", port)
	if authURL == "" {
		authURL = "https://test.computeflux.ai"
	}
	loginURL := fmt.Sprintf("%s?redirect_uri=%s", authURL, callbackURL)

	// 打开浏览器
	runtime.BrowserOpenURL(a.ctx, loginURL)

	return AuthStatus{
		LoggedIn: false,
		Port:     port,
		LoginURL: loginURL,
	}
}

// GetAuthStatus 获取当前登录状态
func (a *App) GetAuthStatus() AuthStatus {
	a.mu.Lock()
	defer a.mu.Unlock()

	return AuthStatus{
		LoggedIn:     a.accessToken != "",
		AccessToken:  maskToken(a.accessToken),
		RefreshToken: maskToken(a.refreshToken),
	}
}

// Logout 登出，清除 token 并关闭回调服务器
func (a *App) Logout() string {
	a.mu.Lock()
	a.accessToken = ""
	a.refreshToken = ""
	a.user = nil
	a.mu.Unlock()

	if a.authServer != nil {
		ctx := a.ctx
		go func() {
			time.Sleep(100 * time.Millisecond)
			if a.authServer.server != nil {
				a.authServer.server.Close()
			}
			a.authServer = nil
		}()
		_ = ctx
	}

	runtime.EventsEmit(a.ctx, "auth:logout")
	return "Logged out"
}

// StopAuthServer 停止回调服务器（登录完成后调用）
func (a *App) StopAuthServer() {
	if a.authServer != nil && a.authServer.server != nil {
		a.authServer.server.Close()
		a.authServer = nil
	}
}

// ── Helper ──────────────────────────────────────────────────

func maskToken(t string) string {
	if len(t) <= 8 {
		return t
	}
	return t[:4] + "****" + t[len(t)-4:]
}
