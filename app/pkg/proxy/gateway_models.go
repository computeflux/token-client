package proxy

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// providerPrefixMap 与 models.go 保持一致，用于从 full name 中提取 display name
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

// gatewayModel 网关返回的原始模型结构
type gatewayModel struct {
	Name         string `json:"name"`
	ModelID      string `json:"modelId"`
	ProviderType int64  `json:"providerType"`
	IsActive     bool   `json:"isActive"`
}

// FetchGatewayModels 从网关 GraphQL API 获取已注册的模型列表，返回可用于匹配的模型名集合。
func FetchGatewayModels(apiBaseURL, apiKey string) (map[string]bool, error) {
	query := `query {
		edge_models {
			name
			isActive
		}
	}`

	body := map[string]string{"query": query}
	bodyBytes, _ := json.Marshal(body)

	client := &http.Client{Timeout: 15 * time.Second}
	req, err := http.NewRequest("POST", strings.TrimRight(apiBaseURL, "/")+"/gql", bytes.NewReader(bodyBytes))
	if err != nil {
		return nil, fmt.Errorf("create request: %w", err)
	}
	req.Header.Set("Authorization", "Bearer "+apiKey)
	req.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("fetch models: %w", err)
	}
	defer resp.Body.Close()

	respBody, _ := io.ReadAll(resp.Body)

	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		return nil, fmt.Errorf("API key invalid (HTTP %d)", resp.StatusCode)
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("HTTP %d: %s", resp.StatusCode, string(respBody[:min(len(respBody), 200)]))
	}

	var gqlResp struct {
		Data struct {
			EdgeModels []gatewayModel `json:"edge_models"`
		} `json:"data"`
	}
	if err := json.Unmarshal(respBody, &gqlResp); err != nil {
		return nil, fmt.Errorf("parse response: %w", err)
	}

	modelSet := make(map[string]bool)
	for _, m := range gqlResp.Data.EdgeModels {
		if !m.IsActive {
			continue
		}
		// 添加完整名称 (如 "openai:gpt-4")
		if m.Name != "" {
			modelSet[m.Name] = true
		}
		// 添加 ModelID (如 "gpt-4")
		if m.ModelID != "" {
			modelSet[m.ModelID] = true
		}
		// 添加去掉 provider 前缀的 display name
		displayName := extractDisplayName(m.Name)
		if displayName != "" && displayName != m.Name {
			modelSet[displayName] = true
		}
	}

	return modelSet, nil
}

// extractDisplayName 从 "provider:model" 格式的名称中提取 model 部分
func extractDisplayName(name string) string {
	for prefix := range providerPrefixMap {
		if strings.HasPrefix(name, prefix) {
			return name[len(prefix):]
		}
	}
	return name
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}
