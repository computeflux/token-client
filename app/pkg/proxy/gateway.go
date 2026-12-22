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
	"strings"
	"sync"
	"time"

	"token-wails/app/pkg/errlog"
	localtunnel "token-wails/app/pkg/localtunnel"

	"github.com/libp2p/go-yamux/v5"
)

// GatewayClient 管理与 TEE-Node 网关的连接
type GatewayClient struct {
	mu            sync.Mutex
	session       *yamux.Session
	conn          net.Conn
	addr          string
	apiKey        string
	baseURL       string
	models        map[string]string // modelName -> localURL
	reconnecting  bool
	connectedAt   time.Time
	nextBackoff   time.Duration
	reconnectGen  uint64
	TokenProvider func() string // 获取登录 token（可选）

	p2pCancel context.CancelFunc
	direct    *directState
}

// NewGatewayClient 创建新的 GatewayClient
func NewGatewayClient(addr, apiKey, baseURL string) *GatewayClient {
	return &GatewayClient{
		addr:    addr,
		apiKey:  apiKey,
		baseURL: baseURL,
		models:  make(map[string]string),
	}
}

func (gc *GatewayClient) getLoginToken() string {
	if gc.TokenProvider != nil {
		return gc.TokenProvider()
	}
	return ""
}

// maskKey 脱敏打印 API key：空显示 <empty>，否则显示前 6 位 + 长度。
func maskKey(key string) string {
	if key == "" {
		return "<empty>"
	}
	if len(key) <= 6 {
		return "<too-short>"
	}
	return fmt.Sprintf("%s...(len=%d)", key[:6], len(key))
}

// SetConfig 更新网关配置
func (gc *GatewayClient) SetConfig(addr, apiKey string) {
	gc.mu.Lock()
	gc.addr = addr
	gc.apiKey = apiKey
	gc.mu.Unlock()

	if len(gc.models) > 0 {
		gc.Disconnect()
		go gc.reconnect()
	}
}

// Connect 连接到网关（仅当有分享中的模型时才会真正握手）
func (gc *GatewayClient) Connect() error {
	gc.mu.Lock()
	defer gc.mu.Unlock()

	// 没有任何模型在分享时不连接网关
	if len(gc.models) == 0 {
		return fmt.Errorf("no shared models, gateway connect skipped")
	}

	// 清理旧连接（relay + 直连）
	if gc.p2pCancel != nil {
		gc.p2pCancel()
		gc.p2pCancel = nil
	}
	if gc.direct != nil {
		gc.direct.close()
		gc.direct = nil
	}
	if gc.session != nil {
		gc.session.Close()
		gc.session = nil
	}
	if gc.conn != nil {
		gc.conn.Close()
		gc.conn = nil
	}

	dialer := net.Dialer{Timeout: 10 * time.Second}
	conn, err := dialer.Dial("tcp", gc.addr)
	if err != nil {
		return fmt.Errorf("gateway dial: %w", err)
	}

	// 构建握手
	modelIDs := make([]string, 0, len(gc.models))
	for name := range gc.models {
		modelIDs = append(modelIDs, name)
	}

	// 获取 API Key（来自登录 token 或直接设置）
	apiKey := gc.apiKey
	if apiKey == "" {
		apiKey = gc.getLoginToken()
	}
	log.Printf("[GATEWAY] connect %s: models=%v explicitKey=%d tokenKey=%d keyPrefix=%s",
		gc.addr, modelIDs, len(gc.apiKey), len(apiKey), maskKey(apiKey))

	hs := localtunnel.Handshake{
		Version:   localtunnel.ProtocolVersion,
		APIKey:    apiKey,
		BaseURL:   gc.baseURL,
		Models:    modelIDs,
		ModelURLs: gc.models,
	}

	if err := localtunnel.WriteHandshake(conn, hs); err != nil {
		conn.Close()
		return fmt.Errorf("send handshake: %w", err)
	}

	// 创建 yamux client session
	config := yamux.DefaultConfig()
	// 经 VPS 转发（可能叠加跨网抖动/大流拥塞）时，5s 的 keepalive 超时
	// 会把健康连接误判为死连接；放宽到 15s 间隔 / 30s 写与 Pong 超时。
	config.KeepAliveInterval = 15 * time.Second
	config.ConnectionWriteTimeout = 30 * time.Second
	config.MaxStreamWindowSize = 1024 * 1024
	config.AcceptBacklog = 256

	session, err := yamux.Client(conn, config, nil)
	if err != nil {
		conn.Close()
		return fmt.Errorf("yamux client: %w", err)
	}

	gc.conn = conn
	gc.session = session
	gc.reconnecting = false
	gc.connectedAt = time.Now()

	log.Printf("[GATEWAY] connected to %s, registered %d models", gc.addr, len(modelIDs))

	// 启动 relay stream 处理循环
	go gc.acceptStreams(session)

	// 后台尝试 P2P 直连（失败自动回退 relay，不影响现有链路）
	p2pCtx, p2pCancel := context.WithCancel(context.Background())
	gc.p2pCancel = p2pCancel
	go gc.p2pLoop(p2pCtx, session)

	return nil
}

func (gc *GatewayClient) acceptStreams(session *yamux.Session) {
	for {
		stream, err := session.AcceptStream()
		if err != nil {
			log.Printf("[GATEWAY] accept stream error: %v", err)
			gc.mu.Lock()
			current := gc.session == session
			lived := time.Duration(0)
			if current && !gc.connectedAt.IsZero() {
				lived = time.Since(gc.connectedAt)
			}
			if current && lived < 10*time.Second {
				// 握手后立刻被远端断开：多为凭据失效或模型已在网关侧注册。
				// yamux 建会话不会等远端确认，因此这里要指数退避，避免每 2s 重连风暴。
				if gc.nextBackoff < 2*time.Second {
					gc.nextBackoff = 2 * time.Second
				} else {
					gc.nextBackoff *= 2
					if gc.nextBackoff > 60*time.Second {
						gc.nextBackoff = 60 * time.Second
					}
				}
				log.Printf("[GATEWAY] connection closed by remote after %v — handshake likely rejected (invalid/expired API key or model already registered on gateway)", lived)
			} else if current {
				gc.nextBackoff = 0
			}
			gc.mu.Unlock()
			if current {
				gc.Disconnect()
				go gc.reconnect()
			}
			return
		}

		go gc.handleStream(stream)
	}
}

func (gc *GatewayClient) handleStream(stream localtunnel.Stream) {
	defer stream.Close()

	// 网关主动打开流说明握手已被接受，重置退避。
	gc.mu.Lock()
	gc.nextBackoff = 0
	gc.mu.Unlock()

	ft, payload, err := localtunnel.ReadTypedFrame(stream)
	if err != nil {
		log.Printf("[GATEWAY] read frame error: %v", err)
		return
	}

	if ft != localtunnel.FrameTypeRequest {
		log.Printf("[GATEWAY] unexpected frame type: %d", ft)
		return
	}

	var req localtunnel.RequestFrame
	if err := json.Unmarshal(payload, &req); err != nil {
		log.Printf("[GATEWAY] unmarshal request error: %v", err)
		return
	}

	gc.forwardRequest(stream, req)
}

func (gc *GatewayClient) forwardRequest(stream localtunnel.Stream, req localtunnel.RequestFrame) {
	modelName := req.ModelID
	path := req.Path
	method := req.Method
	if method == "" {
		method = "POST"
	}

	gc.mu.Lock()
	localURL, ok := gc.models[modelName]
	gc.mu.Unlock()

	if !ok || localURL == "" {
		log.Printf("[GATEWAY] no local URL for model %s", modelName)
		errlog.Record(errlog.Entry{
			Model:   modelName,
			Stage:   errlog.StageGateway,
			Message: fmt.Sprintf("model %s not found", modelName),
		})
		localtunnel.WriteJSONFrame(stream, localtunnel.FrameTypeError, localtunnel.ErrorFrame{
			Message: fmt.Sprintf("model %s not found", modelName),
		})
		return
	}

	targetURL := strings.TrimRight(localURL, "/") + path
	if !strings.HasPrefix(targetURL, "http") {
		targetURL = "http://" + targetURL
	}

	var bodyReader io.Reader
	if len(req.Body) > 0 {
		body := injectStreamOptions(req.Body)
		bodyReader = bytes.NewReader(body)
	}

	httpReq, err := http.NewRequest(method, targetURL, bodyReader)
	if err != nil {
		log.Printf("[GATEWAY] create request error: %v", err)
		errlog.Record(errlog.Entry{
			Model:   modelName,
			Stage:   errlog.StageGateway,
			Message: fmt.Sprintf("create request: %v", err),
		})
		localtunnel.WriteJSONFrame(stream, localtunnel.FrameTypeError, localtunnel.ErrorFrame{
			Message: err.Error(),
		})
		return
	}

	for k, v := range req.Headers {
		httpReq.Header.Set(k, v)
	}

	log.Printf("[GATEWAY] %s %s → %s", method, path, targetURL)

	client := &http.Client{Timeout: 120 * time.Second}
	httpResp, err := client.Do(httpReq)
	if err != nil {
		log.Printf("[GATEWAY] request error: %v", err)
		errlog.Record(errlog.Entry{
			Model:   modelName,
			Stage:   errlog.StageGateway,
			Message: fmt.Sprintf("forward to %s: %v", targetURL, err),
		})
		localtunnel.WriteJSONFrame(stream, localtunnel.FrameTypeError, localtunnel.ErrorFrame{
			Message: err.Error(),
		})
		return
	}
	defer httpResp.Body.Close()

	log.Printf("[GATEWAY] response: %d %s", httpResp.StatusCode, path)

	headers := make(map[string]string)
	for k := range httpResp.Header {
		headers[k] = httpResp.Header.Get(k)
	}
	if err := localtunnel.WriteJSONFrame(stream, localtunnel.FrameTypeHeader, localtunnel.HeaderFrame{
		Status:  httpResp.StatusCode,
		Headers: headers,
	}); err != nil {
		log.Printf("[GATEWAY] write header error: %v", err)
		return
	}

	buf := make([]byte, 32*1024)
	total := 0
	for {
		n, err := httpResp.Body.Read(buf)
		if n > 0 {
			total += n
			if err := localtunnel.WriteTypedFrame(stream, localtunnel.FrameTypeData, buf[:n]); err != nil {
				log.Printf("[GATEWAY] write data error: %v", err)
				return
			}
		}
		if err != nil {
			if err != io.EOF {
				log.Printf("[GATEWAY] read body error: %v", err)
			}
			break
		}
	}

	localtunnel.WriteTypedFrame(stream, localtunnel.FrameTypeDone, nil)
	log.Printf("[GATEWAY] done: %s %s (%d bytes)", method, path, total)
}

// RegisterModel 向网关注册模型
func (gc *GatewayClient) RegisterModel(modelName, localURL string) {
	gc.mu.Lock()
	gc.models[modelName] = localURL
	conn := gc.conn
	session := gc.session
	gc.mu.Unlock()

	if conn != nil && session != nil {
		gc.sendModelControl(modelName, localURL, localtunnel.FrameTypeModelRegister)
	} else {
		go gc.reconnect()
	}
}

// UnregisterModel 从网关注销模型
func (gc *GatewayClient) UnregisterModel(modelName string) {
	gc.mu.Lock()
	delete(gc.models, modelName)
	conn := gc.conn
	session := gc.session
	hasModels := len(gc.models) > 0
	gc.mu.Unlock()

	if conn != nil && session != nil {
		gc.sendModelControl(modelName, "", localtunnel.FrameTypeModelUnregister)
	}

	if !hasModels {
		gc.Disconnect()
	}
}

func (gc *GatewayClient) sendModelControl(modelName, baseURL string, ft localtunnel.FrameType) {
	gc.mu.Lock()
	session := gc.session
	gc.mu.Unlock()

	if session == nil {
		return
	}

	stream, err := session.OpenStream(context.Background())
	if err != nil {
		log.Printf("[GATEWAY] open stream error: %v", err)
		return
	}
	defer stream.Close()

	control := localtunnel.ModelControlFrame{
		ModelID: modelName,
		BaseURL: baseURL,
	}

	if err := localtunnel.WriteJSONFrame(stream, ft, control); err != nil {
		log.Printf("[GATEWAY] send model control error: %v", err)
	}
}

// Disconnect 断开网关连接
func (gc *GatewayClient) Disconnect() {
	gc.mu.Lock()
	cancel := gc.p2pCancel
	gc.p2pCancel = nil
	direct := gc.direct
	gc.direct = nil
	session := gc.session
	gc.session = nil
	conn := gc.conn
	gc.conn = nil
	gc.mu.Unlock()

	if cancel != nil {
		cancel()
	}
	if direct != nil {
		direct.close()
	}
	if session != nil {
		session.Close()
	}
	if conn != nil {
		conn.Close()
	}
	log.Printf("[GATEWAY] disconnected")
}

func (gc *GatewayClient) reconnect() {
	gc.mu.Lock()
	if gc.reconnecting {
		gc.mu.Unlock()
		return
	}
	gc.reconnecting = true
	gc.reconnectGen++
	gen := gc.reconnectGen
	backoff := gc.nextBackoff
	if backoff < 2*time.Second {
		backoff = 2 * time.Second
	}
	gc.mu.Unlock()
	defer func() {
		gc.mu.Lock()
		if gc.reconnectGen == gen {
			gc.reconnecting = false
		}
		gc.mu.Unlock()
	}()

	maxBackoff := 60 * time.Second

	for {
		gc.mu.Lock()
		hasModels := len(gc.models) > 0
		apiKey := gc.apiKey
		gc.mu.Unlock()

		if !hasModels {
			log.Printf("[GATEWAY] no models registered, stop reconnecting")
			return
		}
		// 未登录（无凭据）时不重连，避免无限失败循环
		if apiKey == "" {
			apiKey = gc.getLoginToken()
		}
		if apiKey == "" {
			log.Printf("[GATEWAY] no credentials, stop reconnecting")
			return
		}

		log.Printf("[GATEWAY] reconnecting in %v...", backoff)
		time.Sleep(backoff)

		err := gc.Connect()
		if err == nil {
			gc.mu.Lock()
			gc.nextBackoff = backoff
			gc.mu.Unlock()
			return
		}
		log.Printf("[GATEWAY] reconnect failed: %v", err)
		errlog.Record(errlog.Entry{
			Stage:   errlog.StageGateway,
			Message: fmt.Sprintf("gateway reconnect failed: %v", err),
		})
		backoff *= 2
		if backoff > maxBackoff {
			backoff = maxBackoff
		}
		gc.mu.Lock()
		gc.nextBackoff = backoff
		gc.mu.Unlock()
	}
}

// IsConnected 检查是否已连接
func (gc *GatewayClient) IsConnected() bool {
	gc.mu.Lock()
	defer gc.mu.Unlock()
	return gc.conn != nil && gc.session != nil && !gc.connClosed()
}

func (gc *GatewayClient) connClosed() bool {
	if gc.conn == nil {
		return true
	}
	return false
}

// GatewayStatus 网关状态
type GatewayStatus struct {
	Connected    bool   `json:"connected"`
	Address      string `json:"address"`
	Reconnecting bool   `json:"reconnecting"`
	ModelCount   int    `json:"modelCount"`
}

// GetGatewayStatus 获取网关状态
func (gc *GatewayClient) GetGatewayStatus() GatewayStatus {
	gc.mu.Lock()
	defer gc.mu.Unlock()
	return GatewayStatus{
		Connected:    gc.conn != nil && gc.session != nil,
		Address:      gc.addr,
		Reconnecting: gc.reconnecting,
		ModelCount:   len(gc.models),
	}
}

func injectStreamOptions(body []byte) []byte {
	var m map[string]any
	if err := json.Unmarshal(body, &m); err != nil {
		return body
	}
	if stream, ok := m["stream"]; ok {
		if s, ok := stream.(bool); ok && s {
			m["stream_options"] = map[string]any{
				"include_usage": true,
			}
		}
	}
	modified, err := json.Marshal(m)
	if err != nil {
		return body
	}
	return modified
}
