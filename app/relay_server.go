package app

import (
	"fmt"
	"log"
	"sort"
	"time"

	"token-wails/app/pkg/proxy"
	relay "token-wails/app/pkg/relay"
	"token-wails/app/pkg/router"
	"token-wails/app/pkg/semanticrouter"
)

// ── Relay Server 装配（智能路由统一入口） ─────────────────────

// startRelay 装配并启动 Relay Server（:18080 统一入口）。
// 幂等：重复调用会先停掉旧实例。
func (a *App) startRelay() {
	if a.relay.server != nil && a.relay.server.IsRunning() {
		return
	}

	// 健康探测：本地走 CheckModelAvailable；商业走注册表校验
	health := router.NewHealthCache(30*time.Second, func(c router.Candidate) bool {
		if c.ProviderType == 0 {
			ok, _ := proxy.CheckModelAvailable(c.ModelName, c.Backend, c.URL)
			return ok
		}
		ok, _ := proxy.CheckCommercialModelAvailable(c.ProviderType, c.APIKey, c.URL, c.ModelName)
		return ok
	})

	a.router = router.NewRouter(health)

	// 恢复各路由的策略（policy=semantic 时，实际语义选择在 Relay 层按消息执行）
	routesMu.RLock()
	for name, rc := range routes {
		a.router.SetPolicy(name, rc.Policy)
	}
	routesMu.RUnlock()

	// 重建语义路由索引（每条路由按自己的后端 + 绑定模型各自的示例话语）
	a.rebuildSemanticRouter()

	srv := relay.NewServer(
		fmt.Sprintf("127.0.0.1:%d", a.relay.Port),
		a.router,
		a.relayCandidates,
		a.relayModelNames,
	)
	// 语义策略：policy=semantic 的路由，按消息内容在其绑定模型间择优
	srv.SetSemanticTarget(a.semanticTargetPick)
	if err := srv.Start(); err != nil {
		log.Printf("[RELAY] start failed: %v", err)
		return
	}
	a.relay.server = srv
}

// relayCandidates 收集请求 model 的候选：解析路由（routeName → 绑定的目标模型）。
// 只有路由入口可路由；不存在的名字返回 nil（404），不做全局模型路由。
func (a *App) relayCandidates(modelName string) []router.Candidate {
	return a.routeTargetCandidates(modelName)
}

// relayModelNames 返回 Relay 对外暴露的全部入口名（GET /v1/models 用）：仅为路由入口名。
func (a *App) relayModelNames() []string {
	routesMu.RLock()
	names := make([]string, 0, len(routes))
	for name := range routes {
		names = append(names, name)
	}
	routesMu.RUnlock()
	sort.Strings(names)
	return names
}

// semanticTargetPick 语义策略的目标选择：路由 policy=semantic 时，用该路由的
// 语义后端 + 绑定模型各自的示例话语，按消息内容选中一个目标模型（带前缀）。
// 未命中/非 semantic 路由返回 ok=false，由 Relay 回退到常规调度策略。
func (a *App) semanticTargetPick(routeName, message string) (string, bool) {
	sr := a.routeSemanticFor(routeName)
	if sr == nil {
		return "", false
	}
	d := sr.Classify(message)
	if d.Route == "" {
		return "", false
	}
	return d.Route, true
}

// routeSemanticFor 返回指定路由的语义目标分类器（policy=semantic 才存在），
// 可能是 *semanticrouter.Router 或复杂度预设分类器。
func (a *App) routeSemanticFor(routeName string) semanticrouter.TargetClassifier {
	a.semanticMu.RLock()
	defer a.semanticMu.RUnlock()
	return a.routeSemantics[routeName]
}

// relayModelNames 返回 Relay 对外暴露的全部模型名（GET /v1/models 用）：路由入口名 + 已启用后端模型
// ── 前端绑定方法 ────────────────────────────────────────────

// GetRelayStatus 返回 Relay Server 状态
func (a *App) GetRelayStatus() RelayStatus {
	status := RelayStatus{Running: false, Port: a.relay.Port}
	if a.relay.server != nil {
		running, uptime, count := a.relay.server.Stats()
		status.Running = running
		status.UptimeSec = int64(uptime.Seconds())
		status.RequestCount = count
	}
	return status
}

// ToggleRelay 启动/停止 Relay Server
func (a *App) ToggleRelay() RelayStatus {
	if a.relay.server == nil {
		a.startRelay()
	} else if a.relay.server.IsRunning() {
		a.relay.server.Stop()
	} else {
		if err := a.relay.server.Start(); err != nil {
			log.Printf("[RELAY] restart failed: %v", err)
		}
	}
	return a.GetRelayStatus()
}

// SetRelayPort 修改端口（运行中则重启）
func (a *App) SetRelayPort(port int) RelayStatus {
	a.relay.Port = port
	if a.relay.server != nil && a.relay.server.IsRunning() {
		a.relay.server.Stop()
		if err := a.relay.server.Start(); err != nil {
			log.Printf("[RELAY] restart on port %d failed: %v", port, err)
		}
	}
	return a.GetRelayStatus()
}

// GetRoutingPolicies 返回可用策略名列表（前端下拉用）
func (a *App) GetRoutingPolicies() []string {
	return router.PolicyNames()
}

// RoutingAddableModel 可在智能路由页添加的模型
type RoutingAddableModel struct {
	ModelName    string `json:"modelName"`
	ProviderName string `json:"providerName"`
	ProviderType uint16 `json:"providerType"`
}

// GetRoutingAddableModels 返回可在指定路由中添加的模型：
// 已有全局 provider key 的模型，且当前路由尚未绑定（按路由去重，不全局去重）。
func (a *App) GetRoutingAddableModels(routeName string) []RoutingAddableModel {
	// 只排除当前路由已绑定的模型
	excluded := make(map[string]bool)
	routesMu.RLock()
	if rc, ok := routes[routeName]; ok {
		for _, t := range rc.Targets {
			excluded[t.Model] = true
		}
	}
	routesMu.RUnlock()

	var out []RoutingAddableModel
	for _, m := range a.GetModels() {
		if excluded[m.Name] {
			continue
		}
		spec, ok := proxy.ProviderByModelName(m.Name)
		if !ok {
			continue
		}
		if len(allProviderKeysForType(spec.ID)) == 0 && providerApiKey(spec.ID) == "" {
			continue
		}
		out = append(out, RoutingAddableModel{
			ModelName:    m.Name,
			ProviderName: spec.Name,
			ProviderType: spec.ID,
		})
	}
	return out
}

// AddRoutingModel 把模型添加到智能路由：为其创建一个使用全局厂商 key 的 commercial 后端。
func (a *App) AddRoutingModel(modelName string) map[string]interface{} {
	spec, ok := proxy.ProviderByModelName(modelName)
	if !ok {
		return map[string]interface{}{"ok": false, "error": "no matching provider for model"}
	}
	if len(allProviderKeysForType(spec.ID)) == 0 && providerApiKey(spec.ID) == "" {
		return map[string]interface{}{"ok": false, "error": "provider key not configured"}
	}

	// 已在路由/已配置则跳过
	for _, name := range a.relayModelNames() {
		if name == modelName {
			return map[string]interface{}{"ok": false, "error": "model already in routing"}
		}
	}

	modelConfigsMu.Lock()
	cfg, ok2 := modelConfigs.Models[modelName]
	if !ok2 {
		cfg = ModelBackendConfig{Backends: make(map[proxy.BackendType]proxy.BackendConfig)}
	}
	cfg.Backends[proxy.BackendCommercial] = proxy.BackendConfig{
		URL:          providerBaseURL(spec.ID),
		Enabled:      true,
		ProviderType: spec.ID,
		APIKey:       "",
	}
	if cfg.Routing.Policy == "" {
		cfg.Routing.Policy = router.DefaultPolicy
	}
	modelConfigs.Models[modelName] = cfg
	modelConfigsMu.Unlock()
	a.saveModelConfigs()

	if a.router != nil {
		a.router.SetPolicy(modelName, cfg.Routing.Policy)
	}

	return map[string]interface{}{"ok": true}
}
