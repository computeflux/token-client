package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"sync"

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
