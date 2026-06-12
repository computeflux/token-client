package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strings"
	"sync"
	"time"
)

// ── Model Proxy ─────────────────────────────────────────────

// ModelProxy 管理单个模型的本地转发
type ModelProxy struct {
	ModelName string
	LocalURL  string
	Backend   string // 后端类型：ollama/vllm/lmstudio/llamacpp
	Port      int    // 本地监听端口
	TargetURL string // 目标 URL

	listener net.Listener
	server   *http.Server
	cancel   context.CancelFunc
	running  bool
}

// ProxyManager 管理所有模型的转发代理
type ProxyManager struct {
	mu       sync.Mutex
	proxies  map[string]*ModelProxy // key: modelName
	nextPort int                    // 下一个可用端口，从 19100 开始
}

var proxyManager = &ProxyManager{
	proxies:  make(map[string]*ModelProxy),
	nextPort: 19100,
}

// ── ProxyManager methods ────────────────────────────────────

// StartProxy 为指定模型启动本地转发代理
func (pm *ProxyManager) StartProxy(modelName, backend, targetURL string) (*ModelProxy, error) {
	pm.mu.Lock()
	defer pm.mu.Unlock()

	// 如果已有代理在运行，先停止
	if existing, ok := pm.proxies[modelName]; ok && existing.running {
		existing.Stop()
	}

	// 解析目标 URL
	target, err := url.Parse(targetURL)
	if err != nil {
		return nil, fmt.Errorf("invalid target URL: %w", err)
	}

	// 分配端口
	port := pm.nextPort
	pm.nextPort++

	// 创建反向代理
	proxy := httputil.NewSingleHostReverseProxy(target)
	proxy.Transport = &http.Transport{
		DialContext:     (&net.Dialer{Timeout: 30 * time.Second}).DialContext,
		MaxIdleConns:    100,
		IdleConnTimeout: 90 * time.Second,
	}

	// 启动 HTTP 服务器
	listener, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		return nil, fmt.Errorf("failed to listen on port %d: %w", port, err)
	}

	ctx, cancel := context.WithCancel(context.Background())

	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		log.Printf("[PROXY] → %s %s from %s", r.Method, r.URL.Path, r.RemoteAddr)
		proxy.ServeHTTP(w, r)
		log.Printf("[PROXY] ← %s %s (%v)", r.Method, r.URL.Path, time.Since(start))
	})

	server := &http.Server{Handler: mux}

	mp := &ModelProxy{
		ModelName: modelName,
		LocalURL:  fmt.Sprintf("http://127.0.0.1:%d", port),
		Backend:   backend,
		Port:      port,
		TargetURL: targetURL,
		listener:  listener,
		server:    server,
		cancel:    cancel,
		running:   true,
	}

	go func() {
		if err := server.Serve(listener); err != nil && err != http.ErrServerClosed {
			log.Printf("[PROXY %s] serve error: %v", modelName, err)
		}
	}()

	// 后台 goroutine 监听 context 取消
	go func() {
		<-ctx.Done()
		server.Shutdown(context.Background())
	}()

	pm.proxies[modelName] = mp
	log.Printf("[PROXY] started %s (%s) on %s -> %s", modelName, backend, mp.LocalURL, targetURL)

	// 向网关注册
	gatewayClient.RegisterModel(modelName, mp.LocalURL)

	return mp, nil
}

// StopProxy 停止指定模型的转发代理
func (pm *ProxyManager) StopProxy(modelName string) {
	pm.mu.Lock()
	defer pm.mu.Unlock()

	if mp, ok := pm.proxies[modelName]; ok {
		mp.Stop()
		delete(pm.proxies, modelName)
	}
}

// StopAll 停止所有代理
func (pm *ProxyManager) StopAll() {
	pm.mu.Lock()
	defer pm.mu.Unlock()

	for name, mp := range pm.proxies {
		mp.Stop()
		delete(pm.proxies, name)
	}
}

// GetProxyStatus 获取所有代理的运行状态
func (pm *ProxyManager) GetProxyStatus() []map[string]interface{} {
	pm.mu.Lock()
	defer pm.mu.Unlock()

	var status []map[string]interface{}
	for _, mp := range pm.proxies {
		status = append(status, map[string]interface{}{
			"modelName": mp.ModelName,
			"backend":   mp.Backend,
			"localURL":  mp.LocalURL,
			"targetURL": mp.TargetURL,
			"port":      mp.Port,
			"running":   mp.running,
		})
	}
	return status
}

// ── ModelProxy methods ──────────────────────────────────────

func (mp *ModelProxy) Stop() {
	if !mp.running {
		return
	}
	mp.running = false
	mp.cancel()
	if mp.listener != nil {
		mp.listener.Close()
	}
	// 从网关注销
	gatewayClient.UnregisterModel(mp.ModelName)
	log.Printf("[PROXY] stopped %s", mp.ModelName)
}

// ── App methods (Wails bindings) ────────────────────────────

// CheckModelBackend 检查目标 URL 是否有指定模型
func (a *App) CheckModelBackend(modelName, backend, targetURL string) map[string]interface{} {
	available, err := checkModelAvailable(modelName, backend, targetURL)
	if err != nil {
		return map[string]interface{}{
			"ok":      false,
			"message": err.Error(),
		}
	}
	return map[string]interface{}{
		"ok":      available,
		"message": fmt.Sprintf("model %s found", modelName),
	}
}

func checkModelAvailable(modelName, backend, targetURL string) (bool, error) {
	client := &http.Client{Timeout: 5 * time.Second}

	switch backend {
	case "ollama":
		// Ollama: GET /api/tags
		resp, err := client.Get(strings.TrimRight(targetURL, "/") + "/api/tags")
		if err != nil {
			return false, fmt.Errorf("cannot reach %s: %w", targetURL, err)
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			return false, fmt.Errorf("%s returned HTTP %d", targetURL, resp.StatusCode)
		}
		var result struct {
			Models []struct {
				Name string `json:"name"`
			} `json:"models"`
		}
		if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
			return false, fmt.Errorf("parse error: %w", err)
		}
		for _, m := range result.Models {
			if strings.Contains(m.Name, modelName) || strings.Contains(modelName, m.Name) {
				return true, nil
			}
		}
		return false, fmt.Errorf("model %s not found in %s", modelName, targetURL)

	default:
		// vLLM / LM Studio / llama.cpp: OpenAI-compatible GET /v1/models
		resp, err := client.Get(strings.TrimRight(targetURL, "/") + "/v1/models")
		if err != nil {
			return false, fmt.Errorf("cannot reach %s: %w", targetURL, err)
		}
		defer resp.Body.Close()
		if resp.StatusCode == http.StatusOK {
			return true, nil // reachable = assume model available
		}
		// 也尝试 /models 端点
		resp2, err2 := client.Get(strings.TrimRight(targetURL, "/") + "/models")
		if err2 == nil {
			defer resp2.Body.Close()
			if resp2.StatusCode == http.StatusOK {
				return true, nil
			}
		}
		return false, fmt.Errorf("cannot reach %s (HTTP %d)", targetURL, resp.StatusCode)
	}
}

// StartModelProxy 前端调用：启动模型的转发代理
func (a *App) StartModelProxy(modelName, backend, targetURL string) map[string]interface{} {
	mp, err := proxyManager.StartProxy(modelName, backend, targetURL)
	if err != nil {
		return map[string]interface{}{
			"error":   err.Error(),
			"running": false,
		}
	}
	return map[string]interface{}{
		"modelName": mp.ModelName,
		"backend":   mp.Backend,
		"localURL":  mp.LocalURL,
		"port":      mp.Port,
		"running":   mp.running,
	}
}

// StopModelProxy 前端调用：停止模型的转发代理
func (a *App) StopModelProxy(modelName string) {
	proxyManager.StopProxy(modelName)
}

// GetProxyStatus 前端调用：获取所有代理状态
func (a *App) GetProxyStatus() []map[string]interface{} {
	return proxyManager.GetProxyStatus()
}
