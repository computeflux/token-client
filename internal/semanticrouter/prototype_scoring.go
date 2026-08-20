package semanticrouter

import "sort"

// 以下文件从 vllm-project/semantic-router（Apache-2.0）移植：
//   - pkg/classification/prototype_scoring.go
//   - pkg/config/prototype_scoring_config.go（仅需要的类型与默认值）
// 移植时仅将 config.PrototypeScoringConfig 就地声明，未改动算法。

// PrototypeScoringConfig 控制原型库构建与打分参数。
// 默认值与 vllm 官方一致：Enabled=true、聚类阈值 0.9、最多 8 个原型、
// BestWeight=0.75、TopM=2。
type PrototypeScoringConfig struct {
	Enabled                    *bool   `json:"enabled,omitempty"`
	ClusterSimilarityThreshold float32 `json:"cluster_similarity_threshold,omitempty"`
	MaxPrototypes              int     `json:"max_prototypes,omitempty"`
	BestWeight                 float32 `json:"best_weight,omitempty"`
	TopM                       int     `json:"top_m,omitempty"`
	MarginThreshold            float32 `json:"margin_threshold,omitempty"`
}

// WithDefaults 返回补齐默认值后的配置。
func (c PrototypeScoringConfig) WithDefaults() PrototypeScoringConfig {
	result := c
	if result.Enabled == nil {
		enabled := true
		result.Enabled = &enabled
	}
	if result.ClusterSimilarityThreshold <= 0 {
		result.ClusterSimilarityThreshold = 0.9
	}
	if result.MaxPrototypes <= 0 {
		result.MaxPrototypes = 8
	}
	if result.BestWeight <= 0 {
		result.BestWeight = 0.75
	}
	if result.BestWeight > 1 {
		result.BestWeight = 1
	}
	if result.TopM <= 0 {
		result.TopM = 2
	}
	if result.MarginThreshold < 0 {
		result.MarginThreshold = 0
	}
	return result
}

// IsEnabled 是否启用原型聚类压缩。
func (c PrototypeScoringConfig) IsEnabled() bool {
	result := c.WithDefaults()
	return result.Enabled != nil && *result.Enabled
}

// prototypeBankScore 一个原型库的打分结果。
type prototypeBankScore struct {
	Score          float64 // 加权得分：BestWeight*best + (1-BestWeight)*support
	Best           float64 // 与最优原型/示例的相似度
	Support        float64 // 与 TopM 个原型的平均相似度
	PrototypeCount int
}

type prototypeScoreOptions struct {
	BestWeight float64
	TopM       int
}

func defaultPrototypeScoreOptions(cfg PrototypeScoringConfig) prototypeScoreOptions {
	resolved := cfg.WithDefaults()
	return prototypeScoreOptions{
		BestWeight: float64(resolved.BestWeight),
		TopM:       resolved.TopM,
	}
}

// score 用查询向量对一个原型库打分（vllm prototype_scoring.go 原样移植）。
func (b *prototypeBank) score(queryEmbedding []float32, options prototypeScoreOptions) prototypeBankScore {
	if b == nil || len(b.prototypes) == 0 {
		return prototypeBankScore{}
	}

	similarities := make([]float64, 0, len(b.prototypes))
	for _, prototype := range b.prototypes {
		similarities = append(similarities, cosineSimilarity(queryEmbedding, prototype.Embedding))
	}
	sort.Slice(similarities, func(i, j int) bool { return similarities[i] > similarities[j] })

	best := similarities[0]
	topM := options.TopM
	if topM <= 0 || topM > len(similarities) {
		topM = len(similarities)
	}

	support := 0.0
	for _, similarity := range similarities[:topM] {
		support += similarity
	}
	support /= float64(topM)

	bestWeight := options.BestWeight
	if bestWeight < 0 {
		bestWeight = 0
	}
	if bestWeight > 1 {
		bestWeight = 1
	}

	return prototypeBankScore{
		Score:          bestWeight*best + (1-bestWeight)*support,
		Best:           best,
		Support:        support,
		PrototypeCount: len(b.prototypes),
	}
}
