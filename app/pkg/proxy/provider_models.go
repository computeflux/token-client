package proxy

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// FetchProviderModelNames 从厂商 API 拉取模型 ID 列表。
// 支持 OpenAI 族（data[].id）与 Gemini 族（models[].name）。
// Anthropic / Azure 等无标准列表端点或未实现时返回空列表（不阻塞）。
func FetchProviderModelNames(spec ProviderSpec, apiKey string) ([]string, error) {
	if spec.ModelsEndpoint == "" || apiKey == "" {
		return nil, nil
	}

	client := &http.Client{Timeout: 10 * time.Second}
	base := strings.TrimRight(spec.DefaultBaseURL, "/")

	switch spec.APIFamily {
	case FamilyGemini:
		url := fmt.Sprintf("%s%s?key=%s", base, spec.ModelsEndpoint, apiKey)
		req, err := http.NewRequest("GET", url, nil)
		if err != nil {
			return nil, err
		}
		resp, err := client.Do(req)
		if err != nil {
			return nil, err
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			return nil, fmt.Errorf("HTTP %d", resp.StatusCode)
		}
		var result struct {
			Models []struct {
				Name string `json:"name"`
			} `json:"models"`
		}
		if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
			return nil, err
		}
		names := make([]string, 0, len(result.Models))
		for _, m := range result.Models {
			name := m.Name
			// Gemini 返回 "models/gemini-pro"，去掉前缀
			name = strings.TrimPrefix(name, "models/")
			if name != "" {
				names = append(names, name)
			}
		}
		return names, nil

	default: // FamilyOpenAI / FamilyAzure / 其它兼容：data[].id
		url := base + spec.ModelsEndpoint
		req, err := http.NewRequest("GET", url, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("Authorization", "Bearer "+apiKey)
		resp, err := client.Do(req)
		if err != nil {
			return nil, err
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			// 读取 body 便于诊断，但返回空列表不阻塞上游模型列表
			body, _ := io.ReadAll(resp.Body)
			_ = body
			return nil, fmt.Errorf("HTTP %d", resp.StatusCode)
		}
		var result struct {
			Data []struct {
				ID string `json:"id"`
			} `json:"data"`
		}
		if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
			return nil, err
		}
		names := make([]string, 0, len(result.Data))
		for _, m := range result.Data {
			if m.ID != "" {
				names = append(names, m.ID)
			}
		}
		return names, nil
	}
}
