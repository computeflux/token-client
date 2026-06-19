package proxy

// BackendType 后端类型
type BackendType string

const (
	BackendOllama     BackendType = "ollama"
	BackendVLLM       BackendType = "vllm"
	BackendLMStudio   BackendType = "lmstudio"
	BackendLlamaCpp   BackendType = "llamacpp"
	BackendCommercial BackendType = "commercial"
)

var AllBackends = []BackendType{BackendOllama, BackendVLLM, BackendLMStudio, BackendLlamaCpp, BackendCommercial}

// BackendConfig 单个后端配置
type BackendConfig struct {
	URL          string `json:"url"`
	Enabled      bool   `json:"enabled"`
	ProviderType uint16 `json:"providerType"` // 0=local, 1=OpenAI, 2=Claude, 3=Gemini
	APIKey       string `json:"apiKey"`
}

// ModelBackendConfig 单个模型的全部后端配置
type ModelBackendConfig struct {
	Backends map[BackendType]BackendConfig `json:"backends"`
}

// ModelsConfigFile 模型配置文件根结构
type ModelsConfigFile struct {
	Models map[string]ModelBackendConfig `json:"models"`
}
