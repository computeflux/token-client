package semanticrouter

// 共享类型与工具：画像路由（ProfileClassifier）使用的公共定义。

// DefaultThreshold 未配置阈值时的默认命中阈值。
const DefaultThreshold = 0.25

// defaultMarginThreshold 无配置时的「近似同分」窗口：最优与次优得分差距
// 在该窗口内视为同分，交由难度档位/绑定顺序决胜（不再拒绝命中）。
const defaultMarginThreshold = 0.08

// TargetClassifier 语义目标分类器：输入用户消息，输出要选中的目标模型名。
// 上层在「画像路由」与未来的其他分类器之间可互换（同一 Classify 签名）。
type TargetClassifier interface {
	Classify(text string) Decision
}

// Decision 分类结果。
type Decision struct {
	Route     string  // 命中的模型名；空 = 未命中
	Score     float64 // 原型库加权得分（0~1）
	Margin    float64 // 最优与次优得分差距（置信度）
	Threshold float64 // 命中阈值（用于展示与调试）
	Reason    string  // "profile" | "below_threshold" | ""
}

// bestScoredName 返回得分最高的模型名（同分按字母序，确定性）。
func bestScoredName(scores map[string]prototypeBankScore) (string, float64) {
	if len(scores) == 0 {
		return "", 0
	}
	names := make([]string, 0, len(scores))
	for name := range scores {
		names = append(names, name)
	}
	sortStrings(names)
	bestName := ""
	bestScore := 0.0
	for _, name := range names {
		score := scores[name].Score
		if bestName == "" || score > bestScore {
			bestName = name
			bestScore = score
		}
	}
	return bestName, bestScore
}

func sortStrings(s []string) {
	for i := 1; i < len(s); i++ {
		for j := i; j > 0 && s[j] < s[j-1]; j-- {
			s[j], s[j-1] = s[j-1], s[j]
		}
	}
}

// embedExemplars 用 provider 编码示例文本；实现 Batcher 时一次批量请求，否则逐个编码。
func embedExemplars(provider Provider, batcher Batcher, texts []string) ([]prototypeExample, error) {
	if len(texts) == 0 {
		return nil, nil
	}
	var embs [][]float32
	var err error
	if batcher != nil {
		embs, err = batcher.EmbedBatch(texts)
	} else {
		embs = make([][]float32, len(texts))
		for i, text := range texts {
			embs[i], err = provider.Embed(text)
			if err != nil {
				return nil, err
			}
		}
	}
	if err != nil {
		return nil, err
	}
	examples := make([]prototypeExample, 0, len(texts))
	for i, text := range texts {
		if i >= len(embs) || len(embs[i]) == 0 {
			continue
		}
		examples = append(examples, prototypeExample{Key: text, Text: text, Embedding: embs[i]})
	}
	return examples, nil
}
