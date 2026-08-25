package semanticrouter

import (
	"math"
	"strings"
)

// hashProvider 轻量哈希嵌入器：真实 ONNX 后端不可用时的零依赖降级实现。
// FNV-1a 散列 + sin 投影 + mean pooling + L2 归一化。
// 注意：它没有真实语义能力，只保证「词面相近 → 向量相近」的弱信号，
// 让语义路由在模型资产缺失（下载失败 / 平台不支持）时依然可用。
type hashProvider struct {
	dim int
}

func newHashProvider(dim int) *hashProvider {
	if dim <= 0 {
		dim = 384
	}
	return &hashProvider{dim: dim}
}

// Embed 对文本进行分词、特征聚合及 L2 归一化，输出固定维度向量
func (p *hashProvider) Embed(text string) ([]float32, error) {
	text = strings.TrimSpace(text)
	vec := make([]float32, p.dim)
	if text == "" {
		return vec, nil
	}

	tokens := tokenize(text)
	if len(tokens) == 0 {
		return vec, nil
	}

	// 特征映射与 mean pooling（均值池化），最多取前 MaxHashTokens 个 token
	const maxHashTokens = 128
	for pos, tok := range tokens {
		if pos >= maxHashTokens {
			break
		}
		hash := fnv1aHash(tok)
		for d := 0; d < p.dim; d++ {
			phase := float64(hash^(uint64(d)*2654435761)) + float64(pos)*0.01
			vec[d] += float32(math.Sin(phase))
		}
	}
	count := float32(min(len(tokens), maxHashTokens))
	for i := range vec {
		vec[i] /= count
	}

	l2Normalize(vec)
	return vec, nil
}

// EmbedBatch 批量文本编码
func (p *hashProvider) EmbedBatch(texts []string) ([][]float32, error) {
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

func (p *hashProvider) Dimension() int { return p.dim }

func (p *hashProvider) Backend() string { return "hash" }

// fnv1aHash 快速字符串散列
func fnv1aHash(s string) uint64 {
	var h uint64 = 14695981039346656037
	for i := 0; i < len(s); i++ {
		h ^= uint64(s[i])
		h *= 1099511628211
	}
	return h
}
