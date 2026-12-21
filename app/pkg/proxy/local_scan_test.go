package proxy

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestScanLocalModels_OpenAICompatible(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/models" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"object":"list","data":[{"id":"llama-3.1-8b","owned_by":"local"},{"id":"qwen2.5-7b"}]}`))
	}))
	defer srv.Close()

	res := ScanLocalModels("openai-compatible", srv.URL)
	if !res.OK || len(res.Models) != 2 {
		t.Fatalf("expected 2 models, got ok=%v models=%v error=%q", res.OK, res.Models, res.Error)
	}
	seen := map[string]bool{}
	for _, m := range res.Models {
		seen[m.Name] = true
		if m.Backend != string(BackendOpenAICompatible) {
			t.Fatalf("unexpected backend %q for %s", m.Backend, m.Name)
		}
		if m.BaseURL != srv.URL {
			t.Fatalf("unexpected baseURL %q want %q", m.BaseURL, srv.URL)
		}
	}
	if !seen["llama-3.1-8b"] || !seen["qwen2.5-7b"] {
		t.Fatalf("missing models: %v", res.Models)
	}
}

func TestScanLocalModels_Ollama(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/tags" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"models":[{"name":"qwen2.5:7b","model":"qwen2.5:7b"},{"name":"llama3.2:latest"}]}`))
	}))
	defer srv.Close()

	res := ScanLocalModels("ollama", srv.URL)
	if !res.OK || len(res.Models) != 2 {
		t.Fatalf("expected 2 ollama models, got ok=%v models=%v error=%q", res.OK, res.Models, res.Error)
	}
	for _, m := range res.Models {
		if m.Backend != string(BackendOllama) {
			t.Fatalf("unexpected backend %q", m.Backend)
		}
	}
}

func TestScanLocalModels_NoModels(t *testing.T) {
	srv := httptest.NewServer(http.NotFoundHandler())
	defer srv.Close()

	res := ScanLocalModels("vllm", srv.URL)
	if res.OK {
		t.Fatalf("expected not ok, got %v", res.Models)
	}
	if len(res.Endpoints) != 1 || res.Endpoints[0].Error == "" {
		t.Fatalf("expected endpoint error, got %+v", res.Endpoints)
	}
}

func TestBuildScanTargets(t *testing.T) {
	targets := buildScanTargets("auto", "127.0.0.1")
	if len(targets) != len(localBackendPorts) {
		t.Fatalf("auto host targets = %d, want %d (%+v)", len(targets), len(localBackendPorts), targets)
	}
	wantPorts := map[string]bool{"11434": true, "8000": true, "8080": true, "1234": true, "30000": true}
	for _, tg := range targets {
		found := false
		for port := range wantPorts {
			if len(tg.baseURL) >= len(port) && tg.baseURL[len(tg.baseURL)-len(port):] == port {
				found = true
				break
			}
		}
		if !found {
			t.Fatalf("unexpected target %+v", tg)
		}
	}

	targets = buildScanTargets("vllm", "192.168.1.10")
	if len(targets) != 1 || targets[0].baseURL != "http://192.168.1.10:8000" {
		t.Fatalf("vllm bare host targets = %+v", targets)
	}

	targets = buildScanTargets("auto", "127.0.0.1:9000")
	if len(targets) != 1 || targets[0].baseURL != "http://127.0.0.1:9000" {
		t.Fatalf("exact host:port targets = %+v", targets)
	}

	targets = buildScanTargets("llamacpp", "http://10.0.0.2")
	if len(targets) != 1 || targets[0].baseURL != "http://10.0.0.2:8080" {
		t.Fatalf("url default port targets = %+v", targets)
	}

	targets = buildScanTargets("auto", "http://10.0.0.2:30000/v1")
	if len(targets) != 1 || targets[0].baseURL != "http://10.0.0.2:30000" {
		t.Fatalf("url with /v1 targets = %+v", targets)
	}
}
