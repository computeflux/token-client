package semanticrouter

import (
	"os"
	"testing"
	"time"
)

// 用户场景回归：单路由两模型，都配 code 专长、承接难度不同（simple=[easy]、
// expert=[hard]，expert 自定义示例「专家代码审核」）。
// 期望：复杂/专家任务 → expert；简单任务 → simple；都能给出命中（不出现未命中）。
//
//	TOKEN_CLIENT_ONNX_TEST=1 TOKEN_CLIENT_ONNX_DIR=/tmp/token-onnx-test go test -v -run TestUserScenarioTwinCode ./app/pkg/semanticrouter/
func TestUserScenarioTwinCode(t *testing.T) {
	if os.Getenv("TOKEN_CLIENT_ONNX_TEST") == "" {
		t.Skip("set TOKEN_CLIENT_ONNX_TEST=1")
	}
	provider := GetDefaultONNXProvider()
	onnxP, ok := provider.(*ONNXProvider)
	if !ok || !onnxP.WaitReady(2*time.Minute) {
		t.Fatalf("ONNX not ready")
	}

	c := NewProfileClassifier(provider, []ModelProfile{
		{Model: "simple", Capabilities: []string{"code"}, Complexity: []string{TierEasy}},
		{Model: "expert", Capabilities: []string{"code"}, Complexity: []string{TierHard}, Examples: []string{"专家代码审核"}},
	}, 0)

	cases := []struct {
		text string
		want string // 期望命中的模型；"simple" / "expert"
	}{
		{"做一个复杂集成测试", "expert"},
		{"复杂的编程", "expert"},
		{"专家代码审核", "expert"},
		{"设计一个系统", "expert"},
		{"方案", "expert"},
		{"帮我写一句欢迎语", "simple"},
		{"hello world", "simple"},
	}
	for _, cse := range cases {
		d := c.Classify(cse.text)
		b := c.ScoreAll(cse.text)
		t.Logf("query=%q difficulty=%s conf=%.2f -> %q (score=%.3f margin=%.3f) want=%q",
			cse.text, b.Difficulty, b.Confidence, d.Route, d.Score, d.Margin, cse.want)
		for _, s := range b.Scores {
			t.Logf("    %-8s total=%.3f sim=%.3f bonus=%.3f fit=%.3f", s.Model, s.Score, s.Similarity, s.Bonus, s.Fit)
		}
		if d.Route != cse.want {
			t.Errorf("query %q: got %q want %q (difficulty=%s)", cse.text, d.Route, cse.want, b.Difficulty)
		}
		if d.Route == "" {
			t.Errorf("query %q: unexpected no-match (should always pick a model)", cse.text)
		}
	}
}

// 用户场景回归：单路由两模型，专长不同（simple=测试、expert=技术方案），
// 复杂集成测试方案应激活 expert；简单请求应激活 simple。
func TestUserScenarioExpertWins(t *testing.T) {
	if os.Getenv("TOKEN_CLIENT_ONNX_TEST") == "" {
		t.Skip("set TOKEN_CLIENT_ONNX_TEST=1")
	}
	provider := GetDefaultONNXProvider()
	onnxP, ok := provider.(*ONNXProvider)
	if !ok || !onnxP.WaitReady(2*time.Minute) {
		t.Fatalf("ONNX not ready")
	}

	c := NewProfileClassifier(provider, []ModelProfile{
		{Model: "m:simple", Capabilities: []string{"test"}, Complexity: []string{TierEasy}},
		{Model: "m:expert", Capabilities: []string{"tech-design"}, Complexity: []string{TierHard}},
	}, 0)

	cases := []struct {
		name string
		text string
		want string
	}{
		{"复杂集成测试（中文）", "设计一套微服务集成测试方案，覆盖数据库事务、消息队列、并发竞态与失败回滚，并给出测试数据隔离策略", "m:expert"},
		{"复杂集成测试（英文）", "Design a complex integration testing strategy for microservices covering DB transactions, message queues, concurrency races and rollback", "m:expert"},
		{"简单请求（中文）", "你好，帮我写一句欢迎语", "m:simple"},
		{"简单请求（英文）", "Hello, how are you?", "m:simple"},
	}
	for _, cse := range cases {
		d := c.Classify(cse.text)
		t.Logf("[%s] -> %q score=%.3f margin=%.3f want=%q", cse.name, d.Route, d.Score, d.Margin, cse.want)
		if d.Route != cse.want {
			t.Errorf("[%s] got %q want %q", cse.name, d.Route, cse.want)
		}
	}
}
