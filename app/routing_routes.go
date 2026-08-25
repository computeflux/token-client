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

// defaultOllamaEmbedModel 路由选用 ollama 语义后端且未指定模型时使用的默认嵌入模型。
const defaultOllamaEmbedModel = "nomic-embed-text"

// RouteTarget 路由绑定的目标模型
type RouteTarget struct {
	Model        string   `json:"model"` // 带厂商前缀的模型名，如 "deepseek:deepseek-chat"
	ProviderType uint16   `json:"providerType"`
	Examples     []string `json:"examples,omitempty"` // 语义策略下该模型对应的示例话语
	Priority     int      `json:"priority"`           // 优先级，越小越靠前（priority 策略下优先选择）
	Weight       int      `json:"weight,omitempty"`   // 权重，越大承担请求越多（weighted 策略下按比例分配）
	Role         string   `json:"role,omitempty"`     // 语义路由中的角色（复杂度等级 / 分类意图等）
}

// RouteSemanticConfig 一条路由专用的语义后端（用于把该路由的示例话语匹配到入口请求）。
// Backend: "" / "lexical"（内置词法，默认）| "preset"（开箱即用预设）| "ollama"（程序自动启动）| "openai"（自定义端点）
// Preset: 仅 Backend=="preset" 时有意义："complexity" | "category:dev" | …（见 semanticrouter.CategoryPresets）
type RouteSemanticConfig struct {
	Backend string `json:"backend"` // 空 = lexical
	Preset  string `json:"preset"`  // 开箱即用预设 ID
	BaseURL string `json:"baseURL"`
	Model   string `json:"model"`
	APIKey  string `json:"apiKey"`
}

// RouteConfig 一条智能路由：入口名 + 调度策略 + 绑定的目标模型 + 语义路由配置
// （语义后端 / 示例话语 / 阈值 / 关键词，供 model="auto" 语义入口自动选路）。
type RouteConfig struct {
	Policy    string              `json:"policy"`             // priority | roundrobin | random
	Targets   []RouteTarget       `json:"targets"`            // 候选模型池
	Semantic  RouteSemanticConfig `json:"semantic,omitempty"` // 该路由专用的语义后端
	Examples  []string            `json:"examples"`           // 语义示例话语：触发该路由的典型用户消息
	Threshold float64             `json:"threshold"`          // 语义命中阈值 0~1（0 = 使用默认）
	Keywords  []string            `json:"keywords"`           // 硬性关键词（可选）：命中即强制选该路由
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

// RouteTargetMeta 前端路由卡片展示/编辑单个绑定模型的配置（优先级、权重、角色）
type RouteTargetMeta struct {
	Model    string `json:"model"`
	Priority int    `json:"priority"`
	Weight   int    `json:"weight"`
	Role     string `json:"role"`
}

// RouteInfo 前端路由页展示用
type RouteInfo struct {
	RouteName      string                     `json:"routeName"`
	Policy         string                     `json:"policy"`
	Targets        []string                   `json:"targets"`        // 绑定的目标模型名（带前缀）
	TargetExamples map[string][]string        `json:"targetExamples"` // model -> 语义策略下该模型的示例话语
	TargetMeta     map[string]RouteTargetMeta `json:"targetMeta"`     // model -> 优先级 / 角色
	Semantic       RouteSemanticConfig        `json:"semantic"`
	Threshold      float64                    `json:"threshold"`
	Keywords       []string                   `json:"keywords"`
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
		info.Threshold = rc.Threshold
		info.Keywords = append([]string(nil), rc.Keywords...)
		info.Semantic = rc.Semantic
		for _, t := range rc.Targets {
			info.Targets = append(info.Targets, t.Model)
			if len(t.Examples) > 0 {
				info.TargetExamples[t.Model] = append([]string(nil), t.Examples...)
			}
			info.TargetMeta[t.Model] = RouteTargetMeta{
				Model:    t.Model,
				Priority: t.Priority,
				Weight:   t.Weight,
				Role:     t.Role,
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
	// 若该路由是分类预设且新模型尚无自定义示例，自动填入对应内置意图示例
	if rc.Semantic.Backend == "preset" {
		if cat, ok := semanticrouter.FindCategoryPreset(rc.Semantic.Preset); ok && len(cat.Intents) > 0 {
			last := &rc.Targets[len(rc.Targets)-1]
			if len(last.Examples) == 0 {
				last.Examples = append([]string(nil), cat.Intents[(len(rc.Targets)-1)%len(cat.Intents)].Examples...)
			}
		}
	}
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

// SetRouteSemantics 配置路由的语义后端 + 阈值 + 关键词（作用于该路由的语义策略）。
// backend: "onnx"（内嵌，默认）| "lexical" | "ollama" | "openai"；
// ollama/openai 模式附带 baseURL/model/apiKey。
// 示例话语按绑定模型单独配置（SetRouteTargetExamples），供语义策略择优。
func (a *App) SetRouteSemantics(routeName, backend, baseURL, model, apiKey string, threshold float64, keywords []string) map[string]interface{} {
	backend = trimSpace(backend)
	switch backend {
	case "", "onnx", "lexical", "preset", "ollama", "openai":
	default:
		return map[string]interface{}{"ok": false, "error": "unknown semantic backend: " + backend}
	}
	keywords = cleanStrs(keywords)
	if threshold < 0 {
		threshold = 0
	}
	if threshold > 1 {
		threshold = 1
	}
	if backend == "" {
		backend = "onnx"
	}
	if backend == "preset" {
		return map[string]interface{}{"ok": false, "error": "preset backend requires a preset; use SetRouteSemanticPreset"}
	}

	routesMu.Lock()
	rc, exists := routes[routeName]
	if !exists {
		routesMu.Unlock()
		return map[string]interface{}{"ok": false, "error": "route not found"}
	}
	rc.Semantic = RouteSemanticConfig{
		Backend: backend, // Preset 置空：切到非预设后端时清除旧预设
		BaseURL: trimSpace(baseURL),
		Model:   trimSpace(model),
		APIKey:  apiKey,
	}
	rc.Threshold = threshold
	rc.Keywords = keywords
	routes[routeName] = rc
	routesMu.Unlock()
	saveRoutes()

	// 重建时若该路由选了 ollama，程序会自动拉起本机 Ollama / 拉取模型
	a.rebuildSemanticRouter()
	return map[string]interface{}{"ok": true}
}

// SetRouteSemanticPreset 为路由配置「开箱即用」的预设语义策略：
// 无需手写示例话语即可用。preset: "complexity"（复杂度路由）| "category:dev" | …
//
//	autoFill=true 且 preset 为分类预设时，会把该预设的内置示例自动分配到尚无自定义
//	示例的绑定模型（模型按添加顺序对应内置意图），用户仍可后续在 lexical 模式下微调。
func (a *App) SetRouteSemanticPreset(routeName, preset string, autoFill bool) map[string]interface{} {
	preset = trimSpace(preset)
	if preset == "" {
		return map[string]interface{}{"ok": false, "error": "preset is required"}
	}
	valid := preset == semanticrouter.ComplexityPresetID
	if !valid {
		if _, ok := semanticrouter.FindCategoryPreset(preset); ok {
			valid = true
		}
	}
	if !valid {
		return map[string]interface{}{"ok": false, "error": "unknown preset: " + preset}
	}

	routesMu.Lock()
	rc, exists := routes[routeName]
	if !exists {
		routesMu.Unlock()
		return map[string]interface{}{"ok": false, "error": "route not found"}
	}
	rc.Semantic = RouteSemanticConfig{Backend: "preset", Preset: preset}
	if autoFill {
		if cat, ok := semanticrouter.FindCategoryPreset(preset); ok && len(cat.Intents) > 0 {
			for i := range rc.Targets {
				if len(rc.Targets[i].Examples) == 0 {
					rc.Targets[i].Examples = append([]string(nil), cat.Intents[i%len(cat.Intents)].Examples...)
				}
			}
		}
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

// SetRouteTargetRole 设置路由绑定模型在语义路由中的角色（复杂度等级 / 分类意图等）。
func (a *App) SetRouteTargetRole(routeName, modelName, role string) map[string]interface{} {
	role = trimSpace(role)
	routesMu.Lock()
	rc, exists := routes[routeName]
	if !exists {
		routesMu.Unlock()
		return map[string]interface{}{"ok": false, "error": "route not found"}
	}
	found := false
	for i := range rc.Targets {
		if rc.Targets[i].Model == modelName {
			rc.Targets[i].Role = role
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
	return map[string]interface{}{
		"ok":        true,
		"route":     d.Route,
		"score":     d.Score,
		"margin":    d.Margin,
		"threshold": d.Threshold,
		"reason":    d.Reason,
	}
}

// rebuildSemanticRouter 根据当前路由配置重建语义索引（App 启动与路由语义变更时调用）。
// 每条 policy=semantic 的路由单独建一个语义索引：标签 = 该路由绑定的目标模型。
//
//	预设分支：
//	  - complexity：用嵌入对比 hard/easy 知识库判定难度，映射到绑定模型（便宜→昂贵）；
//	  - category:*：用内置意图示例 + 嵌入/词法相似度在意图间分类；
//	  - lexical/ollama/openai：每个模型用自己配置的示例话语（Examples）匹配。
//
// 非 semantic 策略的路由不建索引。
func (a *App) rebuildSemanticRouter() {
	routesMu.RLock()

	routeOrder := make([]string, 0, len(routes))
	routeDocs := make(map[string][]semanticrouter.RouteDoc, len(routes)) // Router 类（lexical/ollama/openai/onnx + category 预设）
	complexityRoutes := make(map[string][]string, len(routes))           // complexity 预设：模型按绑定顺序
	presetRoutes := make(map[string]struct{}, len(routes))               // 使用默认嵌入后端的预设路由

	for name, rc := range routes {
		if rc.Policy != "semantic" {
			continue
		}
		routeOrder = append(routeOrder, name)

		// 开箱即用预设
		if rc.Semantic.Backend == "preset" {
			if rc.Semantic.Preset == semanticrouter.ComplexityPresetID || rc.Semantic.Preset == "" {
				models := make([]string, 0, len(rc.Targets))
				for _, t := range rc.Targets {
					models = append(models, t.Model)
				}
				complexityRoutes[name] = models
				continue
			}
			if cat, ok := semanticrouter.FindCategoryPreset(rc.Semantic.Preset); ok && len(cat.Intents) > 0 {
				docs := make([]semanticrouter.RouteDoc, 0, len(rc.Targets))
				for i, t := range rc.Targets {
					examples := t.Examples
					if len(examples) == 0 {
						examples = cat.Intents[i%len(cat.Intents)].Examples
					}
					docs = append(docs, semanticrouter.RouteDoc{
						Name:      t.Model,
						Examples:  examples,
						Threshold: rc.Threshold,
						Keywords:  rc.Keywords,
					})
				}
				routeDocs[name] = docs
				presetRoutes[name] = struct{}{}
				continue
			}
		}

		// 常规：onnx / lexical / ollama / openai，per-model examples
		docs := make([]semanticrouter.RouteDoc, 0, len(rc.Targets))
		for _, t := range rc.Targets {
			docs = append(docs, semanticrouter.RouteDoc{
				Name:      t.Model,
				Examples:  t.Examples,
				Threshold: rc.Threshold,
				Keywords:  rc.Keywords,
			})
		}
		// 该路由的语义后端（默认使用嵌入式 ONNX）
		if p, err := a.routeSemanticProvider(rc.Semantic); err != nil {
			log.Printf("[SEMANTIC] route %s backend %q unavailable: %v (will use onnx/lexical)", name, rc.Semantic.Backend, err)
		} else if p != nil {
			for i := range docs {
				docs[i].Provider = p
			}
		} else {
			// 未显式指定或默认时使用内嵌 ONNX 小模型 Provider
			onnxP := semanticrouter.GetDefaultONNXProvider()
			for i := range docs {
				docs[i].Provider = onnxP
			}
		}
		routeDocs[name] = docs
	}

	// 预设路由的默认嵌入后端：优先使用内嵌 ONNX 小模型，无需外部服务
	var presetProvider semanticrouter.Provider = semanticrouter.GetDefaultONNXProvider()
	if presetProvider != nil {
		for name := range presetRoutes {
			docs := routeDocs[name]
			for i := range docs {
				docs[i].Provider = presetProvider
			}
			routeDocs[name] = docs
		}
	}
	routesMu.RUnlock()

	newMap := make(map[string]semanticrouter.TargetClassifier, len(routeOrder))
	for _, name := range routeOrder {
		if models, ok := complexityRoutes[name]; ok {
			newMap[name] = semanticrouter.NewComplexityTarget(models, semanticrouter.DefaultComplexityRules(), presetProvider)
		} else {
			newMap[name] = semanticrouter.NewWithProvider(routeDocs[name], presetProvider)
		}
	}
	a.semanticMu.Lock()
	a.routeSemantics = newMap
	a.semanticMu.Unlock()
}

// routeSemanticProvider 按路由的语义后端配置构建 Provider。
// 返回 nil Provider 表示用默认词法；返回 err 表示配置了真实后端但不可用。
// ollama 模式会触发「程序自动启动本机 Ollama / 拉取模型」。
func (a *App) routeSemanticProvider(cfg RouteSemanticConfig) (semanticrouter.Provider, error) {
	switch cfg.Backend {
	case "", "onnx":
		return semanticrouter.GetDefaultONNXProvider(), nil

	case "lexical":
		return nil, nil

	case "ollama":
		host := semBackendHost(cfg.BaseURL)
		model := semBackendModel(cfg.Model)
		if _, err := semanticrouter.EnsureOllamaServer(host); err != nil {
			return nil, err
		}
		if _, err := semanticrouter.EnsureOllamaModel(model); err != nil {
			return nil, err
		}
		return semanticrouter.NewOpenAICompatibleProvider(semanticrouter.OpenAICompatibleConfig{
			BaseURL: host,
			Model:   model,
			APIKey:  cfg.APIKey,
			Timeout: 30 * time.Second,
		})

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
		return nil, fmt.Errorf("unknown semantic backend %q", cfg.Backend)
	}
}

// presetEmbeddingProvider 预设路由（complexity / category）的默认编码后端：
// 优先自动启动本机 Ollama 并拉取默认嵌入模型（真实语义、覆盖任意查询），
// 不可用（未安装/拉取失败）时回退内置词法（完全离线），保证开箱即用。
func (a *App) presetEmbeddingProvider() semanticrouter.Provider {
	if _, err := semanticrouter.EnsureOllamaServer(""); err != nil {
		log.Printf("[SEMANTIC] ollama unavailable for preset routing, using lexical: %v", err)
		return nil
	}
	model := semBackendModel("")
	if _, err := semanticrouter.EnsureOllamaModel(model); err != nil {
		log.Printf("[SEMANTIC] embedding model %s pull failed, using lexical: %v", model, err)
		return nil
	}
	p, err := semanticrouter.NewOpenAICompatibleProvider(semanticrouter.OpenAICompatibleConfig{
		BaseURL: semanticrouter.OllamaHost(),
		Model:   model,
		Timeout: 30 * time.Second,
	})
	if err != nil {
		return nil
	}
	return p
}

// semBackendHost 返回 ollama 模式的端点（未配置用默认本机地址）。
func semBackendHost(baseURL string) string {
	if trimSpace(baseURL) != "" {
		return trimSpace(baseURL)
	}
	return semanticrouter.OllamaHost()
}

// semBackendModel 返回 ollama 模式的嵌入模型（未配置用默认）。
func semBackendModel(model string) string {
	if trimSpace(model) != "" {
		return trimSpace(model)
	}
	return defaultOllamaEmbedModel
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
