package router

import (
	"math/rand"
	"sync"
	"sync/atomic"
	"time"
)

// Candidate 一个模型的一个可用后端
type Candidate struct {
	ModelName    string
	Backend      string
	URL          string
	ProviderType uint16
	APIKey       string
	Priority     int    // 配置中的优先级，越小越靠前
	Weight       int    // weighted 策略下的权重，越大承担请求越多
	Family       string // 协议族名：openai / anthropic / gemini（商业模型用）
}

// CheckFunc 健康探测函数（由调用方注入，避免本包依赖 proxy 包）
type CheckFunc func(c Candidate) bool

// Policy 调度策略接口。
// 占位版本：优先级 / 轮询 / 随机；延迟/成本感知留待后续实现。
type Policy interface {
	Name() string
	Pick(candidates []Candidate, healthy []bool) int // 返回候选下标，无可用返回 -1
}

// PriorityPolicy 按配置顺序选择第一个健康后端
type PriorityPolicy struct{}

func (p *PriorityPolicy) Name() string { return "priority" }

func (p *PriorityPolicy) Pick(candidates []Candidate, healthy []bool) int {
	for i := range candidates {
		if healthy[i] {
			return i
		}
	}
	return -1
}

// RoundRobinPolicy 在健康后端间轮询
type RoundRobinPolicy struct {
	next uint64
}

func (p *RoundRobinPolicy) Name() string { return "roundrobin" }

func (p *RoundRobinPolicy) Pick(candidates []Candidate, healthy []bool) int {
	n := len(candidates)
	if n == 0 {
		return -1
	}
	for off := 0; off < n; off++ {
		idx := int(atomic.AddUint64(&p.next, 1)-1) % n
		if healthy[idx] {
			return idx
		}
	}
	return -1
}

// RandomPolicy 随机选择一个健康后端
type RandomPolicy struct{}

func (p *RandomPolicy) Name() string { return "random" }

func (p *RandomPolicy) Pick(candidates []Candidate, healthy []bool) int {
	n := len(candidates)
	if n == 0 {
		return -1
	}
	start := rand.Intn(n)
	for off := 0; off < n; off++ {
		idx := (start + off) % n
		if healthy[idx] {
			return idx
		}
	}
	return -1
}

// WeightedPolicy 按权重比例在健康后端间随机选择（加权随机）。
// 权重缺失/非正时按 1 处理；权重只是相对比例，各候选按 weight/Σweight 概率被选中。
type WeightedPolicy struct{}

func (p *WeightedPolicy) Name() string { return "weighted" }

func (p *WeightedPolicy) Pick(candidates []Candidate, healthy []bool) int {
	total := 0
	weights := make([]int, len(candidates))
	for i := range candidates {
		if !healthy[i] {
			continue
		}
		w := candidates[i].Weight
		if w <= 0 {
			w = 1
		}
		weights[i] = w
		total += w
	}
	if total <= 0 {
		return -1
	}
	r := rand.Intn(total)
	for i := range candidates {
		if weights[i] <= 0 {
			continue
		}
		if r < weights[i] {
			return i
		}
		r -= weights[i]
	}
	return -1
}

// SemanticPolicy 语义路由策略：在绑定的目标模型之间按查询内容语义择优。
// 真正的语义选择在 Relay 层按请求消息执行（本策略是安全回退：无消息上下文时
// 与 PriorityPolicy 一致，取第一个健康后端）。
type SemanticPolicy struct{}

func (p *SemanticPolicy) Name() string { return "semantic" }

func (p *SemanticPolicy) Pick(candidates []Candidate, healthy []bool) int {
	for i := range candidates {
		if healthy[i] {
			return i
		}
	}
	return -1
}

// NewPolicy 按名称创建策略，未知名称回退到 priority
func NewPolicy(name string) Policy {
	switch name {
	case "roundrobin":
		return &RoundRobinPolicy{}
	case "random":
		return &RandomPolicy{}
	case "weighted":
		return &WeightedPolicy{}
	case "semantic":
		return &SemanticPolicy{}
	default:
		return &PriorityPolicy{}
	}
}

// PolicyNames 全部可用策略名（前端下拉用）
func PolicyNames() []string {
	return []string{"priority", "roundrobin", "random", "weighted", "semantic"}
}

// DefaultPolicy 缺省策略名
const DefaultPolicy = "priority"

// ── HealthCache ─────────────────────────────────────────────

type healthEntry struct {
	healthy   bool
	checkedAt time.Time
}

// HealthCache 懒健康检查缓存：TTL 内直接返回上次结果，避免每个请求都做网络探测。
// 网络 IO 在锁外执行，不阻塞并发请求。
type HealthCache struct {
	mu     sync.Mutex
	ttl    time.Duration
	states map[string]healthEntry // key: modelName|backend
	check  CheckFunc
}

// NewHealthCache 创建健康缓存；check 为实际探测函数
func NewHealthCache(ttl time.Duration, check CheckFunc) *HealthCache {
	if ttl <= 0 {
		ttl = 30 * time.Second
	}
	return &HealthCache{
		ttl:    ttl,
		states: make(map[string]healthEntry),
		check:  check,
	}
}

func (h *HealthCache) key(c Candidate) string {
	if c.APIKey != "" {
		return c.ModelName + "|" + c.Backend + "|" + c.URL + "|" + c.APIKey
	}
	return c.ModelName + "|" + c.Backend + "|" + c.URL
}

// Healthy 返回候选是否健康（带 TTL 缓存）
func (h *HealthCache) Healthy(c Candidate) bool {
	key := h.key(c)

	h.mu.Lock()
	e, ok := h.states[key]
	if ok && time.Since(e.checkedAt) < h.ttl {
		healthy := e.healthy
		h.mu.Unlock()
		return healthy
	}
	h.mu.Unlock()

	healthy := h.check(c)

	h.mu.Lock()
	h.states[key] = healthEntry{healthy: healthy, checkedAt: time.Now()}
	h.mu.Unlock()
	return healthy
}

// Invalidate 清除指定候选的缓存（配置变更时调用）
func (h *HealthCache) Invalidate(c Candidate) {
	h.mu.Lock()
	delete(h.states, h.key(c))
	h.mu.Unlock()
}

// ── Router ──────────────────────────────────────────────────

// Router 按模型路由请求到后端。
// 占位实现：根据模型配置的策略在健康后端中挑选；后续可扩展延迟/成本感知。
type Router struct {
	mu       sync.Mutex
	policies map[string]Policy // modelName -> 策略实例
	health   *HealthCache
}

// NewRouter 创建路由器
func NewRouter(health *HealthCache) *Router {
	return &Router{
		policies: make(map[string]Policy),
		health:   health,
	}
}

// SetPolicy 设置模型的调度策略
func (r *Router) SetPolicy(modelName, policyName string) {
	r.mu.Lock()
	r.policies[modelName] = NewPolicy(policyName)
	r.mu.Unlock()
}

// Pick 在候选列表中挑选一个健康后端；无可用返回 nil
func (r *Router) Pick(candidates []Candidate) *Candidate {
	if len(candidates) == 0 {
		return nil
	}

	modelName := candidates[0].ModelName

	r.mu.Lock()
	policy := r.policies[modelName]
	r.mu.Unlock()
	if policy == nil {
		policy = NewPolicy(DefaultPolicy)
	}

	healthy := make([]bool, len(candidates))
	for i := range candidates {
		healthy[i] = r.health.Healthy(candidates[i])
	}

	idx := policy.Pick(candidates, healthy)
	if idx < 0 {
		return nil
	}
	c := candidates[idx]
	return &c
}
