package main

import (
	"log"
	"runtime"
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"token-wails/internal/errlog"
	"token-wails/internal/proxy"
)

type App struct {
	relay *RelayServer

	// auth
	accessToken  string
	refreshToken string
	user         *UserInfo
	mu           sync.Mutex

	// power management
	preventSleepEnabled bool
}

func init() {
	application.RegisterEvent[map[string]any]("auth:login")
	application.RegisterEvent[struct{}]("auth:logout")
	application.RegisterEvent[struct{}]("proxy:changed")
	application.RegisterEvent[errlog.Entry]("proxy:error")
}

type RelayServer struct {
	Port    int
	running bool
}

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

var (
	gatewayClient = proxy.NewGatewayClient("localhost:19000", "", "")
	proxyManager  = proxy.NewProxyManager(gatewayClient)
)

func NewApp() *App {
	return &App{
		relay: &RelayServer{Port: 18080, running: true},
	}
}

func (a *App) startup() {
	a.loadAuth()
	a.loadAppConfig()
	a.loadModelConfigs()

	gatewayClient.TokenProvider = func() string {
		a.mu.Lock()
		defer a.mu.Unlock()
		return a.accessToken
	}

	// 错误日志新条目推送给前端
	errlog.Notify = func(e errlog.Entry) {
		emit("proxy:error", e)
	}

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

	a.restoreProxies()
	proxyManager.StartHealthCheck()

	// Enable sleep prevention by default (proxy service needs to stay alive)
	a.SetPreventSleep(true)

	a.mu.Lock()
	tokenExists := a.accessToken != ""
	a.mu.Unlock()
	log.Printf("[AUTH] startup complete: loggedIn=%v", tokenExists)

	// 监听自定义协议唤醒（compute-flux-token-client://callback?...）
	wailsApp.Event.OnApplicationEvent(events.Common.ApplicationLaunchedWithUrl, func(e *application.ApplicationEvent) {
		url := e.Context().URL()
		if isLaunchURL(url) {
			if windowRef != nil {
				windowRef.Show()
			}
			return
		}
		a.handleAuthCallback(url)
	})
}

func emit(name string, data interface{}) {
	if wailsApp != nil {
		wailsApp.Event.Emit(name, data)
	}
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

// GetPlatform returns the current OS: "darwin", "windows", or "linux".
// Used by the frontend to apply platform-specific layout (e.g. macOS traffic light padding).
func (a *App) GetPlatform() string {
	return runtime.GOOS
}

// ── Error Log ────────────────────────────────────────────

// GetErrorLogs 返回全部调用错误日志（新 → 旧）。
func (a *App) GetErrorLogs() []errlog.Entry {
	return errlog.List()
}

// ClearErrorLogs 清空错误日志，返回被清除的条数。
func (a *App) ClearErrorLogs() int {
	return errlog.Clear()
}

// ── Power / Sleep Prevention ─────────────────────────────

// SetPreventSleep enables or disables sleep prevention.
// When enabled, the system will not sleep while proxy services are running.
// Turning it off shows a confirmation prompt in the frontend.
func (a *App) SetPreventSleep(enable bool) {
	a.mu.Lock()
	a.preventSleepEnabled = enable
	a.mu.Unlock()
	preventSleep(enable)
}

// GetPreventSleep returns whether sleep prevention is enabled.
func (a *App) GetPreventSleep() bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.preventSleepEnabled
}
