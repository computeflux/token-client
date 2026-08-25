package app

import (
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"

	"token-wails/app/pkg/proxy"
	"token-wails/app/pkg/router"
	"token-wails/app/pkg/semanticrouter"
)

// RouteTarget 路由绑定的目标模型
// Complexity: 承接难度档位（"easy"/"medium"/"hard"，多选；空 = 全部承接）
// Capabilities: 专长标签（"code"/"tech-design"/"test"/"writing"/"image"/"video"/"web-search"，多选；空 = 只按 Examples 匹配）
type RouteTarget struct {
	Model        string   `json:"model"` // 带厂商前缀的模型名，如 "deepseek:deepseek-chat"
	ProviderType uint16   `json:"providerType"`
	Examples     []string `json:"examples,omitempty"`     // 语义策略下该模型的示例话语
	Priority     int      `json:"priority"`               // 优先级，越小越靠前（priority 策略下优先选择）
	Weight       int      `json:"weight,omitempty"`       // 权重，越大承担请求越多（weighted 策略下按比例分配）
	Role         string   `json:"role,omitempty"`         // 语义路由中的角色（复杂度等级 / 分类意图等，旧版字段）
	Complexity   []string `json:"complexity,omitempty"`   // 承接难度档位（多选）
	Capabilities []string `json:"capabilities,omitempty"` // 专长标签（多选）
}

// RouteSemanticConfig 一条路由的判定引擎（画像路由的嵌入编码器）。
// Backend: "" / "onnx"（内嵌 ONNX，默认）| "openai"（OpenAI 兼容嵌入端点）。
type RouteSemanticConfig struct {
	Backend string `json:"backend"`
	BaseURL string `json:"baseURL"`
	Model   string `json:"model"`
	APIKey  string `json:"apiKey"`
}

// RouteConfig 一条智能路由：入口名 + 调度策略 + 绑定的目标模型 + 语义路由配置
// （语义后端 / 示例话语 / 阈值 / 关键词，供 model="auto" 语义入口自动选路）。
type RouteConfig struct {
	Policy   string              `json:"policy"` // priority | roundrobin | random | weighted | semantic
	Targets  []RouteTarget       `json:"targets"`
	Semantic RouteSemanticConfig `json:"semantic,omitempty"` // 判定引擎（policy=semantic 时生效）
}

var (
	routes   = map[string]RouteConfig{} // routeName -> config
	routesMu sync.RWMutex
)

func routingRoutesPath() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		dir = os.TempDir()
	}
	path := filepath.Join(dir, "token-client")
	os.MkdirAll(path, 0700)
	return filepath.Join(path, "routing_routes.json")
}

func loadRoutes() {
	f, err := os.Open(routingRoutesPath())
	if err != nil {
		return
	}
	defer f.Close()
	var data map[string]RouteConfig
	if json.NewDecoder(f).Decode(&data) != nil {
		return
	}
	routesMu.Lock()
	routes = data
	routesMu.Unlock()
}

func saveRoutes() {
	routesMu.RLock()
	data := make(map[string]RouteConfig, len(routes))
	for k, v := range routes {
		data[k] = v
	}
	routesMu.RUnlock()

	f, err := os.Create(routingRoutesPath())
	if err != nil {
		return
	}
	defer f.Close()
	json.NewEncoder(f).Encode(data)
}

func init() {
	loadRoutes()
}

// RouteTargetMeta 前端路由卡片展示/编辑单个绑定模型的配置（优先级、权重、难度、专长）
type RouteTargetMeta struct {
	Model        string   `json:"model"`
	Priority     int      `json:"priority"`
	Weight       int      `json:"weight"`
	Complexity   []string `json:"complexity,omitempty"`   // 承接难度档位
	Capabilities []string `json:"capabilities,omitempty"` // 专长标签
}

// RouteInfo 前端路由页展示用
type RouteInfo struct {
	RouteName      string                     `json:"routeName"`
	Policy         string                     `json:"policy"`
	Targets        []string                   `json:"targets"`        // 绑定的目标模型名（带前缀）
	TargetExamples map[string][]string        `json:"targetExamples"` // model -> 该模型的示例话语
	TargetMeta     map[string]RouteTargetMeta `json:"targetMeta"`     // model -> 优先级 / 权重 / 画像
	Semantic       RouteSemanticConfig        `json:"semantic"`
}

// GetRoutes 返回全部路由
func (a *App) GetRoutes() []RouteInfo {
	routesMu.RLock()
	defer routesMu.RUnlock()

	names := make([]string, 0, len(routes))
	for n := range routes {
		names = append(names, n)
	}
	sort.Strings(names)

	out := make([]RouteInfo, 0, len(names))
	for _, n := range names {
		rc := routes[n]
		info := RouteInfo{
			RouteName:      n,
			Policy:         rc.Policy,
			Targets:        make([]string, 0, len(rc.Targets)),
			TargetExamples: make(map[string][]string, len(rc.Targets)),
			TargetMeta:     make(map[string]RouteTargetMeta, len(rc.Targets)),
		}
		if info.Policy == "" {
			info.Policy = router.DefaultPolicy
		}
		info.Semantic = rc.Semantic
		for _, t := range rc.Targets {
			info.Targets = append(info.Targets, t.Model)
			if len(t.Examples) > 0 {
				info.TargetExamples[t.Model] = append([]string(nil), t.Examples...)
			}
			info.TargetMeta[t.Model] = RouteTargetMeta{
				Model:        t.Model,
				Priority:     t.Priority,
				Weight:       t.Weight,
				Complexity:   append([]string(nil), t.Complexity...),
				Capabilities: append([]string(nil), t.Capabilities...),
			}
		}
		out = append(out, info)
	}
	return out
}

// AddRoute 新建一条智能路由（空路由，随后可在卡片内添加模型）
func (a *App) AddRoute(routeName string) map[string]interface{} {
	routeName = trimSpace(routeName)
	if routeName == "" {
		return map[string]interface{}{"ok": false, "error": "route name is required"}
	}
	routesMu.Lock()
	if _, exists := routes[routeName]; exists {
		routesMu.Unlock()
		return map[string]interface{}{"ok": false, "error": "route already exists"}
	}
	routes[routeName] = RouteConfig{Policy: router.DefaultPolicy}
	routesMu.Unlock()
	saveRoutes()
	if a.router != nil {
		a.router.SetPolicy(routeName, router.DefaultPolicy)
	}
	a.rebuildSemanticRouter()
	return map[string]interface{}{"ok": true}
}

// RemoveRoute 删除一条路由
func (a *App) RemoveRoute(routeName string) map[string]interface{} {
	routesMu.Lock()
	if _, exists := routes[routeName]; !exists {
		routesMu.Unlock()
		return map[string]interface{}{"ok": false, "error": "route not found"}
	}
	delete(routes, routeName)
	routesMu.Unlock()
	saveRoutes()
	a.rebuildSemanticRouter()
	return map[string]interface{}{"ok": true}
}

// AddRouteModel 为指定路由绑定一个目标模型（只能绑定已有全局 key 的厂商模型）
func (a *App) AddRouteModel(routeName, modelName string) map[string]interface{} {
	spec, ok := proxy.ProviderByModelName(modelName)
	if !ok {
		return map[string]interface{}{"ok": false, "error": "no matching provider for model"}
	}
	if apiKey := providerApiKey(spec.ID); apiKey == "" {
		return map[string]interface{}{"ok": false, "error": "provider key not configured"}
	}

	routesMu.Lock()
	rc, exists := routes[routeName]
	if !exists {
		routesMu.Unlock()
		return map[string]interface{}{"ok": false, "error": "route not found"}
	}
	// 去重
	for _, t := range rc.Targets {
		if t.Model == modelName {
			routesMu.Unlock()
			return map[string]interface{}{"ok": true}
		}
	}
	rc.Targets = append(rc.Targets, RouteTarget{Model: modelName, ProviderType: spec.ID, Priority: len(rc.Targets), Weight: 1})
	routes[routeName] = rc
	routesMu.Unlock()
	saveRoutes()
	if a.router != nil {
		a.router.SetPolicy(routeName, rc.Policy)
	}
	a.rebuildSemanticRouter()
	return map[string]interface{}{"ok": true}
}

// RemoveRouteModel 从路由移除绑定的目标模型
func (a *App) RemoveRouteModel(routeName, modelName string) map[string]interface{} {
	routesMu.Lock()
	rc, exists := routes[routeName]
	if !exists {
		routesMu.Unlock()
		return map[string]interface{}{"ok": false, "error": "route not found"}
	}
	out := rc.Targets[:0]
	for _, t := range rc.Targets {
		if t.Model != modelName {
			out = append(out, t)
		}
	}
	rc.Targets = out
	routes[routeName] = rc
	routesMu.Unlock()
	saveRoutes()
	return map[string]interface{}{"ok": true}
}

// SetRoutePolicy 设置路由的调度策略
func (a *App) SetRoutePolicy(routeName, policy string) map[string]interface{} {
	routesMu.Lock()
	rc, exists := routes[routeName]
	if !exists {
		routesMu.Unlock()
		return map[string]interface{}{"ok": false, "error": "route not found"}
	}
	rc.Policy = policy
	routes[routeName] = rc
	routesMu.Unlock()
	saveRoutes()
	if a.router != nil {
		a.router.SetPolicy(routeName, policy)
	}
	return map[string]interface{}{"ok": true}
}

// routeTargetCandidates 把路由的目标模型转成路由候选（Relay 复用现有路由引擎）
func (a *App) routeTargetCandidates(routeName string) []router.Candidate {
	routesMu.RLock()
	rc, ok := routes[routeName]
	routesMu.RUnlock()
	if !ok {
		return nil
	}

	out := make([]router.Candidate, 0, len(rc.Targets))
	for _, t := range rc.Targets {
		spec, ok2 := proxy.ProviderByModelName(t.Model)
		if !ok2 {
			continue
		}
		keys := allProviderKeysForType(spec.ID)
		if len(keys) == 0 {
			out = append(out, router.Candidate{
				ModelName:    t.Model,
				Backend:      t.Model,
				URL:          providerBaseURL(spec.ID),
				ProviderType: spec.ID,
				APIKey:       providerApiKey(spec.ID),
				Priority:     t.Priority,
				Weight:       t.Weight,
				Family:       proxy.ProviderFamilyName(spec.ID),
			})
		} else {
			for _, k := range keys {
				backendName := t.Model
				if k.Label != "" {
					backendName = fmt.Sprintf("%s (%s)", t.Model, k.Label)
				} else if len(keys) > 1 {
					masked := k.ApiKey
					if len(masked) > 8 {
						masked = masked[:4] + "..." + masked[len(masked)-4:]
					}
					backendName = fmt.Sprintf("%s (%s)", t.Model, masked)
				}
				targetURL := k.BaseURL
				if targetURL == "" {
					targetURL = spec.DefaultBaseURL
				}
				out = append(out, router.Candidate{
					ModelName:    t.Model,
					Backend:      backendName,
					URL:          targetURL,
					ProviderType: spec.ID,
					APIKey:       k.ApiKey,
					Priority:     t.Priority,
					Weight:       t.Weight,
					Family:       proxy.ProviderFamilyName(spec.ID),
				})
			}
		}
	}
	// 按配置的优先级排序（PriorityPolicy 真正按优先级择优）
	sort.SliceStable(out, func(a, b int) bool {
		return out[a].Priority < out[b].Priority
	})
	return out
}

// SetRouteSemantics 配置路由的判定引擎（嵌入模型）。
// backend: "" / "onnx"（内嵌 ONNX，默认）| "openai"（OpenAI 兼容嵌入端点）；
// openai 模式附带 baseURL/model/apiKey。示例与画像按绑定模型单独配置。
func (a *App) SetRouteSemantics(routeName, backend, baseURL, model, apiKey string) map[string]interface{} {
	backend = trimSpace(backend)
	switch backend {
	case "", "onnx", "openai":
	default:
		return map[string]interface{}{"ok": false, "error": "unknown embedding backend: " + backend}
	}
	if backend == "" {
		backend = "onnx"
	}
	if backend == "openai" {
		if trimSpace(baseURL) == "" || trimSpace(model) == "" {
			return map[string]interface{}{"ok": false, "error": "openai embedding requires baseURL and model"}
		}
	}

	routesMu.Lock()
	rc, exists := routes[routeName]
	if !exists {
		routesMu.Unlock()
		return map[string]interface{}{"ok": false, "error": "route not found"}
	}
	rc.Semantic = RouteSemanticConfig{
		Backend: backend,
		BaseURL: trimSpace(baseURL),
		Model:   trimSpace(model),
		APIKey:  apiKey,
	}
	routes[routeName] = rc
	routesMu.Unlock()
	saveRoutes()
	a.rebuildSemanticRouter()
	return map[string]interface{}{"ok": true}
}

// SetRouteTargetExamples 为路由绑定模型的语义策略配置「示例话语」：
// 这些话语决定语义策略下哪些请求应交给该模型处理。
func (a *App) SetRouteTargetExamples(routeName, model string, examples []string) map[string]interface{} {
	examples = cleanStrs(examples)

	routesMu.Lock()
	rc, exists := routes[routeName]
	if !exists {
		routesMu.Unlock()
		return map[string]interface{}{"ok": false, "error": "route not found"}
	}
	found := false
	for i := range rc.Targets {
		if rc.Targets[i].Model == model {
			rc.Targets[i].Examples = examples
			found = true
			break
		}
	}
	routesMu.Unlock()
	if !found {
		return map[string]interface{}{"ok": false, "error": "model not bound to route"}
	}
	routesMu.Lock()
	routes[routeName] = rc
	routesMu.Unlock()
	saveRoutes()
	a.rebuildSemanticRouter()
	return map[string]interface{}{"ok": true}
}

// SetRouteTargetPriority 设置路由绑定模型的优先级（越小越靠前，priority 策略下优先选择）。
func (a *App) SetRouteTargetPriority(routeName, modelName string, priority int) map[string]interface{} {
	routesMu.Lock()
	rc, exists := routes[routeName]
	if !exists {
		routesMu.Unlock()
		return map[string]interface{}{"ok": false, "error": "route not found"}
	}
	found := false
	for i := range rc.Targets {
		if rc.Targets[i].Model == modelName {
			rc.Targets[i].Priority = priority
			found = true
			break
		}
	}
	routesMu.Unlock()
	if !found {
		return map[string]interface{}{"ok": false, "error": "model not bound to route"}
	}
	routesMu.Lock()
	routes[routeName] = rc
	routesMu.Unlock()
	saveRoutes()
	return map[string]interface{}{"ok": true}
}

// SetRouteTargetProfile 设置路由绑定模型的路由画像：专长标签（多选）+ 承接难度（多选）。
// 画像决定语义路由下该模型接什么活：难度不在承接范围的请求不会选它，再按专长相似度择优。
func (a *App) SetRouteTargetProfile(routeName, modelName string, capabilities, complexity []string) map[string]interface{} {
	capabilities = cleanStrs(capabilities)
	complexity = cleanStrs(complexity)
	// 校验专长标签 ID
	validCaps := make(map[string]bool)
	for _, c := range semanticrouter.CapabilityIDs() {
		validCaps[c] = true
	}
	for _, c := range capabilities {
		if !validCaps[c] {
			return map[string]interface{}{"ok": false, "error": "unknown capability: " + c}
		}
	}
	// 校验难度档位
	validTiers := map[string]bool{semanticrouter.TierEasy: true, semanticrouter.TierMedium: true, semanticrouter.TierHard: true}
	for _, t := range complexity {
		if !validTiers[t] {
			return map[string]interface{}{"ok": false, "error": "unknown complexity tier: " + t}
		}
	}

	routesMu.Lock()
	rc, exists := routes[routeName]
	if !exists {
		routesMu.Unlock()
		return map[string]interface{}{"ok": false, "error": "route not found"}
	}
	found := false
	for i := range rc.Targets {
		if rc.Targets[i].Model == modelName {
			rc.Targets[i].Capabilities = capabilities
			rc.Targets[i].Complexity = complexity
			found = true
			break
		}
	}
	routesMu.Unlock()
	if !found {
		return map[string]interface{}{"ok": false, "error": "model not bound to route"}
	}
	routesMu.Lock()
	routes[routeName] = rc
	routesMu.Unlock()
	saveRoutes()
	a.rebuildSemanticRouter()
	return map[string]interface{}{"ok": true}
}

// SetRouteTargetWeight 设置路由绑定模型的权重（weighted 策略下按比例分配请求，权重越大承担越多）。
func (a *App) SetRouteTargetWeight(routeName, modelName string, weight int) map[string]interface{} {
	if weight < 0 {
		weight = 0
	}
	routesMu.Lock()
	rc, exists := routes[routeName]
	if !exists {
		routesMu.Unlock()
		return map[string]interface{}{"ok": false, "error": "route not found"}
	}
	found := false
	for i := range rc.Targets {
		if rc.Targets[i].Model == modelName {
			rc.Targets[i].Weight = weight
			found = true
			break
		}
	}
	routesMu.Unlock()
	if !found {
		return map[string]interface{}{"ok": false, "error": "model not bound to route"}
	}
	routesMu.Lock()
	routes[routeName] = rc
	routesMu.Unlock()
	saveRoutes()
	return map[string]interface{}{"ok": true}
}

// TestSemanticRoute 用指定路由的语义索引测试一段文本会命中哪个绑定模型（前端「试一试」用）。
func (a *App) TestSemanticRoute(routeName, text string) map[string]interface{} {
	sr := a.routeSemanticFor(routeName)
	if sr == nil {
		return map[string]interface{}{"ok": false, "error": "route has no semantic policy configured"}
	}
	d := sr.Classify(text)
	out := map[string]interface{}{
		"ok":        true,
		"route":     d.Route,
		"score":     d.Score,
		"margin":    d.Margin,
		"threshold": d.Threshold,
		"reason":    d.Reason,
	}
	// 画像路由：附带全部候选模型的符合度（前端「试一试」展示各模型命中情况）
	if sc, ok := sr.(interface {
		ScoreAll(text string) semanticrouter.ScoreAllBreakdown
	}); ok {
		b := sc.ScoreAll(text)
		out["scores"] = b.Scores
		out["difficulty"] = b.Difficulty
		out["confidence"] = b.Confidence
	}
	return out
}

// rebuildSemanticRouter 根据当前路由配置重建语义索引（App 启动与路由语义变更时调用）。
// 每条 policy=semantic 的路由单独建一个语义索引：标签 = 该路由绑定的目标模型。
//
//	预设分支（兼容旧配置）：
//	  - complexity：用嵌入对比 hard/easy 知识库判定难度，映射到绑定模型（便宜→昂贵）；
//	  - category:*：用内置意图示例 + 嵌入/词法相似度在意图间分类；
//	画像分支（新 UI 主路径）：按每个模型的 难度×专长 画像两维判定（ProfileClassifier）。
//
// 非 semantic 策略的路由不建索引。
func (a *App) rebuildSemanticRouter() {
	routesMu.RLock()

	routeOrder := make([]string, 0, len(routes))
	profileRoutes := make(map[string][]semanticrouter.ModelProfile, len(routes)) // 画像路由：难度×专长
	profileCfg := make(map[string]RouteSemanticConfig, len(routes))              // 画像路由的语义后端配置

	for name, rc := range routes {
		if rc.Policy != "semantic" {
			continue
		}
		routeOrder = append(routeOrder, name)

		// 画像路由：每个模型的 难度 × 专长 画像（内嵌 ONNX / OpenAI 兼容编码）
		profiles := make([]semanticrouter.ModelProfile, 0, len(rc.Targets))
		for _, t := range rc.Targets {
			profiles = append(profiles, semanticrouter.ModelProfile{
				Model:        t.Model,
				Capabilities: append([]string(nil), t.Capabilities...),
				Complexity:   append([]string(nil), t.Complexity...),
				Examples:     append([]string(nil), t.Examples...),
			})
		}
		profileRoutes[name] = profiles
		profileCfg[name] = rc.Semantic
	}
	routesMu.RUnlock()

	newMap := make(map[string]semanticrouter.TargetClassifier, len(routeOrder))
	for _, name := range routeOrder {
		profiles, ok := profileRoutes[name]
		if !ok {
			continue
		}
		// 难度 × 专长 两维判定（默认内嵌 ONNX 编码）
		p, err := a.routeSemanticProvider(profileCfg[name])
		if err != nil {
			log.Printf("[SEMANTIC] route %s embedding backend unavailable: %v (will use onnx)", name, err)
			p = semanticrouter.GetDefaultONNXProvider()
		}
		newMap[name] = semanticrouter.NewProfileClassifier(p, profiles, 0)
	}
	a.semanticMu.Lock()
	a.routeSemantics = newMap
	a.semanticMu.Unlock()
}

// routeSemanticProvider 按路由的判定引擎配置构建嵌入 Provider（画像路由的编码器）。
// 默认内嵌 ONNX；"openai" 为 OpenAI 兼容嵌入端点。
func (a *App) routeSemanticProvider(cfg RouteSemanticConfig) (semanticrouter.Provider, error) {
	switch cfg.Backend {
	case "", "onnx":
		return semanticrouter.GetDefaultONNXProvider(), nil

	case "openai":
		baseURL := trimSpace(cfg.BaseURL)
		model := trimSpace(cfg.Model)
		if baseURL == "" {
			return nil, fmt.Errorf("baseURL is required for openai backend")
		}
		if model == "" {
			return nil, fmt.Errorf("model is required for openai backend")
		}
		return semanticrouter.NewOpenAICompatibleProvider(semanticrouter.OpenAICompatibleConfig{
			BaseURL: baseURL,
			Model:   model,
			APIKey:  cfg.APIKey,
			Timeout: 30 * time.Second,
		})

	default:
		return nil, fmt.Errorf("unknown embedding backend %q", cfg.Backend)
	}
}

// cleanStrs 去空白与去重（保持顺序）。
func cleanStrs(in []string) []string {
	seen := make(map[string]bool, len(in))
	out := make([]string, 0, len(in))
	for _, s := range in {
		s = trimSpace(s)
		if s == "" || seen[s] {
			continue
		}
		seen[s] = true
		out = append(out, s)
	}
	return out
}

// trimSpace 简易去首尾空白
func trimSpace(s string) string {
	i := 0
	for i < len(s) && (s[i] == ' ' || s[i] == '\t' || s[i] == '\n' || s[i] == '\r') {
		i++
	}
	j := len(s)
	for j > i && (s[j-1] == ' ' || s[j-1] == '\t' || s[j-1] == '\n' || s[j-1] == '\r') {
		j--
	}
	return s[i:j]
}
