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
	if a.wailsApp != nil && a.user != nil {
		a.emit("auth:login", map[string]interface{}{
			"accessToken":  a.accessToken,
			"refreshToken": a.refreshToken,
			"user": map[string]interface{}{
				"username":      a.user.Username,
				"address":       a.user.Address,
				"logo":          a.user.Logo,
				"walletAddress": a.user.WalletAddress,
			},
		})
	}
}

func (a *App) clearAuth() {
	os.Remove(authFilePath())
}

// ── StartLogin — 打开浏览器，用自定义协议回调 ──────────────────

func (a *App) StartLogin(providedURL string) map[string]interface{} {
	authURL := defaultLoginURL
	if providedURL != "" {
		authURL = providedURL
	}

	loginURL := fmt.Sprintf("%s%credirect_uri=%s&state=%s",
		authURL,
		separator(authURL),
		"compute-flux-token-client://callback",
		generateState(),
	)

	a.wailsApp.Browser.OpenURL(loginURL)

	return map[string]interface{}{
		"loggedIn": false,
		"loginUrl": loginURL,
	}
}

func separator(u string) byte {
	if contains(u, '?') {
		return '&'
	}
	return '?'
}

func contains(s string, c byte) bool {
	for i := 0; i < len(s); i++ {
		if s[i] == c {
			return true
		}
	}
	return false
}

// TestAuthCallback 开发调试用：手动传入回调 URL 模拟协议唤醒
func (a *App) TestAuthCallback(rawURL string) {
	a.HandleAuthCallback(rawURL)
}

// ── handleAuthCallback — 处理自定义协议回调 ──────────────────

func (a *App) HandleAuthCallback(rawURL string) {
	parsed, err := url.Parse(rawURL)
	if err != nil {
		log.Printf("[AUTH] invalid callback URL: %v", err)
		return
	}

	q := parsed.Query()

	accessToken := qval2(q, "access_token", "accessToken")
	refreshToken := qval2(q, "refresh_token", "refreshToken")
	username := qval2(q, "username")
	address := qval2(q, "address")
	logo := qval2(q, "logo")
	walletAddress := qval2(q, "wallet_address", "walletAddress")

	if accessToken == "" {
		log.Printf("[AUTH] missing access_token in callback")
		return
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
	a.accessToken = accessToken
	a.refreshToken = refreshToken
	a.user = user
	a.mu.Unlock()

	a.saveAuth()
	a.InvalidateModelsCache()

	a.emit("auth:login", map[string]interface{}{
		"accessToken":  accessToken,
		"refreshToken": refreshToken,
		"user": map[string]interface{}{
			"username":      username,
			"address":       address,
			"logo":          logo,
			"walletAddress": walletAddress,
		},
	})

	a.windowRef.Show()
	log.Printf("[AUTH] login success, token saved")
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
	a.mu.Unlock()

	// 登录失效/登出时停止代理并断开网关，但保留 model_backends.json
	a.resetModelProxies()
	a.clearAuth()
	a.InvalidateModelsCache()

	a.emit("auth:logout", struct{}{})
}
