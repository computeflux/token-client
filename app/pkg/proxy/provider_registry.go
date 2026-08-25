package proxy

import (
	"sort"
	"strings"
)

// APIFamily 协议族
type APIFamily int

const (
	FamilyOpenAI    APIFamily = iota // OpenAI 兼容（含 deepseek/mistral/moonshot 等）
	FamilyAnthropic                  // Anthropic Messages API
	FamilyGemini                     // Gemini generateContent（?key= 鉴权）
	FamilyAzure                      // Azure OpenAI（api-key + api-version）
)

// AuthScheme 鉴权方式
type AuthScheme string

const (
	AuthBearer  AuthScheme = "bearer"    // Authorization: Bearer <key>
	AuthXAPIKey AuthScheme = "x-api-key" // x-api-key: <key>
	AuthQuery   AuthScheme = "query"     // ?key=<key>
	AuthAzure   AuthScheme = "azure"     // api-key header + api-version query
)

// ProviderSpec 厂家描述
type ProviderSpec struct {
	ID             uint16
	Name           string
	Prefix         string // 模型名前缀（如 "openai:"），用于 modelName → provider 匹配
	APIFamily      APIFamily
	AuthScheme     AuthScheme
	DefaultBaseURL string
	ModelsEndpoint string // 用于 key 校验的模型列表端点，空表示不校验
}

// ProviderRegistry 全厂家注册表。
// 0-3 与历史配置兼容（0=local, 1=OpenAI, 2=Claude, 3=Gemini），4+ 为新增厂家。
var ProviderRegistry = map[uint16]ProviderSpec{
	65535: {ID: 65535, Name: "ComputeFlux", Prefix: "computeflux:", APIFamily: FamilyOpenAI, AuthScheme: AuthBearer, DefaultBaseURL: "https://test-api.computeflux.ai", ModelsEndpoint: "/v1/models"},
	0:     {ID: 0, Name: "Local", APIFamily: FamilyOpenAI},
	1:     {ID: 1, Name: "OpenAI", Prefix: "openai:", APIFamily: FamilyOpenAI, AuthScheme: AuthBearer, DefaultBaseURL: "https://api.openai.com", ModelsEndpoint: "/v1/models"},
	2:     {ID: 2, Name: "Anthropic", Prefix: "anthropic:", APIFamily: FamilyAnthropic, AuthScheme: AuthXAPIKey, DefaultBaseURL: "https://api.anthropic.com", ModelsEndpoint: "/v1/models"},
	3:     {ID: 3, Name: "Google", Prefix: "google:", APIFamily: FamilyGemini, AuthScheme: AuthQuery, DefaultBaseURL: "https://generativelanguage.googleapis.com", ModelsEndpoint: "/v1beta/models"},
	4:     {ID: 4, Name: "DeepSeek", Prefix: "deepseek:", APIFamily: FamilyOpenAI, AuthScheme: AuthBearer, DefaultBaseURL: "https://api.deepseek.com", ModelsEndpoint: "/v1/models"},
	5:     {ID: 5, Name: "Mistral", Prefix: "mistral:", APIFamily: FamilyOpenAI, AuthScheme: AuthBearer, DefaultBaseURL: "https://api.mistral.ai", ModelsEndpoint: "/v1/models"},
	6:     {ID: 6, Name: "Cohere", Prefix: "cohere:", APIFamily: FamilyOpenAI, AuthScheme: AuthBearer, DefaultBaseURL: "https://api.cohere.com", ModelsEndpoint: "/v1/models"},
	7:     {ID: 7, Name: "Meta", Prefix: "meta:", APIFamily: FamilyOpenAI, AuthScheme: AuthBearer, DefaultBaseURL: "", ModelsEndpoint: ""},
	8:     {ID: 8, Name: "xAI", Prefix: "xai:", APIFamily: FamilyOpenAI, AuthScheme: AuthBearer, DefaultBaseURL: "https://api.x.ai", ModelsEndpoint: "/v1/models"},
	9:     {ID: 9, Name: "Groq", Prefix: "groq:", APIFamily: FamilyOpenAI, AuthScheme: AuthBearer, DefaultBaseURL: "https://api.groq.com/openai", ModelsEndpoint: "/v1/models"},
	10:    {ID: 10, Name: "Together", Prefix: "together:", APIFamily: FamilyOpenAI, AuthScheme: AuthBearer, DefaultBaseURL: "https://api.together.xyz", ModelsEndpoint: "/v1/models"},
	11:    {ID: 11, Name: "Fireworks", Prefix: "fireworks:", APIFamily: FamilyOpenAI, AuthScheme: AuthBearer, DefaultBaseURL: "https://api.fireworks.ai/inference", ModelsEndpoint: "/v1/models"},
	12:    {ID: 12, Name: "Azure", Prefix: "azure:", APIFamily: FamilyAzure, AuthScheme: AuthAzure, DefaultBaseURL: "", ModelsEndpoint: "/openai/models"},
	13:    {ID: 13, Name: "Perplexity", Prefix: "perplexity:", APIFamily: FamilyOpenAI, AuthScheme: AuthBearer, DefaultBaseURL: "https://api.perplexity.ai", ModelsEndpoint: "/v1/models"},
	14:    {ID: 14, Name: "Baidu", Prefix: "baidu:", APIFamily: FamilyOpenAI, AuthScheme: AuthBearer, DefaultBaseURL: "https://qianfan.baidubce.com", ModelsEndpoint: "/v2/models"},
	15:    {ID: 15, Name: "Zhipu", Prefix: "zhipu:", APIFamily: FamilyOpenAI, AuthScheme: AuthBearer, DefaultBaseURL: "https://open.bigmodel.cn/api/paas", ModelsEndpoint: "/v4/models"},
	16:    {ID: 16, Name: "Doubao", Prefix: "doubao:", APIFamily: FamilyOpenAI, AuthScheme: AuthBearer, DefaultBaseURL: "https://ark.cn-beijing.volces.com/api", ModelsEndpoint: "/v3/models"},
	17:    {ID: 17, Name: "Moonshot", Prefix: "moonshot:", APIFamily: FamilyOpenAI, AuthScheme: AuthBearer, DefaultBaseURL: "https://api.moonshot.cn", ModelsEndpoint: "/v1/models"},
	18:    {ID: 18, Name: "Yi", Prefix: "yi:", APIFamily: FamilyOpenAI, AuthScheme: AuthBearer, DefaultBaseURL: "https://api.lingyiwanwu.com", ModelsEndpoint: "/v1/models"},
	19:    {ID: 19, Name: "Baichuan", Prefix: "baichuan:", APIFamily: FamilyOpenAI, AuthScheme: AuthBearer, DefaultBaseURL: "https://api.baichuan-ai.com", ModelsEndpoint: "/v1/models"},
	20:    {ID: 20, Name: "SenseTime", Prefix: "sensetime:", APIFamily: FamilyOpenAI, AuthScheme: AuthBearer, DefaultBaseURL: "", ModelsEndpoint: ""},
	21:    {ID: 21, Name: "MiniMax", Prefix: "minimax:", APIFamily: FamilyOpenAI, AuthScheme: AuthBearer, DefaultBaseURL: "https://api.minimaxi.com", ModelsEndpoint: "/v1/models"},
}

// ProviderList 返回按 ID 排序的注册表条目（供前端绑定使用）
func ProviderList() []ProviderSpec {
	ids := make([]int, 0, len(ProviderRegistry))
	for id := range ProviderRegistry {
		ids = append(ids, int(id))
	}
	sort.Ints(ids)

	out := make([]ProviderSpec, 0, len(ids))
	for _, id := range ids {
		out = append(out, ProviderRegistry[uint16(id)])
	}
	return out
}

// GetProviderSpec 查注册表；未知 ID 返回 ok=false
func GetProviderSpec(providerType uint16) (ProviderSpec, bool) {
	spec, ok := ProviderRegistry[providerType]
	return spec, ok
}

// ProviderByModelName 按模型名前缀（如 "openai:gpt-4" 的 "openai:"）匹配厂商。
// 本地模型（无前缀或 "local"）返回 ok=false；匹配不到也返回 ok=false。
func ProviderByModelName(modelName string) (ProviderSpec, bool) {
	for _, spec := range ProviderRegistry {
		if spec.Prefix == "" {
			continue
		}
		if strings.HasPrefix(modelName, spec.Prefix) {
			return spec, true
		}
	}
	return ProviderSpec{}, false
}

// ProviderFamilyName 返回 adaptor 所需的协议族名（与 internal/gateway GetAdaptorForProviderType 对齐）
func ProviderFamilyName(providerType uint16) string {
	spec, ok := ProviderRegistry[providerType]
	if !ok {
		return "openai"
	}
	switch spec.APIFamily {
	case FamilyAnthropic:
		return "anthropic"
	case FamilyGemini:
		return "gemini"
	default:
		return "openai"
	}
}
