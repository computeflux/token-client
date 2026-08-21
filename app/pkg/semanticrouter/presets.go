package semanticrouter

import (
	"math"
	"strings"
)

// TargetClassifier 语义目标分类器：输入用户消息，输出要选中的目标模型名。
// 与 *Router 可互换（同一 Classify 签名），供上层在「示例相似度路由」与
// 「复杂度/意图预设路由」之间自由选择。
type TargetClassifier interface {
	Classify(text string) Decision
}

// ── ComplexityPresetID 复杂度预设 ───────────────────────────
// 对齐 vllm-project/semantic-router 的 ComplexityClassifier（Apache-2.0 移植）：
// 每个规则是一组「困难/简单」候选语句知识库，查询经嵌入后分别与 hard/easy
// 原型库对比，用语义 margin（hard−easy）判定难度。完全语义化、可扩展规则，
// 无需手写关键词，能覆盖任意查询。

// ComplexityPresetID 复杂度预设的稳定 ID（前端下拉与持久化共用）。
const ComplexityPresetID = "complexity"

// ComplexityRule 一条复杂度判定规则。
// Threshold：判定阈值（0~1）；signal > threshold → "hard"，< −threshold → "easy"，
// 否则 "medium"。Hard/Easy 为知识库候选语句（建议中英双语）。
type ComplexityRule struct {
	Name      string   `json:"name"`      // 规则名，如 "difficulty"
	Threshold float64  `json:"threshold"` // 判定阈值，0 = 默认 0.2
	Hard      []string `json:"hard"`      // 需要强模型的困难任务语句
	Easy      []string `json:"easy"`      // 便宜模型即可处理的简单语句
}

// ComplexityRuleResult 一条规则的判定结果（对齐 vllm complexity_rule_scoring）。
type ComplexityRuleResult struct {
	RuleName   string  // 规则名
	Difficulty string  // "hard" | "easy" | "medium"
	HardScore  float64 // 与困难原型库的加权相似度
	EasyScore  float64 // 与简单原型库的加权相似度
	Margin     float64 // HardScore − EasyScore
	Confidence float64 // |Margin|
}

// ComplexityClassifier 用嵌入向量 + hard/easy 原型库做对比判定（vllm 移植）。
// 构建时预计算候选语句嵌入；分类时编码查询并逐规则打分。
type ComplexityClassifier struct {
	rules        []ComplexityRule
	hardBanks    map[string]*prototypeBank
	easyBanks    map[string]*prototypeBank
	provider     Provider // 生效的编码后端（nil 时用基于候选语料的共享词法）
	prototypeCfg PrototypeScoringConfig
}

// NewComplexityClassifier 构建复杂度分类器。
// provider 为空时使用内置词法（从候选语料推词表/IDF，完全离线）。
func NewComplexityClassifier(rules []ComplexityRule, provider Provider) *ComplexityClassifier {
	// 规整规则
	cleaned := make([]ComplexityRule, 0, len(rules))
	var corpus []string
	for _, r := range rules {
		r.Name = strings.TrimSpace(r.Name)
		if r.Name == "" {
			continue
		}
		r.Hard = cleanStrings(r.Hard)
		r.Easy = cleanStrings(r.Easy)
		if len(r.Hard) == 0 || len(r.Easy) == 0 {
			continue
		}
		if r.Threshold <= 0 {
			r.Threshold = 0.2
		}
		if r.Threshold > 1 {
			r.Threshold = 1
		}
		cleaned = append(cleaned, r)
		corpus = append(corpus, r.Hard...)
		corpus = append(corpus, r.Easy...)
	}

	resolved := provider
	if resolved == nil && len(corpus) > 0 {
		resolved = newLexicalProvider(corpus)
	}

	c := &ComplexityClassifier{
		rules:        cleaned,
		hardBanks:    make(map[string]*prototypeBank, len(cleaned)),
		easyBanks:    make(map[string]*prototypeBank, len(cleaned)),
		provider:     resolved,
		prototypeCfg: PrototypeScoringConfig{},
	}

	batcher, _ := resolved.(Batcher)
	for _, r := range cleaned {
		hardEx, err := embedExemplars(resolved, batcher, r.Hard)
		if err != nil {
			hardEx = nil // 编码失败：该规则退化为空库（不会误判）
		}
		easyEx, err := embedExemplars(resolved, batcher, r.Easy)
		if err != nil {
			easyEx = nil
		}
		c.hardBanks[r.Name] = newPrototypeBank(hardEx, c.prototypeCfg)
		c.easyBanks[r.Name] = newPrototypeBank(easyEx, c.prototypeCfg)
	}
	return c
}

// Classify 对查询逐规则打分，返回全部规则的难度判定。
func (c *ComplexityClassifier) Classify(query string) []ComplexityRuleResult {
	query = strings.TrimSpace(query)
	if query == "" || c.provider == nil || len(c.rules) == 0 {
		return nil
	}
	emb, err := c.provider.Embed(query)
	if err != nil || len(emb) == 0 {
		return nil
	}
	opts := defaultPrototypeScoreOptions(c.prototypeCfg)
	results := make([]ComplexityRuleResult, 0, len(c.rules))
	for _, r := range c.rules {
		hard := c.hardBanks[r.Name].score(emb, opts)
		easy := c.easyBanks[r.Name].score(emb, opts)
		margin := hard.Score - easy.Score
		difficulty := "medium"
		if margin > r.Threshold {
			difficulty = "hard"
		} else if margin < -r.Threshold {
			difficulty = "easy"
		}
		results = append(results, ComplexityRuleResult{
			RuleName:   r.Name,
			Difficulty: difficulty,
			HardScore:  hard.Score,
			EasyScore:  easy.Score,
			Margin:     margin,
			Confidence: math.Abs(margin),
		})
	}
	return results
}

// complexityTarget 把 ComplexityClassifier 的难度判定映射到按「便宜→昂贵」排序的模型。
type complexityTarget struct {
	cl     *ComplexityClassifier
	models []string
}

var _ TargetClassifier = (*complexityTarget)(nil)

// NewComplexityTarget 构建「复杂度」预设的目标分类器。
// models 按便宜→昂贵顺序给定；easy→第一个，hard→最后一个，medium→中间。
func NewComplexityTarget(models []string, rules []ComplexityRule, provider Provider) TargetClassifier {
	clean := cleanStrings(models)
	return &complexityTarget{
		cl:     NewComplexityClassifier(rules, provider),
		models: clean,
	}
}

func (c *complexityTarget) Classify(text string) Decision {
	results := c.cl.Classify(text)
	if len(results) == 0 || len(c.models) == 0 {
		return Decision{}
	}
	const rankEasy, rankMedium, rankHard = 0, 1, 2
	bestRank := -1
	bestConf := 0.0
	for _, r := range results {
		rank := rankMedium
		switch r.Difficulty {
		case "easy":
			rank = rankEasy
		case "hard":
			rank = rankHard
		}
		// 取「最难」的规则信号；同级取置信度更高者
		if rank > bestRank || (rank == bestRank && r.Confidence > bestConf) {
			bestRank = rank
			bestConf = r.Confidence
		}
	}
	n := len(c.models)
	idx := 0
	switch bestRank {
	case rankHard:
		idx = n - 1
	case rankMedium:
		idx = (n - 1) / 2
	default: // easy
		idx = 0
	}
	return Decision{Route: c.models[idx], Score: bestConf, Reason: "complexity"}
}

// DefaultComplexityRules 内置复杂度规则：随嵌入模型编码的「困难/简单」知识库，
// 覆盖常见的需要强模型 vs 便宜模型即可的任务，中英双语。
func DefaultComplexityRules() []ComplexityRule {
	return []ComplexityRule{
		{
			Name:      "difficulty",
			Threshold: 0.2,
			Hard: []string{
				"设计一个跨地域高可用的分布式系统架构并权衡一致性、可用性与成本",
				"推导这个概率模型在极限情形下的收敛性并给出严格证明",
				"Deep dive this production traceback and propose an architectural fix with reasoning",
				"分析这段并发代码中的死锁与竞态条件，并给出无锁化改造方案",
				"Prove the correctness and time complexity of this algorithm",
				"为一个多租户 SaaS 设计身份认证、授权与审计的完整方案",
				"Explain the internals of a database index B+ tree and its trade-offs",
				"Review this codebase's security posture and propose mitigations",
				"推导傅里叶变换的帕塞瓦尔定理并举例",
				"设计一个支持在线迁移且不丢数据的数据库迁移工具",
				"Analyze the memory model and synchronization order of this lock-free queue",
				"为一个微服务网关设计限流、熔断与灰度发布的完整策略",
				"数学：证明哥德巴赫猜想的弱形式（弱哥德巴赫猜想）",
				"请设计一套星型拓扑局域网的可扩展仿真模型，并讨论参数敏感度",
				"Diagnose intermittent network partition between datacenters and propose an RPO=0 solution",
				"设计推荐系统冷启动阶段的算法与评估指标",
				"实现一个近似最近邻索引并论证其召回率与延迟的平衡",
				"Evaluate the asymptotic behavior and stability of this control system",
				"写一份生产级微服务上线 checklist，覆盖容量、可观测性与回滚",
				"设计一个多人实时协作编辑的 CRDT 方案",
			},
			Easy: []string{
				"你好",
				"Hi, how are you?",
				"谢谢",
				"Hello world in Python?",
				"What is the capital of France?",
				"1 + 1 equals what",
				"翻译一下 hello 到中文",
				"Summarize this sentence in one line",
				"写一句欢迎语",
				"请把这句话改成礼貌的说法",
				"Define what is HTTP",
				"今天天气怎么样",
				"What is the sun made of",
				"帮我起个标题",
				"what does fix mean",
				"用一句话介绍你自己",
				"好的，谢谢",
				"请用简单的话解释什么是内存",
				"Ok, thanks.",
				"推荐一部好看的电影",
			},
		},
	}
}

// ── 分类预设（知识库示例分类）───────────────────────────────
// 对齐 vllm 的知识库分类：每个预设是一组「意图」，每个意图带内置示例话语。
// 选择预设后程序把内置示例自动分配到各绑定模型（按添加顺序对应意图），
// 用户无需手写示例；匹配由嵌入/词法相似度完成，语义泛化能力强。

// IntentPreset 分类预设中的一个意图（= 一个绑定模型要处理的典型请求）。
type IntentPreset struct {
	Name     string   // 展示名
	Examples []string // 内置示例话语（建议中英双语）
}

// CategoryPreset 内置分类预设：面向「不同模型处理不同任务」的路由场景。
type CategoryPreset struct {
	ID      string         // 稳定 ID：category:<name>
	Label   string         // 展示名
	Intents []IntentPreset // 意图列表（按绑定模型添加顺序一一对应）
}

// CategoryPresets 内置分类预设注册表。
func CategoryPresets() []CategoryPreset {
	return []CategoryPreset{
		{
			ID:    "category:dev",
			Label: "Developer assistant",
			Intents: []IntentPreset{
				{
					Name: "Write code",
					Examples: []string{
						"写一段 Go 代码，实现一个带超时的 HTTP 客户端",
						"用 Python 写个函数，判断一个字符串是否是回文",
						"Write a Rust function that merges two sorted arrays",
						"给我一个 JavaScript 的防抖函数实现",
						"用 SQL 写一个查询，统计每个分类的订单数量",
					},
				},
				{
					Name: "Review / fix bugs",
					Examples: []string{
						"帮我 review 这段代码有什么问题",
						"这段代码为什么报 nil pointer？怎么修",
						"Explain why this code leaks memory and fix it",
						"这个 bug 一直复现，帮我定位原因",
						"Review this function for edge cases and performance",
					},
				},
				{
					Name: "Explain code",
					Examples: []string{
						"解释一下这段代码是干什么的",
						"What does this function do, line by line",
						"Explain the concept of goroutines with a small example",
						"这个算法的时间复杂度是多少？帮我讲清楚",
						"Explain what this SQL index does",
					},
				},
				{
					Name: "Docs / commit message",
					Examples: []string{
						"给这个项目写一个 README 大纲",
						"为这段代码写注释和文档字符串",
						"Generate a commit message for these changes",
						"写一份接口的 API 文档，包含示例",
						"帮我把这个模块的变更整理成 changelog 条目",
					},
				},
			},
		},
		{
			ID:    "category:general",
			Label: "General assistant",
			Intents: []IntentPreset{
				{
					Name: "Chat / Q&A",
					Examples: []string{
						"你好，今天过得怎么样",
						"What is the capital of France",
						"给我讲讲黑洞是怎么形成的",
						"帮我推荐几本入门机器学习的书",
						"健康饮食应该注意什么",
					},
				},
				{
					Name: "Translate",
					Examples: []string{
						"把这句话翻译成英文：今天天气很好",
						"Translate 'hello world' into French",
						"帮我翻译一下这段商务邮件，语气要正式",
						"我把这段中文译成日语",
						"Translate this document into German and keep the formatting",
					},
				},
				{
					Name: "Summarize",
					Examples: []string{
						"用三句话总结这篇文章的要点",
						"Summarize this meeting transcript into action items",
						"帮我提炼这封长邮件的核心信息",
						"把这个新闻概括成一段摘要",
						"Give me a TL;DR of this report",
					},
				},
				{
					Name: "Extract / format",
					Examples: []string{
						"从这段文字里提取所有日期和地点",
						"把这份简历里的关键信息整理成表格",
						"Extract all email addresses and phone numbers from this text",
						"把下面的列表转换成 JSON 格式",
						"把这些要点整理成 Markdown 列表",
					},
				},
			},
		},
		{
			ID:    "category:writing",
			Label: "Writing assistant",
			Intents: []IntentPreset{
				{
					Name: "Creative writing",
					Examples: []string{
						"写一首关于秋天的短诗",
						"Write a short sci-fi story about time travel",
						"帮我想一个小说开头的段落",
						"写一段产品发布会的宣传文案",
						"给一个小品牌起几个英文名字",
					},
				},
				{
					Name: "Rewrite / polish",
					Examples: []string{
						"把这段话改得更正式一些",
						"Rewrite this paragraph to be more concise",
						"帮我润色这句自我介绍",
						"让这段文案更有说服力",
						"Tone down the criticism in this feedback politely",
					},
				},
				{
					Name: "Outline / brainstorm",
					Examples: []string{
						"给我一个视频脚本的大纲",
						"Brainstorm 10 blog post ideas about productivity",
						"帮我列出这篇文章的章节结构",
						"为一次团队周会规划议题",
						"Outline a 5-part course on web development",
					},
				},
			},
		},
	}
}

// FindCategoryPreset 按 ID 查找分类预设。
func FindCategoryPreset(id string) (CategoryPreset, bool) {
	for _, p := range CategoryPresets() {
		if p.ID == id {
			return p, true
		}
	}
	return CategoryPreset{}, false
}
