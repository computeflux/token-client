package proxy

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"sync"
	"time"
)

const localScanTimeout = 1500 * time.Millisecond

// LocalModelInfo 扫描本地推理服务发现的一个模型。
type LocalModelInfo struct {
	Name    string `json:"name"`
	ID      string `json:"id,omitempty"`
	Backend string `json:"backend"`
	BaseURL string `json:"baseURL"`
	OwnedBy string `json:"ownedBy,omitempty"`
}

// LocalScanEndpoint 单个扫描目标的探测结果（便于前端展示失败原因）。
type LocalScanEndpoint struct {
	BaseURL string           `json:"baseURL"`
	Backend string           `json:"backend,omitempty"`
	Models  []LocalModelInfo `json:"models,omitempty"`
	Error   string           `json:"error,omitempty"`
}

// LocalScanResult 本地模型扫描结果。
type LocalScanResult struct {
	OK        bool                `json:"ok"`
	Models    []LocalModelInfo    `json:"models"`
	Endpoints []LocalScanEndpoint `json:"endpoints,omitempty"`
	Error     string              `json:"error,omitempty"`
}

type localScanTarget struct {
	baseURL string
	backend string // 显式后端提示；auto 时为空或推断
}

// 常见本地推理服务默认端口；自动扫描本机/指定 IP 时逐一探测。
var localBackendPorts = []struct {
	backend string
	port    string
}{
	{string(BackendOllama), "11434"},
	{string(BackendVLLM), "8000"},
	{string(BackendLlamaCpp), "8080"},
	{string(BackendLMStudio), "1234"},
	{string(BackendSGLang), "30000"},
}

func defaultPortForBackend(backend string) string {
	for _, bp := range localBackendPorts {
		if bp.backend == backend {
			return bp.port
		}
	}
	return ""
}

func inferBackendForPort(port string) string {
	for _, bp := range localBackendPorts {
		if bp.port == port {
			return bp.backend
		}
	}
	return string(BackendOpenAICompatible)
}

func normalizeScanBackend(backend string) string {
	b := strings.ToLower(strings.TrimSpace(backend))
	switch b {
	case "", "auto":
		return "auto"
	case string(BackendOllama), string(BackendVLLM), string(BackendLlamaCpp),
		string(BackendLMStudio), string(BackendSGLang), string(BackendOpenAICompatible):
		return b
	default:
		// 未识别的本地后端统一按 OpenAI 兼容探测（vLLM/llama.cpp/SGLang/TGI/LocalAI 等）
		return string(BackendOpenAICompatible)
	}
}

func buildScanTargets(backend, address string) []localScanTarget {
	b := normalizeScanBackend(backend)
	addr := strings.TrimSpace(address)
	if addr == "" {
		addr = "127.0.0.1"
	}

	buildHostTargets := func(scheme, host, basePath, hint string) []localScanTarget {
		basePath = strings.TrimRight(basePath, "/")
		if hint != "auto" && hint != "" {
			if p := defaultPortForBackend(hint); p != "" {
				return []localScanTarget{{
					baseURL: fmt.Sprintf("%s://%s%s", scheme, net.JoinHostPort(host, p), basePath),
					backend: hint,
				}}
			}
			// 显式选择了没有固定端口的后端（如 openai-compatible）但只填了 IP：
			// 按自动模式探测常见端口并靠响应/端口推断后端。
			hint = "auto"
		}
		targets := make([]localScanTarget, 0, len(localBackendPorts))
		for _, bp := range localBackendPorts {
			targets = append(targets, localScanTarget{
				baseURL: fmt.Sprintf("%s://%s%s", scheme, net.JoinHostPort(host, bp.port), basePath),
				backend: bp.backend,
			})
		}
		return targets
	}

	// 完整 URL
	if strings.Contains(addr, "://") {
		if u, err := url.Parse(addr); err == nil && u.Host != "" {
			host := u.Hostname()
			basePath := strings.TrimRight(u.Path, "/")
			basePath = strings.TrimSuffix(basePath, "/v1")
			if p := u.Port(); p != "" {
				return []localScanTarget{{
					baseURL: fmt.Sprintf("%s://%s%s", u.Scheme, net.JoinHostPort(host, p), basePath),
					backend: b,
				}}
			}
			return buildHostTargets(u.Scheme, host, basePath, b)
		}
	}

	// 无 scheme：拆分 path（允许 127.0.0.1:8000/v1 这类输入）
	hostPart, basePath := addr, ""
	if i := strings.Index(addr, "/"); i >= 0 {
		hostPart = addr[:i]
		basePath = strings.TrimRight(addr[i:], "/")
		basePath = strings.TrimSuffix(basePath, "/v1")
	}
	if host, port, err := net.SplitHostPort(hostPart); err == nil && host != "" && port != "" {
		return []localScanTarget{{
			baseURL: fmt.Sprintf("http://%s%s", net.JoinHostPort(host, port), basePath),
			backend: b,
		}}
	}
	host := strings.Trim(strings.TrimSpace(hostPart), "[]")
	if host == "" {
		host = "127.0.0.1"
	}
	return buildHostTargets("http", host, basePath, b)
}

var localScanClient = &http.Client{
	Timeout: localScanTimeout,
	Transport: &http.Transport{
		// 本地/内网扫描不应走系统 HTTP 代理
		Proxy:             nil,
		DialContext:       (&net.Dialer{Timeout: 900 * time.Millisecond}).DialContext,
		DisableKeepAlives: true,
	},
}

// getJSONLimited 请求 JSON 端点。reachable 表示是否收到了 HTTP 响应
// （即使状态码非 200，也说明服务可达，可继续尝试其他路径）。
func getJSONLimited(ctx context.Context, rawURL string, dest any) (reachable bool, err error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return false, err
	}
	req.Header.Set("Accept", "application/json")
	resp, err := localScanClient.Do(req)
	if err != nil {
		return false, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		return true, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return true, err
	}
	if err := json.Unmarshal(data, dest); err != nil {
		return true, fmt.Errorf("parse: %w", err)
	}
	return true, nil
}

func fetchOllamaModels(base string) ([]LocalModelInfo, bool, error) {
	ctx, cancel := context.WithTimeout(context.Background(), localScanTimeout)
	defer cancel()
	var resp struct {
		Models []struct {
			Name  string `json:"name"`
			Model string `json:"model"`
		} `json:"models"`
	}
	reachable, err := getJSONLimited(ctx, base+"/api/tags", &resp)
	if err != nil {
		return nil, reachable, err
	}
	out := make([]LocalModelInfo, 0, len(resp.Models))
	for _, m := range resp.Models {
		name := strings.TrimSpace(m.Name)
		if name == "" {
			name = strings.TrimSpace(m.Model)
		}
		if name == "" {
			continue
		}
		out = append(out, LocalModelInfo{
			Name:    name,
			ID:      name,
			Backend: string(BackendOllama),
			BaseURL: base,
		})
	}
	return out, true, nil
}

func fetchOpenAICompatibleModels(base, path string) ([]LocalModelInfo, bool, error) {
	ctx, cancel := context.WithTimeout(context.Background(), localScanTimeout)
	defer cancel()
	var resp struct {
		Data []struct {
			ID      string `json:"id"`
			OwnedBy string `json:"owned_by"`
		} `json:"data"`
		Models []struct {
			Name string `json:"name"`
			ID   string `json:"id"`
		} `json:"models"`
	}
	reachable, err := getJSONLimited(ctx, base+strings.TrimRight(path, "/"), &resp)
	if err != nil {
		return nil, reachable, err
	}
	out := make([]LocalModelInfo, 0, len(resp.Data)+len(resp.Models))
	seen := make(map[string]bool)
	add := func(name, ownedBy string) {
		name = strings.TrimSpace(name)
		if name == "" || seen[name] {
			return
		}
		seen[name] = true
		out = append(out, LocalModelInfo{
			Name:    name,
			ID:      name,
			OwnedBy: ownedBy,
		})
	}
	for _, m := range resp.Data {
		add(m.ID, m.OwnedBy)
	}
	for _, m := range resp.Models {
		name := m.Name
		if name == "" {
			name = m.ID
		}
		add(name, "")
	}
	return out, true, nil
}

func dedupeJoin(errs []string) string {
	seen := make(map[string]bool)
	out := make([]string, 0, len(errs))
	for _, e := range errs {
		e = strings.TrimSpace(e)
		if e == "" || seen[e] {
			continue
		}
		seen[e] = true
		out = append(out, e)
	}
	return strings.Join(out, "; ")
}

func probeLocalScanTarget(t localScanTarget) LocalScanEndpoint {
	base := strings.TrimRight(t.baseURL, "/")
	hint := normalizeScanBackend(t.backend)
	if hint == "auto" {
		hint = ""
	}
	port := ""
	if u, err := url.Parse(base); err == nil {
		port = u.Port()
	}

	ep := LocalScanEndpoint{BaseURL: base, Backend: hint}
	var errs []string
	tryOllamaFirst := hint == string(BackendOllama) || port == "11434"

	tryOllama := func() (found bool, reachable bool) {
		models, reachable, err := fetchOllamaModels(base)
		if err == nil && len(models) > 0 {
			ep.Backend = string(BackendOllama)
			ep.Models = models
			return true, true
		}
		if err != nil {
			errs = append(errs, err.Error())
		}
		return false, reachable
	}

	tryOpenAI := func() (found bool, reachable bool) {
		reachableAny := false
		for _, path := range []string{"/v1/models", "/models"} {
			models, reachable, err := fetchOpenAICompatibleModels(base, path)
			if err == nil && len(models) > 0 {
				b := hint
				if b == "" {
					b = inferBackendForPort(port)
				}
				for i := range models {
					models[i].Backend = b
					models[i].BaseURL = base
				}
				ep.Backend = b
				ep.Models = models
				return true, true
			}
			if err != nil {
				errs = append(errs, err.Error())
			}
			if !reachable {
				return false, reachableAny
			}
			reachableAny = true
		}
		return false, reachableAny
	}

	if tryOllamaFirst {
		if found, reachable := tryOllama(); found {
			return ep
		} else if !reachable {
			ep.Error = dedupeJoin(errs)
			return ep
		}
		if found, _ := tryOpenAI(); found {
			return ep
		}
	} else {
		if found, reachable := tryOpenAI(); found {
			return ep
		} else if !reachable {
			ep.Error = dedupeJoin(errs)
			return ep
		}
		if found, _ := tryOllama(); found {
			return ep
		}
	}

	ep.Error = dedupeJoin(errs)
	if ep.Error == "" {
		ep.Error = "no models returned"
	}
	return ep
}

// ScanLocalModels 自动扫描本机或指定 IP 上的本地推理服务（llama.cpp / vLLM /
// SGLang / Ollama / LM Studio / 其他 OpenAI 兼容服务），返回发现的模型列表。
//
// backend 支持 auto（默认）、ollama、vllm、llamacpp、lmstudio、sglang、
// openai-compatible；address 支持 host、host:port、完整 URL，留空默认 127.0.0.1。
// 仅指定 host 且 backend=auto 时，会并发探测常见本地服务端口。
func ScanLocalModels(backend, address string) LocalScanResult {
	targets := buildScanTargets(backend, address)
	res := LocalScanResult{Models: []LocalModelInfo{}}
	if len(targets) == 0 {
		res.Error = "invalid address"
		return res
	}

	endpoints := make([]LocalScanEndpoint, len(targets))
	var wg sync.WaitGroup
	for i, t := range targets {
		wg.Add(1)
		go func(i int, t localScanTarget) {
			defer wg.Done()
			endpoints[i] = probeLocalScanTarget(t)
		}(i, t)
	}
	wg.Wait()

	sort.Slice(endpoints, func(i, j int) bool { return endpoints[i].BaseURL < endpoints[j].BaseURL })

	seen := make(map[string]bool)
	for _, ep := range endpoints {
		for _, m := range ep.Models {
			key := m.Name + "|" + m.Backend + "|" + m.BaseURL
			if seen[key] {
				continue
			}
			seen[key] = true
			res.Models = append(res.Models, m)
		}
	}
	sort.Slice(res.Models, func(i, j int) bool {
		if res.Models[i].Backend != res.Models[j].Backend {
			return res.Models[i].Backend < res.Models[j].Backend
		}
		if res.Models[i].Name != res.Models[j].Name {
			return res.Models[i].Name < res.Models[j].Name
		}
		return res.Models[i].BaseURL < res.Models[j].BaseURL
	})

	res.Endpoints = endpoints
	res.OK = len(res.Models) > 0
	if !res.OK {
		res.Error = "no models found"
	}
	return res
}
