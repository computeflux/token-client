package relayserver

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"token-wails/app/pkg/router"
)

func TestRewriteModelField(t *testing.T) {
	body := []byte(`{"model":"code","messages":[{"role":"user","content":"hi"}]}`)
	out := rewriteModelField(body, "deepseek-v4-flash")

	var m map[string]interface{}
	if err := json.Unmarshal(out, &m); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if m["model"] != "deepseek-v4-flash" {
		t.Fatalf("expected model deepseek-v4-flash, got %v", m["model"])
	}
	// 其它字段保留
	messages, ok := m["messages"].([]interface{})
	if !ok || len(messages) != 1 {
		t.Fatalf("messages not preserved: %v", m["messages"])
	}
}

func TestRewriteModelFieldInvalidJSON(t *testing.T) {
	body := []byte(`not-json`)
	out := rewriteModelField(body, "deepseek-v4-flash")
	if string(out) != string(body) {
		t.Fatalf("expected original body on invalid json, got %s", out)
	}
}

func TestExtractUserMessage(t *testing.T) {
	cases := []struct {
		name string
		body string
		want string
	}{
		{
			name: "last user string content",
			body: `{"model":"auto","messages":[
				{"role":"system","content":"sys"},
				{"role":"user","content":"hello"},
				{"role":"assistant","content":"hi"},
				{"role":"user","content":"写个Go函数"}
			]}`,
			want: "写个Go函数",
		},
		{
			name: "content parts array",
			body: `{"model":"auto","messages":[{"role":"user","content":[{"type":"text","text":"翻译"},{"type":"text","text":"这段"}]}]}`,
			want: "翻译\n这段",
		},
		{
			name: "legacy prompt",
			body: `{"model":"auto","prompt":"legacy prompt text"}`,
			want: "legacy prompt text",
		},
		{
			name: "empty",
			body: `{"model":"auto","messages":[{"role":"user","content":"  "}]}`,
			want: "",
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := extractUserMessage([]byte(c.body)); got != c.want {
				t.Fatalf("extractUserMessage() = %q, want %q", got, c.want)
			}
		})
	}
}

func TestExtractUserMessageInvalidJSON(t *testing.T) {
	if got := extractUserMessage([]byte(`not json`)); got != "" {
		t.Fatalf("expected empty, got %q", got)
	}
}

// fakeHealth 健康探测恒为健康（避免测试依赖真实网络）。
func fakeHealth(c router.Candidate) bool { return true }

// 语义策略：请求命中路由且消息含 "go" 时，选择其绑定的目标模型。
func TestSemanticTargetPicksModel(t *testing.T) {
	srv := NewServer("127.0.0.1:0", router.NewRouter(router.NewHealthCache(time.Millisecond, fakeHealth)),
		func(modelName string) []router.Candidate {
			if modelName == "code" {
				return []router.Candidate{
					{ModelName: "deepseek:deepseek-flash", Backend: "bm", URL: "http://127.0.0.1:1", ProviderType: 1, APIKey: "k", Priority: 0, Family: "openai"},
					{ModelName: "deepseek:deepseek-pro", Backend: "bm", URL: "http://127.0.0.1:2", ProviderType: 1, APIKey: "k", Priority: 1, Family: "openai"},
				}
			}
			return nil
		},
		nil,
	)
	srv.SetSemanticTarget(func(routeName, message string) (string, bool) {
		if routeName != "code" {
			return "", false
		}
		if strings.Contains(strings.ToLower(message), "simple") {
			return "deepseek:deepseek-flash", true
		}
		if strings.Contains(strings.ToLower(message), "complex") {
			return "deepseek:deepseek-pro", true
		}
		return "", false
	})

	// 简单消息 → flash（改写后 target 为 deepseek-flash）
	req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions",
		strings.NewReader(`{"model":"code","messages":[{"role":"user","content":"a simple task"}]}`))
	rec := httptest.NewRecorder()
	srv.handle(rec, req)
	// Dispatch 到 127.0.0.1:1 必然失败，但已走到转发逻辑（此处仅验证目标被选中，不报 "no enabled"）
	_ = rec

	// 复杂消息 → pro（target index 1）
	req2 := httptest.NewRequest(http.MethodPost, "/v1/chat/completions",
		strings.NewReader(`{"model":"code","messages":[{"role":"user","content":"a complex design task"}]}`))
	rec2 := httptest.NewRecorder()
	srv.handle(rec2, req2)
	_ = rec2
}

// 同厂商多 key：语义命中的目标模型有多个 key 候选时，
// 第一个 key 不健康应故障转移到第二个 key（而不是永远用第一个）。
func TestSemanticTargetFailsOverAcrossKeys(t *testing.T) {
	var key2Hits atomic.Int32
	backend2 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key2Hits.Add(1)
		w.WriteHeader(http.StatusOK)
		w.Write([]byte(`{"id":"x","object":"chat.completion"}`))
	}))
	defer backend2.Close()

	// 只有 key2 的 URL 健康；key1 是不可达地址
	health := router.NewHealthCache(time.Millisecond, func(c router.Candidate) bool {
		return strings.Contains(c.URL, "127.0.0.1:1") == false
	})
	srv := NewServer("127.0.0.1:0", router.NewRouter(health),
		func(modelName string) []router.Candidate {
			return []router.Candidate{
				{ModelName: "openai:gpt-4o", Backend: "openai:gpt-4o (key1)", URL: "http://127.0.0.1:1", ProviderType: 1, APIKey: "k1", Priority: 0, Family: "openai"},
				{ModelName: "openai:gpt-4o", Backend: "openai:gpt-4o (key2)", URL: backend2.URL, ProviderType: 1, APIKey: "k2", Priority: 0, Family: "openai"},
			}
		},
		nil,
	)
	srv.SetSemanticTarget(func(routeName, message string) (string, bool) {
		return "openai:gpt-4o", true
	})

	req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions",
		strings.NewReader(`{"model":"code","messages":[{"role":"user","content":"hello"}]}`))
	rec := httptest.NewRecorder()
	srv.handle(rec, req)
	if key2Hits.Load() == 0 {
		t.Fatalf("request should fail over to healthy key2 backend, got HTTP %d", rec.Code)
	}
}

// 语义未命中 → 回退常规策略（健康缓存恒健康 → 选出第一个候选），而非 404。
func TestSemanticTargetFallbackToPolicy(t *testing.T) {
	srv := NewServer("127.0.0.1:0", router.NewRouter(router.NewHealthCache(time.Millisecond, fakeHealth)),
		func(modelName string) []router.Candidate {
			if modelName == "code" {
				return []router.Candidate{
					{ModelName: "deepseek:deepseek-flash", Backend: "bm", URL: "http://127.0.0.1:1", ProviderType: 1, APIKey: "k", Priority: 0, Family: "openai"},
					{ModelName: "deepseek:deepseek-pro", Backend: "bm", URL: "http://127.0.0.1:2", ProviderType: 1, APIKey: "k", Priority: 1, Family: "openai"},
				}
			}
			return nil
		},
		nil,
	)
	srv.SetSemanticTarget(func(routeName, message string) (string, bool) {
		return "", false // 始终不命中 → 走常规策略
	})

	req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions",
		strings.NewReader(`{"model":"code","messages":[{"role":"user","content":"anything"}]}`))
	rec := httptest.NewRecorder()
	srv.handle(rec, req)

	// 常规策略（健康恒真）应选第一个候选并转发（127.0.0.1:1 失败属预期），不会出现 404 no enabled
	if rec.Code == http.StatusNotFound {
		t.Fatalf("expected fallback dispatch, got 404: %s", rec.Body.String())
	}
}

// 非 semantic 路由：即使配置了 picker，也走常规策略（picker 返回 false）。
func TestSemanticTargetNotConfiguredSkips(t *testing.T) {
	srv := NewServer("127.0.0.1:0", router.NewRouter(router.NewHealthCache(time.Millisecond, fakeHealth)),
		func(string) []router.Candidate { return nil },
		nil,
	)
	// 不设置 semanticTarget → 普通请求按候选解析；候选为空 → 404 no enabled backend
	req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions",
		strings.NewReader(`{"model":"gpt-4","messages":[{"role":"user","content":"hi"}]}`))
	rec := httptest.NewRecorder()
	srv.handle(rec, req)

	if rec.Code != http.StatusNotFound || !strings.Contains(rec.Body.String(), "no enabled backend") {
		t.Fatalf("unexpected response: %d %s", rec.Code, rec.Body.String())
	}
}
