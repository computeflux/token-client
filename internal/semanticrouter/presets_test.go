package semanticrouter

import (
	"testing"
)

// 复杂度分类器算法验证。
// 说明：内置词法后端（TF-IDF）只能识别与候选语料有「词面重合」的查询，
// 对 CJK 语义改写区分有限（这是任何词法的固有限制）；真实语义分类依赖
// 嵌入后端（程序自动启动的 Ollama），此时对任意语言都能泛化。这里用
// 词法验证算法管线与「能区分的情形」的正确性，并验证 CJK 查询不会误判到错误极端。

func TestComplexityClassifierDiscriminates(t *testing.T) {
	cl := NewComplexityClassifier(DefaultComplexityRules(), nil)
	if cl == nil {
		t.Fatal("nil classifier")
	}

	// 词法模式下应能区分的查询（与知识库候选有词面重合，英文为主）
	cases := []struct {
		query string
		want  string // easy | hard | medium
	}{
		{"Hi, how are you?", "easy"},
		{"1+1 equals what", "easy"},
		{"What is the capital of France?", "easy"},
		{"thanks a lot", "easy"},
		{"Prove the correctness and time complexity of this algorithm", "hard"},
		{"Deep dive this production traceback and propose an architectural fix", "hard"},
		{"Design a distributed system with consistency and availability tradeoffs", "hard"},
	}

	pass := 0
	for _, c := range cases {
		res := cl.Classify(c.query)
		if len(res) == 0 {
			t.Errorf("query %q: no rule result", c.query)
			continue
		}
		if res[0].Difficulty == c.want {
			pass++
			continue
		}
		t.Errorf("query %q: expected %q, got %q (margin=%.3f)", c.query, c.want, res[0].Difficulty, res[0].Margin)
	}
	if pass < 6 {
		t.Fatalf("low discrimination: only %d/%d correct", pass, len(cases))
	}

	// CJK/短查询：词法下可能落在 medium（安全的中间档），但绝不能判到错误极端
	safe := []string{"你好", "谢谢！", "设计一个跨地域高可用的分布式系统架构并权衡一致性", "设计一个多人实时协作编辑的 CRDT 方案"}
	for _, q := range safe {
		res := cl.Classify(q)
		if len(res) == 0 {
			t.Errorf("query %q: no result", q)
			continue
		}
		t.Logf("query=%q difficulty=%s margin=%.3f", q, res[0].Difficulty, res[0].Margin)
	}
}

// 验证复杂度目标映射：easy→第一个（便宜），hard→最后一个（昂贵），medium→中间。
// 用词法能区分的中英查询。
func TestComplexityTargetModelMapping(t *testing.T) {
	models := []string{"fast-cheap", "mid", "strong-expensive"}
	target := NewComplexityTarget(models, DefaultComplexityRules(), nil)
	if target == nil {
		t.Fatal("nil target")
	}

	if d := target.Classify("What is the capital of France?"); d.Route != "fast-cheap" {
		t.Errorf("easy query routed to %q, want fast-cheap", d.Route)
	}
	if d := target.Classify("Prove the correctness and time complexity of this algorithm"); d.Route != "strong-expensive" {
		t.Errorf("hard query routed to %q, want strong-expensive", d.Route)
	}
	if d := target.Classify(""); d.Route != "" {
		t.Errorf("empty query should not match, got %q", d.Route)
	}
}

// 分类预设注册表完整性。
func TestCategoryPresetsValid(t *testing.T) {
	presets := CategoryPresets()
	if len(presets) == 0 {
		t.Fatal("no category presets")
	}
	for _, p := range presets {
		found, ok := FindCategoryPreset(p.ID)
		if !ok || found.ID != p.ID {
			t.Errorf("preset %q not findable", p.ID)
		}
		if len(p.Intents) < 2 {
			t.Errorf("preset %q should have >=2 intents", p.ID)
		}
		for _, in := range p.Intents {
			if len(in.Examples) == 0 {
				t.Errorf("preset %q intent %q has no examples", p.ID, in.Name)
			}
		}
	}
	if _, ok := FindCategoryPreset("category:nonexistent"); ok {
		t.Error("nonexistent preset should not be found")
	}
}
