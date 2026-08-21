package router

import (
	"testing"
	"time"
)

func mkCandidates(n int) []Candidate {
	out := make([]Candidate, n)
	for i := 0; i < n; i++ {
		out[i] = Candidate{
			ModelName: "test-model",
			Backend:   string(rune('a' + i)),
			URL:       "http://127.0.0.1",
			Priority:  i,
		}
	}
	return out
}

func healthyAll(n int) []bool {
	out := make([]bool, n)
	for i := range out {
		out[i] = true
	}
	return out
}

func TestPriorityPolicyPicksFirstHealthy(t *testing.T) {
	p := &PriorityPolicy{}
	cs := mkCandidates(3)
	healthy := []bool{false, true, true}
	if got := p.Pick(cs, healthy); got != 1 {
		t.Fatalf("expected 1, got %d", got)
	}
}

func TestPriorityPolicyNoneHealthy(t *testing.T) {
	p := &PriorityPolicy{}
	cs := mkCandidates(2)
	healthy := []bool{false, false}
	if got := p.Pick(cs, healthy); got != -1 {
		t.Fatalf("expected -1, got %d", got)
	}
}

func TestRoundRobinCyclesHealthy(t *testing.T) {
	p := &RoundRobinPolicy{}
	cs := mkCandidates(3)
	healthy := []bool{true, false, true}

	seen := map[int]bool{}
	for i := 0; i < 6; i++ {
		idx := p.Pick(cs, healthy)
		if idx != 0 && idx != 2 {
			t.Fatalf("unexpected index %d", idx)
		}
		seen[idx] = true
	}
	if len(seen) != 2 {
		t.Fatalf("expected both healthy indices visited, got %v", seen)
	}
}

func TestRandomPolicyAlwaysHealthy(t *testing.T) {
	p := &RandomPolicy{}
	cs := mkCandidates(2)
	healthy := []bool{false, true}
	for i := 0; i < 20; i++ {
		if got := p.Pick(cs, healthy); got != 1 {
			t.Fatalf("expected 1, got %d", got)
		}
	}
}

func TestNewPolicyFallback(t *testing.T) {
	if got := NewPolicy("unknown"); got.Name() != DefaultPolicy {
		t.Fatalf("unknown policy should fall back to %s, got %s", DefaultPolicy, got.Name())
	}
	if got := NewPolicy("roundrobin").Name(); got != "roundrobin" {
		t.Fatalf("expected roundrobin, got %s", got)
	}
}

func TestHealthCacheTTL(t *testing.T) {
	checks := 0
	cache := NewHealthCache(30*time.Second, func(c Candidate) bool {
		checks++
		return true
	})

	c := mkCandidates(1)[0]
	if !cache.Healthy(c) {
		t.Fatal("expected healthy")
	}
	if !cache.Healthy(c) {
		t.Fatal("expected healthy (cached)")
	}
	if checks != 1 {
		t.Fatalf("expected 1 check, got %d", checks)
	}

	// 失效后重新探测
	cache.Invalidate(c)
	if !cache.Healthy(c) {
		t.Fatal("expected healthy after invalidate")
	}
	if checks != 2 {
		t.Fatalf("expected 2 checks, got %d", checks)
	}
}

func TestHealthCacheExpiry(t *testing.T) {
	checks := 0
	cache := NewHealthCache(50*time.Millisecond, func(c Candidate) bool {
		checks++
		return checks == 1 // 首次探测健康，重新探测不健康
	})

	c := mkCandidates(1)[0]
	if !cache.Healthy(c) {
		t.Fatal("expected healthy on first check")
	}
	time.Sleep(60 * time.Millisecond)
	if cache.Healthy(c) {
		t.Fatal("expected unhealthy after TTL expiry re-check")
	}
}

func TestRouterPickUsesPolicyAndHealth(t *testing.T) {
	// 健康探测器：backend "b" 健康，"a" 不健康
	cache := NewHealthCache(time.Minute, func(c Candidate) bool {
		return c.Backend == "b"
	})
	r := NewRouter(cache)
	r.SetPolicy("test-model", "priority")

	cs := []Candidate{
		{ModelName: "test-model", Backend: "a", URL: "http://a"},
		{ModelName: "test-model", Backend: "b", URL: "http://b"},
	}
	pick := r.Pick(cs)
	if pick == nil || pick.Backend != "b" {
		t.Fatalf("expected backend b, got %+v", pick)
	}
}

func TestRouterPickEmpty(t *testing.T) {
	r := NewRouter(NewHealthCache(time.Minute, func(Candidate) bool { return true }))
	if pick := r.Pick(nil); pick != nil {
		t.Fatalf("expected nil for empty candidates, got %+v", pick)
	}
	if pick := r.Pick([]Candidate{}); pick != nil {
		t.Fatalf("expected nil for empty candidates, got %+v", pick)
	}
}
