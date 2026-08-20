package semanticrouter

// cosineSimilarity 计算两个向量的余弦相似度。
//
// 约定传入向量为 L2 归一化（Provider 保证），此时余弦 = 点积。
// 与 vllm semantic-router 的 pkg/classification/embedding_classifier_scoring.go 一致。
func cosineSimilarity(a, b []float32) float64 {
	if len(a) == 0 || len(b) == 0 {
		return 0
	}
	minLen := len(a)
	if len(b) < minLen {
		minLen = len(b)
	}
	var dot float64
	for i := 0; i < minLen; i++ {
		dot += float64(a[i]) * float64(b[i])
	}
	return dot
}
