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
	"strings"
	"sync"
	"sync/atomic"
	"time"

	gaterelay "token-wails/app/pkg/gateway"
	"token-wails/app/pkg/router"
)

// SemanticTargetFunc 语义目标选择函数：给定路由入口名与用户消息，返回要使用的
// 目标模型名（带前缀，如 "deepseek:deepseek-chat"）。未命中（消息为空、路由非
// semantic 策略、低于阈值等）返回 ok=false，由上层回退到常规调度策略。
type SemanticTargetFunc func(routeName, message string) (target string, ok bool)

// CandidateProvider 返回指定模型的全部候选后端（由上层注入配置读取逻辑）。
type CandidateProvider func(modelName string) []router.Candidate

// ModelNamesProvider 返回全部可用模型名（用于 GET /v1/models）。
type ModelNamesProvider func() []string

// Server 本地统一入口（默认 127.0.0.1:18080），对外提供 OpenAI 兼容 API。
// 本地后端走反向代理直通；商业后端经 gateway Adaptor 做协议转换。
type Server struct {
	addr           string
	router         *router.Router
	candidates     CandidateProvider
	modelNames     ModelNamesProvider
	semanticTarget SemanticTargetFunc // 语义策略（policy=semantic）的目标选择器；nil = 禁用
	proxiesMu      sync.Mutex
	proxies        map[string]*httputil.ReverseProxy // 本地后端反向代理缓存，按 URL
	httpSrv        *http.Server
	runningMu      sync.Mutex
	running        bool
	startedAt      time.Time
	requestCount   atomic.Int64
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

// SetSemanticTarget 启用语义策略（policy=semantic 的路由）的目标选择。
// picker 由上层注入（内部使用 internal/semanticrouter，按路由各自的示例话语
// 在绑定模型之间择优）；调用后在请求该路由且 policy=semantic 时自动生效。
func (s *Server) SetSemanticTarget(picker SemanticTargetFunc) {
	s.semanticTarget = picker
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

// handleForward 按模型名路由并转发请求。
// 若路由的调度策略为 semantic，先用语义选择器在绑定的目标模型间择优，
// 否则按常规策略（priority/roundrobin/random）在健康后端中挑选。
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

	modelName := req.Model
	candidates := s.candidates(modelName)
	if len(candidates) == 0 {
		writeJSONError(w, http.StatusNotFound, fmt.Sprintf("model %s has no enabled backend", modelName))
		return
	}

	// 语义策略：按消息内容在绑定模型间择优；未命中/未配置则回退常规策略
	pick := (*router.Candidate)(nil)
	if s.semanticTarget != nil {
		if msg := extractUserMessage(body); msg != "" {
			if target, ok := s.semanticTarget(modelName, msg); ok {
				// 命中目标模型：收集该模型名下的全部候选（同一厂商多 key 时
				// 每个 key 是一个候选），在 key 之间按路由策略 + 健康择优，
				// 实现多 key 故障转移——而不是永远用第一个 key。
				var matching []router.Candidate
				for i := range candidates {
					if candidates[i].ModelName == target {
						matching = append(matching, candidates[i])
					}
				}
				if len(matching) > 0 {
					log.Printf("[RELAY] semantic model=%s → target=%s (%d key backends)", modelName, target, len(matching))
					if len(matching) == 1 {
						c := matching[0]
						pick = &c
					} else {
						pick = s.router.Pick(matching)
						if pick == nil {
							c := matching[0] // 全部不健康时兜底，避免行为退化
							pick = &c
						}
					}
				}
			}
		}
	}
	if pick == nil {
		pick = s.router.Pick(candidates)
		if pick == nil {
			writeJSONError(w, http.StatusServiceUnavailable, fmt.Sprintf("no healthy backend available for model %s", modelName))
			return
		}
	}

	log.Printf("[RELAY] model=%s → backend=%s (%s)", modelName, pick.Backend, pick.URL)

	// 目标模型的裸 ID（去掉厂商前缀，如 "deepseek:xyz" → "xyz"）
	targetModel := pick.ModelName
	if idx := strings.LastIndex(targetModel, ":"); idx >= 0 {
		targetModel = targetModel[idx+1:]
	}

	if pick.ProviderType == 0 {
		// 本地后端：反向代理直通（保持原 body）
		s.forwardLocal(w, r, pick, body)
	} else {
		// 商业后端：把请求的 model 替换为目标模型 ID 后再转发（协议转换）
		outBody := body
		if targetModel != "" && targetModel != modelName {
			outBody = rewriteModelField(body, targetModel)
		}
		family := pick.Family
		if family == "" {
			family = "openai"
		}
		_, derr := gaterelay.Dispatch(w, r, pick.URL, pick.APIKey, targetModel, family, outBody)
		if derr != nil {
			log.Printf("[RELAY] dispatch error: %v", derr)
		}
	}

	log.Printf("[RELAY] ← %s %s (%v)", r.Method, r.URL.Path, time.Since(start))
}

// extractUserMessage 从 OpenAI 兼容请求体中提取最后一条用户消息（纯文本）。
// 兼容 messages[].content 为字符串或内容片段数组，及 legacy 的 prompt 字段。
func extractUserMessage(body []byte) string {
	var payload struct {
		Prompt   string `json:"prompt"`
		Messages []struct {
			Role    string          `json:"role"`
			Content json.RawMessage `json:"content"`
		} `json:"messages"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return ""
	}

	// messages 优先：取最后一条 user
	for i := len(payload.Messages) - 1; i >= 0; i-- {
		m := payload.Messages[i]
		if m.Role != "user" || len(m.Content) == 0 {
			continue
		}
		if text := contentText(m.Content); text != "" {
			return text
		}
	}

	// legacy prompt 字段（completions 接口）
	return strings.TrimSpace(payload.Prompt)
}

// contentText 把 content 字段转成纯文本：字符串直接返回；片段数组拼接 text 部分。
func contentText(raw json.RawMessage) string {
	var s string
	if err := json.Unmarshal(raw, &s); err == nil {
		return strings.TrimSpace(s)
	}

	var parts []struct {
		Type string `json:"type"`
		Text string `json:"text"`
	}
	if err := json.Unmarshal(raw, &parts); err != nil {
		return ""
	}
	var b strings.Builder
	for _, p := range parts {
		b.WriteString(p.Text)
		b.WriteString("\n")
	}
	return strings.TrimSpace(b.String())
}

// rewriteModelField 重写请求体的 model 字段；失败返回原 body
func rewriteModelField(body []byte, model string) []byte {
	var m map[string]interface{}
	if err := json.Unmarshal(body, &m); err != nil {
		return body
	}
	m["model"] = model
	out, err := json.Marshal(m)
	if err != nil {
		return body
	}
	return out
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
