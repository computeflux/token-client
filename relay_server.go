package main

import (
	"fmt"
	"log"
	"sort"
	"time"

	"token-wails/internal/proxy"
	relay "token-wails/internal/relay"
	"token-wails/internal/router"
)

// ── Relay Server 装配（智能路由统一入口） ─────────────────────

// startRelay 装配并启动 Relay Server（:18080 统一入口，占位路由）。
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

	// 从持久化配置恢复各模型策略
	modelConfigsMu.RLock()
	for name, cfg := range modelConfigs.Models {
		if cfg.Routing.Policy != "" {
			a.router.SetPolicy(name, cfg.Routing.Policy)
		}
	}
	modelConfigsMu.RUnlock()

	srv := relay.NewServer(
		fmt.Sprintf("127.0.0.1:%d", a.relay.Port),
		a.router,
		a.relayCandidates,
		a.relayModelNames,
	)
	if err := srv.Start(); err != nil {
		log.Printf("[RELAY] start failed: %v", err)
		return
	}
	a.relay.server = srv

	// 多后端模型：网关注册指向 Relay 统一入口。
	// 延迟执行以覆盖 restoreProxies 中异步 StartProxy 的单后端注册
	// （本地模型检查可用性最多耗时 5s，6s 后覆盖必晚于全部注册）。
	go a.registerRoutingModelsDelayed()
}

// registerRoutingModelsDelayed 延迟 6s 后将所有路由模型的网关注册指向 Relay
func (a *App) registerRoutingModelsDelayed() {
	time.Sleep(6 * time.Second)
	for _, name := range a.routingModelNames() {
		log.Printf("[RELAY] routing model %s → %s", name, relayAddr(a.relay.Port))
		gatewayClient.RegisterModel(name, relayAddr(a.relay.Port))
	}
}

// routingModelNames 返回启用后端数 ≥2 的模型名（走智能路由）
func (a *App) routingModelNames() []string {
	modelConfigsMu.RLock()
	defer modelConfigsMu.RUnlock()
	var names []string
	for name, cfg := range modelConfigs.Models {
		count := 0
		for _, bc := range cfg.Backends {
			if bc.Enabled && bc.URL != "" {
				count++
			}
		}
		if count >= 2 {
			names = append(names, name)
		}
	}
	sort.Strings(names)
	return names
}

func relayAddr(port int) string {
	return fmt.Sprintf("http://127.0.0.1:%d", port)
}

// relayCandidates 收集模型全部启用后端的候选（按路由优先级排序）
func (a *App) relayCandidates(modelName string) []router.Candidate {
	modelConfigsMu.RLock()
	cfg, ok := modelConfigs.Models[modelName]
	modelConfigsMu.RUnlock()
	if !ok {
		return nil
	}

	prioMap := make(map[string]int)
	for i, b := range cfg.Routing.Priority {
		prioMap[b] = i
	}

	type item struct {
		backend string
		bc      proxy.BackendConfig
		prio    int
	}
	var items []item
	for bt, bc := range cfg.Backends {
		if !bc.Enabled || bc.URL == "" {
			continue
		}
		p, has := prioMap[string(bt)]
		if !has {
			p = 100 + backendIndex(bt)
		}
		items = append(items, item{backend: string(bt), bc: bc, prio: p})
	}
	sort.Slice(items, func(i, j int) bool { return items[i].prio < items[j].prio })

	out := make([]router.Candidate, 0, len(items))
	for _, it := range items {
		out = append(out, router.Candidate{
			ModelName:    modelName,
			Backend:      it.backend,
			URL:          it.bc.URL,
			ProviderType: it.bc.ProviderType,
			APIKey:       it.bc.APIKey,
			Priority:     it.prio,
			Family:       proxy.ProviderFamilyName(it.bc.ProviderType),
		})
	}
	return out
}

// backendIndex 返回后端类型在 AllBackends 中的顺序（未配置优先级时的稳定排序兜底）
func backendIndex(bt proxy.BackendType) int {
	for i, b := range proxy.AllBackends {
		if b == bt {
			return i
		}
	}
	return 99
}

// relayModelNames 返回有启用后端的全部模型名（GET /v1/models 用）
func (a *App) relayModelNames() []string {
	modelConfigsMu.RLock()
	defer modelConfigsMu.RUnlock()

	var names []string
	for name, cfg := range modelConfigs.Models {
		for _, bc := range cfg.Backends {
			if bc.Enabled && bc.URL != "" {
				names = append(names, name)
				break
			}
		}
	}
	sort.Strings(names)
	return names
}

// modelHasRouting 模型是否走智能路由：≥2 个启用后端
func (a *App) modelHasRouting(modelName string) bool {
	modelConfigsMu.RLock()
	defer modelConfigsMu.RUnlock()
	cfg, ok := modelConfigs.Models[modelName]
	if !ok {
		return false
	}
	count := 0
	for _, bc := range cfg.Backends {
		if bc.Enabled && bc.URL != "" {
			count++
		}
	}
	return count >= 2
}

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

// SetRoutingPolicy 设置模型的调度策略与后端优先级
func (a *App) SetRoutingPolicy(modelName, policyName string, priority []string) map[string]interface{} {
	modelConfigsMu.Lock()
	cfg, ok := modelConfigs.Models[modelName]
	if !ok {
		cfg = ModelBackendConfig{Backends: make(map[proxy.BackendType]proxy.BackendConfig)}
	}
	cfg.Routing = proxy.RoutingConfig{Policy: policyName, Priority: priority}
	modelConfigs.Models[modelName] = cfg
	modelConfigsMu.Unlock()
	a.saveModelConfigs()

	if a.router != nil {
		a.router.SetPolicy(modelName, policyName)
	}

	// 多后端模型：网关注册改指向 Relay 统一入口
	if a.modelHasRouting(modelName) && a.relay.server != nil && a.relay.server.IsRunning() {
		gatewayClient.RegisterModel(modelName, relayAddr(a.relay.Port))
	}

	return map[string]interface{}{"ok": true}
}

// GetRoutingPolicies 返回可用策略名列表（前端下拉用）
func (a *App) GetRoutingPolicies() []string {
	return router.PolicyNames()
}

// GetRoutingConfig 返回模型的当前路由配置
func (a *App) GetRoutingConfig(modelName string) proxy.RoutingConfig {
	modelConfigsMu.RLock()
	defer modelConfigsMu.RUnlock()
	if cfg, ok := modelConfigs.Models[modelName]; ok {
		return cfg.Routing
	}
	return proxy.RoutingConfig{}
}

// RoutingModelInfo 智能路由页的模型条目
type RoutingModelInfo struct {
	ModelName       string   `json:"modelName"`
	EnabledBackends []string `json:"enabledBackends"` // 已启用的后端 key（按路由优先级排序）
	Policy          string   `json:"policy"`          // 当前策略（缺省 priority）
	Priority        []string `json:"priority"`        // 已保存的后端优先级顺序
}

// GetRoutingOverview 返回全部可路由模型的配置（智能路由页用）
func (a *App) GetRoutingOverview() []RoutingModelInfo {
	names := a.relayModelNames()
	out := make([]RoutingModelInfo, 0, len(names))
	for _, name := range names {
		modelConfigsMu.RLock()
		cfg, ok := modelConfigs.Models[name]
		modelConfigsMu.RUnlock()
		if !ok {
			continue
		}

		info := RoutingModelInfo{ModelName: name, Policy: router.DefaultPolicy}
		for bt, bc := range cfg.Backends {
			if bc.Enabled && bc.URL != "" {
				info.EnabledBackends = append(info.EnabledBackends, string(bt))
			}
		}
		if cfg.Routing.Policy != "" {
			info.Policy = cfg.Routing.Policy
		}
		info.Priority = cfg.Routing.Priority
		out = append(out, info)
	}
	return out
}
