package main

import (
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"

	"token-wails/internal/proxy"
)

// ProviderKeyConfig 厂商 key 配置（方案 A：全局配置一次，各模型复用）
type ProviderKeyConfig struct {
	ProviderType uint16 `json:"providerType"`
	Name         string `json:"name"`
	BaseURL      string `json:"baseURL"`
	ApiKey       string `json:"apiKey"`
}

var (
	providerKeys   = map[uint16]ProviderKeyConfig{}
	providerKeysMu sync.RWMutex
)

func providerKeysPath() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		dir = os.TempDir()
	}
	path := filepath.Join(dir, "token-client")
	os.MkdirAll(path, 0700)
	return filepath.Join(path, "provider_keys.json")
}

func loadProviderKeys() {
	f, err := os.Open(providerKeysPath())
	if err != nil {
		return
	}
	defer f.Close()

	var list []ProviderKeyConfig
	if json.NewDecoder(f).Decode(&list) != nil {
		return
	}
	providerKeysMu.Lock()
	for _, k := range list {
		providerKeys[k.ProviderType] = k
	}
	providerKeysMu.Unlock()
}

func saveProviderKeys() {
	providerKeysMu.RLock()
	list := make([]ProviderKeyConfig, 0, len(providerKeys))
	for _, k := range providerKeys {
		list = append(list, k)
	}
	providerKeysMu.RUnlock()
	sort.Slice(list, func(i, j int) bool { return list[i].ProviderType < list[j].ProviderType })

	f, err := os.Create(providerKeysPath())
	if err != nil {
		return
	}
	defer f.Close()
	json.NewEncoder(f).Encode(list)
}

func init() {
	loadProviderKeys()
}

// GetProviderKey 获取指定厂家的 key 配置（未配置则返回带默认 baseURL 的空配置）
func (a *App) GetProviderKey(providerType uint16) ProviderKeyConfig {
	providerKeysMu.RLock()
	defer providerKeysMu.RUnlock()
	if k, ok := providerKeys[providerType]; ok {
		return k
	}
	spec, _ := proxy.GetProviderSpec(providerType)
	return ProviderKeyConfig{ProviderType: providerType, Name: spec.Name, BaseURL: spec.DefaultBaseURL}
}

// GetProviderKeys 返回全部厂家的 key 配置（含未配置的，供前端展示）
func (a *App) GetProviderKeys() []ProviderKeyConfig {
	providers := proxy.ProviderList()
	providerKeysMu.RLock()
	defer providerKeysMu.RUnlock()

	out := make([]ProviderKeyConfig, 0, len(providers))
	for _, p := range providers {
		if k, ok := providerKeys[p.ID]; ok {
			if k.Name == "" {
				k.Name = p.Name
			}
			out = append(out, k)
		} else {
			out = append(out, ProviderKeyConfig{
				ProviderType: p.ID,
				Name:         p.Name,
				BaseURL:      p.DefaultBaseURL,
			})
		}
	}
	return out
}

// SaveProviderKey 保存某个厂家的 baseURL + apiKey
func (a *App) SaveProviderKey(providerType uint16, baseURL, apiKey string) map[string]interface{} {
	spec, ok := proxy.GetProviderSpec(providerType)
	if !ok {
		return map[string]interface{}{"ok": false, "error": "unknown provider type"}
	}

	providerKeysMu.Lock()
	k := providerKeys[providerType]
	k.ProviderType = providerType
	k.Name = spec.Name
	if baseURL != "" {
		k.BaseURL = baseURL
	}
	if apiKey != "" {
		k.ApiKey = apiKey
	}
	providerKeys[providerType] = k
	providerKeysMu.Unlock()
	saveProviderKeys()
	a.InvalidateProviderModels()
	a.InvalidateModelsCache()

	return map[string]interface{}{"ok": true}
}

// RemoveProviderKey 删除某个厂家的 key 配置。
func (a *App) RemoveProviderKey(providerType uint16) map[string]interface{} {
	providerKeysMu.Lock()
	if _, ok := providerKeys[providerType]; !ok {
		providerKeysMu.Unlock()
		return map[string]interface{}{"ok": false, "error": "provider not configured"}
	}
	delete(providerKeys, providerType)
	providerKeysMu.Unlock()
	saveProviderKeys()
	a.InvalidateProviderModels()
	a.InvalidateModelsCache()
	return map[string]interface{}{"ok": true}
}

// providerApiKey 返回指定厂家已配置的全局 key（未配置返回空串）
func providerApiKey(providerType uint16) string {
	providerKeysMu.RLock()
	defer providerKeysMu.RUnlock()
	if k, ok := providerKeys[providerType]; ok {
		return k.ApiKey
	}
	return ""
}

// providerBaseURL 返回指定厂家已配置的全局 baseURL（未配置返回注册表默认值）
func providerBaseURL(providerType uint16) string {
	base := ""
	providerKeysMu.RLock()
	if k, ok := providerKeys[providerType]; ok {
		base = k.BaseURL
	}
	providerKeysMu.RUnlock()
	if base != "" {
		return base
	}
	if spec, ok := proxy.GetProviderSpec(providerType); ok {
		return spec.DefaultBaseURL
	}
	return ""
}

// 已配 key 厂商拉取到的模型缓存（3 分钟 TTL）
var (
	providerModelsCache   []ModelInfo
	providerModelsCacheAt time.Time
	providerModelsMu      sync.Mutex
)

// fetchProviderModels 遍历已配 key 的厂商，从厂商 API 拉取模型列表，合并为带厂商前缀的模型。
func (a *App) fetchProviderModels() []ModelInfo {
	providerModelsMu.Lock()
	if len(providerModelsCache) > 0 && time.Since(providerModelsCacheAt) < 3*time.Minute {
		out := providerModelsCache
		providerModelsMu.Unlock()
		return out
	}
	providerModelsMu.Unlock()

	providerKeysMu.RLock()
	keys := make([]ProviderKeyConfig, 0, len(providerKeys))
	for _, k := range providerKeys {
		keys = append(keys, k)
	}
	providerKeysMu.RUnlock()

	var out []ModelInfo
	for _, k := range keys {
		if k.ApiKey == "" {
			continue
		}
		spec, ok := proxy.GetProviderSpec(k.ProviderType)
		if !ok || spec.Prefix == "" {
			continue
		}

		// 用实际配置的 baseURL（未配置用默认值）构造拉取 spec
		fetchSpec := spec
		fetchSpec.DefaultBaseURL = providerBaseURL(k.ProviderType)

		names, err := proxy.FetchProviderModelNames(fetchSpec, k.ApiKey)
		if err != nil {
			log.Printf("[PROVIDER] %s fetch models failed: %v", spec.Name, err)
			continue
		}
		for _, n := range names {
			out = append(out, ModelInfo{
				ID:           int64(len(out) + 1),
				Name:         spec.Prefix + n, // 带厂商前缀，供路由匹配与去重
				DisplayName:  n,
				ProviderName: spec.Name,
				ModelID:      n,
				IsActive:     true,
				ProviderType: int64(spec.ID),
				URI:          providerBaseURL(k.ProviderType),
				Source:       "provider",
			})
		}
	}

	providerModelsMu.Lock()
	providerModelsCache = out
	providerModelsCacheAt = time.Now()
	providerModelsMu.Unlock()
	return out
}

// InvalidateProviderModels 清除厂商模型缓存（新增/删除 key 后调用）
func (a *App) InvalidateProviderModels() {
	providerModelsMu.Lock()
	providerModelsCache = nil
	providerModelsCacheAt = time.Time{}
	providerModelsMu.Unlock()
}
