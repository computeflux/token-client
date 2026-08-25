package semanticrouter

import (
	"errors"
	"fmt"
	"log"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	ort "github.com/yalue/onnxruntime_go"
)

// ONNXEmbeddingConfig ONNX 嵌入模型配置（对齐 vllm-project/semantic-router 官方推荐的 all-MiniLM-L6-v2 标准）
type ONNXEmbeddingConfig struct {
	ModelName string `json:"modelName"` // 默认 "all-MiniLM-L6-v2"
	Dimension int    `json:"dimension"` // 384
	MaxLength int    `json:"maxLength"` // 默认 128
}

// DefaultONNXConfig 默认 ONNX 配置
var DefaultONNXConfig = ONNXEmbeddingConfig{
	ModelName: "all-MiniLM-L6-v2",
	Dimension: 384,
	MaxLength: 128,
}

// ONNXProvider 内嵌真实 ONNX 语义嵌入器：all-MiniLM-L6-v2（int8 量化）+ 本地 onnxruntime。
//
// 与 vllm-project/semantic-router 的本地推理方案一致（onnxruntime + WordPiece 分词 +
// attention-mask mean pooling + L2 归一化），输出真实 384 维句向量。
// 首次使用时自动下载运行库与模型资产（约 35MB）到用户配置目录，之后完全离线推理；
// 任一环节失败（下载失败 / 平台无预编译运行库 / TOKEN_CLIENT_ONNX_DISABLE=1）
// 自动降级为内置哈希编码器（hashProvider），保证语义路由始终可用。
type ONNXProvider struct {
	cfg      ONNXEmbeddingConfig
	fallback *hashProvider

	initOnce sync.Once
	initBg   sync.Once
	initDone chan struct{} // close 表示初始化流程结束（无论成败）
	initErr  error

	readyReal         atomic.Bool // 真实 ONNX 后端已就绪
	servedFallbackAny atomic.Bool // 初始化期间是否有调用用过降级向量
	hookOnce          sync.Once

	mu          sync.Mutex // 序列化 session.Run
	sess        *ort.DynamicAdvancedSession
	inputsOrder []string // 按模型声明顺序的输入名子集（input_ids / attention_mask / token_type_ids）
	tok         *bertTokenizer

	dim int
}

var (
	defaultONNXInstance *ONNXProvider
	onnxOnce            sync.Once
)

// OnONNXRealReady 可选回调：后台初始化成功且此前已有请求使用过降级向量时触发，
// 调用方应重建语义索引以换用真实向量（在后台 goroutine 中被同步调用，应快速返回）。
var OnONNXRealReady func()

// GetDefaultONNXProvider 获取内嵌 ONNX 嵌入器单例
func GetDefaultONNXProvider() Provider {
	return getDefaultONNX()
}

func getDefaultONNX() *ONNXProvider {
	onnxOnce.Do(func() {
		defaultONNXInstance = NewONNXProvider(DefaultONNXConfig)
	})
	return defaultONNXInstance
}

// WarmupDefaultONNX 提前在后台初始化默认 ONNX 后端（下载/加载不阻塞调用方）。
// 建议在应用启动时尽早调用，让首次语义路由就能用上真实向量。
func WarmupDefaultONNX() {
	getDefaultONNX().startBackgroundInit()
}

// WaitReady 阻塞等待真实 ONNX 后端就绪（下载/加载完成，或失败降级），
// 超时后直接返回当前状态。主要用于测试与启动预热场景。
func (p *ONNXProvider) WaitReady(timeout time.Duration) bool {
	p.startBackgroundInit()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		select {
		case <-p.initDone:
			return p.readyReal.Load()
		case <-time.After(200 * time.Millisecond):
		}
	}
	return p.readyReal.Load()
}

// NewONNXProvider 创建 ONNX 嵌入 Provider 实例
func NewONNXProvider(cfg ONNXEmbeddingConfig) *ONNXProvider {
	if cfg.Dimension <= 0 {
		cfg.Dimension = 384
	}
	if cfg.MaxLength <= 0 {
		cfg.MaxLength = 128
	}
	return &ONNXProvider{
		cfg:      cfg,
		fallback: newHashProvider(cfg.Dimension),
		initDone: make(chan struct{}),
	}
}

// startBackgroundInit 幂等启动后台初始化
func (p *ONNXProvider) startBackgroundInit() {
	p.initBg.Do(func() {
		go p.runInitOnce()
	})
}

// runInitOnce 执行一次完整初始化；并发调用只执行一次，其余等待完成。
func (p *ONNXProvider) runInitOnce() {
	p.initOnce.Do(func() {
		defer close(p.initDone)
		if v := strings.TrimSpace(os.Getenv("TOKEN_CLIENT_ONNX_DISABLE")); v != "" && v != "0" && v != "false" {
			p.initErr = errors.New("TOKEN_CLIENT_ONNX_DISABLE 已禁用")
			return
		}
		if err := p.initialize(); err != nil {
			p.initErr = err
			log.Printf("[SEMANTIC] 内嵌 ONNX 后端不可用，降级为哈希编码器: %v", err)
			return
		}
		p.readyReal.Store(true)
	})
	// 若初始化期间已有请求吃过降级向量，通知调用方重建索引换成真实向量。
	// （资产本就在磁盘上的快速路径不会触发：首次 Embed 同步加载即可用上真实向量。）
	if p.initErr == nil && p.readyReal.Load() && p.servedFallbackAny.Load() {
		p.hookOnce.Do(func() {
			if OnONNXRealReady != nil {
				OnONNXRealReady()
			}
		})
	}
}

// tryEnsureReady 返回 true 表示可以走真实推理路径。
// 资产已在磁盘 → 同步加载（数百毫秒级）；需要下载 → 后台进行并立即返回 false。
func (p *ONNXProvider) tryEnsureReady() bool {
	if p.readyReal.Load() {
		return true
	}
	select {
	case <-p.initDone:
		return false // 已结束且未就绪：永久降级
	default:
	}
	if assetsPresentOnDisk() {
		p.runInitOnce()
		<-p.initDone
		return p.readyReal.Load()
	}
	p.servedFallbackAny.Store(true)
	p.startBackgroundInit()
	return false
}

// initialize 加载/下载资产并创建推理会话（仅在 initOnce 内执行）。
func (p *ONNXProvider) initialize() error {
	libPath, modelPath, vocabPath, err := ensureONNXAssets()
	if err != nil {
		return err
	}

	if !ort.IsInitialized() {
		ort.SetSharedLibraryPath(libPath)
		if err := ort.InitializeEnvironment(ort.WithLogLevelError()); err != nil {
			return fmt.Errorf("初始化 onnxruntime (%s): %w", libPath, err)
		}
	}

	tok, err := loadBERTTokenizer(vocabPath)
	if err != nil {
		return fmt.Errorf("加载词表: %w", err)
	}
	if len(tok.vocab) < 1000 {
		return fmt.Errorf("词表条目过少 (%d)，疑似文件损坏", len(tok.vocab))
	}

	ins, outs, err := ort.GetInputOutputInfo(modelPath)
	if err != nil {
		return fmt.Errorf("读取模型输入输出: %w", err)
	}
	order := make([]string, 0, len(ins))
	for _, io := range ins {
		switch io.Name {
		case "input_ids", "attention_mask":
			order = append(order, io.Name)
		case "token_type_ids":
			order = append(order, io.Name)
		}
	}
	if len(order) == 0 {
		names := make([]string, len(ins))
		for i := range ins {
			names[i] = ins[i].Name
		}
		return fmt.Errorf("不支持的模型输入: %v", names)
	}
	outName := pickOutputName(outs)

	opts, err := ort.NewSessionOptions()
	if err != nil {
		return fmt.Errorf("创建会话选项: %w", err)
	}
	defer opts.Destroy()
	if err := opts.SetGraphOptimizationLevel(ort.GraphOptimizationLevelEnableAll); err != nil {
		return fmt.Errorf("设置图优化级别: %w", err)
	}
	sess, err := ort.NewDynamicAdvancedSession(modelPath, order, []string{outName}, opts)
	if err != nil {
		return fmt.Errorf("创建推理会话: %w", err)
	}

	p.sess = sess
	p.inputsOrder = order
	p.tok = tok

	// 试跑预热并确定实际输出维度
	vec, err := p.embedLocked("semantic router warmup")
	if err != nil {
		sess.Destroy()
		return fmt.Errorf("模型试跑失败: %w", err)
	}
	p.dim = len(vec)
	if p.dim != p.cfg.Dimension {
		log.Printf("[SEMANTIC] ONNX 向量维度 %d（配置声明 %d，以实际为准）", p.dim, p.cfg.Dimension)
		p.cfg.Dimension = p.dim
		p.fallback = newHashProvider(p.dim)
	}
	log.Printf("[SEMANTIC] 内嵌 ONNX 就绪: model=%s dim=%d maxLen=%d inputs=%v output=%s ort=%s",
		p.cfg.ModelName, p.dim, p.cfg.MaxLength, order, outName, ort.GetVersion())
	return nil
}

// pickOutputName 选择主输出：优先 sentence_embedding（已池化），其次 last_hidden_state。
func pickOutputName(outs []ort.InputOutputInfo) string {
	for _, name := range []string{"sentence_embedding", "last_hidden_state"} {
		for _, o := range outs {
			if o.Name == name {
				return name
			}
		}
	}
	if len(outs) > 0 {
		return outs[0].Name
	}
	return ""
}

// Embed 对文本编码为 L2 归一化的句向量。后端未就绪时透明降级到哈希实现。
func (p *ONNXProvider) Embed(text string) ([]float32, error) {
	text = strings.TrimSpace(text)
	if text == "" {
		return make([]float32, p.Dimension()), nil
	}
	if !p.tryEnsureReady() {
		return p.fallback.Embed(text)
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	vec, err := p.embedLocked(text)
	if err != nil {
		// 单次推理失败不拖垮路由：记录并降级本次结果
		log.Printf("[SEMANTIC] ONNX 推理失败，本次使用哈希编码: %v", err)
		return p.fallback.Embed(text)
	}
	return vec, nil
}

// EmbedBatch 批量文本编码
func (p *ONNXProvider) EmbedBatch(texts []string) ([][]float32, error) {
	out := make([][]float32, len(texts))
	for i, t := range texts {
		v, err := p.Embed(t)
		if err != nil {
			return nil, err
		}
		out[i] = v
	}
	return out, nil
}

// embedLocked 单条推理（调用方需持有 p.mu）。输出可能是
// last_hidden_state [1, seq, dim]（做 mean pooling）或 sentence_embedding [1, dim]。
func (p *ONNXProvider) embedLocked(text string) ([]float32, error) {
	ids := p.tok.Encode(text, p.cfg.MaxLength)
	seq := int64(len(ids))

	inputs := make([]ort.Value, 0, len(p.inputsOrder))
	defer func() {
		for _, v := range inputs {
			v.Destroy()
		}
	}()
	for _, name := range p.inputsOrder {
		data := make([]int64, seq)
		switch name {
		case "input_ids":
			copy(data, ids)
		case "attention_mask":
			for i := range data {
				data[i] = 1 // 只截断不 padding，mask 全 1
			}
		case "token_type_ids":
			// 全 0（单句）
		}
		tensor, err := ort.NewTensor(ort.NewShape(1, seq), data)
		if err != nil {
			return nil, err
		}
		inputs = append(inputs, tensor)
	}

	outputs := []ort.Value{nil} // 由 ORT 分配，调用后须 Destroy
	if err := p.sess.Run(inputs, outputs); err != nil {
		return nil, fmt.Errorf("run: %w", err)
	}
	out := outputs[0]
	if out == nil {
		return nil, errors.New("empty output")
	}
	defer out.Destroy()
	floatT, ok := out.(*ort.Tensor[float32])
	if !ok {
		return nil, fmt.Errorf("意外的输出类型 %T", out)
	}
	shape := floatT.GetShape()
	data := floatT.GetData()

	switch len(shape) {
	case 3: // [1, seq, hidden] → attention-mask mean pooling（此处 mask 全 1 即均值）
		steps, hidden := int(shape[1]), int(shape[2])
		if steps <= 0 || hidden <= 0 || len(data) < steps*hidden {
			return nil, fmt.Errorf("异常输出形状 %v", shape)
		}
		vec := make([]float32, hidden)
		for s := 0; s < steps; s++ {
			row := data[s*hidden : (s+1)*hidden]
			for d, v := range row {
				vec[d] += v
			}
		}
		inv := 1 / float32(steps)
		for i := range vec {
			vec[i] *= inv
		}
		l2Normalize(vec)
		return vec, nil
	case 2: // [1, hidden]，已池化
		n := int(shape[1])
		if n <= 0 || len(data) < n {
			return nil, fmt.Errorf("异常输出形状 %v", shape)
		}
		vec := make([]float32, n)
		copy(vec, data[:n])
		l2Normalize(vec)
		return vec, nil
	default:
		return nil, fmt.Errorf("不支持的输出秩 %d (shape %v)", len(shape), shape)
	}
}

// Dimension 返回向量维度；就绪前返回配置声明的默认值（384）。
func (p *ONNXProvider) Dimension() int {
	if p.readyReal.Load() && p.dim > 0 {
		return p.dim
	}
	return p.cfg.Dimension
}

// Backend 返回后端标识：就绪为 "onnx"，否则为降级的 "hash"。
func (p *ONNXProvider) Backend() string {
	if p.readyReal.Load() {
		return "onnx"
	}
	return "hash"
}
