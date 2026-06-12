package main

import (
	"context"
	"fmt"
	"log"
	"sync"
)

type App struct {
	ctx   context.Context
	relay *RelayServer

	// auth
	authServer   *AuthServer
	authState    string
	accessToken  string
	refreshToken string
	user         *UserInfo
	mu           sync.Mutex
}

type RelayServer struct {
	Port    int
	running bool
}

// Exported structs for frontend

type APIKeyInfo struct {
	ID         int64  `json:"id"`
	Label      string `json:"label"`
	MaskedKey  string `json:"maskedKey"`
	QuotaUsed  int64  `json:"quotaUsed"`
	QuotaLimit int64  `json:"quotaLimit"`
	IsPaused   bool   `json:"isPaused"`
}

type OllamaModelInfo struct {
	Name        string `json:"name"`
	Port        int    `json:"port"`
	ContainerID string `json:"containerId"`
	IsActive    bool   `json:"isActive"`
	Error       string `json:"error,omitempty"`
}

type RelayStatus struct {
	Running bool `json:"running"`
	Port    int  `json:"port"`
}

func NewApp() *App {
	return &App{
		relay: &RelayServer{Port: 18080, running: true},
	}
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	a.loadAuth()
	a.loadAppConfig()
	a.loadModelConfigs()

	// 网关注册时使用登录 token 作为 API Key
	gatewayClient.tokenProvider = func() string {
		a.mu.Lock()
		defer a.mu.Unlock()
		return a.accessToken
	}

	// 检查 token 是否有效，无效则清理
	if a.accessToken != "" && !a.checkSession(a.accessToken) {
		log.Printf("[AUTH] token expired, clearing state")
		a.Logout()
		proxyManager.StopAll()
		gatewayClient.Disconnect()
	} else {
		// 恢复之前启用的代理
		a.restoreProxies()
	}

	go a.startTray()
}

// ── Relay ────────────────────────────────────────────────

func (a *App) GetRelayStatus() RelayStatus {
	return RelayStatus{Running: a.relay.running, Port: a.relay.Port}
}

func (a *App) ToggleRelay() RelayStatus {
	a.relay.running = !a.relay.running
	return RelayStatus{Running: a.relay.running, Port: a.relay.Port}
}

func (a *App) SetRelayPort(port int) RelayStatus {
	a.relay.Port = port
	return RelayStatus{Running: a.relay.running, Port: a.relay.Port}
}

// ── API Keys ─────────────────────────────────────────────

var mockKeys = []APIKeyInfo{
	{ID: 1, Label: "my-key-1", MaskedKey: "sk-abcd****xy12", QuotaUsed: 1500, QuotaLimit: 10000, IsPaused: false},
	{ID: 2, Label: "dev-key", MaskedKey: "sk-efgh****ab34", QuotaUsed: 5000, QuotaLimit: 0, IsPaused: false},
}

func (a *App) ListKeys(provider string) []APIKeyInfo {
	_ = provider
	return mockKeys
}

func (a *App) AddKey(provider, label, key string, quota int64) APIKeyInfo {
	id := int64(len(mockKeys) + 1)
	masked := key
	if len(key) > 12 {
		masked = key[:8] + "****" + key[len(key)-4:]
	}
	k := APIKeyInfo{ID: id, Label: label, MaskedKey: masked, QuotaLimit: quota, QuotaUsed: 0, IsPaused: false}
	mockKeys = append(mockKeys, k)
	return k
}

func (a *App) TogglePauseKey(id int64) APIKeyInfo {
	for i, k := range mockKeys {
		if k.ID == id {
			mockKeys[i].IsPaused = !k.IsPaused
			return mockKeys[i]
		}
	}
	return APIKeyInfo{}
}

func (a *App) DeleteKey(id int64) string {
	for i, k := range mockKeys {
		if k.ID == id {
			mockKeys = append(mockKeys[:i], mockKeys[i+1:]...)
			return fmt.Sprintf("Deleted key %d", id)
		}
	}
	return "Key not found"
}
