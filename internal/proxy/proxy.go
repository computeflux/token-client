package proxy

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	errlog "token-wails/internal/errlog"
	relay "token-wails/internal/gateway"
)

// TrafficPoint 流量点
type TrafficPoint struct {
	Timestamp int64 `json:"timestamp"`
	Requests  int64 `json:"requests"`
	Bytes     int64 `json:"bytes"`
}

// ModelProxy 管理单个模型的本地转发
type ModelProxy struct {
	ModelName      string
	LocalURL       string
	Backend        string // 后端类型：ollama/vllm/lmstudio/llamacpp/commercial
	Port           int    // 本地监听端口
	TargetURL      string // 目标 URL
	ModelAvailable bool   // 目标模型是否可达
	ProviderType   uint16 // 0=local, 1=OpenAI, 2=Claude, 3=Gemini
	APIKey         string // 商业模型 API key

	listener net.Listener
	server   *http.Server
	cancel   context.CancelFunc
	running  bool

	requestCount atomic.Int64
	byteCount    atomic.Int64
	traffic      []TrafficPoint
	trafficMu    sync.Mutex
}

// ProxyManager 管理所有模型的转发代理
type ProxyManager struct {
	mu         sync.Mutex
	proxies    map[string]*ModelProxy // key: modelName
	nextPort   int                    // 下一个可用端口，从 19100 开始
	healthStop chan struct{}          // 停止健康检查
	Gateway    *GatewayClient
}

// NewProxyManager 创建新的 ProxyManager
func NewProxyManager(gateway *GatewayClient) *ProxyManager {
	return &ProxyManager{
		proxies:  make(map[string]*ModelProxy),
		nextPort: 19100,
		Gateway:  gateway,
	}
}

// StartProxy 为指定模型启动本地转发代理
func (pm *ProxyManager) StartProxy(modelName, backend, targetURL string, providerType uint16, apiKey string) (*ModelProxy, error) {
	isCommercial := providerType > 0

	// 本地模型先检查可用性（不加锁，避免阻塞）
	var modelAvailable bool
	if !isCommercial {
		modelAvailable, _ = CheckModelAvailable(modelName, backend, targetURL)
	}

	pm.mu.Lock()
	defer pm.mu.Unlock()

	// 如果已有代理在运行，先停止
	if existing, ok := pm.proxies[modelName]; ok && existing.running {
		existing.Stop()
	}

	// 分配端口
	port := pm.nextPort
	pm.nextPort++

	// 启动 HTTP 服务器
	listener, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		errlog.Record(errlog.Entry{
			Model:   modelName,
			Stage:   errlog.StageStart,
			Message: fmt.Sprintf("listen on port %d: %v", port, err),
		})
		return nil, fmt.Errorf("failed to listen on port %d: %w", port, err)
	}

	ctx, cancel := context.WithCancel(context.Background())
	server := &http.Server{}

	mp := &ModelProxy{
		ModelName:      modelName,
		LocalURL:       fmt.Sprintf("http://127.0.0.1:%d", port),
		Backend:        backend,
		Port:           port,
		TargetURL:      targetURL,
		ModelAvailable: modelAvailable,
		ProviderType:   providerType,
		APIKey:         apiKey,
		listener:       listener,
		server:         server,
		cancel:         cancel,
		running:        true,
	}

	mux := http.NewServeMux()
	if isCommercial {
		mux.HandleFunc("/", mp.commercialHandler())
	} else {
		mux.HandleFunc("/", mp.localHandler())
	}
	server.Handler = mux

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

	// 后台 goroutine 定时聚合流量
	go func() {
		ticker := time.NewTicker(10 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				mp.recordTraffic()
			}
		}
	}()

	pm.proxies[modelName] = mp
	log.Printf("[PROXY] started %s (%s) on %s -> %s (providerType=%d)", modelName, backend, mp.LocalURL, targetURL, providerType)

	// 本地模型且可用时注册到网关；商业模型直接注册（由网关统一调度）
	if isCommercial {
		if pm.Gateway != nil {
			pm.Gateway.RegisterModel(modelName, mp.LocalURL)
		}
	} else if modelAvailable {
		if pm.Gateway != nil {
			pm.Gateway.RegisterModel(modelName, mp.LocalURL)
		}
	} else {
		log.Printf("[PROXY] %s not available at %s, skipping gateway registration", modelName, targetURL)
	}

	return mp, nil
}

// IsModelProxyRunning 检查模型代理是否在运行
func (pm *ProxyManager) IsModelProxyRunning(modelName string) bool {
	pm.mu.Lock()
	defer pm.mu.Unlock()
	if mp, ok := pm.proxies[modelName]; ok {
		return mp.running
	}
	return false
}

// StopProxy 停止指定模型的转发代理
func (pm *ProxyManager) StopProxy(modelName string) {
	pm.mu.Lock()
	mp, ok := pm.proxies[modelName]
	if ok {
		delete(pm.proxies, modelName)
	}
	pm.mu.Unlock()

	if ok {
		mp.Stop()
		if pm.Gateway != nil {
			pm.Gateway.UnregisterModel(modelName)
		}
	}
}

// StopAll 停止所有代理
func (pm *ProxyManager) StopAll() {
	pm.mu.Lock()
	proxies := make(map[string]*ModelProxy, len(pm.proxies))
	for name, mp := range pm.proxies {
		proxies[name] = mp
	}
	pm.proxies = make(map[string]*ModelProxy)
	pm.mu.Unlock()

	for name, mp := range proxies {
		mp.Stop()
		if pm.Gateway != nil {
			pm.Gateway.UnregisterModel(name)
		}
	}
}

// StartHealthCheck 启动定时健康检查，检测不可用模型是否恢复
func (pm *ProxyManager) StartHealthCheck() {
	if pm.healthStop != nil {
		return
	}
	pm.healthStop = make(chan struct{})
	go func() {
		ticker := time.NewTicker(30 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-pm.healthStop:
				return
			case <-ticker.C:
				pm.checkAndRecover()
			}
		}
	}()
}

func (pm *ProxyManager) checkAndRecover() {
	// 收集需要检查的代理（不加锁拿快照）
	pm.mu.Lock()
	type checkItem struct {
		mp        *ModelProxy
		available bool
	}
	items := make([]checkItem, 0)
	for _, mp := range pm.proxies {
		if mp.running && mp.ProviderType == 0 {
			items = append(items, checkItem{mp: mp, available: mp.ModelAvailable})
		}
	}
	pm.mu.Unlock()

	for _, item := range items {
		nowAvailable, _ := CheckModelAvailable(item.mp.ModelName, item.mp.Backend, item.mp.TargetURL)
		if nowAvailable && !item.available {
			// 不可用 → 可用：注册到网关
			pm.mu.Lock()
			if p, ok := pm.proxies[item.mp.ModelName]; ok && p.running {
				p.ModelAvailable = true
				log.Printf("[PROXY] %s recovered, registering to gateway", item.mp.ModelName)
				if pm.Gateway != nil {
					pm.Gateway.RegisterModel(item.mp.ModelName, p.LocalURL)
				}
			}
			pm.mu.Unlock()
		} else if !nowAvailable && item.available {
			// 可用 → 不可用：从网关注销
			pm.mu.Lock()
			if p, ok := pm.proxies[item.mp.ModelName]; ok && p.running {
				p.ModelAvailable = false
				log.Printf("[PROXY] %s went offline, unregistering from gateway", item.mp.ModelName)
				errlog.Record(errlog.Entry{
					Model:    item.mp.ModelName,
					Provider: "local",
					Stage:    errlog.StageHealth,
					Message:  fmt.Sprintf("model went offline: %s", item.mp.TargetURL),
				})
				if pm.Gateway != nil {
					pm.Gateway.UnregisterModel(item.mp.ModelName)
				}
			}
			pm.mu.Unlock()
		}
	}
}

func (mp *ModelProxy) recordTraffic() {
	mp.trafficMu.Lock()
	defer mp.trafficMu.Unlock()

	requests := mp.requestCount.Swap(0)
	bytes := mp.byteCount.Swap(0)

	mp.traffic = append(mp.traffic, TrafficPoint{
		Timestamp: time.Now().Unix(),
		Requests:  requests,
		Bytes:     bytes,
	})

	// Keep last 60 points (10 minutes)
	if len(mp.traffic) > 60 {
		mp.traffic = mp.traffic[len(mp.traffic)-60:]
	}
}

// GetTraffic 返回该代理的流量历史
func (mp *ModelProxy) GetTraffic() []TrafficPoint {
	mp.trafficMu.Lock()
	defer mp.trafficMu.Unlock()
	out := make([]TrafficPoint, len(mp.traffic))
	copy(out, mp.traffic)
	return out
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
			"available": mp.ModelAvailable || mp.ProviderType > 0,
		})
	}
	return status
}

// GetProxyTraffic 获取所有代理的流量历史
func (pm *ProxyManager) GetProxyTraffic() map[string][]TrafficPoint {
	pm.mu.Lock()
	defer pm.mu.Unlock()

	out := make(map[string][]TrafficPoint)
	for name, mp := range pm.proxies {
		out[name] = mp.GetTraffic()
	}
	return out
}

// IsRunning 返回代理是否正在运行
func (mp *ModelProxy) IsRunning() bool {
	return mp.running
}

// Stop 停止代理
func (mp *ModelProxy) Stop() {
	if !mp.running {
		return
	}
	mp.running = false
	mp.cancel()
	if mp.listener != nil {
		mp.listener.Close()
	}
	log.Printf("[PROXY] stopped %s", mp.ModelName)
}

// localHandler 本地模型反向代理
func (mp *ModelProxy) localHandler() http.HandlerFunc {
	target, err := url.Parse(mp.TargetURL)
	if err != nil {
		return func(w http.ResponseWriter, r *http.Request) {
			http.Error(w, "invalid target URL", http.StatusInternalServerError)
		}
	}
	proxy := httputil.NewSingleHostReverseProxy(target)
	proxy.Transport = &http.Transport{
		DialContext:     (&net.Dialer{Timeout: 30 * time.Second}).DialContext,
		MaxIdleConns:    100,
		IdleConnTimeout: 90 * time.Second,
	}
	proxy.ErrorHandler = func(w http.ResponseWriter, r *http.Request, err error) {
		log.Printf("[PROXY] upstream error: %v", err)
		errlog.Record(errlog.Entry{
			Model:    mp.ModelName,
			Provider: "local",
			Stage:    errlog.StageUpstream,
			Message:  err.Error(),
		})
		w.WriteHeader(http.StatusBadGateway)
	}

	return func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		mp.requestCount.Add(1)
		log.Printf("[PROXY] → %s %s from %s", r.Method, r.URL.Path, r.RemoteAddr)
		proxy.ServeHTTP(w, r)
		log.Printf("[PROXY] ← %s %s (%v)", r.Method, r.URL.Path, time.Since(start))
	}
}

// commercialHandler 商业模型通过 gateway relay 转发
func (mp *ModelProxy) commercialHandler() http.HandlerFunc {
	providerName := providerTypeToString(mp.ProviderType)

	return func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		mp.requestCount.Add(1)
		log.Printf("[COMMERCIAL PROXY] → %s %s from %s", r.Method, r.URL.Path, r.RemoteAddr)

		body, err := io.ReadAll(r.Body)
		if err != nil {
			http.Error(w, "read body: "+err.Error(), http.StatusBadRequest)
			return
		}
		r.Body.Close()
		mp.byteCount.Add(int64(len(body)))

		isStream := strings.Contains(string(body), `"stream":true`)

		ctx := relay.NewRelayContext(w, r)
		meta := relay.GetMetaByContext(ctx)
		meta.BaseURL = mp.TargetURL
		meta.APIKey = mp.APIKey
		meta.OriginModelName = mp.ModelName
		meta.RequestURLPath = r.URL.Path
		meta.IsStream = isStream
		meta.ProviderType = mp.ProviderType

		adaptor := relay.GetAdaptorForProviderType(providerName)
		if adaptor == nil {
			http.Error(w, "unsupported provider type", http.StatusBadRequest)
			return
		}
		adaptor.Init(meta)

		resp, err := adaptor.DoRequest(ctx, meta, bytes.NewReader(body))
		if err != nil {
			log.Printf("[COMMERCIAL PROXY] upstream error: %v", err)
			errlog.Record(errlog.Entry{
				Model:    mp.ModelName,
				Provider: providerName,
				Stage:    errlog.StageRequest,
				Message:  err.Error(),
			})
			http.Error(w, err.Error(), http.StatusBadGateway)
			return
		}
		if resp != nil && resp.Body != nil {
			defer resp.Body.Close()
		}

		_, bizErr := adaptor.DoResponse(ctx, resp, meta)
		if bizErr != nil {
			log.Printf("[COMMERCIAL PROXY] response error: %s", bizErr.Error.Message)
			errlog.Record(errlog.Entry{
				Model:      mp.ModelName,
				Provider:   providerName,
				Stage:      errlog.StageResponse,
				StatusCode: bizErr.StatusCode,
				Message:    bizErr.Error.Message,
			})
			// 若 adaptor 尚未写入响应头，则写入错误信息
			if w.Header().Get("Content-Type") == "" {
				http.Error(w, bizErr.Error.Message, bizErr.StatusCode)
			}
		}

		log.Printf("[COMMERCIAL PROXY] ← %s %s (%v)", r.Method, r.URL.Path, time.Since(start))
	}
}

func providerTypeToString(t uint16) string {
	switch t {
	case 1:
		return "openai"
	case 2:
		return "anthropic"
	case 3:
		return "gemini"
	default:
		return "local"
	}
}

func CheckModelAvailable(modelName, backend, targetURL string) (bool, error) {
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
		found, err := checkOpenAICompatibleModels(client, targetURL, modelName, "/v1/models")
		if err == nil {
			if found {
				return true, nil
			}
			return false, fmt.Errorf("model %s not found in %s", modelName, targetURL)
		}
		// 也尝试 /models 端点 (LM Studio 等)
		found2, _ := checkOpenAICompatibleModels(client, targetURL, modelName, "/models")
		if found2 {
			return true, nil
		}
		return false, fmt.Errorf("cannot reach %s: %w", targetURL, err)
	}
}

// checkOpenAICompatibleModels 对 OpenAI 兼容端点 GET <endpoint> 并检查 modelName 是否在列表中
func checkOpenAICompatibleModels(client *http.Client, targetURL, modelName, endpoint string) (bool, error) {
	resp, err := client.Get(strings.TrimRight(targetURL, "/") + endpoint)
	if err != nil {
		return false, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return false, fmt.Errorf("HTTP %d", resp.StatusCode)
	}

	// 标准 OpenAI /v1/models 响应格式: {"object":"list","data":[{"id":"model-name",...},...]}
	var result struct {
		Data []struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return false, fmt.Errorf("parse error: %w", err)
	}

	for _, m := range result.Data {
		if strings.Contains(m.ID, modelName) || strings.Contains(modelName, m.ID) {
			return true, nil
		}
	}
	return false, nil
}

// CheckCommercialModelAvailable 验证商业模型的 API key 是否有效
func CheckCommercialModelAvailable(providerType uint16, apiKey, targetURL, modelName string) (bool, error) {
	client := &http.Client{Timeout: 10 * time.Second}

	switch providerType {
	case 1: // OpenAI
		return checkWithBearerAuth(client, targetURL, "/v1/models", apiKey, modelName)
	case 2: // Claude / Anthropic
		// Anthropic 官方 API 没有 /v1/models 端点，但很多代理/网关支持
		ok, err := checkWithAPIKeyAuth(client, targetURL, "/v1/models", apiKey, modelName)
		if err != nil {
			// 404/405 表示端点不存在，无法验证但不报错
			if strings.Contains(err.Error(), "HTTP 404") || strings.Contains(err.Error(), "HTTP 405") {
				return true, nil
			}
			return false, err
		}
		return ok, nil
	case 3: // Gemini
		return checkGeminiModels(client, targetURL, apiKey, modelName)
	default:
		return true, nil
	}
}

func checkWithBearerAuth(client *http.Client, baseURL, path, apiKey, modelName string) (bool, error) {
	req, _ := http.NewRequest("GET", strings.TrimRight(baseURL, "/")+path, nil)
	req.Header.Set("Authorization", "Bearer "+apiKey)
	return doModelListCheck(client, req, modelName)
}

func checkWithAPIKeyAuth(client *http.Client, baseURL, path, apiKey, modelName string) (bool, error) {
	req, _ := http.NewRequest("GET", strings.TrimRight(baseURL, "/")+path, nil)
	req.Header.Set("x-api-key", apiKey)
	return doModelListCheck(client, req, modelName)
}

func checkGeminiModels(client *http.Client, baseURL, apiKey, modelName string) (bool, error) {
	url := fmt.Sprintf("%s/v1beta/models?key=%s", strings.TrimRight(baseURL, "/"), apiKey)
	req, _ := http.NewRequest("GET", url, nil)
	return doGeminiModelCheck(client, req, modelName)
}

func doModelListCheck(client *http.Client, req *http.Request, modelName string) (bool, error) {
	resp, err := client.Do(req)
	if err != nil {
		return false, fmt.Errorf("cannot reach API: %w", err)
	}
	defer resp.Body.Close()

	switch resp.StatusCode {
	case http.StatusOK:
		// OK — 解析模型列表
		var result struct {
			Data []struct {
				ID string `json:"id"`
			} `json:"data"`
		}
		if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
			// 无法解析列表，但 key 有效（200 OK），假定模型可用
			return true, nil
		}
		for _, m := range result.Data {
			if strings.Contains(m.ID, modelName) || strings.Contains(modelName, m.ID) {
				return true, nil
			}
		}
		return false, fmt.Errorf("model %s not in account", modelName)
	case http.StatusUnauthorized, http.StatusForbidden:
		return false, fmt.Errorf("API key invalid (HTTP %d)", resp.StatusCode)
	case http.StatusNotFound, http.StatusMethodNotAllowed:
		return false, fmt.Errorf("HTTP %d", resp.StatusCode)
	default:
		return false, fmt.Errorf("unexpected status %d", resp.StatusCode)
	}
}

func doGeminiModelCheck(client *http.Client, req *http.Request, modelName string) (bool, error) {
	resp, err := client.Do(req)
	if err != nil {
		return false, fmt.Errorf("cannot reach API: %w", err)
	}
	defer resp.Body.Close()

	switch resp.StatusCode {
	case http.StatusOK:
		// Gemini 返回格式: {"models":[{"name":"models/gemini-pro",...},...]}
		var result struct {
			Models []struct {
				Name string `json:"name"`
			} `json:"models"`
		}
		if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
			return true, nil
		}
		for _, m := range result.Models {
			if strings.Contains(m.Name, modelName) || strings.Contains(modelName, m.Name) {
				return true, nil
			}
		}
		return false, fmt.Errorf("model %s not in account", modelName)
	case http.StatusForbidden:
		return false, fmt.Errorf("API key invalid (HTTP 403)")
	default:
		// Gemini 用 query param 传 key，无效 key 返回 400
		body, _ := io.ReadAll(resp.Body)
		if strings.Contains(string(body), "API_KEY_INVALID") || strings.Contains(string(body), "API key not valid") {
			return false, fmt.Errorf("API key invalid")
		}
		return false, fmt.Errorf("unexpected status %d", resp.StatusCode)
	}
}

// localHandler
