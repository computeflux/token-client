package proxy

// BackendType 后端类型
type BackendType string

const (
	BackendOllama           BackendType = "ollama"
	BackendVLLM             BackendType = "vllm"
	BackendLMStudio         BackendType = "lmstudio"
	BackendLlamaCpp         BackendType = "llamacpp"
	BackendSGLang           BackendType = "sglang"
	BackendOpenAICompatible BackendType = "openai-compatible"
	BackendCommercial       BackendType = "commercial"
)

var AllBackends = []BackendType{BackendOllama, BackendVLLM, BackendLMStudio, BackendLlamaCpp, BackendSGLang, BackendOpenAICompatible, BackendCommercial}

// BackendConfig 单个后端配置
type BackendConfig struct {
	URL          string `json:"url"`
	Enabled      bool   `json:"enabled"`
	ProviderType uint16 `json:"providerType"` // 0=local, 1=OpenAI, 2=Claude, 3=Gemini, 4+=见 ProviderRegistry
	APIKey       string `json:"apiKey"`
}

// RoutingConfig 模型的智能路由配置（占位版：策略 + 后端优先级）
type RoutingConfig struct {
	Policy   string   `json:"policy,omitempty"`   // priority | roundrobin | random（缺省 priority）
	Priority []string `json:"priority,omitempty"` // 后端优先级顺序（BackendType 字符串）
}

// ModelBackendConfig 单个模型的全部后端配置
type ModelBackendConfig struct {
	Backends map[BackendType]BackendConfig `json:"backends"`
	Routing  RoutingConfig                 `json:"routing,omitempty"`
}

// ModelsConfigFile 模型配置文件根结构
type ModelsConfigFile struct {
	Models map[string]ModelBackendConfig `json:"models"`
}
