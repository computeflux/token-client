package app

import (
	"sort"
	"strings"

	"token-wails/app/pkg/proxy"
)

// ScanLocalModels 自动扫描本机或指定 IP/端口上的本地推理服务
// （Ollama / vLLM / llama.cpp / LM Studio / SGLang / 其他 OpenAI 兼容服务），
// 返回发现的模型列表供前端展示与添加。
// backend: auto（默认）| ollama | vllm | llamacpp | lmstudio | sglang | openai-compatible
// address: 留空默认 127.0.0.1；支持 host、host:port、完整 URL。
func (a *App) ScanLocalModels(backend, address string) map[string]interface{} {
	res := proxy.ScanLocalModels(backend, address)

	models := make([]map[string]interface{}, 0, len(res.Models))
	for _, m := range res.Models {
		models = append(models, map[string]interface{}{
			"name":    m.Name,
			"id":      m.ID,
			"backend": m.Backend,
			"baseURL": m.BaseURL,
			"ownedBy": m.OwnedBy,
		})
	}

	endpoints := make([]map[string]interface{}, 0, len(res.Endpoints))
	for _, ep := range res.Endpoints {
		endpoints = append(endpoints, map[string]interface{}{
			"baseURL": ep.BaseURL,
			"backend": ep.Backend,
			"error":   ep.Error,
		})
	}

	return map[string]interface{}{
		"ok":        res.OK,
		"models":    models,
		"endpoints": endpoints,
		"error":     res.Error,
	}
}

// GetLocalModels 返回已配置的本地模型（按 model + backend 列出）。
func (a *App) GetLocalModels() []map[string]interface{} {
	statusByModel := make(map[string]map[string]interface{})
	for _, st := range proxyManager.GetProxyStatus() {
		if name, ok := st["modelName"].(string); ok && name != "" {
			statusByModel[name] = st
		}
	}

	modelConfigsMu.RLock()
	out := make([]map[string]interface{}, 0)
	for name, cfg := range modelConfigs.Models {
		keys := make([]string, 0, len(cfg.Backends))
		for bt := range cfg.Backends {
			keys = append(keys, string(bt))
		}
		sort.Strings(keys)
		for _, bt := range keys {
			bc := cfg.Backends[proxy.BackendType(bt)]
			if bc.URL == "" || bc.ProviderType != 0 || bt == string(proxy.BackendCommercial) {
				continue
			}
			item := map[string]interface{}{
				"name":      name,
				"backend":   bt,
				"url":       bc.URL,
				"enabled":   bc.Enabled,
				"running":   false,
				"available": false,
			}
			if st := statusByModel[name]; st != nil {
				item["running"] = st["running"]
				item["available"] = st["available"]
			}
			out = append(out, item)
		}
	}
	modelConfigsMu.RUnlock()

	sort.Slice(out, func(i, j int) bool {
		ni, _ := out[i]["name"].(string)
		nj, _ := out[j]["name"].(string)
		if ni != nj {
			return ni < nj
		}
		bi, _ := out[i]["backend"].(string)
		bj, _ := out[j]["backend"].(string)
		return bi < bj
	})
	return out
}

// SaveLocalModel 保存扫描发现的本地模型到一个本地后端配置（model_backends.json）。
// 默认不自动启动转发；后续可在算力共享页绑定到 DApp 模型并启用。
func (a *App) SaveLocalModel(modelName, backend, baseURL string) map[string]interface{} {
	name := strings.TrimSpace(modelName)
	base := strings.TrimRight(strings.TrimSpace(baseURL), "/")
	bt := strings.ToLower(strings.TrimSpace(backend))
	if name == "" {
		return map[string]interface{}{"ok": false, "error": "model name is required"}
	}
	if base == "" {
		return map[string]interface{}{"ok": false, "error": "backend URL is required"}
	}
	if !strings.HasPrefix(base, "http://") && !strings.HasPrefix(base, "https://") {
		base = "http://" + base
	}
	if bt == "" || bt == "auto" {
		bt = string(proxy.BackendOpenAICompatible)
	}
	if bt == string(proxy.BackendCommercial) {
		return map[string]interface{}{"ok": false, "error": "commercial backend is not a local model"}
	}

	modelConfigsMu.Lock()
	cfg, ok := modelConfigs.Models[name]
	if !ok {
		cfg = ModelBackendConfig{Backends: make(map[BackendType]BackendConfig)}
	}
	if cfg.Backends == nil {
		cfg.Backends = make(map[BackendType]BackendConfig)
	}
	existing := cfg.Backends[proxy.BackendType(bt)]
	cfg.Backends[proxy.BackendType(bt)] = BackendConfig{
		URL:          base,
		Enabled:      existing.Enabled,
		ProviderType: 0,
		APIKey:       "",
	}
	modelConfigs.Models[name] = cfg
	modelConfigsMu.Unlock()

	a.saveModelConfigs()
	a.InvalidateModelsCache()

	return map[string]interface{}{
		"ok":      true,
		"name":    name,
		"backend": bt,
		"baseURL": base,
	}
}

// RemoveLocalModel 移除指定模型的本地后端配置；指定 backend 时仅移除该后端，
// 留空时移除该模型的全部本地后端。
func (a *App) RemoveLocalModel(modelName, backend string) map[string]interface{} {
	name := strings.TrimSpace(modelName)
	if name == "" {
		return map[string]interface{}{"ok": false, "error": "model name is required"}
	}
	bt := strings.ToLower(strings.TrimSpace(backend))

	modelConfigsMu.Lock()
	cfg, ok := modelConfigs.Models[name]
	if !ok {
		modelConfigsMu.Unlock()
		return map[string]interface{}{"ok": false, "error": "local model not found"}
	}
	removed := 0
	if bt != "" {
		if bc, exists := cfg.Backends[proxy.BackendType(bt)]; exists &&
			bc.ProviderType == 0 && bt != string(proxy.BackendCommercial) {
			delete(cfg.Backends, proxy.BackendType(bt))
			removed++
		}
	} else {
		for k, bc := range cfg.Backends {
			if bc.ProviderType == 0 && string(k) != string(proxy.BackendCommercial) {
				delete(cfg.Backends, k)
				removed++
			}
		}
	}
	if removed == 0 {
		modelConfigsMu.Unlock()
		return map[string]interface{}{"ok": false, "error": "local model not found"}
	}
	if len(cfg.Backends) == 0 {
		delete(modelConfigs.Models, name)
	} else {
		modelConfigs.Models[name] = cfg
	}
	keepProxy := false
	for _, bc := range cfg.Backends {
		if bc.Enabled {
			keepProxy = true
			break
		}
	}
	modelConfigsMu.Unlock()

	if !keepProxy {
		proxyManager.StopProxy(name)
	}
	a.saveModelConfigs()
	a.InvalidateModelsCache()

	return map[string]interface{}{"ok": true, "name": name, "removed": removed}
}
