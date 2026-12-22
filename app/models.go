package app

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"sort"
	"strings"
	"time"
)

type ModelInfo struct {
	ID              int64    `json:"id"`
	Name            string   `json:"name"`
	UpstreamName    string   `json:"upstreamName"`
	DisplayName     string   `json:"displayName"`
	ProviderName    string   `json:"providerName"`
	ModelID         string   `json:"modelID"`
	Owner           string   `json:"owner"`
	ProviderID      int64    `json:"providerID"`
	InputModalities []string `json:"inputModalities"`
	ContextLength   int64    `json:"contextLength"`
	InPrice         float64  `json:"inPrice"`
	CachedPrice     float64  `json:"cachedPrice"`
	OutPrice        float64  `json:"outPrice"`
	IsActive        bool     `json:"isActive"`
	CreatedAt       int64    `json:"createdAt"`
	ProviderType    int64    `json:"providerType"`
	ModelType       int64    `json:"modelType"`
	URI             string   `json:"uri"`
	ApiKeys         []string `json:"apiKeys"`
	Source          string   `json:"source"` // "gateway" | "local"
}

var providerPrefixMap = map[string]string{
	"computeflux:": "ComputeFlux",
	"openai:":      "OpenAI", "anthropic:": "Anthropic", "google:": "Google",
	"mistral:": "Mistral", "cohere:": "Cohere", "deepseek:": "DeepSeek",
	"meta:": "Meta", "xai:": "xAI", "groq:": "Groq",
	"together:": "Together AI", "fireworks:": "Fireworks",
	"azure:": "Azure OpenAI", "perplexity:": "Perplexity",
	"baidu:": "百度", "zhipu:": "智谱 AI", "doubao:": "字节跳动",
	"moonshot:": "月之暗面", "yi:": "零一万物", "baichuan:": "百川智能",
	"sensetime:": "商汤", "minimax:": "MiniMax",
}

func getGqlURL() string {
	return defaultAPIBaseURL + "/gql"
}

// GetModels 获取模型列表：网关模型（登录时）+ 已配置厂商 key 拉取的模型 + 本地配置模型合并结果。
// 合并顺序网关 > provider > 本地，按名称去重。
func (a *App) GetModels() []ModelInfo {
	all := a.getAllModels()
	merged := make([]ModelInfo, 0, len(all))
	seen := make(map[string]bool, len(all))
	for _, m := range all {
		if seen[m.Name] {
			continue
		}
		seen[m.Name] = true
		merged = append(merged, m)
	}
	return merged
}

// GetAllModels 返回未按名称去重的全部模型（网关 + 已配置厂商 key + 本地配置），
// 供算力共享页“绑定同名模型”弹窗使用（避免同名本地/厂商模型被网关模型遮挡）。
func (a *App) GetAllModels() []ModelInfo {
	return a.getAllModels()
}

func (a *App) getAllModels() []ModelInfo {
	a.mu.Lock()
	token := a.accessToken
	a.mu.Unlock()

	localModels := a.localModels()
	// 已配置厂商 key 拉取的模型（登录与否都可用）
	providerModels := a.fetchProviderModels()

	var gatewayModels []ModelInfo
	if token != "" {
		gatewayModels = a.fetchGatewayModels(token)
		if len(gatewayModels) == 0 && a.getAuthMode() == authModeAPIKey {
			// API Key 模式下 GQL edge_models 可能不接受平台 API Key，兜底走 /v1/models
			gatewayModels = a.fetchGatewayModelsWithAPIKey(token)
		}
	}

	all := make([]ModelInfo, 0, len(gatewayModels)+len(providerModels)+len(localModels))
	all = append(all, gatewayModels...)
	all = append(all, providerModels...)
	all = append(all, localModels...)
	return all
}

// localModels 从本地配置（model_backends.json）构建模型列表
func (a *App) localModels() []ModelInfo {
	modelConfigsMu.RLock()
	names := make([]string, 0, len(modelConfigs.Models))
	for name := range modelConfigs.Models {
		names = append(names, name)
	}
	modelConfigsMu.RUnlock()

	sort.Strings(names)

	models := make([]ModelInfo, 0, len(names))
	for i, name := range names {
		models = append(models, ModelInfo{
			ID:           int64(i + 1),
			Name:         name,
			DisplayName:  name,
			ModelID:      name,
			IsActive:     true, // 本地模型无需链上激活
			ProviderType: 0,
			Source:       "local",
		})
	}
	return models
}

// fetchGatewayModels 从网关拉取模型列表（token 有效时调用）
func (a *App) fetchGatewayModels(token string) []ModelInfo {
	// 先检查 token 是否有效（API Key 模式不需要 session 校验/刷新）
	if a.getAuthMode() != authModeAPIKey {
		if !a.checkSession(token) {
			newToken := a.tryRefreshToken()
			if newToken == "" {
				a.wailsApp.Logger.Error("GetModels: session expired and refresh failed")
				return nil
			}
			token = newToken
		}
	}

	query := `query {
		edge_models {
			name
			upstreamName
			providerId
			modelType
			modelId
			inputModalities
			contextLength
			inPrice
			cachedPrice
			outPrice
			isActive
			createdAt
		}
	}`

	body := map[string]string{"query": query}
	bodyBytes, _ := json.Marshal(body)

	client := &http.Client{Timeout: 15 * time.Second}
	req, err := http.NewRequest("POST", getGqlURL(), bytes.NewReader(bodyBytes))
	if err != nil {
		a.wailsApp.Logger.Error("GetModels request error: " + err.Error())
		return nil
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		a.wailsApp.Logger.Error("GetModels fetch error: " + err.Error())
		return nil
	}
	defer resp.Body.Close()

	respBody, _ := io.ReadAll(resp.Body)

	if resp.StatusCode != http.StatusOK {
		a.wailsApp.Logger.Error(fmt.Sprintf("GetModels HTTP %d: %s", resp.StatusCode,
			string(respBody[:minInt(len(respBody), 300)])))
		return nil
	}

	var gqlResp struct {
		Data struct {
			EdgeModels []struct {
				Name            string `json:"name"`
				UpstreamName    string `json:"upstreamName"`
				ProviderID      int64  `json:"providerId"`
				ProviderType    int64  `json:"providerType"`
				ModelType       int64  `json:"modelType"`
				ModelID         string `json:"modelId"`
				URI             string `json:"uri"`
				InputModalities int64  `json:"inputModalities"`
				ContextLength   int64  `json:"contextLength"`
				InPrice         int64  `json:"inPrice"`
				CachedPrice     int64  `json:"cachedPrice"`
				OutPrice        int64  `json:"outPrice"`
				IsActive        bool   `json:"isActive"`
				CreatedAt       int64  `json:"createdAt"`
			} `json:"edge_models"`
		} `json:"data"`
	}

	if err := json.Unmarshal(respBody, &gqlResp); err != nil {
		a.wailsApp.Logger.Error(fmt.Sprintf("GetModels parse error: %v, body: %s",
			err, string(respBody[:minInt(len(respBody), 300)])))
		return nil
	}

	rawModels := gqlResp.Data.EdgeModels
	models := make([]ModelInfo, 0, len(rawModels))
	for i, raw := range rawModels {
		name := strings.TrimSpace(raw.Name)
		displayName := name
		providerName := ""
		for prefix, label := range providerPrefixMap {
			if strings.HasPrefix(name, prefix) {
				providerName = label
				displayName = name[len(prefix):]
				break
			}
		}

		models = append(models, ModelInfo{
			ID:              int64(i + 1),
			Name:            name,
			UpstreamName:    raw.UpstreamName,
			DisplayName:     displayName,
			ProviderName:    providerName,
			ModelID:         raw.ModelID,
			Owner:           "",
			ProviderID:      raw.ProviderID,
			InputModalities: parseModalitiesInt(raw.InputModalities),
			ContextLength:   raw.ContextLength,
			InPrice:         float64(raw.InPrice),
			CachedPrice:     float64(raw.CachedPrice),
			OutPrice:        float64(raw.OutPrice),
			IsActive:        raw.IsActive,
			CreatedAt:       raw.CreatedAt,
			ProviderType:    raw.ProviderType,
			ModelType:       raw.ModelType,
			URI:             raw.URI,
			ApiKeys:         nil,
			Source:          "gateway",
		})
	}

	return models
}

func parseModalitiesInt(n int64) []string {
	var labels []string
	if n&0x01 != 0 {
		labels = append(labels, "Text")
	}
	if n&0x02 != 0 {
		labels = append(labels, "Image")
	}
	if n&0x04 != 0 {
		labels = append(labels, "File")
	}
	if n&0x08 != 0 {
		labels = append(labels, "Audio")
	}
	if n&0x10 != 0 {
		labels = append(labels, "Video")
	}
	return labels
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}

// checkSession 验证 token 是否有效
func (a *App) checkSession(token string) bool {
	query := `query { checkSession(token: "` + token + `") { success } }`
	body := map[string]string{"query": query}
	bodyBytes, _ := json.Marshal(body)

	client := &http.Client{Timeout: 5 * time.Second}
	req, _ := http.NewRequest("POST", getGqlURL(), bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		a.wailsApp.Logger.Error("[AUTH] checkSession error: " + err.Error())
		return false
	}
	defer resp.Body.Close()

	respBody, _ := io.ReadAll(resp.Body)
	// runtime.LogError(a.ctx, "[AUTH] checkSession response: "+string(respBody[:minInt(len(respBody), 500)]))

	if resp.StatusCode != http.StatusOK {
		a.wailsApp.Logger.Error("[AUTH] resp.StatusCode: " + fmt.Sprint(resp.StatusCode))
		return false
	}

	var result struct {
		Data struct {
			CheckSession struct {
				Success bool   `json:"success"`
				Error   string `json:"error"`
			} `json:"checkSession"`
		} `json:"data"`
	}

	if err := json.Unmarshal(respBody, &result); err != nil {
		return false
	}

	return result.Data.CheckSession.Success
}

// tryRefreshToken 尝试用 refreshToken 刷新 accessToken
// 成功返回新的 accessToken，失败返回空字符串
func (a *App) tryRefreshToken() string {
	a.mu.Lock()
	refreshToken := a.refreshToken
	a.mu.Unlock()

	if refreshToken == "" {
		a.wailsApp.Logger.Error("[AUTH] tryRefreshToken: no refreshToken")
		return ""
	}

	a.wailsApp.Logger.Info(fmt.Sprintf("[AUTH] tryRefreshToken: tokenLen=%d", len(refreshToken)))

	mutation := `mutation { refreshToken(refreshToken: "` + refreshToken + `") { success token refreshToken address error userInfo { name } } }`
	body := map[string]string{"query": mutation}
	bodyBytes, _ := json.Marshal(body)

	gqlURL := getGqlURL()
	a.wailsApp.Logger.Info("[AUTH] refreshToken request: " + gqlURL)

	client := &http.Client{Timeout: 10 * time.Second}
	req, _ := http.NewRequest("POST", gqlURL, bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		a.wailsApp.Logger.Error("[AUTH] refreshToken error: " + err.Error())
		return ""
	}
	defer resp.Body.Close()

	respBody, _ := io.ReadAll(resp.Body)
	a.wailsApp.Logger.Info(fmt.Sprintf("[AUTH] refreshToken response: status=%d body=%s", resp.StatusCode, string(respBody)))

	var result struct {
		Data struct {
			RefreshToken struct {
				Success      bool   `json:"success"`
				Token        string `json:"token"`
				RefreshToken string `json:"refreshToken"`
				Address      string `json:"address"`
				Error        string `json:"error"`
				UserInfo     *struct {
					Name string `json:"name"`
				} `json:"userInfo"`
			} `json:"refreshToken"`
		} `json:"data"`
	}
	if err := json.Unmarshal(respBody, &result); err != nil {
		a.wailsApp.Logger.Error("[AUTH] refreshToken parse error: " + err.Error())
		return ""
	}

	rt := result.Data.RefreshToken
	if !rt.Success || rt.Token == "" {
		a.wailsApp.Logger.Error(fmt.Sprintf("[AUTH] refreshToken failed: success=%v tokenEmpty=%v error=%s", rt.Success, rt.Token == "", rt.Error))
		return ""
	}

	// 将服务端 UserInfo { name } 映射到本地 UserInfo { username }
	var refreshedUser *UserInfo
	if rt.UserInfo != nil {
		refreshedUser = &UserInfo{Username: rt.UserInfo.Name}
	}

	// 更新 token
	a.mu.Lock()
	a.accessToken = rt.Token
	if rt.RefreshToken != "" {
		a.refreshToken = rt.RefreshToken
	}
	if refreshedUser != nil {
		if a.user == nil {
			a.user = refreshedUser
		} else {
			a.user.Username = refreshedUser.Username
		}
	}
	a.mu.Unlock()

	a.saveAuth()

	a.emit("auth:login", map[string]any{
		"accessToken":  rt.Token,
		"refreshToken": a.refreshToken,
		"authMode":     authModeSession,
		"user":         a.user,
	})

	a.wailsApp.Logger.Info("[AUTH] token refreshed successfully")
	return rt.Token
}

// CheckAuth 前端调用：检查登录状态是否有效
func (a *App) CheckAuth() map[string]any {
	a.mu.Lock()
	token := a.accessToken
	mode := a.authMode
	a.mu.Unlock()

	if token == "" {
		return map[string]any{"valid": false, "reason": "not logged in"}
	}

	if mode == authModeAPIKey {
		if err := validateAPIKeyFunc(token); err != nil {
			return map[string]any{"valid": false, "reason": err.Error()}
		}
		return map[string]any{"valid": true}
	}

	if !a.checkSession(token) {
		// Token 无效，尝试刷新
		if a.tryRefreshToken() == "" {
			a.Logout()
			proxyManager.StopAll()
			gatewayClient.Disconnect()
			return map[string]any{"valid": false, "reason": "session expired"}
		}
		return map[string]any{"valid": true}
	}

	return map[string]any{"valid": true}
}
