package main

import (
	"context"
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

// runtimeCtx 供 proxyManager 健康检查发送事件
var runtimeCtx context.Context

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
	runtimeCtx = ctx
	a.loadAuth()
	a.loadAppConfig()
	a.loadModelConfigs()

	// 网关注册时使用登录 token 作为 API Key
	gatewayClient.tokenProvider = func() string {
		a.mu.Lock()
		defer a.mu.Unlock()
		return a.accessToken
	}

	// 检查 token 是否有效，无效则尝试刷新
	if a.accessToken != "" && !a.checkSession(a.accessToken) {
		if a.tryRefreshToken() == "" {
			log.Printf("[AUTH] token expired and refresh failed, clearing state")
			a.Logout()
			proxyManager.StopAll()
			gatewayClient.Disconnect()
			return
		}
		log.Printf("[AUTH] token refreshed on startup")
	}

	// 恢复之前启用的代理
	a.restoreProxies()

	// 启动定时健康检查（每 30 秒检测不可用模型是否恢复）
	proxyManager.StartHealthCheck()

	a.startTray()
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
