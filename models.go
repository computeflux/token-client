package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type ModelInfo struct {
	ID              int64    `json:"id"`
	Name            string   `json:"name"`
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
	URI             string   `json:"uri"`
	ApiKeys         []string `json:"apiKeys"`
}

const gqlURL = "https://xiaobai.asyou.me:30118/gql"
const edgeAuthToken = "Bearer auth_tee_88fd396e36c7e3afc97a7f9ebed3673af037fa67fad8203f8d08a064597d52b6"

var providerPrefixMap = map[string]string{
	"openai:": "OpenAI", "anthropic:": "Anthropic", "google:": "Google",
	"mistral:": "Mistral", "cohere:": "Cohere", "deepseek:": "DeepSeek",
	"meta:": "Meta", "xai:": "xAI", "groq:": "Groq",
	"together:": "Together AI", "fireworks:": "Fireworks",
	"azure:": "Azure OpenAI", "perplexity:": "Perplexity",
	"baidu:": "百度", "zhipu:": "智谱 AI", "doubao:": "字节跳动",
	"moonshot:": "月之暗面", "yi:": "零一万物", "baichuan:": "百川智能",
	"sensetime:": "商汤", "minimax:": "MiniMax",
}

// ── GetModels ───────────────────────────────────────────────

func (a *App) GetModels() []ModelInfo {
	query := `query {
		EdgeModels {
			name
			providerId
			providerType
			modelId
			uri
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
	req, err := http.NewRequest("POST", gqlURL, bytes.NewReader(bodyBytes))
	if err != nil {
		runtime.LogError(a.ctx, "GetModels request error: "+err.Error())
		return nil
	}
	req.Header.Set("Authorization", edgeAuthToken)
	req.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		runtime.LogError(a.ctx, "GetModels fetch error: "+err.Error())
		return nil
	}
	defer resp.Body.Close()

	respBody, _ := io.ReadAll(resp.Body)

	if resp.StatusCode != http.StatusOK {
		runtime.LogError(a.ctx, fmt.Sprintf("GetModels HTTP %d: %s", resp.StatusCode,
			string(respBody[:minInt(len(respBody), 300)])))
		return nil
	}

	var gqlResp struct {
		Data struct {
			EdgeModels []struct {
				Name            string `json:"name"`
				ProviderID      int64  `json:"providerId"`
				ProviderType    int64  `json:"providerType"`
				ModelID         string `json:"modelId"`
				URI             string `json:"uri"`
				InputModalities int64  `json:"inputModalities"`
				ContextLength   int64  `json:"contextLength"`
				InPrice         int64  `json:"inPrice"`
				CachedPrice     int64  `json:"cachedPrice"`
				OutPrice        int64  `json:"outPrice"`
				IsActive        bool   `json:"isActive"`
				CreatedAt       int64  `json:"createdAt"`
			} `json:"EdgeModels"`
		} `json:"data"`
	}

	if err := json.Unmarshal(respBody, &gqlResp); err != nil {
		runtime.LogError(a.ctx, fmt.Sprintf("GetModels parse error: %v, body: %s",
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
			URI:             raw.URI,
			ApiKeys:         nil,
		})
	}

	return models
}

// ── helpers ─────────────────────────────────────────────────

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
