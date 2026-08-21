package semanticrouter

import (
	"strings"
	"testing"
)

func TestTokenizeMixed(t *testing.T) {
	cases := []struct {
		in   string
		want []string
	}{
		{"write a Go function", []string{"write", "a", "go", "function"}},
		{"写一段Go代码", []string{"写", "写一", "一", "一段", "段", "go", "代", "代码", "码"}},
		{"Hello, 世界!", []string{"hello", "世", "世界", "界"}},
		{"", nil},
	}
	for _, c := range cases {
		got := tokenize(c.in)
		if len(got) != len(c.want) {
			t.Fatalf("tokenize(%q) = %v, want %v", c.in, got, c.want)
		}
		for i := range got {
			if got[i] != c.want[i] {
				t.Fatalf("tokenize(%q) = %v, want %v", c.in, got, c.want)
			}
		}
	}
}

func TestClassifyCodeVsChat(t *testing.T) {
	r := New([]RouteDoc{
		{Name: "code", Examples: []string{"写一段Go代码", "write a go function", "帮我修复这个bug"}},
		{Name: "chat", Examples: []string{"你好", "今天天气怎么样", "讲个笑话"}},
	})

	cases := []struct {
		msg   string
		route string
	}{
		{"写一个 Go 的排序函数", "code"},
		{"can you write a rust program for me", "code"},
		{"帮我看看这段代码哪里出错了", "code"},
		{"你好啊", "chat"},
		{"今天天气不错", "chat"},
		{"讲个冷笑话听听", "chat"},
	}
	for _, c := range cases {
		d := r.Classify(c.msg)
		if d.Route != c.route {
			t.Errorf("Classify(%q) = route %q (score %.2f), want %q", c.msg, d.Route, d.Score, c.route)
		}
	}
}

func TestClassifyBelowThreshold(t *testing.T) {
	r := New([]RouteDoc{
		{Name: "code", Examples: []string{"写一段Go代码", "write a go function"}},
	})
	// 完全不相关的内容，且无关键词规则
	d := r.Classify("红烧肉怎么做")
	if d.Route != "" {
		t.Fatalf("expected no match, got route %q score %.2f", d.Route, d.Score)
	}
	if d.Reason != "below_threshold" {
		t.Fatalf("expected below_threshold, got %q", d.Reason)
	}
}

func TestClassifyKeywordOverride(t *testing.T) {
	r := New([]RouteDoc{
		{Name: "code", Keywords: []string{"golang", "代码"}},
		{Name: "chat", Examples: []string{"你好"}},
	})
	// 关键词硬命中，即使与示例话语无关
	d := r.Classify("今天不想写代码，休息一下")
	if d.Route != "code" || d.Reason != "keyword" {
		t.Fatalf("keyword override failed: %+v", d)
	}
	// 词边界：encode 不应命中 golang
	d2 := r.Classify("how to encode json in python")
	if d2.Route == "code" {
		t.Fatalf("expected no keyword hit, got %+v", d2)
	}
}

func TestClassifyRouteNameFallback(t *testing.T) {
	// 未配置示例时，路由名是隐式示例：查询里含路由名可命中
	r := New([]RouteDoc{
		{Name: "math"},
		{Name: "code"},
	})
	d := r.Classify("help me with math homework")
	if d.Route != "math" {
		t.Fatalf("route-name fallback failed: %+v", d)
	}
}

func TestUpdateRebuildsIndex(t *testing.T) {
	r := New([]RouteDoc{{Name: "a", Examples: []string{"hello world"}}})
	d1 := r.Classify("hello world")
	if d1.Route != "a" {
		t.Fatalf("initial classify failed: %+v", d1)
	}
	r.Update([]RouteDoc{{Name: "b", Examples: []string{"hello world"}}})
	d2 := r.Classify("hello world")
	if d2.Route != "b" {
		t.Fatalf("update did not rebuild index: %+v", d2)
	}
}

func TestCleanStrings(t *testing.T) {
	got := cleanStrings([]string{" a ", "a", "", "b", "b", " c "})
	if strings.Join(got, ",") != "a,b,c" {
		t.Fatalf("cleanStrings = %v", got)
	}
}

func TestContainsPhraseBoundary(t *testing.T) {
	cases := []struct {
		q, p string
		want bool
	}{
		{"encode json", "code", false},
		{"write code", "code", true},
		{"code!", "code", true},
		{"今天写代码", "代码", true},
		{"golang vs rust", "go", false},
	}
	for _, c := range cases {
		if got := containsPhrase(c.q, c.p); got != c.want {
			t.Errorf("containsPhrase(%q, %q) = %v, want %v", c.q, c.p, got, c.want)
		}
	}
}

func BenchmarkClassify(b *testing.B) {
	r := New([]RouteDoc{
		{Name: "code", Examples: []string{"写一段Go代码", "write a go function", "帮我修复这个bug", "解释一下这个算法"}},
		{Name: "chat", Examples: []string{"你好", "今天天气怎么样", "讲个笑话", "谢谢"}},
		{Name: "translate", Examples: []string{"翻译成英文", "translate this to chinese", "这句话怎么读"}},
	})
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		r.Classify("帮我写一个 Go 的 HTTP 服务，顺便翻译成英文")
	}
}

func TestClassifyMarginAndThreshold(t *testing.T) {
	r := New([]RouteDoc{
		{Name: "code", Examples: []string{"写一段Go代码", "write a go function", "帮我修复这个bug"}},
		{Name: "chat", Examples: []string{"你好", "今天天气怎么样", "讲个笑话"}},
		{Name: "translate", Examples: []string{"翻译成英文", "translate this", "这句话怎么读"}},
	})

	d := r.Classify("写一个 Go 的排序函数")
	if d.Route != "code" {
		t.Fatalf("expected code, got %+v", d)
	}
	if d.Reason != "similarity" {
		t.Fatalf("expected similarity, got %q", d.Reason)
	}
	// 强相关：命中且 margin（最优 - 次优）应为正
	if d.Margin <= 0 {
		t.Fatalf("expected positive margin for clear match, got %+v", d)
	}
	if d.Score < d.Threshold {
		t.Fatalf("match implies score>=threshold, got %+v", d)
	}

	// 语义不相干 → 未命中（below_threshold 或 low_margin），且 Route 空
	d2 := r.Classify("红烧肉怎么炖")
	if d2.Route != "" {
		t.Fatalf("expected no match, got %+v", d2)
	}
	if d2.Reason != "below_threshold" && d2.Reason != "low_margin" {
		t.Fatalf("expected no-match reason, got %+v", d2)
	}
}

func TestLexicalProviderDeterministic(t *testing.T) {
	p := newLexicalProvider([]string{"写一段Go代码", "hello world", "你好世界"})
	if p.Dimension() == 0 {
		t.Fatal("lexical provider should have non-zero dimension")
	}
	if p.Backend() != "lexical" {
		t.Fatalf("backend = %q", p.Backend())
	}
	a, _ := p.Embed("写个Go函数")
	b, _ := p.Embed("写个Go函数")
	if len(a) != p.Dimension() || len(a) != len(b) {
		t.Fatalf("embed dim mismatch: %d vs %d", len(a), len(b))
	}
	for i := range a {
		if a[i] != b[i] {
			t.Fatalf("determinism violated at dim %d: %v vs %v", i, a[i], b[i])
		}
	}
}
