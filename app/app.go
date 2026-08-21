package app

import (
	"log"
	"runtime"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"token-wails/app/pkg/errlog"
	"token-wails/app/pkg/proxy"
	relay "token-wails/app/pkg/relay"
	"token-wails/app/pkg/router"
	"token-wails/app/pkg/semanticrouter"
)

type App struct {
	relay *RelayServer

	wailsApp  *application.App
	windowRef application.Window

	// smart routing
	router *router.Router

	// semantic routing (离线语义路由，作为每条路由的调度策略之一)
	// 值可以是 *semanticrouter.Router（示例相似度）或预设分类器（复杂度等）
	routeSemantics map[string]semanticrouter.TargetClassifier // routeName -> 该路由的目标分类器
	semanticMu     sync.RWMutex

	// auth
	accessToken  string
	refreshToken string
	user         *UserInfo
	mu           sync.Mutex

	// models cache for dashboard stats
	modelsCacheMu sync.Mutex
	modelsCache   []ModelInfo
	modelsCacheAt time.Time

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
	Port   int
	server *relay.Server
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
	Running      bool  `json:"running"`
	Port         int   `json:"port"`
	UptimeSec    int64 `json:"uptimeSec"`
	RequestCount int64 `json:"requestCount"`
}

var (
	gatewayClient = proxy.NewGatewayClient("localhost:19000", "", "")
	proxyManager  = proxy.NewProxyManager(gatewayClient)
)

func NewApp() *App {
	return &App{
		relay: &RelayServer{Port: 18080},
	}
}

func (a *App) Startup(wailsApp *application.App, windowRef application.Window) {
	a.loadAuth()
	a.loadAppConfig()
	a.loadModelConfigs()

	a.wailsApp = wailsApp
	a.windowRef = windowRef

	gatewayClient.TokenProvider = func() string {
		a.mu.Lock()
		defer a.mu.Unlock()
		return a.accessToken
	}

	// 错误日志新条目推送给前端
	errlog.Notify = func(e errlog.Entry) {
		a.emit("proxy:error", e)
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
	a.startRelay()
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
		if IsLaunchURL(url) {
			if windowRef != nil {
				windowRef.Show()
			}
			return
		}
		a.HandleAuthCallback(url)
	})
}

func (a *App) emit(name string, data interface{}) {
	if a.wailsApp != nil {
		a.wailsApp.Event.Emit(name, data)
	}
}

// ── Relay ────────────────────────────────────────────────
// Relay 状态与启停逻辑在 relay_server.go，此处仅保留类型定义。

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
