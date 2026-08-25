package semanticrouter

import (
	"math"
	"strings"
)

// ── 难度判定引擎（画像路由的第一步：判断任务难度）──────────────
// 每个规则是一组「困难/简单」候选语句知识库，查询经嵌入后分别与 hard/easy
// 原型库对比，用语义 margin（hard−easy）判定难度。完全语义化、可扩展规则，
// 无需手写关键词，能覆盖任意查询。
// 对齐 vllm-project/semantic-router 的 ComplexityClassifier（Apache-2.0 移植）。

// DifficultyRule 一条难度判定规则。
// Threshold：判定阈值（0~1）；signal > threshold → "hard"，< −threshold → "easy"，
// 否则 "medium"。Hard/Easy 为知识库候选语句（建议中英双语）。
type DifficultyRule struct {
	Name      string   `json:"name"`      // 规则名，如 "difficulty"
	Threshold float64  `json:"threshold"` // 判定阈值，0 = 默认 0.2
	Hard      []string `json:"hard"`      // 需要强模型的困难任务语句
	Easy      []string `json:"easy"`      // 便宜模型即可处理的简单语句
}

// DifficultyResult 一条规则的判定结果（对齐 vllm complexity_rule_scoring）。
type DifficultyResult struct {
	RuleName   string  // 规则名
	Difficulty string  // "hard" | "easy" | "medium"
	HardScore  float64 // 与困难原型库的加权相似度
	EasyScore  float64 // 与简单原型库的加权相似度
	Margin     float64 // HardScore − EasyScore
	Confidence float64 // |Margin|
}

// DifficultyClassifier 用嵌入向量 + hard/easy 原型库做难度对比判定（vllm 移植），
// 并叠加规则信号兜底：中文嵌入判别弱时，命中复杂任务特征词可直接强化 hard。
// 构建时预计算候选语句嵌入；判定时编码查询并逐规则打分。
type DifficultyClassifier struct {
	rules        []DifficultyRule
	hardBanks    map[string]*prototypeBank
	easyBanks    map[string]*prototypeBank
	provider     Provider // 生效的编码后端（nil 时用基于候选语料的共享词法）
	prototypeCfg PrototypeScoringConfig

	hardKeywords []string // 复杂任务特征词（中英），命中≥2 视为 hard 强信号
}

// strongHardKeywords 强信号复杂词：单次命中即判定 hard。
// 弥补 MiniLM 对中文难度判别弱的问题——用户写「复杂/专家/设计/方案」时
// 意图通常非常明确，不需要等嵌入判定。
var strongHardKeywords = []string{
	// 中文
	"复杂", "专家", "疑难", "深入", "设计", "架构", "方案", "权衡",
	"分布式", "一致性", "并发", "回滚", "事务", "死锁", "竞态", "证明", "推导",
	// 英文
	"complex", "expert", "advanced", "difficult", "design", "architecture",
	"tradeoff", "concurrency", "distributed", "deadlock", "race condition",
	"rollback", "transaction", "prove", "proof", "derive",
}

// moderateHardKeywords 弱信号复杂词：命中≥2 个才判定 hard（避免单词误伤）。
var moderateHardKeywords = []string{
	// 中文
	"可用性", "扩展", "容灾", "迁移", "性能", "安全审计", "攻击面", "锁",
	"隔离", "p99", "延迟优化", "限流", "熔断", "灰度", "容量规划",
	"可观测性", "负载均衡", "缓存一致性", "幂等", "复杂度", "收敛", "定理",
	"审核", "审查", "重构", "优化", "分析", "评估", "集成",
	// 英文
	"review", "refactor", "optimize", "analyze", "integration", "migration",
	"capacity", "observability", "availability", "fault tolerance",
	"penetration", "asymptotic", "scalable", "security",
}

// strongEasyKeywords 强信号简单词：单次命中即判定 easy，
// 且在与复杂词冲突时优先（用户明说「简单」就按简单的来）。
var strongEasyKeywords = []string{
	// 中文
	"你好", "您好", "谢谢", "欢迎", "打招呼", "翻译", "简单", "简述",
	"一句话", "标题", "解释", "问候",
	// 英文
	"hello", "thank", "translate", "simple", "easily", "greeting",
	"welcome", "explain", "define", "quick", "basic",
}

// NewDifficultyClassifier 构建难度分类器。
// provider 为空时使用内置词法（从候选语料推词表/IDF，完全离线）。
// NewDifficultyClassifier 构建难度分类器。
// provider 为空时使用内置词法（从候选语料推词表/IDF，完全离线）。
func NewDifficultyClassifier(rules []DifficultyRule, provider Provider) *DifficultyClassifier {
	// 规整规则
	cleaned := make([]DifficultyRule, 0, len(rules))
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

	c := &DifficultyClassifier{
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

// Classify 对查询逐规则打分，返回难度判定。
// 规则信号（不依赖嵌入，弥补 MiniLM 对中文的弱判别）：
//   - 强复杂词命中 ≥1 → hard（词面意图非常明确，如「复杂/专家/设计/方案」）
//   - 弱复杂词命中 ≥2 → hard
//   - 强简单词命中（且数量不少于强复杂词）→ easy（用户明说「简单」优先）
func (c *DifficultyClassifier) Classify(query string) []DifficultyResult {
	query = strings.TrimSpace(query)
	if query == "" || c.provider == nil || len(c.rules) == 0 {
		return nil
	}

	// 规则信号（不依赖嵌入）：强/弱复杂词、简单词命中数
	sh, mh, se := 0, 0, 0
	lower := strings.ToLower(query)
	for _, w := range strongHardKeywords {
		if w != "" && strings.Contains(lower, w) {
			sh++
		}
	}
	for _, w := range moderateHardKeywords {
		if w != "" && strings.Contains(lower, w) {
			mh++
		}
	}
	for _, w := range strongEasyKeywords {
		if w != "" && strings.Contains(lower, w) {
			se++
		}
	}

	hardSignal := sh >= 1 || mh >= 2
	easySignal := se >= 1 && se >= sh
	difficulty := "medium"
	confidence := 0.0
	switch {
	case easySignal:
		difficulty = "easy"
		confidence = 0.7
	case hardSignal:
		difficulty = "hard"
		confidence = 0.8
	}

	emb, err := c.provider.Embed(query)
	if err != nil || len(emb) == 0 {
		// 嵌入不可用：仅靠规则信号给出保守判定
		if difficulty != "medium" {
			return []DifficultyResult{{RuleName: "difficulty", Difficulty: difficulty, Confidence: 1}}
		}
		return nil
	}
	opts := defaultPrototypeScoreOptions(c.prototypeCfg)
	results := make([]DifficultyResult, 0, len(c.rules))
	for _, r := range c.rules {
		hard := c.hardBanks[r.Name].score(emb, opts)
		easy := c.easyBanks[r.Name].score(emb, opts)
		margin := hard.Score - easy.Score
		ruleDiff := difficulty // 规则信号判定的难度（可能为 medium）
		ruleConf := confidence
		if ruleDiff == "medium" {
			// 无规则信号：退回嵌入 margin 判定
			if margin > r.Threshold {
				ruleDiff = "hard"
			} else if margin < -r.Threshold {
				ruleDiff = "easy"
			}
			ruleConf = math.Abs(margin)
		}
		results = append(results, DifficultyResult{
			RuleName:   r.Name,
			Difficulty: ruleDiff,
			HardScore:  hard.Score,
			EasyScore:  easy.Score,
			Margin:     margin,
			Confidence: ruleConf,
		})
	}
	return results
}

// DefaultDifficultyRules 内置难度规则：随嵌入模型编码的「困难/简单」知识库，
// 覆盖常见的需要强模型 vs 便宜模型即可的任务，中英双语。
func DefaultDifficultyRules() []DifficultyRule {
	return []DifficultyRule{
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
