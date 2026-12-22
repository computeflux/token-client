package app

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"token-wails/app/pkg/proxy"
)

const (
	authModeSession = "session"
	authModeAPIKey  = "apikey"
)

type UserInfo struct {
	Username      string `json:"username"`
	Address       string `json:"address"`
	Logo          string `json:"logo"`
	WalletAddress string `json:"walletAddress,omitempty"`
}

// authData 用于持久化存储
type authData struct {
	AccessToken  string    `json:"access_token"`
	RefreshToken string    `json:"refresh_token"`
	User         *UserInfo `json:"user"`
	AuthMode     string    `json:"auth_mode,omitempty"`
}

// getAuthMode 返回当前凭据模式："" 未登录 / session 登录会话 / apikey 平台 API Key。
func (a *App) getAuthMode() string {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.authMode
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
		AuthMode:     a.authMode,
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

	mode := data.AuthMode
	if mode == "" && data.AccessToken != "" {
		// 兼容旧版 auth.json（仅存登录 token）
		mode = authModeSession
	}

	a.mu.Lock()
	a.accessToken = data.AccessToken
	a.refreshToken = data.RefreshToken
	a.user = data.User
	a.authMode = mode
	token, refresh := a.accessToken, a.refreshToken
	user := a.user
	a.mu.Unlock()

	// 通知前端恢复登录状态
	if a.wailsApp != nil && user != nil {
		a.emit("auth:login", map[string]interface{}{
			"accessToken":  token,
			"refreshToken": refresh,
			"authMode":     mode,
			"user": map[string]interface{}{
				"username":      user.Username,
				"address":       user.Address,
				"logo":          user.Logo,
				"walletAddress": user.WalletAddress,
			},
		})
	}
}

func (a *App) clearAuth() {
	os.Remove(authFilePath())
}

func (a *App) loginRedirectURI() string {
	if !isServerMode() {
		return "compute-flux-token-client://callback"
	}
	a.mu.Lock()
	origin := a.serverOrigin
	a.mu.Unlock()
	if origin == "" {
		origin = "http://localhost:8080"
	}
	return strings.TrimRight(origin, "/") + "/auth/callback"
}

func buildLoginURL(authURL, redirectURI, state string) string {
	u, err := url.Parse(authURL)
	if err != nil {
		return authURL
	}
	q := u.Query()
	q.Set("redirect_uri", redirectURI)
	q.Set("state", state)
	u.RawQuery = q.Encode()
	return u.String()
}

// ── StartLogin — 桌面端打开浏览器（自定义协议回调）；server 模式由前端跳转 dapp ──

func (a *App) StartLogin(providedURL string) map[string]interface{} {
	authURL := defaultLoginURL
	if providedURL != "" {
		authURL = providedURL
	}

	state := generateState()
	a.mu.Lock()
	a.authState = state
	a.mu.Unlock()

	loginURL := buildLoginURL(authURL, a.loginRedirectURI(), state)

	if !isServerMode() {
		a.wailsApp.Browser.OpenURL(loginURL)
	}

	return map[string]interface{}{
		"loggedIn": false,
		"loginUrl": loginURL,
		"redirect": isServerMode(),
	}
}

// TestAuthCallback 开发调试用：手动传入回调 URL 模拟协议唤醒
func (a *App) TestAuthCallback(rawURL string) {
	a.HandleAuthCallback(rawURL)
}

// ── handleAuthCallback — 处理自定义协议 / HTTP 回调 ──────────────────

// HandleAuthCallback 处理桌面端自定义协议回调及测试回调。
func (a *App) HandleAuthCallback(rawURL string) {
	if err := a.processAuthCallback(rawURL); err != nil {
		log.Printf("[AUTH] callback failed: %v", err)
	}
}

// processAuthCallback 解析授权回调并保存登录态；供桌面自定义协议与 server HTTP 回调共用。
func (a *App) processAuthCallback(rawURL string) error {
	parsed, err := url.Parse(rawURL)
	if err != nil {
		return fmt.Errorf("invalid callback URL: %w", err)
	}

	q := parsed.Query()

	if errCode := qval2(q, "error"); errCode != "" {
		desc := qval2(q, "error_description")
		if desc != "" {
			return fmt.Errorf("%s: %s", errCode, desc)
		}
		return fmt.Errorf("%s", errCode)
	}

	a.mu.Lock()
	expectedState := a.authState
	a.mu.Unlock()
	if expectedState != "" && qval2(q, "state") != expectedState {
		return fmt.Errorf("invalid state")
	}

	accessToken := qval2(q, "access_token", "accessToken")
	refreshToken := qval2(q, "refresh_token", "refreshToken")
	username := qval2(q, "username")
	address := qval2(q, "address")
	logo := qval2(q, "logo")
	walletAddress := qval2(q, "wallet_address", "walletAddress")

	if accessToken == "" {
		return fmt.Errorf("missing access_token in callback")
	}

	// 解析成功，清除旧账户数据
	a.clearModelConfigs()
	a.clearAuth()

	user := &UserInfo{
		Username:      username,
		Address:       address,
		Logo:          logo,
		WalletAddress: walletAddress,
	}

	a.mu.Lock()
	a.authState = ""
	a.accessToken = accessToken
	a.refreshToken = refreshToken
	a.user = user
	a.authMode = authModeSession
	a.mu.Unlock()

	a.saveAuth()
	a.InvalidateModelsCache()

	a.emit("auth:login", map[string]interface{}{
		"accessToken":  accessToken,
		"refreshToken": refreshToken,
		"authMode":     authModeSession,
		"user": map[string]interface{}{
			"username":      username,
			"address":       address,
			"logo":          logo,
			"walletAddress": walletAddress,
		},
	})

	if !isServerMode() && a.windowRef != nil {
		a.windowRef.Show()
	}
	log.Printf("[AUTH] login success, token saved")
	return nil
}

// qval2 从 url.Values 中取第一个非空值
func qval2(q url.Values, keys ...string) string {
	for _, k := range keys {
		if v := q.Get(k); v != "" {
			return v
		}
	}
	return ""
}

// validateAPIKeyFunc 校验 ComputeFlux 平台 API Key；测试可替换。
var validateAPIKeyFunc = func(apiKey string) error {
	spec, ok := proxy.GetProviderSpec(computeFluxProviderID)
	if !ok {
		return fmt.Errorf("ComputeFlux provider not configured")
	}
	if _, err := proxy.FetchProviderModelNames(spec, apiKey); err != nil {
		return fmt.Errorf("invalid API key (%v)", err)
	}
	return nil
}

// LoginWithAPIKey 使用 ComputeFlux 平台 API Key 登录（authMode = "apikey"）。
// server 模式从非局域网地址访问时，dapp 登录回调仅允许本机/局域网地址，
// 此时可用平台 API Key 作为凭据直接使用全部功能。
func (a *App) LoginWithAPIKey(apiKey string) map[string]interface{} {
	apiKey = strings.TrimSpace(apiKey)
	if apiKey == "" {
		return map[string]interface{}{"ok": false, "error": "API key is required"}
	}
	if err := validateAPIKeyFunc(apiKey); err != nil {
		log.Printf("[AUTH] API key validation failed: %v", err)
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}

	a.clearAuth()

	user := &UserInfo{Username: "API Key"}
	a.mu.Lock()
	a.authState = ""
	a.accessToken = apiKey
	a.refreshToken = ""
	a.user = user
	a.authMode = authModeAPIKey
	a.mu.Unlock()

	a.saveAuth()
	a.InvalidateModelsCache()

	a.emit("auth:login", map[string]interface{}{
		"accessToken":  apiKey,
		"refreshToken": "",
		"authMode":     authModeAPIKey,
		"user": map[string]interface{}{
			"username":      user.Username,
			"address":       user.Address,
			"logo":          user.Logo,
			"walletAddress": user.WalletAddress,
		},
	})
	log.Printf("[AUTH] login success with API key, authMode=%s", authModeAPIKey)
	return map[string]interface{}{
		"ok":          true,
		"loggedIn":    true,
		"authMode":    authModeAPIKey,
		"accessToken": apiKey,
		"user":        user,
	}
}

// ── GetAuthStatus / GetUserInfo ─────────────────────────────

func (a *App) getAccessToken() string {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.accessToken
}

func (a *App) GetAuthStatus() map[string]interface{} {
	a.mu.Lock()
	defer a.mu.Unlock()

	status := map[string]interface{}{
		"loggedIn":     a.accessToken != "",
		"accessToken":  a.accessToken,
		"refreshToken": a.refreshToken,
		"authMode":     a.authMode,
		"serverMode":   isServerMode(),
	}

	if a.user != nil {
		status["user"] = &UserInfo{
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

func generateState() string {
	b := make([]byte, 16)
	rand.Read(b)
	return hex.EncodeToString(b)
}

// ── Logout ──────────────────────────────────────────────────

func (a *App) Logout() {
	a.mu.Lock()
	a.accessToken = ""
	a.refreshToken = ""
	a.user = nil
	a.authMode = ""
	a.mu.Unlock()

	// 登录失效/登出时停止代理并断开网关，但保留 model_backends.json
	a.resetModelProxies()
	a.clearAuth()
	a.InvalidateModelsCache()
	a.mu.Lock()
	a.authState = ""
	a.mu.Unlock()

	a.emit("auth:logout", struct{}{})
}
