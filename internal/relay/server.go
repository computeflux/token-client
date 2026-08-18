package relayserver

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"sync"
	"sync/atomic"
	"time"

	gaterelay "token-wails/internal/gateway"
	"token-wails/internal/router"
)

// CandidateProvider 返回指定模型的全部候选后端（由上层注入配置读取逻辑）。
type CandidateProvider func(modelName string) []router.Candidate

// ModelNamesProvider 返回全部可用模型名（用于 GET /v1/models）。
type ModelNamesProvider func() []string

// Server 本地统一入口（默认 127.0.0.1:18080），对外提供 OpenAI 兼容 API。
// 本地后端走反向代理直通；商业后端经 gateway Adaptor 做协议转换。
type Server struct {
	addr         string
	router       *router.Router
	candidates   CandidateProvider
	modelNames   ModelNamesProvider
	proxiesMu    sync.Mutex
	proxies      map[string]*httputil.ReverseProxy // 本地后端反向代理缓存，按 URL
	httpSrv      *http.Server
	runningMu    sync.Mutex
	running      bool
	startedAt    time.Time
	requestCount atomic.Int64
}

// NewServer 创建 Relay Server
func NewServer(addr string, r *router.Router, candidates CandidateProvider, modelNames ModelNamesProvider) *Server {
	if candidates == nil {
		candidates = func(string) []router.Candidate { return nil }
	}
	if modelNames == nil {
		modelNames = func() []string { return nil }
	}
	return &Server{
		addr:       addr,
		router:     r,
		candidates: candidates,
		modelNames: modelNames,
		proxies:    make(map[string]*httputil.ReverseProxy),
	}
}

// Start 启动 HTTP 服务（幂等）
func (s *Server) Start() error {
	s.runningMu.Lock()
	defer s.runningMu.Unlock()
	if s.running {
		return nil
	}

	ln, err := net.Listen("tcp", s.addr)
	if err != nil {
		return fmt.Errorf("relay listen on %s: %w", s.addr, err)
	}

	s.httpSrv = &http.Server{Handler: http.HandlerFunc(s.handle)}
	s.running = true
	s.startedAt = time.Now()

	go func() {
		if err := s.httpSrv.Serve(ln); err != nil && err != http.ErrServerClosed {
			log.Printf("[RELAY] serve error: %v", err)
		}
	}()

	log.Printf("[RELAY] listening on %s", s.addr)
	return nil
}

// Stop 停止 HTTP 服务
func (s *Server) Stop() {
	s.runningMu.Lock()
	defer s.runningMu.Unlock()
	if !s.running {
		return
	}
	s.running = false
	if s.httpSrv != nil {
		s.httpSrv.Close()
		s.httpSrv = nil
	}
	log.Printf("[RELAY] stopped")
}

// IsRunning 是否在运行
func (s *Server) IsRunning() bool {
	s.runningMu.Lock()
	defer s.runningMu.Unlock()
	return s.running
}

// Stats 运行统计
func (s *Server) Stats() (running bool, uptime time.Duration, requestCount int64) {
	s.runningMu.Lock()
	running = s.running
	startedAt := s.startedAt
	s.runningMu.Unlock()
	if running {
		uptime = time.Since(startedAt)
	}
	return running, uptime, s.requestCount.Load()
}

// handle 统一入口
func (s *Server) handle(w http.ResponseWriter, r *http.Request) {
	// GET /v1/models 与 /models → 聚合模型列表
	if r.Method == http.MethodGet && (r.URL.Path == "/v1/models" || r.URL.Path == "/models") {
		s.handleModels(w)
		return
	}

	// 其余路径按 OpenAI 兼容请求处理
	s.requestCount.Add(1)
	s.handleForward(w, r)
}

// handleModels 返回启用后端的所有模型名
func (s *Server) handleModels(w http.ResponseWriter) {
	names := s.modelNames()
	data := make([]map[string]string, 0, len(names))
	for _, n := range names {
		data = append(data, map[string]string{"id": n, "object": "model"})
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"object": "list",
		"data":   data,
	})
}

// handleForward 按模型名路由并转发请求
func (s *Server) handleForward(w http.ResponseWriter, r *http.Request) {
	start := time.Now()
	log.Printf("[RELAY] → %s %s from %s", r.Method, r.URL.Path, r.RemoteAddr)

	body, err := io.ReadAll(r.Body)
	if err != nil {
		http.Error(w, "read body: "+err.Error(), http.StatusBadRequest)
		return
	}
	r.Body.Close()

	// 提取模型名
	var req struct {
		Model string `json:"model"`
	}
	_ = json.Unmarshal(body, &req)
	if req.Model == "" {
		writeJSONError(w, http.StatusBadRequest, "model is required")
		return
	}

	candidates := s.candidates(req.Model)
	if len(candidates) == 0 {
		writeJSONError(w, http.StatusNotFound, fmt.Sprintf("model %s has no enabled backend", req.Model))
		return
	}

	pick := s.router.Pick(candidates)
	if pick == nil {
		writeJSONError(w, http.StatusServiceUnavailable, fmt.Sprintf("no healthy backend available for model %s", req.Model))
		return
	}

	log.Printf("[RELAY] model=%s → backend=%s (%s)", req.Model, pick.Backend, pick.URL)

	if pick.ProviderType == 0 {
		// 本地后端：反向代理直通
		s.forwardLocal(w, r, pick, body)
	} else {
		// 商业后端：协议转换（OpenAI → 上游原生协议）
		family := pick.Family
		if family == "" {
			family = "openai"
		}
		_, derr := gaterelay.Dispatch(w, r, pick.URL, pick.APIKey, pick.ModelName, family, body)
		if derr != nil {
			log.Printf("[RELAY] dispatch error: %v", derr)
		}
	}

	log.Printf("[RELAY] ← %s %s (%v)", r.Method, r.URL.Path, time.Since(start))
}

// forwardLocal 反向代理直通本地后端（按 URL 缓存 ReverseProxy）
func (s *Server) forwardLocal(w http.ResponseWriter, r *http.Request, c *router.Candidate, body []byte) {
	target, err := url.Parse(c.URL)
	if err != nil {
		http.Error(w, "invalid backend url", http.StatusInternalServerError)
		return
	}

	s.proxiesMu.Lock()
	p, ok := s.proxies[c.URL]
	if !ok {
		p = httputil.NewSingleHostReverseProxy(target)
		p.Transport = &http.Transport{
			DialContext:     (&net.Dialer{Timeout: 30 * time.Second}).DialContext,
			MaxIdleConns:    100,
			IdleConnTimeout: 90 * time.Second,
		}
		s.proxies[c.URL] = p
	}
	s.proxiesMu.Unlock()

	// 重放已读取的请求体
	r.Body = io.NopCloser(bytes.NewReader(body))
	r.ContentLength = int64(len(body))
	p.ServeHTTP(w, r)
}

func writeJSONError(w http.ResponseWriter, status int, message string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(map[string]interface{}{
		"error": map[string]interface{}{
			"message": message,
			"type":    "relay_error",
		},
	})
}
