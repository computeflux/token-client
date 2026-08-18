package main

import (
	"time"
)

// DashboardStats 仪表盘统计（阶段3）
type DashboardStats struct {
	TotalModels     int                  `json:"totalModels"`
	ActiveModels    int                  `json:"activeModels"`
	RunningProxies  int                  `json:"runningProxies"`
	AvailableModels int                  `json:"availableModels"`
	ComputeSharing  ComputeSharingStatus `json:"computeSharing"`
}

// ComputeSharingStatus 算力共享状态
// 阶段5接入挖矿列表前：MiningActive / EarningsToday 为占位值。
type ComputeSharingStatus struct {
	Enabled       bool    `json:"enabled"`
	RelayRunning  bool    `json:"relayRunning"`
	MiningActive  bool    `json:"miningActive"`
	EarningsToday float64 `json:"earningsToday"`
}

// GetModelsCached 带 60s TTL 的模型列表缓存（避免统计轮询频繁打 GraphQL）
func (a *App) GetModelsCached() []ModelInfo {
	a.modelsCacheMu.Lock()
	defer a.modelsCacheMu.Unlock()
	if time.Since(a.modelsCacheAt) < 60*time.Second {
		return a.modelsCache
	}
	models := a.GetModels()
	a.modelsCache = models
	a.modelsCacheAt = time.Now()
	return models
}

// InvalidateModelsCache 登录/登出时清缓存
func (a *App) InvalidateModelsCache() {
	a.modelsCacheMu.Lock()
	a.modelsCacheAt = time.Time{}
	a.modelsCacheMu.Unlock()
}

// GetDashboardStats 仪表盘统计
func (a *App) GetDashboardStats() DashboardStats {
	models := a.GetModelsCached()
	total := len(models)
	active := 0
	for _, m := range models {
		if m.IsActive {
			active++
		}
	}

	running := 0
	available := 0
	for _, s := range proxyManager.GetProxyStatus() {
		if r, _ := s["running"].(bool); r {
			running++
		}
		if av, _ := s["available"].(bool); av {
			available++
		}
	}

	loggedIn := a.getAccessToken() != ""
	relayRunning := a.relay.server != nil && a.relay.server.IsRunning()

	// 挖矿状态（阶段5：接入 mock 的挖矿列表，接口就绪后替换）
	miningActive := false
	var earnings float64
	if loggedIn {
		if resp := a.GetMiningTasks(); resp["ok"] == true {
			if tasks, ok := resp["tasks"].([]MiningTask); ok {
				for _, tk := range tasks {
					if tk.Status == "running" {
						miningActive = true
					}
					earnings += tk.Earnings
				}
			}
		}
	}

	return DashboardStats{
		TotalModels:     total,
		ActiveModels:    active,
		RunningProxies:  running,
		AvailableModels: available,
		ComputeSharing: ComputeSharingStatus{
			Enabled:       loggedIn && relayRunning,
			RelayRunning:  relayRunning,
			MiningActive:  miningActive,
			EarningsToday: earnings,
		},
	}
}
