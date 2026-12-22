package app

import (
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"token-wails/app/pkg/proxy"
)

// Backend aliases for the main package
type BackendType = proxy.BackendType

const (
	BackendOllama     = proxy.BackendOllama
	BackendVLLM       = proxy.BackendVLLM
	BackendLMStudio   = proxy.BackendLMStudio
	BackendLlamaCpp   = proxy.BackendLlamaCpp
	BackendCommercial = proxy.BackendCommercial
)

var AllBackends = proxy.AllBackends

type BackendConfig = proxy.BackendConfig
type ModelBackendConfig = proxy.ModelBackendConfig
type ModelsConfigFile = proxy.ModelsConfigFile

// ── Global state ────────────────────────────────────────────

var (
	modelConfigs   = ModelsConfigFile{Models: make(map[string]ModelBackendConfig)}
	modelConfigsMu sync.RWMutex
)

// ── Persistence ─────────────────────────────────────────────

func modelConfigsPath() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		dir = os.TempDir()
	}
	path := filepath.Join(dir, "token-client")
	os.MkdirAll(path, 0700)
	return filepath.Join(path, "model_backends.json")
}

func (a *App) loadModelConfigs() {
	f, err := os.Open(modelConfigsPath())
	if err != nil {
		return
	}
	defer f.Close()

	var cfg ModelsConfigFile
	if err := json.NewDecoder(f).Decode(&cfg); err != nil {
		return
	}

	modelConfigsMu.Lock()
	modelConfigs = cfg
	if modelConfigs.Models == nil {
		modelConfigs.Models = make(map[string]ModelBackendConfig)
	}
	modelConfigsMu.Unlock()
}

func (a *App) saveModelConfigs() {
	modelConfigsMu.RLock()
	data := modelConfigs
	modelConfigsMu.RUnlock()

	f, err := os.Create(modelConfigsPath())
	if err != nil {
		return
	}
	defer f.Close()
	json.NewEncoder(f).Encode(data)
}

func (a *App) resetModelProxies() {
	// 停止所有代理
	proxyManager.StopAll()
	// 断开网关
	gatewayClient.Disconnect()
}

func (a *App) clearModelConfigs() {
	// 停止所有代理并断开网关
	a.resetModelProxies()
	// 清空内存中的配置
	modelConfigsMu.Lock()
	modelConfigs.Models = make(map[string]ModelBackendConfig)
	modelConfigsMu.Unlock()
	// 删除持久化文件
	os.Remove(modelConfigsPath())
}

// ── Exported methods ────────────────────────────────────────

// GetModelBackendConfig 获取指定模型的全部后端配置
func (a *App) GetModelBackendConfig(modelName string) ModelBackendConfig {
	modelConfigsMu.RLock()
	defer modelConfigsMu.RUnlock()

	if cfg, ok := modelConfigs.Models[modelName]; ok {
		return cfg
	}

	// 返回默认空配置
	backends := make(map[BackendType]BackendConfig)
	for _, bt := range AllBackends {
		backends[bt] = BackendConfig{}
	}
	return ModelBackendConfig{Backends: backends}
}

// SetModelBackend 设置指定模型的某个后端配置
func (a *App) SetModelBackend(modelName string, backend BackendType, url string, enabled bool, providerType uint16, apiKey string) map[string]interface{} {
	modelConfigsMu.Lock()
	cfg, ok := modelConfigs.Models[modelName]
	if !ok {
		cfg = ModelBackendConfig{
			Backends: make(map[BackendType]BackendConfig),
		}
	}
	cfg.Backends[backend] = BackendConfig{
		URL:          url,
		Enabled:      enabled,
		ProviderType: providerType,
		APIKey:       apiKey,
	}
	modelConfigs.Models[modelName] = cfg
	modelConfigsMu.Unlock()

	a.saveModelConfigs()

	result := map[string]interface{}{
		"running":  false,
		"localURL": "",
	}

	// 启用时启动代理
	if enabled {
		// 商业模型：key / URL 为空时回退到全局厂商配置（方案 A）
		if providerType != 0 {
			if apiKey == "" {
				apiKey = providerApiKey(providerType)
			}
			if url == "" {
				url = providerBaseURL(providerType)
			}
		}

		if url == "" {
			result["error"] = "backend URL is required"
			return result
		}

		if providerType == 0 {
			// 本地模型：已登录时必须已在网关注册且激活，未激活注册进握手会导致整条连接被拒；
			// 未登录（免登录模式）时跳过该检查，仅本地转发可用。
			if a.getAccessToken() != "" {
				activeModels := a.fetchActiveModels()
				if activeModels != nil && !activeModels[modelName] {
					msg := "model not registered or inactive on gateway"
					log.Printf("[CONFIG] %s: %s", modelName, msg)
					result["error"] = msg
					return result
				}
			}
			// 本地模型：再检查可用性
			available, err := proxy.CheckModelAvailable(modelName, string(backend), url)
			if !available {
				msg := "model not reachable"
				if err != nil {
					msg = err.Error()
				}
				log.Printf("[CONFIG] model %s not reachable at %s, proxy not started", modelName, url)
				result["error"] = msg
				return result
			}
		}
		mp, err := proxyManager.StartProxy(modelName, string(backend), url, providerType, apiKey)
		if err != nil {
			result["error"] = err.Error()
			return result
		}
		result["running"] = mp.IsRunning()
		result["localURL"] = mp.LocalURL
	} else {
		proxyManager.StopProxy(modelName)
	}

	// 通知前端配置已更新
	if a.wailsApp != nil {
		a.emitModelConfigs()
	}

	return result
}

// emitModelConfigs 向前端推送所有模型配置
func (a *App) emitModelConfigs() {
	// 已简化，不再需要
}

// restoreProxies 启动时恢复之前启用的代理。
// 已登录时只恢复网关上已激活的本地模型（未激活注册进握手会被网关拒绝，导致整个连接被断开）；
// 未登录（免登录模式）时直接恢复全部启用的后端，仅本地转发可用。
func (a *App) restoreProxies() {
	modelConfigsMu.RLock()
	defer modelConfigsMu.RUnlock()

	// 已登录时拉取网关激活模型集合用于过滤；未登录则跳过过滤
	var activeModels map[string]bool
	if a.getAccessToken() != "" {
		activeModels = a.fetchActiveModels()
	}

	for modelName, cfg := range modelConfigs.Models {
		for backend, bc := range cfg.Backends {
			if !bc.Enabled {
				continue
			}
			url := bc.URL
			apiKey := bc.APIKey
			if bc.ProviderType != 0 {
				if apiKey == "" {
					apiKey = providerApiKey(bc.ProviderType)
				}
				if url == "" {
					url = providerBaseURL(bc.ProviderType)
				}
			}
			if url == "" {
				continue
			}
			// 本地模型：已登录且未激活时跳过，避免握手被拒
			if bc.ProviderType == 0 && activeModels != nil && !activeModels[modelName] {
				log.Printf("[RESTORE] skip %s: not registered or inactive on gateway", modelName)
				continue
			}
			log.Printf("[RESTORE] restarting proxy: %s (%s) → %s", modelName, backend, url)
			go proxyManager.StartProxy(modelName, string(backend), url, bc.ProviderType, apiKey)
		}
	}
}

// fetchGatewayModelsWithAPIKey 在 API Key 模式下通过平台 /v1/models 获取可用模型，
// 作为 GQL edge_models 不接受平台 API Key 时的兜底。
func (a *App) fetchGatewayModelsWithAPIKey(apiKey string) []ModelInfo {
	spec, ok := proxy.GetProviderSpec(computeFluxProviderID)
	if !ok {
		return nil
	}
	names, err := proxy.FetchProviderModelNames(spec, apiKey)
	if err != nil {
		if a.wailsApp != nil {
			a.wailsApp.Logger.Error("GetModels (API key) fetch error: " + err.Error())
		}
		return nil
	}
	models := make([]ModelInfo, 0, len(names))
	for _, raw := range names {
		name := strings.TrimSpace(raw)
		if name == "" {
			continue
		}
		if !strings.HasPrefix(name, spec.Prefix) {
			name = spec.Prefix + name
		}
		displayName := strings.TrimPrefix(name, spec.Prefix)
		models = append(models, ModelInfo{
			ID:           int64(len(models) + 1),
			Name:         name,
			DisplayName:  displayName,
			ProviderName: spec.Name,
			ModelID:      displayName,
			ProviderID:   int64(spec.ID),
			IsActive:     true,
			ProviderType: int64(spec.ID),
			URI:          spec.DefaultBaseURL,
			Source:       "gateway",
		})
	}
	return models
}

// fetchActiveModels 从网关拉取已激活的模型集合（name / modelId / displayName）。
// 拉取失败时返回空集合，此时所有本地模型都会被跳过。
func (a *App) fetchActiveModels() map[string]bool {
	a.mu.Lock()
	token := a.accessToken
	mode := a.authMode
	a.mu.Unlock()
	if token == "" {
		return nil
	}
	if mode == authModeAPIKey {
		models := a.fetchGatewayModelsWithAPIKey(token)
		if len(models) == 0 {
			return nil
		}
		m := make(map[string]bool, len(models)*2)
		for _, model := range models {
			if model.Name != "" {
				m[model.Name] = true
			}
			if model.ModelID != "" {
				m[model.ModelID] = true
			}
			if model.DisplayName != "" {
				m[model.DisplayName] = true
				for prefix := range providerPrefixMap {
					if strings.HasPrefix(model.DisplayName, prefix) {
						m[strings.TrimPrefix(model.DisplayName, prefix)] = true
						break
					}
				}
			}
		}
		return m
	}
	m, err := proxy.FetchGatewayModels(defaultAPIBaseURL, token)
	if err != nil {
		log.Printf("[RESTORE] fetch active models failed: %v", err)
		return nil
	}
	return m
}

// IsModelProxyRunning 检查模型代理是否在运行
func (a *App) IsModelProxyRunning(modelName string) bool {
	return proxyManager.IsModelProxyRunning(modelName)
}

func init() {
	// 注册默认配置
	modelConfigs.Models = make(map[string]ModelBackendConfig)
}
