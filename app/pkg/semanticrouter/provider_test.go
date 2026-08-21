package semanticrouter

import (
	"encoding/json"
	"math"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestOpenAICompatibleProvider(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/embeddings" {
			t.Errorf("unexpected path %s", r.URL.Path)
		}
		var body struct {
			Model string   `json:"model"`
			Input []string `json:"input"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Fatalf("decode request body: %v", err)
		}
		if body.Model != "nomic-embed-text" {
			t.Errorf("model = %q", body.Model)
		}
		if r.Header.Get("Authorization") != "Bearer test-key" {
			t.Errorf("authorization = %q", r.Header.Get("Authorization"))
		}
		data := make([]map[string]interface{}, 0, len(body.Input))
		for i := range body.Input {
			// 构造与输入长度相关、可归一化的向量（7 维，便于区分）
			vec := make([]float64, 7)
			for j := range vec {
				vec[j] = float64(i + 1)
			}
			data = append(data, map[string]interface{}{"index": i, "embedding": vec})
		}
		json.NewEncoder(w).Encode(map[string]interface{}{"data": data})
	}))
	defer server.Close()

	p, err := NewOpenAICompatibleProvider(OpenAICompatibleConfig{
		BaseURL: server.URL + "/v1", // 不带 /embeddings，应自动补全
		Model:   "nomic-embed-text",
		APIKey:  "test-key",
	})
	if err != nil {
		t.Fatalf("new provider: %v", err)
	}
	if p.Backend() != "openai" {
		t.Fatalf("backend = %q", p.Backend())
	}

	// 单个 + 批量各走一次，验证维度与归一化
	vec, err := p.Embed("hello")
	if err != nil {
		t.Fatalf("embed: %v", err)
	}
	if len(vec) != 7 {
		t.Fatalf("dim = %d, want 7", len(vec))
	}
	// L2 归一化：|v| ≈ 1
	if norm := vecNorm(vec); norm < 0.99 || norm > 1.01 {
		t.Fatalf("vector not normalized: |v| = %f", norm)
	}

	batch, err := p.EmbedBatch([]string{"a", "bb"})
	if err != nil {
		t.Fatalf("embed batch: %v", err)
	}
	if len(batch) != 2 || len(batch[0]) != 7 {
		t.Fatalf("batch dims wrong: %d x %d", len(batch), len(batch[0]))
	}
	if p.Dimension() != 7 {
		t.Fatalf("dimension = %d, want 7", p.Dimension())
	}
}

func TestOpenAICompatibleProviderErrors(t *testing.T) {
	if _, err := NewOpenAICompatibleProvider(OpenAICompatibleConfig{Model: "m"}); err == nil {
		t.Fatal("expected error when baseURL missing")
	}
	if _, err := NewOpenAICompatibleProvider(OpenAICompatibleConfig{BaseURL: "http://x"}); err == nil {
		t.Fatal("expected error when model missing")
	}

	// 5xx 应报错
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer server.Close()
	p, _ := NewOpenAICompatibleProvider(OpenAICompatibleConfig{BaseURL: server.URL, Model: "m"})
	if _, err := p.Embed("x"); err == nil {
		t.Fatal("expected error on 5xx")
	}
}

func TestPerRouteProvider(t *testing.T) {
	// 两个路由用不同的 Provider（各有一组正交的“语义”向量），
	// 验证每条路由用自己的后端独立打分，互不串扰。
	fakeA := newFakeProvider("fakeA")
	fakeB := newFakeProvider("fakeB")

	r := NewWithProvider([]RouteDoc{
		{Name: "a", Examples: []string{"alpha token"}, Provider: fakeA},
		{Name: "b", Examples: []string{"beta token"}, Provider: fakeB},
	}, nil)

	// 查询含 alpha -> 命中 a（只有 a 的后端含 alpha 向量）
	d := r.Classify("I love alpha")
	if d.Route != "a" {
		t.Fatalf("alpha -> expected a, got %+v", d)
	}
	// 查询含 beta -> 命中 b
	d2 := r.Classify("I love beta")
	if d2.Route != "b" {
		t.Fatalf("beta -> expected b, got %+v", d2)
	}
	// 与两个后端都无关 -> 未命中
	d3 := r.Classify("completely unrelated gamma delta")
	if d3.Route != "" {
		t.Fatalf("unrelated -> expected no match, got %+v", d3)
	}
}

type fakeProvider struct {
	backend string
	dim     int
	feats   map[string]float32 // token -> 该维度的强度
}

func newFakeProvider(backend string) *fakeProvider {
	p := &fakeProvider{backend: backend, dim: 8, feats: map[string]float32{}}
	// 给每个后端一个专属 token 维
	tok := strings.ToLower(backend)
	if backend == "fakeA" {
		p.feats["alpha"] = 1
	} else {
		p.feats["beta"] = 1
	}
	_ = tok
	return p
}

func (p *fakeProvider) Embed(text string) ([]float32, error) {
	vec := make([]float32, p.dim)
	for _, w := range strings.Fields(strings.ToLower(text)) {
		if f, ok := p.feats[w]; ok {
			vec[0] += f
		}
	}
	l2Normalize(vec)
	return vec, nil
}
func (p *fakeProvider) Dimension() int  { return p.dim }
func (p *fakeProvider) Backend() string { return p.backend }

func vecNorm(v []float32) float64 {
	var sum float64
	for _, x := range v {
		sum += float64(x) * float64(x)
	}
	return math.Sqrt(sum)
}
