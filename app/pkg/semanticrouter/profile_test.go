package semanticrouter

import (
	"os"
	"strings"
	"testing"
	"time"
)

// vectorByToken fakeProvider 的变体：给特定 token 一个专属维度的高权重，
// 使不同 token 的向量几乎正交，便于断言相似度比较。
type vectorByToken struct {
	tokens map[string]int // token -> 维度
	dim    int
}

func (p *vectorByToken) Embed(text string) ([]float32, error) {
	vec := make([]float32, p.dim)
	ws := strings.Fields(strings.ToLower(text))
	for _, w := range ws {
		if d, ok := p.tokens[w]; ok {
			vec[d] = 1
		}
	}
	l2Normalize(vec)
	return vec, nil
}
func (p *vectorByToken) Dimension() int  { return p.dim }
func (p *vectorByToken) Backend() string { return "fake" }

func TestProfileClassifierDifficultyFilter(t *testing.T) {
	// 三个模型：cheap 只接简单、expert 只接困难、any 全接（无难度配置）
	fake := &vectorByToken{tokens: map[string]int{"cheap": 0, "expert": 1}, dim: 8}
	c := NewProfileClassifier(fake, []ModelProfile{
		{Model: "m:cheap", Complexity: []string{TierEasy}, Capabilities: nil},
		{Model: "m:expert", Complexity: []string{TierHard}, Capabilities: nil},
		{Model: "m:any", Complexity: nil}, // 默认全接
	}, 0)

	// 困难查询：cheap 被过滤，any/expert 参与（无专长原型时得分都为 0）
	// 此时 any 与 expert 平分 → 选字母序靠前的（any 作为保留）
	d := c.Classify("Prove the correctness and time complexity of this algorithm")
	if d.Route == "m:cheap" {
		t.Fatalf("cheap should be filtered out for hard task, got %+v", d)
	}
}

func TestProfileClassifierCapabilityMatch(t *testing.T) {
	// 用户自定义示例是可控语料：writer 的原型含 poem，coder 的原型含 code
	fake := &vectorByToken{tokens: map[string]int{"poem": 0, "code": 1}, dim: 8}
	c := NewProfileClassifier(fake, []ModelProfile{
		{Model: "m:writer", Examples: []string{"write a poem about autumn"}},
		{Model: "m:coder", Examples: []string{"write code in go"}},
	}, 0)

	d := c.Classify("please write a poem")
	if d.Route != "m:writer" {
		t.Fatalf("poem query should route to writer, got %+v", d)
	}
}

// TestONNXProfileIntegration 真实 ONNX 全链路：难度过滤 + 专长匹配（需已下载模型资产，默认跳过）：
//
//	TOKEN_CLIENT_ONNX_TEST=1 TOKEN_CLIENT_ONNX_DIR=/tmp/token-onnx-test go test -run TestONNXProfileIntegration -v ./app/pkg/semanticrouter/
func TestONNXProfileIntegration(t *testing.T) {
	if os.Getenv("TOKEN_CLIENT_ONNX_TEST") == "" {
		t.Skip("set TOKEN_CLIENT_ONNX_TEST=1 to run the full ONNX profile pipeline")
	}
	provider := GetDefaultONNXProvider()
	onnxP, ok := provider.(*ONNXProvider)
	if !ok || !onnxP.WaitReady(10*time.Minute) {
		t.Fatalf("ONNX backend not ready")
	}
	c := NewProfileClassifier(provider, []ModelProfile{
		{Model: "m:cheap", Capabilities: []string{"writing"}, Complexity: []string{TierEasy}},
		{Model: "m:expert", Capabilities: []string{"tech-design"}, Complexity: []string{TierHard}},
	}, 0)

	// 困难技术方案 → expert（cheap 不接 hard，且命中 hard 特征词）
	d := c.Classify("设计一个跨地域高可用的分布式系统架构，给出一致性、可用性与成本的权衡方案")
	if d.Route != "m:expert" {
		t.Fatalf("hard tech design should route to expert, got %+v", d)
	}

	// 简单中文请求：MiniLM 对中文难度判别弱（低置信度），正确行为是
	// 未命中（margin 门槛挡掉模糊误配）或至少不路由到 hard-only 的 expert
	d2 := c.Classify("帮我写一句欢迎语")
	if d2.Route == "m:expert" {
		t.Fatalf("easy request must not route to hard-only expert, got %+v", d2)
	}
}

func TestProfileClassifierFallbackToExamples(t *testing.T) {
	// 无专长标签时按用户示例匹配（兼容旧配置）
	fake := &vectorByToken{tokens: map[string]int{"alpha": 0, "beta": 1}, dim: 8}
	c := NewProfileClassifier(fake, []ModelProfile{
		{Model: "m:a", Examples: []string{"I love alpha"}},
		{Model: "m:b", Examples: []string{"I love beta"}},
	}, 0)

	d := c.Classify("alpha is the best")
	if d.Route != "m:a" {
		t.Fatalf("alpha query should route to m:a, got %+v", d)
	}
}
