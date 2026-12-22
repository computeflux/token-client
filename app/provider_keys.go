package app

import (
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"

	"token-wails/app/pkg/proxy"
)

// computeFluxProviderID ComputeFlux 平台厂商 ID（与 provider_registry 中的 65535 一致）。
const computeFluxProviderID uint16 = 65535

// ProviderKeyConfig 厂商 key 配置（支持同一厂商配置多个不同账号/套餐 Key）
type ProviderKeyConfig struct {
	ID           string `json:"id"`
	ProviderType uint16 `json:"providerType"`
	Name         string `json:"name"`
	Label        string `json:"label,omitempty"`
	BaseURL      string `json:"baseURL"`
	ApiKey       string `json:"apiKey"`
	CreatedAt    int64  `json:"createdAt,omitempty"`
}

var (
	providerKeys   = map[string]ProviderKeyConfig{}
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
	defer providerKeysMu.Unlock()
	providerKeys = make(map[string]ProviderKeyConfig)
	for i, k := range list {
		if k.ID == "" {
			k.ID = fmt.Sprintf("pk_%d_%d_%d", k.ProviderType, time.Now().UnixNano(), i)
		}
		if k.BaseURL == "" {
			if spec, ok := proxy.GetProviderSpec(k.ProviderType); ok {
				k.BaseURL = spec.DefaultBaseURL
			}
		}
		if k.Name == "" {
			if spec, ok := proxy.GetProviderSpec(k.ProviderType); ok {
				k.Name = spec.Name
			}
		}
		providerKeys[k.ID] = k
	}
}

func saveProviderKeys() {
	providerKeysMu.RLock()
	list := make([]ProviderKeyConfig, 0, len(providerKeys))
	for _, k := range providerKeys {
		list = append(list, k)
	}
	providerKeysMu.RUnlock()
	sort.Slice(list, func(i, j int) bool {
		if list[i].ProviderType != list[j].ProviderType {
			return list[i].ProviderType < list[j].ProviderType
		}
		return list[i].CreatedAt < list[j].CreatedAt
	})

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

// GetAvailableProviders 返回所有支持配置 API Key 的厂商列表。
// ComputeFlux（ID 65535）固定排最前，方便新增厂家被直接看到；其余按 ID 升序。
func (a *App) GetAvailableProviders() []proxy.ProviderSpec {
	list := proxy.ProviderList()
	out := make([]proxy.ProviderSpec, 0, len(list))
	var computeFlux proxy.ProviderSpec
	for _, p := range list {
		if p.ID == 0 {
			continue
		}
		if p.ID == computeFluxProviderID {
			computeFlux = p
			continue
		}
		out = append(out, p)
	}
	if computeFlux.ID != 0 {
		out = append([]proxy.ProviderSpec{computeFlux}, out...)
	}
	return out
}

// GetProviderKeys 返回所有已配置的厂商 key 列表
func (a *App) GetProviderKeys() []ProviderKeyConfig {
	providerKeysMu.RLock()
	defer providerKeysMu.RUnlock()

	out := make([]ProviderKeyConfig, 0, len(providerKeys))
	for _, k := range providerKeys {
		if k.ApiKey != "" {
			out = append(out, k)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].ProviderType != out[j].ProviderType {
			return out[i].ProviderType < out[j].ProviderType
		}
		return out[i].CreatedAt < out[j].CreatedAt
	})
	return out
}

// SaveProviderKey 保存或更新某个厂商的 key 配置（支持同厂商多 key）
func (a *App) SaveProviderKey(id string, providerType uint16, label, baseURL, apiKey string) map[string]interface{} {
	spec, ok := proxy.GetProviderSpec(providerType)
	if !ok {
		return map[string]interface{}{"ok": false, "error": "unknown provider type"}
	}

	providerKeysMu.Lock()
	if id == "" {
		id = fmt.Sprintf("pk_%d_%d", providerType, time.Now().UnixNano())
	}
	k, exists := providerKeys[id]
	if !exists {
		k = ProviderKeyConfig{
			ID:        id,
			CreatedAt: time.Now().Unix(),
		}
	}
	k.ProviderType = providerType
	k.Name = spec.Name
	k.Label = label
	if baseURL != "" {
		k.BaseURL = baseURL
	} else if k.BaseURL == "" {
		k.BaseURL = spec.DefaultBaseURL
	}
	if apiKey != "" {
		k.ApiKey = apiKey
	}
	providerKeys[id] = k
	providerKeysMu.Unlock()
	saveProviderKeys()
	a.InvalidateProviderModels()
	a.InvalidateModelsCache()

	return map[string]interface{}{"ok": true, "id": id}
}

// RemoveProviderKey 删除指定 ID 的 key 配置。
func (a *App) RemoveProviderKey(id string) map[string]interface{} {
	providerKeysMu.Lock()
	found := false
	if _, ok := providerKeys[id]; ok {
		delete(providerKeys, id)
		found = true
	} else {
		// 兼容按数字 providerType 传入的情况
		for kID, k := range providerKeys {
			if fmt.Sprintf("%d", k.ProviderType) == id {
				delete(providerKeys, kID)
				found = true
			}
		}
	}
	providerKeysMu.Unlock()

	if !found {
		return map[string]interface{}{"ok": false, "error": "provider key not found"}
	}

	saveProviderKeys()
	a.InvalidateProviderModels()
	a.InvalidateModelsCache()
	return map[string]interface{}{"ok": true}
}

// allProviderKeysForType 返回指定厂商的所有已配置 key
func allProviderKeysForType(providerType uint16) []ProviderKeyConfig {
	providerKeysMu.RLock()
	defer providerKeysMu.RUnlock()
	var out []ProviderKeyConfig
	for _, k := range providerKeys {
		if k.ProviderType == providerType && k.ApiKey != "" {
			out = append(out, k)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].CreatedAt < out[j].CreatedAt
	})
	return out
}

// providerApiKey 返回指定厂家配置的首个全局 key（未配置返回空串）
func providerApiKey(providerType uint16) string {
	keys := allProviderKeysForType(providerType)
	if len(keys) > 0 {
		return keys[0].ApiKey
	}
	return ""
}

// providerBaseURL 返回指定厂家配置的首个全局 baseURL（未配置返回注册表默认值）
func providerBaseURL(providerType uint16) string {
	keys := allProviderKeysForType(providerType)
	if len(keys) > 0 && keys[0].BaseURL != "" {
		return keys[0].BaseURL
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

	// 确定性顺序：同一厂商多 key 时，模型合并/去重结果与运行次序无关
	// （map 遍历是随机的，会让“先拉哪个 key”每次运行都不一样）
	sort.Slice(keys, func(i, j int) bool {
		if keys[i].ProviderType != keys[j].ProviderType {
			return keys[i].ProviderType < keys[j].ProviderType
		}
		return keys[i].CreatedAt < keys[j].CreatedAt
	})

	var out []ModelInfo
	seenModels := make(map[string]bool)

	for _, k := range keys {
		if k.ApiKey == "" {
			continue
		}

		spec, ok := proxy.GetProviderSpec(k.ProviderType)
		if !ok || spec.Prefix == "" {
			continue
		}

		fetchSpec := spec
		if k.BaseURL != "" {
			fetchSpec.DefaultBaseURL = k.BaseURL
		} else {
			fetchSpec.DefaultBaseURL = spec.DefaultBaseURL
		}

		names, err := proxy.FetchProviderModelNames(fetchSpec, k.ApiKey)
		if err != nil {
			log.Printf("[PROVIDER] %s (%s) fetch models failed: %v", spec.Name, k.Label, err)
			continue
		}

		for _, n := range names {
			fullName := spec.Prefix + n
			if seenModels[fullName] {
				continue
			}
			seenModels[fullName] = true
			out = append(out, ModelInfo{
				ID:           int64(len(out) + 1),
				Name:         fullName, // 带厂商前缀，供路由匹配与去重
				DisplayName:  n,
				ProviderName: spec.Name,
				ModelID:      n,
				IsActive:     true,
				ProviderType: int64(spec.ID),
				URI:          fetchSpec.DefaultBaseURL,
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
