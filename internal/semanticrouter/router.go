// Package semanticrouter 提供纯 Go、零外部依赖的离线语义路由。
//
// 算法与 vllm-project/semantic-router 的核心一致（Apache-2.0 移植）：
// 每条路由配置一组「示例话语」，经 Provider 编码为向量后构建原型库
// （PrototypeBank，可选聚类压缩），查询时用「最优 + 支持度」加权打分并给出
// 与次优的 margin 置信度，低于阈值判为未命中。
//
// Backend 可插拔：默认 LexicalProvider（n-gram TF-IDF，完全离线、确定性）；
// 将来可无损替换为本地 ONNX 或远端 OpenAI 兼容 embedding（见 Provider）。
package semanticrouter

import (
	"strings"
	"sync"
)

// DefaultThreshold 未配置阈值时的默认命中阈值。
const DefaultThreshold = 0.25

// RouteDoc 一条路由的语义配置。
type RouteDoc struct {
	Name      string   // 路由名（与智能路由入口一致）
	Examples  []string // 示例话语：触发该路由的典型用户消息
	Threshold float64  // 0~1 命中阈值，0 = 使用 DefaultThreshold
	Keywords  []string // 硬性关键词（可选）：命中即强制选该路由
	Provider  Provider // 该路由专用的编码后端；nil = 使用 Router 默认后端（词法）
}

// Decision 分类结果。
type Decision struct {
	Route     string  // 命中的路由名；空 = 未命中
	Score     float64 // 原型库加权得分（0~1）
	Margin    float64 // 最优与次优得分差距（置信度）
	Threshold float64 // 命中路由的阈值（用于展示与调试）
	Reason    string  // "similarity" | "keyword" | "below_threshold" | ""
}

// Router 语义路由分类器（对标 vllm 的 KnowledgeBaseClassifier，面向本项目的简化形态）。
// 索引构建完成后为只读结构，Classify 可被并发调用。
type Router struct {
	mu              sync.RWMutex
	defaultProvider Provider                  // 路由未指定后端时的默认值；nil = 内置词法
	docsSource      []RouteDoc                // 最近一次路由配置（供 SetProvider 重建）
	routes          map[string]RouteDoc       // name -> 路由（关键词 + 阈值）
	banks           map[string]*prototypeBank // name -> 示例原型库（用该路由自己的后端构建）
	providers       map[string]Provider       // name -> 该路由实际使用的后端
	scoring         PrototypeScoringConfig
}

// defaultMarginThreshold 词法后端的默认最小 margin（最优 - 次优）。
// vllm 生产路由器默认 MarginThreshold=0，因它有 rule/projection/LLM 等多层信号兜底；
// 精简词法版用 margin 挡掉「共享高频虚词导致的虚假匹配」，故给非零默认。
const defaultMarginThreshold = 0.15

// New 从路由文档构建语义索引（使用内置词法 Provider）。
func New(docs []RouteDoc) *Router {
	return NewWithProvider(docs, nil)
}

// NewWithProvider 使用指定 Provider 作为默认后端构建语义索引；
// provider 为 nil 时默认后端为内置词法。单个路由仍可通过 RouteDoc.Provider 覆盖。
func NewWithProvider(docs []RouteDoc, provider Provider) *Router {
	r := &Router{
		scoring:         PrototypeScoringConfig{MarginThreshold: defaultMarginThreshold},
		defaultProvider: provider,
	}
	r.Update(docs)
	return r
}

// SetProvider 更换默认后端（未指定后端的路由生效），并重建索引。
func (r *Router) SetProvider(p Provider) {
	r.mu.Lock()
	r.defaultProvider = p
	r.mu.Unlock()
	r.rebuild()
}

// Update 用新的路由文档重建索引（路由增删或示例话语变更时调用）。
func (r *Router) Update(docs []RouteDoc) {
	r.mu.Lock()
	r.docsSource = append([]RouteDoc(nil), docs...)
	r.mu.Unlock()
	r.rebuild()
}

// rebuild 使用当前路由配置与各自后端重建原型库索引。
// 每条路由用自己的 Provider（RouteDoc.Provider，否则默认后端，再否则内置词法）编码示例；
// 所有走词法后端的路由共享一个词法 Provider（其词表 / IDF 由这些路由的语料联合推得）。
func (r *Router) rebuild() {
	r.mu.RLock()
	docs := r.docsSource
	defaultP := r.defaultProvider
	r.mu.RUnlock()

	cleaned := make([]RouteDoc, 0, len(docs))
	routeExemplars := make(map[string][]string, len(docs))
	lexicalRoutes := make([]string, 0, len(docs))
	for _, d := range docs {
		d.Name = strings.TrimSpace(d.Name)
		if d.Name == "" {
			continue
		}
		d.Examples = cleanStrings(d.Examples)
		d.Keywords = cleanStrings(d.Keywords)
		if d.Threshold <= 0 {
			d.Threshold = DefaultThreshold
		}
		if d.Threshold > 1 {
			d.Threshold = 1
		}
		cleaned = append(cleaned, d)

		exs := append([]string(nil), d.Examples...)
		exs = append(exs, d.Name) // 隐式示例：路由名本身，短查询无示例时也能命中
		routeExemplars[d.Name] = exs
		if d.Provider == nil && defaultP == nil {
			lexicalRoutes = append(lexicalRoutes, d.Name)
		}
	}

	// 解析每路由后端，并为词法路由建共享词法 Provider
	resolved := make(map[string]Provider, len(cleaned))
	for _, d := range cleaned {
		switch {
		case d.Provider != nil:
			resolved[d.Name] = d.Provider
		case defaultP != nil:
			resolved[d.Name] = defaultP
		default:
			resolved[d.Name] = nil // 词法组，稍后统一赋值
		}
	}
	if len(lexicalRoutes) > 0 {
		var corpus []string
		for _, n := range lexicalRoutes {
			corpus = append(corpus, routeExemplars[n]...)
		}
		shared := newLexicalProvider(corpus)
		for _, n := range lexicalRoutes {
			resolved[n] = shared
		}
	}

	scoring := r.scoring
	// 编码示例（网络 Provider 的场景在锁外分批进行，不阻塞并发分类）
	banks := make(map[string]*prototypeBank, len(cleaned))
	for _, d := range cleaned {
		provider := resolved[d.Name]
		batcher, _ := provider.(Batcher)
		examples, err := embedExemplars(provider, batcher, routeExemplars[d.Name])
		if err != nil {
			// 编码失败（后端不可用等）：该路由退化为空库（后续查询不会命中它）
			examples = nil
		}
		banks[d.Name] = newPrototypeBank(examples, scoring)
	}

	routes := make(map[string]RouteDoc, len(cleaned))
	for _, d := range cleaned {
		routes[d.Name] = d
	}

	r.mu.Lock()
	r.routes = routes
	r.banks = banks
	r.providers = resolved
	r.mu.Unlock()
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

// RouteNames 返回全部已配置语义的路由名（排序稳定，按字母序）。
func (r *Router) RouteNames() []string {
	r.mu.RLock()
	defer r.mu.RUnlock()
	names := make([]string, 0, len(r.routes))
	for name := range r.routes {
		names = append(names, name)
	}
	sortStrings(names)
	return names
}

// Classify 对用户消息分类，返回最相似且达到阈值的路由。
// 未命中时 Decision.Route 为空字符串。
func (r *Router) Classify(text string) Decision {
	text = strings.TrimSpace(text)
	if text == "" {
		return Decision{}
	}

	r.mu.RLock()
	routes := r.routes
	banks := r.banks
	providers := r.providers
	scoring := r.scoring
	r.mu.RUnlock()
	opts := defaultPrototypeScoreOptions(scoring)

	// 硬性关键词规则：命中即强制选中该路由
	for name, rd := range routes {
		for _, kw := range rd.Keywords {
			if containsPhrase(text, kw) {
				return Decision{Route: name, Score: 1, Threshold: rd.Threshold, Reason: "keyword"}
			}
		}
	}

	// 按后端实例分组：同一 Provider 只编码一次查询，避免重复请求
	type providerGroup struct {
		provider Provider
		names    []string
	}
	groupByName := make(map[interface{}]*providerGroup, len(routes))
	var groups []*providerGroup
	for name := range routes {
		p := providers[name]
		g := groupByName[backendKey(p)]
		if g == nil {
			g = &providerGroup{provider: p}
			groupByName[backendKey(p)] = g
			groups = append(groups, g)
		}
		g.names = append(g.names, name)
	}

	scores := make(map[string]prototypeBankScore, len(banks))
	for _, g := range groups {
		if g.provider == nil {
			continue
		}
		queryEmb, err := g.provider.Embed(text)
		if err != nil || len(queryEmb) == 0 {
			continue // 该后端不可用时，其路由得 0 分（自然不命中）
		}
		for _, name := range g.names {
			if bank, ok := banks[name]; ok {
				scores[name] = bank.score(queryEmb, opts)
			}
		}
	}

	bestName, bestScore := bestScoredName(scores)
	if bestName == "" {
		return Decision{}
	}
	runnerUp := 0.0
	for name, s := range scores {
		if name == bestName {
			continue
		}
		if s.Score > runnerUp {
			runnerUp = s.Score
		}
	}
	margin := bestScore - runnerUp
	thr := routes[bestName].Threshold
	marginThr := float64(scoring.WithDefaults().MarginThreshold)
	if bestScore < thr || margin < marginThr {
		reason := "below_threshold"
		if bestScore >= thr {
			// 达到阈值但与其他路由太接近 → 视为歧义，避免误路由
			reason = "low_margin"
		}
		return Decision{Route: "", Score: bestScore, Margin: margin, Threshold: thr, Reason: reason}
	}
	return Decision{Route: bestName, Score: bestScore, Margin: margin, Threshold: thr, Reason: "similarity"}
}

// bestScoredName 返回得分最高的路由名（同分按字母序，确定性）。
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

// containsPhrase 判断 query 是否包含关键词。
// 含 CJK 的关键词做普通子串匹配；纯拉丁关键词要求词边界（避免 "code" 命中 "encode"）。
func containsPhrase(query, phrase string) bool {
	q := strings.ToLower(query)
	p := strings.ToLower(strings.TrimSpace(phrase))
	if p == "" {
		return false
	}
	if hasCJK(p) {
		return strings.Contains(q, p)
	}
	idx := 0
	for {
		i := strings.Index(q[idx:], p)
		if i < 0 {
			return false
		}
		i += idx
		before := i == 0 || !isWordChar(rune(q[i-1]))
		after := i+len(p) >= len(q) || !isWordChar(rune(q[i+len(p)]))
		if before && after {
			return true
		}
		idx = i + len(p)
	}
}

func isWordChar(r rune) bool {
	return (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9')
}

// backendKey 把 Provider 归一为 map 键用于分组。
// 本项目内 Provider 均为指针类型（可比较）；接口零值时返回同一键 nil。
func backendKey(p Provider) interface{} {
	if p == nil {
		return (*openAIKeyPlaceholder)(nil)
	}
	return p
}

// openAIKeyPlaceholder 仅为 nil Provider 提供一个可比较的占位键。
type openAIKeyPlaceholder struct{}
