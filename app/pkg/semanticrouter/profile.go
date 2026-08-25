package semanticrouter

import (
	"strings"
)

// ── 路由画像（Profile）：难度 × 专长 两维判定 ────────────────
// 每个绑定模型配置一个「画像」：
//   - Complexity  承接难度（easy/medium/hard，多选）；查询难度不在范围内的模型不参与
//   - Capabilities 专长标签（多选）；与内置标签示例句做相似度匹配，选出"适合的模型"
//   - Examples    额外自定义示例话语（可选，作为专长原型的补充）
//
// 判定 = 难度过滤 → 专长相似度打分 → 阈值 + 差距检查。

// 难度档位（DifficultyClassifier 判定的三档）
const (
	TierEasy   = "easy"
	TierMedium = "medium"
	TierHard   = "hard"
)

// CapabilityPreset 专长标签的语义描述、内置示例话语与强信号关键词。
// Descriptor/Examples 作为嵌入原型语料；Keywords 是「词面命中」的强信号词，
// 查询中出现即给该标签对应的模型加分——弥补 MiniLM 对中文专长区分度弱的问题。
type CapabilityPreset struct {
	ID         string   // 稳定 ID：code / tech-design / test / writing / image / video / web-search
	Label      string   // 展示名（中文，前端另有 i18n）
	Descriptor string   // 标签的一句话描述（原型语料之一）
	Examples   []string // 典型请求示例（中英双语）
	Keywords   []string // 强信号关键词：词面命中即强指向该专长
}

// CapabilityPresets 内置专长标签注册表。
func CapabilityPresets() map[string]CapabilityPreset {
	return map[string]CapabilityPreset{
		"code": {
			ID:         "code",
			Label:      "编程",
			Descriptor: "编程写代码，实现功能，修复 bug，代码审查与优化，算法与数据结构，编写单元测试外的开发任务",
			Keywords:   []string{"代码", "编程", "函数", "接口实现", "报错", "bug", "编译", "重构", "debug", "算法", "优化代码", "实现功能"},
			Examples: []string{
				"用 Go 写一个带超时的 HTTP 客户端",
				"Write a Rust function that merges two sorted arrays",
				"实现一个 LRU 缓存，要求线程安全",
				"Explain why this code leaks memory and fix it",
				"帮我 review 这段代码的问题并给出修复",
			},
		},
		"tech-design": {
			ID:         "tech-design",
			Label:      "技术方案",
			Descriptor: "技术方案设计，系统架构，技术选型，设计方案评审，权衡与取舍，架构决策",
			Keywords:   []string{"方案", "设计", "架构", "选型", "评审", "权衡", "规划", "架构设计", "系统设计", "技术选型", "技术方案"},
			Examples: []string{
				"设计一个跨地域高可用的分布式系统架构",
				"Design a multi-tenant SaaS auth & authorization architecture",
				"给微服务网关设计限流、熔断与灰度发布策略",
				"设计一个数据库在线迁移工具，不丢数据",
				"Propose an architectural fix with reasoning for this production traceback",
			},
		},
		"test": {
			ID:         "test",
			Label:      "测试",
			Descriptor: "软件测试，单元测试，集成测试，测试用例设计，压力测试，质量保障",
			Keywords:   []string{"测试", "测试用例", "单测", "集成测试", "压力测试", "converage", "qa", "用例"},
			Examples: []string{
				"为这个函数编写单元测试，覆盖边界情况",
				"Write table-driven tests for this parser",
				"设计这个接口的集成测试用例",
				"帮我写压力测试脚本验证并发安全",
				"Generate test cases for edge cases of this API",
			},
		},
		"writing": {
			ID:         "writing",
			Label:      "写作",
			Descriptor: "写作，文案，改写润色，创作，诗歌小说，宣传文案，内容创作，翻译润色",
			Keywords:   []string{"文案", "润色", "诗", "小说", "宣传", "标题", "改写", "作文", "故事", "诗歌", "散文", "公众号"},
			Examples: []string{
				"写一首关于秋天的短诗",
				"帮我把这段文案改得更正式一些",
				"Write a product launch announcement",
				"帮我润色这份自我介绍",
				"改写这段代码注释，语气更专业",
			},
		},
		"image": {
			ID:         "image",
			Label:      "生成图片",
			Descriptor: "生成图片，绘图，插画，海报，壁纸，logo，视觉设计，图像生成",
			Keywords:   []string{"图片", "画", "海报", "壁纸", "logo", "插画", "插图", "图像", "绘图", "示意图"},
			Examples: []string{
				"画一幅赛博朋克风格的城市夜景",
				"Generate a logo for a coffee brand, minimal style",
				"帮我生成一张产品宣传海报图",
				"Create an illustration of a cat astronaut",
				"生成一张适合做壁纸的抽象艺术图",
			},
		},
		"video": {
			ID:         "video",
			Label:      "生成视频",
			Descriptor: "生成视频，视频制作，短视频，动画，视频生成",
			Keywords:   []string{"视频", "动画", "短片", "视频生成", "逐帧", "剪辑"},
			Examples: []string{
				"生成一段 10 秒的产品演示视频",
				"Create a short animated video of a bouncing ball",
				"帮我做一个文字转视频的宣传短片",
				"Generate a video of a sunset over the ocean",
			},
		},
		"web-search": {
			ID:         "web-search",
			Label:      "联网查询",
			Descriptor: "联网搜索，实时信息，最新动态，天气，新闻，查资料，网页检索",
			Keywords:   []string{"搜索", "查一下", "查询", "联网", "实时", "最新", "新闻", "天气", "搜", "资料"},
			Examples: []string{
				"搜索最新的 Go 版本发布说明",
				"查一下今天北京天气怎么样",
				"Find the latest papers on vector databases",
				"联网查一下这个包的 license",
				"查询最近的新闻：AI 芯片市场动态",
			},
		},
	}
}

// FindCapability 按 ID 查找专长标签。
func FindCapability(id string) (CapabilityPreset, bool) {
	p, ok := CapabilityPresets()[id]
	return p, ok
}

// CapabilityIDs 返回全部专长标签 ID（顺序稳定，前端展示用）。
func CapabilityIDs() []string {
	order := []string{"code", "tech-design", "test", "writing", "image", "video", "web-search"}
	return order
}

// ── ProfileClassifier：难度×专长 两维分类器 ──────────────────

// ModelProfile 一个绑定模型的画像。
type ModelProfile struct {
	Model        string   // 目标模型名（带厂商前缀）
	Capabilities []string // 专长标签 ID（空 = 只按 Examples 匹配）
	Complexity   []string // 承接难度（空 = 全部档位都承接）
	Examples     []string // 用户自定义示例（可选，补充原型语料）
}

// ProfileClassifier 用嵌入向量 + 难度知识库 + 专长原型库做两维判定。
type ProfileClassifier struct {
	provider Provider
	diff     *DifficultyClassifier // 难度判定（hard/easy 知识库）

	models    []string                   // 全部候选（按绑定顺序）
	modelCaps map[string][]string        // model -> 专长标签（关键词加分用）
	matching  map[string]bool            // model -> 是否参与难度过滤（有 Complexity 配置才过滤）
	accepted  map[string]map[string]bool // model -> 接受的难度档位集合
	banks     map[string]*prototypeBank  // model -> 专长原型库
	threshold float64
	scoring   PrototypeScoringConfig
}

// NewProfileClassifier 构建画像分类器。threshold<=0 时使用默认阈值。
func NewProfileClassifier(provider Provider, profiles []ModelProfile, threshold float64) *ProfileClassifier {
	batcher, _ := provider.(Batcher)
	scoring := PrototypeScoringConfig{}

	c := &ProfileClassifier{
		provider:  provider,
		diff:      NewDifficultyClassifier(DefaultDifficultyRules(), provider),
		accepted:  make(map[string]map[string]bool, len(profiles)),
		banks:     make(map[string]*prototypeBank, len(profiles)),
		threshold: threshold,
		scoring:   scoring,
	}
	if c.threshold <= 0 {
		c.threshold = DefaultThreshold
	}

	capPools := CapabilityPresets()
	var corpus []string // 词法降级时的语料
	for _, p := range profiles {
		p.Model = strings.TrimSpace(p.Model)
		if p.Model == "" {
			continue
		}
		c.models = append(c.models, p.Model)
		c.modelCaps = setList(c.modelCaps, p.Model, p.Capabilities)

		// 难度过滤集：有配置才过滤；默认全档位
		if len(p.Complexity) > 0 {
			c.matching = setTrue(c.matching, p.Model)
			c.accepted[p.Model] = make(map[string]bool, len(p.Complexity))
			for _, tier := range p.Complexity {
				switch tier {
				case TierEasy, TierMedium, TierHard:
					c.accepted[p.Model][tier] = true
				}
			}
		}

		// 专长原型语料：标签描述 + 内置示例 + 用户示例
		texts := profileUtterances(p, capPools)
		texts = cleanStrings(texts)
		corpus = append(corpus, texts...)

		exs, err := embedExemplars(provider, batcher, texts)
		if err != nil {
			exs = nil
		}
		c.banks[p.Model] = newPrototypeBank(exs, scoring)
	}

	// 词法降级：无嵌入 Provider 时从全语料推词表
	if provider == nil && len(corpus) > 0 {
		c.provider = newLexicalProvider(corpus)
		c.diff = NewDifficultyClassifier(DefaultDifficultyRules(), c.provider)
		for _, p := range profiles {
			exs, _ := embedExemplars(c.provider, nil, cleanStrings(profileUtterances(p, capPools)))
			c.banks[p.Model] = newPrototypeBank(exs, scoring)
		}
	}
	return c
}

// tierRank 难度档位 → 有序数值（easy=0/medium=1/hard=2），用于难度距离计算。
func tierRank(tier string) int {
	switch tier {
	case TierEasy:
		return 0
	case TierHard:
		return 2
	default:
		return 1
	}
}

func abs(n int) int {
	if n < 0 {
		return -n
	}
	return n
}

func absF(n float64) float64 {
	if n < 0 {
		return -n
	}
	return n
}

func clamp01(v float64) float64 {
	if v < 0 {
		return 0
	}
	if v > 1 {
		return 1
	}
	return v
}

// profileUtterances 模型的专长原型语料：标签描述 + 标签内置示例 + 用户自定义示例。
func profileUtterances(p ModelProfile, pools map[string]CapabilityPreset) []string {
	var texts []string
	for _, capID := range p.Capabilities {
		if preset, ok := pools[capID]; ok {
			texts = append(texts, preset.Descriptor)
			texts = append(texts, preset.Examples...)
		}
	}
	texts = append(texts, p.Examples...)
	return texts
}

func setTrue(m map[string]bool, k string) map[string]bool {
	if m == nil {
		m = make(map[string]bool)
	}
	m[k] = true
	return m
}

func setList(m map[string][]string, k string, v []string) map[string][]string {
	if m == nil {
		m = make(map[string][]string)
	}
	m[k] = v
	return m
}

// Classify 两维判定：难度过滤 → 专长打分 → 阈值与差距。
// capabilityKeywordBonus 查询命中各模型所有专长标签的强信号词 → 规则加分。
// 命中 1 词 +0.12，命中 ≥2 词 +0.2（该标签已高度确定）。
func (c *ProfileClassifier) capabilityKeywordBonus(text string) map[string]float64 {
	bonus := make(map[string]float64, len(c.models))
	if len(text) == 0 {
		return bonus
	}
	lower := strings.ToLower(text)
	pools := CapabilityPresets()
	for _, m := range c.models {
		caps := c.modelCaps[m]
		if len(caps) == 0 {
			continue
		}
		hits := 0
		for _, capID := range caps {
			if preset, ok := pools[capID]; ok {
				for _, kw := range preset.Keywords {
					if kw != "" && strings.Contains(lower, kw) {
						hits++
					}
				}
			}
		}
		if hits >= 2 {
			bonus[m] = 0.20
		} else if hits == 1 {
			bonus[m] = 0.12
		}
	}
	return bonus
}

// scoredModel 一个模型在一次查询中的完整打分（供 Classify 决胜与 ScoreAll 展示）。
type scoredModel struct {
	total float64            // 综合分 = 专长分 × 难度适配 + 关键词规则分（决胜用）
	raw   prototypeBankScore // 原始专长分（展示用：相似度）
	match float64            // 难度适配系数（0~1）
	bonus float64            // 专长关键词规则加分
}

// Classify 两维判定：难度适配 + 专长打分 → 命中最高综合分的模型。
// 决胜顺序：① 综合分最高；② 同分（含 margin 不足的近似同分）时按模型承接档位
// 最高值降序——用户明确配置了难度层级，同专长时宁选更高级模型；
// ③ 仍相同按绑定顺序（先绑定的优先）。
// 只要最高分达到阈值就命中（不再用 margin 门槛拒绝——用户期望「每个模型都跑
// 匹配、选最高分的那个」，margin 仅作展示与调试信息）。
func (c *ProfileClassifier) Classify(text string) Decision {
	text = strings.TrimSpace(text)
	if text == "" || c.provider == nil || len(c.models) == 0 {
		return Decision{}
	}
	difficulty, _, scored := c.scoreAll(text)
	if len(scored) == 0 {
		return Decision{}
	}

	bestName, bestScore, _ := c.pickBest(scored)
	if bestName == "" {
		return Decision{Score: bestScore, Threshold: c.threshold, Reason: "below_threshold"}
	}
	// 难度有强信号（明确 easy/hard）→ 信任判定，直接路由（用户期望所有请求
	// 都能选中模型）；难度模糊（medium）→ 最高分须达到阈值，避免乱选。
	if difficulty == TierMedium && bestScore < c.threshold {
		return Decision{Score: bestScore, Threshold: c.threshold, Reason: "below_threshold"}
	}
	margin := 0.0
	for name, s := range scored {
		if name != bestName && s.total > margin {
			margin = s.total
		}
	}
	return Decision{
		Route:     bestName,
		Score:     bestScore,
		Margin:    bestScore - margin,
		Threshold: c.threshold,
		Reason:    "profile",
	}
}

// ScoreDetails 一个模型在一次测试查询中的得分详情（前端「试一试」展示用）。
type ScoreDetails struct {
	Model      string  `json:"model"`
	Score      float64 `json:"score"`      // 综合分（专长×难度适配 + 关键词加分）
	Similarity float64 `json:"similarity"` // 专长原型相似度（未乘难度适配、未加关键词）
	Bonus      float64 `json:"bonus"`      // 关键词规则加分
	Fit        float64 `json:"fit"`        // 难度适配系数（0~1）
}

// ScoreAllBreakdown 一次测试查询的全量打分结果。
type ScoreAllBreakdown struct {
	Difficulty string         `json:"difficulty"` // easy/medium/hard
	Confidence float64        `json:"confidence"`
	Threshold  float64        `json:"threshold"`
	Scores     []ScoreDetails `json:"scores"` // 按综合分降序
}

// ScoreAll 返回测试查询对每个候选模型的打分明细（按综合分降序）。
func (c *ProfileClassifier) ScoreAll(text string) ScoreAllBreakdown {
	text = strings.TrimSpace(text)
	b := ScoreAllBreakdown{Threshold: c.threshold}
	if text == "" || c.provider == nil || len(c.models) == 0 {
		return b
	}
	difficulty, confidence, scored := c.scoreAll(text)
	b.Difficulty = difficulty
	b.Confidence = confidence
	list := make([]ScoreDetails, 0, len(scored))
	for m, sm := range scored {
		list = append(list, ScoreDetails{
			Model:      m,
			Score:      sm.total,
			Similarity: sm.raw.Best,
			Bonus:      sm.bonus,
			Fit:        sm.match,
		})
	}
	sortDetails(list)
	b.Scores = list
	return b
}

// sortDetails 按综合分降序（stable，同分保持绑定顺序）。
func sortDetails(list []ScoreDetails) {
	for i := 1; i < len(list); i++ {
		for j := i; j > 0 && list[j].Score > list[j-1].Score; j-- {
			list[j], list[j-1] = list[j-1], list[j]
		}
	}
}

// scoreAll 计算查询对每个模型的综合分（难度判定 + 专长相似度 × 难度适配 + 关键词加分）。
func (c *ProfileClassifier) scoreAll(text string) (difficulty string, confidence float64, scored map[string]scoredModel) {
	emb, err := c.provider.Embed(text)
	if err != nil || len(emb) == 0 {
		return "", 0, nil
	}

	// 1) 难度倾向：三档置信度（hard/easy margin + |margin| 置信度），
	//    置信度低时 difficulty=medium（不倾向任何一端）。
	difficulty = TierMedium
	confidence = 0.0
	if results := c.diff.Classify(text); len(results) > 0 {
		r := results[0]
		difficulty = r.Difficulty
		confidence = clamp01(r.Confidence / 0.6) // 60% 置信度即视为强信号
	}
	queryTier := float64(tierRank(difficulty)) // 0/1/2

	// 2) 综合分 = 专长分 × 难度适配度 + 专长关键词规则分
	//    - 难度适配度：查询难度与承接档位距离越小越接近 1；
	//      置信度低（模糊）时只部分插回中性（保留 1 - 0.2*dist 的下限），
	//      避免同专长模型在难度信号弱时完全平分。
	//    - 专长关键词：查询命中标签强信号词时给该模型加分，弥补 MiniLM 中文区分度。
	opts := defaultPrototypeScoreOptions(c.scoring)
	kwBonus := c.capabilityKeywordBonus(text)
	scored = make(map[string]scoredModel, len(c.models))
	for _, m := range c.models {
		dist := 0.0
		if accepted, has := c.accepted[m]; has {
			// 与模型最接近的承接档位的等级距离
			best := 2.0
			for tier := range accepted {
				if q := absF(float64(tierRank(tier)) - queryTier); q < best {
					best = q
				}
			}
			dist = best
		} // 未配置难度 = 全接，dist=0

		// 难度匹配分：距离 0→1.0，距离 1→0.5，距离 2→0.15；
		// 置信度缩放但不完全抹平：模糊时保留 0.6~1.0 的幅度（1 档仍差 0.16倍）
		matchRaw := 1.0 - 0.425*dist
		match := 1 - (1-matchRaw)*confidence

		raw := c.banks[m].score(emb, opts)
		total := raw.Score*match + kwBonus[m]
		scored[m] = scoredModel{total: total, raw: raw, match: match, bonus: kwBonus[m]}
	}
	return difficulty, confidence, scored
}

// pickBest 决胜：最高分唯一且与次高分差超过门槛 → 直接返回；
// 最高分并列（或分差在门槛内，近似同分）→ 在候选集合内按「承接档位最高值」
// 降序选（用户配置的难度层级，宁给强模型），仍同则按绑定顺序（c.models 顺序，
// 同等于 priority）。无论 margin 多小都给出一个确定命中（不再拒绝）。
func (c *ProfileClassifier) pickBest(scored map[string]scoredModel) (name string, score float64, tied bool) {
	best := 0.0
	for _, s := range scored {
		if s.total > best {
			best = s.total
		}
	}
	marginThr := float64(c.scoring.WithDefaults().MarginThreshold)
	if marginThr <= 0 {
		marginThr = defaultMarginThreshold
	}
	// 候选集合：与最高分差距在门槛内的模型（含并列）
	var candidates []string
	for m, s := range scored {
		if best-s.total <= marginThr+1e-9 {
			candidates = append(candidates, m)
		}
	}
	if len(candidates) == 0 {
		return "", 0, false
	}
	if len(candidates) == 1 {
		return candidates[0], best, false
	}
	// 近似同分：先按承接档位最高值降序（用户配置难度时宁给强模型）；
	// 档位相同（含都未配置=全接）时按绑定顺序取最先（用户可控的隐式优先级，
	// 与 PriorityPolicy「排前面优先」一致），而不是 map 随机序。
	maxTier := func(m string) int {
		if accepted, has := c.accepted[m]; has {
			mx := -1
			for tier := range accepted {
				if r := tierRank(tier); r > mx {
					mx = r
				}
			}
			return mx
		}
		return 2 // 未配置难度视为全接（含 hard），最高
	}
	orderOf := func(m string) int {
		for i, mm := range c.models {
			if mm == m {
				return i
			}
		}
		return len(c.models)
	}
	winner := candidates[0]
	for _, m := range candidates[1:] {
		if maxTier(m) > maxTier(winner) ||
			(maxTier(m) == maxTier(winner) && orderOf(m) < orderOf(winner)) {
			winner = m
		}
	}
	return winner, best, true
}
