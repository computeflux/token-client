package semanticrouter

import (
	"testing"
)

// 规则信号：强信号词单次命中判 hard/easy，弱信号词命中≥2 判 hard，
// 即使嵌入（词法）判别弱也能稳定归类。
func TestDifficultyRuleKeywords(t *testing.T) {
	cl := NewDifficultyClassifier(DefaultDifficultyRules(), nil) // 词法降级
	cases := []struct {
		query string
		want  string
	}{
		{"设计一套分布式系统架构并权衡一致性与可用性，给出回滚与迁移方案", "hard"},
		{"证明这个算法的复杂度并推导收敛性", "hard"},
		{"做一个复杂集成测试", "hard"}, // 用户场景：复杂 → 复杂模型
		{"复杂的编程", "hard"},     // 用户场景：复杂编程 → 复杂模型
		{"专家代码审核", "hard"},    // 用户场景：专家 → 复杂模型
		{"设计一个系统", "hard"},    // 用户场景：设计 → 复杂模型
		{"方案", "hard"},        // 用户场景：方案 → 技术方案路由
		{"你好", "easy"},        // 强简单词命中
		{"写一句欢迎语", "easy"},    // 欢迎 → easy
		{"帮我翻译成英文", "easy"},   // 翻译 → easy
		{"简单的方案", "easy"},     // 简单>方案：用户明说简单优先
		{"hello world", "easy"},
	}
	for _, cse := range cases {
		res := cl.Classify(cse.query)
		if len(res) == 0 {
			t.Errorf("query %q: no result", cse.query)
			continue
		}
		if res[0].Difficulty != cse.want {
			t.Errorf("query %q: difficulty=%s want %s", cse.query, res[0].Difficulty, cse.want)
		}
	}
}

// 同专长平分决胜：两个模型专长相同（嵌入分相同）、难度不同时，
// 应按承接档位最高值选（宁给强模型），而不是 low_margin 拒绝。
func TestProfileTieBreakByTier(t *testing.T) {
	fake := &vectorByToken{tokens: map[string]int{"code": 0}, dim: 8}
	c := NewProfileClassifier(fake, []ModelProfile{
		{Model: "m:simple", Capabilities: []string{"code"}, Complexity: []string{TierEasy}},
		{Model: "m:expert", Capabilities: []string{"code"}, Complexity: []string{TierHard}},
	}, 0)

	// medium 查询：两模型 code 原型相同 → 嵌入分相同，无难度特征词 → 平分
	// → tie-break 到承接档位更高的 expert
	d := c.Classify("write some code please")
	if d.Route != "m:expert" {
		t.Fatalf("tie should resolve to higher-tier model (expert), got %+v", d)
	}
	if d.Reason != "profile" {
		t.Fatalf("tie-break should hit, not reject; got reason=%s", d.Reason)
	}
}

// 都未配置难度（都全接）的同专长平分：按绑定顺序取最先（用户可控，不随机）。
func TestProfileTieBreakByOrder(t *testing.T) {
	fake := &vectorByToken{tokens: map[string]int{"code": 0}, dim: 8}
	c := NewProfileClassifier(fake, []ModelProfile{
		{Model: "m:first", Capabilities: []string{"code"}},
		{Model: "m:second", Capabilities: []string{"code"}},
	}, 0)
	d := c.Classify("write some code please")
	if d.Route != "m:first" {
		t.Fatalf("tie without tiers should resolve to first-bound model, got %+v", d)
	}
}

// 规则信号：强复杂词命中即判 hard（不依赖嵌入），expert 应中选。
func TestProfileMarginGuard(t *testing.T) {
	fake := &vectorByToken{tokens: map[string]int{"design": 0, "architecture": 1}, dim: 8}
	c := NewProfileClassifier(fake, []ModelProfile{
		{Model: "m:simple", Examples: []string{"simple hello task"}, Complexity: []string{TierEasy}},
		// expert：示例含特征词（design/architecture），规则信号判 hard 后应中选
		{Model: "m:expert", Examples: []string{"design distributed system architecture with consistency tradeoffs"}, Complexity: []string{TierHard}},
	}, 0)

	// 命中 hard 特征词（architecture/design/consistency/tradeoffs）→ hard → expert
	d := c.Classify("design a distributed architecture with consistency and availability tradeoffs")
	if d.Route != "m:expert" {
		t.Fatalf("complex query should route to expert, got %+v", d)
	}
}
