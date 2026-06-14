package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type AuthServer struct {
	listener net.Listener
	port     int
	server   *http.Server
}

type AuthStatus struct {
	LoggedIn     bool      `json:"loggedIn"`
	AccessToken  string    `json:"accessToken,omitempty"`
	RefreshToken string    `json:"refreshToken,omitempty"`
	User         *UserInfo `json:"user,omitempty"`
	LoginURL     string    `json:"loginUrl,omitempty"`
	Port         int       `json:"port"`
}

type UserInfo struct {
	Username      string `json:"username"`
	Address       string `json:"address"`
	Logo          string `json:"logo"`
	WalletAddress string `json:"walletAddress,omitempty"` // 链上钱包地址
}

// authData 用于持久化存储
type authData struct {
	AccessToken  string    `json:"access_token"`
	RefreshToken string    `json:"refresh_token"`
	User         *UserInfo `json:"user"`
}

// ── 持久化 ──────────────────────────────────────────────────

func authFilePath() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		dir = os.TempDir()
	}
	path := filepath.Join(dir, "token-client")
	os.MkdirAll(path, 0700)
	return filepath.Join(path, "auth.json")
}

func (a *App) saveAuth() {
	a.mu.Lock()
	data := authData{
		AccessToken:  a.accessToken,
		RefreshToken: a.refreshToken,
		User:         a.user,
	}
	a.mu.Unlock()

	f, err := os.Create(authFilePath())
	if err != nil {
		log.Printf("[AUTH] saveAuth failed: %v", err)
		return
	}
	defer f.Close()
	json.NewEncoder(f).Encode(data)
}

func (a *App) loadAuth() {
	f, err := os.Open(authFilePath())
	if err != nil {
		return
	}
	defer f.Close()

	var data authData
	if err := json.NewDecoder(f).Decode(&data); err != nil {
		return
	}

	a.mu.Lock()
	a.accessToken = data.AccessToken
	a.refreshToken = data.RefreshToken
	a.user = data.User
	a.mu.Unlock()

	// 通知前端恢复登录状态
	if a.ctx != nil {
		runtime.EventsEmit(a.ctx, "auth:login", map[string]interface{}{
			"accessToken":  a.accessToken,
			"refreshToken": a.refreshToken,
			"user":         a.user,
		})
	}
}

func (a *App) clearAuth() {
	os.Remove(authFilePath())
}

// ── StartLogin ──────────────────────────────────────────────

func (a *App) StartLogin(authURL string) AuthStatus {
	if a.authServer != nil {
		return AuthStatus{
			LoggedIn: a.accessToken != "",
			Port:     a.authServer.port,
		}
	}

	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		runtime.LogError(a.ctx, fmt.Sprintf("Failed to start auth server: %v", err))
		return AuthStatus{LoggedIn: false}
	}

	port := listener.Addr().(*net.TCPAddr).Port

	stateBytes := make([]byte, 32)
	rand.Read(stateBytes)
	state := hex.EncodeToString(stateBytes)

	a.mu.Lock()
	a.authState = state
	a.mu.Unlock()

	authServer := &AuthServer{
		listener: listener,
		port:     port,
	}

	mux := http.NewServeMux()

	mux.HandleFunc("/callback", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")

		if r.Method == "OPTIONS" {
			w.WriteHeader(http.StatusOK)
			return
		}

		gotState := r.URL.Query().Get("state")
		if gotState == "" && r.Method == "POST" {
			var body map[string]string
			json.NewDecoder(r.Body).Decode(&body)
			gotState = body["state"]
		}

		a.mu.Lock()
		expectedState := a.authState
		a.mu.Unlock()

		if expectedState == "" || gotState != expectedState {
			http.Error(w, "invalid state", http.StatusForbidden)
			return
		}

		var (
			accessToken   string
			refreshToken  string
			username      string
			address       string
			logo          string
			walletAddress string
		)

		// 优先从 POST body 读取（兼容 snake_case 和 camelCase）
		if r.Method == "POST" {
			var body map[string]string
			if err := json.NewDecoder(r.Body).Decode(&body); err == nil {
				accessToken = val(body, "access_token", "accessToken")
				refreshToken = val(body, "refresh_token", "refreshToken")
				username = val(body, "username")
				address = val(body, "address")
				logo = val(body, "logo")
				walletAddress = val(body, "wallet_address", "walletAddress")
			}
		}

		// query 参数作为补充
		q := r.URL.Query()
		if accessToken == "" {
			accessToken = qval(q, "access_token", "accessToken")
		}
		if refreshToken == "" {
			refreshToken = qval(q, "refresh_token", "refreshToken")
		}
		if username == "" {
			username = qval(q, "username")
		}
		if address == "" {
			address = qval(q, "address")
		}
		if logo == "" {
			logo = qval(q, "logo")
		}
		if walletAddress == "" {
			walletAddress = qval(q, "wallet_address", "walletAddress")
		}

		if accessToken == "" {
			http.Error(w, "missing access_token", http.StatusBadRequest)
			return
		}

		user := &UserInfo{
			Username:      username,
			Address:       address,
			Logo:          logo,
			WalletAddress: walletAddress,
		}

		a.mu.Lock()
		a.accessToken = accessToken
		a.refreshToken = refreshToken
		a.user = user
		a.authState = ""
		a.mu.Unlock()

		// 持久化保存
		a.saveAuth()

		runtime.EventsEmit(a.ctx, "auth:login", map[string]interface{}{
			"accessToken":  accessToken,
			"refreshToken": refreshToken,
			"user":         user,
		})

		runtime.WindowShow(a.ctx)

		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		successHTML := `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Login Success</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;display:flex;justify-content:center;align-items:center;height:100vh;background:#000;color:#fff}
  .c{text-align:center}
  .k{width:48px;height:48px;border:2px solid #fff;border-radius:50%;display:flex;align-items:center;justify-content:center;margin:0 auto 20px}
  .k:after{content:"";width:14px;height:22px;border:solid #fff;border-width:0 2px 2px 0;transform:rotate(45deg);margin-top:-4px}
  h1{font-size:18px;font-weight:400;letter-spacing:2px;text-transform:uppercase}
  p{font-size:12px;color:#555;margin-top:8px}
</style>
</head>
<body>
<div class="c">
  <div class="k"></div>
  <h1>Login Success</h1>
  <p>You may close this page</p>
</div>
</body>
</html>`
		w.Write([]byte(successHTML))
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

	callbackURL := fmt.Sprintf("http://127.0.0.1:%d/callback", port)
	if authURL == "" {
		authURL = "https://test.computeflux.ai"
	}
	var sb strings.Builder
	sb.WriteString(authURL)
	if strings.Contains(authURL, "?") {
		sb.WriteByte('&')
	} else {
		sb.WriteByte('?')
	}
	sb.WriteString("redirect_uri=")
	sb.WriteString(callbackURL)
	sb.WriteString("&state=")
	sb.WriteString(state)

	loginURL := sb.String()
	runtime.BrowserOpenURL(a.ctx, loginURL)

	return AuthStatus{
		LoggedIn: false,
		Port:     port,
		LoginURL: loginURL,
	}
}

// ── GetAuthStatus / GetUserInfo ─────────────────────────────

// getAccessToken 返回真实 token（内部使用，不脱敏）
func (a *App) getAccessToken() string {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.accessToken
}

func (a *App) GetAuthStatus() AuthStatus {
	a.mu.Lock()
	defer a.mu.Unlock()

	status := AuthStatus{
		LoggedIn:     a.accessToken != "",
		AccessToken:  a.accessToken,
		RefreshToken: a.refreshToken,
	}

	if a.user != nil {
		status.User = &UserInfo{
			Username:      a.user.Username,
			Address:       a.user.Address,
			Logo:          a.user.Logo,
			WalletAddress: a.user.WalletAddress,
		}
	}

	return status
}

func (a *App) GetUserInfo() *UserInfo {
	a.mu.Lock()
	defer a.mu.Unlock()

	if a.user == nil {
		return nil
	}
	return &UserInfo{
		Username:      a.user.Username,
		Address:       a.user.Address,
		Logo:          a.user.Logo,
		WalletAddress: a.user.WalletAddress,
	}
}

// ── Logout ──────────────────────────────────────────────────

func (a *App) Logout() string {
	a.mu.Lock()
	a.accessToken = ""
	a.refreshToken = ""
	a.user = nil
	a.authState = ""
	a.mu.Unlock()

	// 断开所有转发和网关
	proxyManager.StopAll()
	gatewayClient.Disconnect()

	// 清除持久化文件
	a.clearAuth()

	if a.authServer != nil {
		go func() {
			time.Sleep(100 * time.Millisecond)
			if a.authServer.server != nil {
				a.authServer.server.Close()
			}
			a.authServer = nil
		}()
	}

	runtime.EventsEmit(a.ctx, "auth:logout")
	return "Logged out"
}

func (a *App) StopAuthServer() {
	if a.authServer != nil && a.authServer.server != nil {
		a.authServer.server.Close()
		a.authServer = nil
	}
}

// val 从 map 中取第一个非空值（按顺序尝试多个 key）
func val(m map[string]string, keys ...string) string {
	for _, k := range keys {
		if v := m[k]; v != "" {
			return v
		}
	}
	return ""
}

// qval 从 url.Values 中取第一个非空值
func qval(q map[string][]string, keys ...string) string {
	for _, k := range keys {
		if vs := q[k]; len(vs) > 0 && vs[0] != "" {
			return vs[0]
		}
	}
	return ""
}
