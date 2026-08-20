package semanticrouter

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strings"
	"time"
)

// Provider 将文本编码为向量。接口形态对齐 vllm semantic-router 的
// pkg/embedding.Provider（Embed / Dimension / Backend），目的是将来可无损替换为
// 本地 ONNX embedding 或远端 OpenAI 兼容 embedding 接口，而分类逻辑完全不变。
//
// 约定：Embed 返回 L2 归一化的向量（cosineSimilarity 默认输入已归一化，直接点积）。
type Provider interface {
	// Embed 返回文本的归一化嵌入向量；出错返回 nil + err。
	Embed(text string) ([]float32, error)
	// Dimension 返回向量维度。
	Dimension() int
	// Backend 返回后端标识（lexical / openai / onnx...）。
	Backend() string
}

// Batcher 可选接口：能一次编码多条文本的 Provider（远程后端用它减少 HTTP 请求）。
type Batcher interface {
	EmbedBatch(texts []string) ([][]float32, error)
}

// LexicalProvider 词法嵌入后端：中英混合 n-gram 分词 → TF-IDF 词向量 → L2 归一化。
// 零外部依赖、完全离线、确定性（同一输入必得同一向量）。
//
// 词表与 IDF 在构建时从示例语料算出，之后固定；查询中出现不在词表的词自动忽略。
type LexicalProvider struct {
	vocab map[string]int // token -> 维度下标
	idf   []float64      // 每维的 IDF 权重
	dim   int
}

var _ Provider = (*LexicalProvider)(nil)

// newLexicalProvider 从示例语料构建词表与 IDF。
func newLexicalProvider(corpus []string) *LexicalProvider {
	// 文档频率：某 token 至少出现在几篇示例文档中
	df := make(map[string]int)
	for _, text := range corpus {
		seen := make(map[string]bool)
		for _, tok := range tokenize(text) {
			if !seen[tok] {
				seen[tok] = true
				df[tok]++
			}
		}
	}
	n := len(corpus)
	tokens := make([]string, 0, len(df))
	for tok := range df {
		tokens = append(tokens, tok)
	}
	sort.Strings(tokens) // 保证维度顺序确定

	vocab := make(map[string]int, len(tokens))
	idf := make([]float64, len(tokens))
	for i, tok := range tokens {
		vocab[tok] = i
		d := df[tok]
		idf[i] = math.Log(1 + float64(n)/float64(d))
	}
	return &LexicalProvider{vocab: vocab, idf: idf, dim: len(tokens)}
}

// Embed 把文本编码为归一化 TF-IDF 向量。
func (p *LexicalProvider) Embed(text string) ([]float32, error) {
	vec := make([]float32, p.dim)
	for _, tok := range tokenize(text) {
		if idx, ok := p.vocab[tok]; ok {
			vec[idx] += float32(p.idf[idx])
		}
	}
	l2Normalize(vec)
	return vec, nil
}

func (p *LexicalProvider) Dimension() int { return p.dim }

func (p *LexicalProvider) Backend() string { return "lexical" }

// l2Normalize 原地 L2 归一化；零向量（或未输入匹配词）保持全零。
func l2Normalize(vec []float32) {
	var sum float64
	for _, v := range vec {
		sum += float64(v) * float64(v)
	}
	if sum == 0 {
		return
	}
	norm := math.Sqrt(sum)
	for i := range vec {
		vec[i] = float32(float64(vec[i]) / norm)
	}
}

// cleanStrings 去除空串与重复项（保持顺序）。
func cleanStrings(in []string) []string {
	seen := make(map[string]bool, len(in))
	out := make([]string, 0, len(in))
	for _, s := range in {
		s = strings.TrimSpace(s)
		if s == "" || seen[s] {
			continue
		}
		seen[s] = true
		out = append(out, s)
	}
	return out
}

// ── OpenAI 兼容 embedding 后端 ───────────────────────────────
// 对齐 vllm semantic-router 的 pkg/embedding（openai_provider.go）形态，
// 适配本地 Ollama / vLLM / LM Studio 等任意 OpenAI 兼容 /embeddings 端点。

// OpenAICompatibleConfig OpenAI 兼容 embedding 端点配置。
type OpenAICompatibleConfig struct {
	BaseURL string        // 如 http://127.0.0.1:11434/v1 或 .../embeddings
	Model   string        // 如 nomic-embed-text / bge-m3
	APIKey  string        // 可空
	Timeout time.Duration // HTTP 超时，0 = 默认 10s
}

// OpenAICompatibleProvider 通过 POST {base}/embeddings（OpenAI 格式）获取向量。
// 返回的向量做 L2 归一化，与 LexicalProvider / cosineSimilarity 的约定一致。
type OpenAICompatibleProvider struct {
	endpoint string
	model    string
	apiKey   string
	client   *http.Client
	lastDim  int
}

var _ Provider = (*OpenAICompatibleProvider)(nil)
var _ Batcher = (*OpenAICompatibleProvider)(nil)

// NewOpenAICompatibleProvider 创建 OpenAI 兼容 embedding Provider；
// BaseURL 不以 /embeddings 结尾时会自动补全。
func NewOpenAICompatibleProvider(cfg OpenAICompatibleConfig) (*OpenAICompatibleProvider, error) {
	baseURL := strings.TrimSpace(cfg.BaseURL)
	model := strings.TrimSpace(cfg.Model)
	if baseURL == "" {
		return nil, errors.New("embedding baseURL is required")
	}
	if model == "" {
		return nil, errors.New("embedding model is required")
	}

	endpoint := strings.TrimRight(baseURL, "/")
	if !strings.HasSuffix(endpoint, "/embeddings") {
		endpoint += "/embeddings"
	}

	timeout := cfg.Timeout
	if timeout <= 0 {
		timeout = 10 * time.Second
	}
	client := &http.Client{Timeout: timeout}
	return &OpenAICompatibleProvider{endpoint: endpoint, model: model, apiKey: cfg.APIKey, client: client}, nil
}

// Embed 单条文本编码。
func (p *OpenAICompatibleProvider) Embed(text string) ([]float32, error) {
	embs, err := p.EmbedBatch([]string{text})
	if err != nil {
		return nil, err
	}
	return embs[0], nil
}

// EmbedBatch 批量编码（一次 HTTP 请求）。
func (p *OpenAICompatibleProvider) EmbedBatch(texts []string) ([][]float32, error) {
	if len(texts) == 0 {
		return nil, nil
	}

	body, err := json.Marshal(map[string]interface{}{
		"model": p.model,
		"input": texts,
	})
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequest(http.MethodPost, p.endpoint, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	if p.apiKey != "" {
		req.Header.Set("Authorization", "Bearer "+p.apiKey)
	}

	resp, err := p.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("embedding request: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("embedding endpoint status %d", resp.StatusCode)
	}

	var payload struct {
		Data []struct {
			Index     int       `json:"index"`
			Embedding []float64 `json:"embedding"`
		} `json:"data"`
		Error *struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return nil, fmt.Errorf("decode embedding response: %w", err)
	}
	if payload.Error != nil && payload.Error.Message != "" {
		return nil, fmt.Errorf("embedding error: %s", payload.Error.Message)
	}
	if len(payload.Data) != len(texts) {
		return nil, fmt.Errorf("embedding count mismatch: got %d, want %d", len(payload.Data), len(texts))
	}

	out := make([][]float32, len(texts))
	for i, d := range payload.Data {
		vec := make([]float32, len(d.Embedding))
		for j, v := range d.Embedding {
			vec[j] = float32(v)
		}
		l2Normalize(vec)
		out[i] = vec
		p.lastDim = len(vec)
	}
	return out, nil
}

// Dimension 返回最近一次请求的向量维度；尚未请求时为 0。
func (p *OpenAICompatibleProvider) Dimension() int { return p.lastDim }

func (p *OpenAICompatibleProvider) Backend() string { return "openai" }
