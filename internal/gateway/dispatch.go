package relay

import (
	"bytes"
	"errors"
	"log"
	"net/http"
	"strings"
)

// Dispatch 将 OpenAI 格式请求转发到上游并写回响应（含协议转换）。
// 由 ModelProxy.commercialHandler 与 Relay Server 共用，避免重复实现。
//
// 参数：
//   - baseURL: 上游服务地址
//   - apiKey: 上游 API key
//   - originModelName: 本地模型名
//   - providerFamily: 协议族名（"openai" / "anthropic" / "gemini"），用于选择 Adaptor
//   - body: 已读取的请求体（OpenAI 格式）
//
// 返回 usage（可能为 nil）；错误发生时若尚未写响应头，会写入 HTTP 错误响应。
func Dispatch(w http.ResponseWriter, r *http.Request, baseURL, apiKey, originModelName, providerFamily string, body []byte) (*Usage, error) {
	adaptor := GetAdaptorForProviderType(providerFamily)
	if adaptor == nil {
		http.Error(w, "unsupported provider type", http.StatusBadRequest)
		return nil, errors.New("unsupported provider type")
	}

	isStream := strings.Contains(string(body), `"stream":true`)

	ctx := NewRelayContext(w, r)
	meta := GetMetaByContext(ctx)
	meta.BaseURL = baseURL
	meta.APIKey = apiKey
	meta.OriginModelName = originModelName
	meta.RequestURLPath = r.URL.Path
	meta.IsStream = isStream

	adaptor.Init(meta)

	resp, err := adaptor.DoRequest(ctx, meta, bytes.NewReader(body))
	if err != nil {
		log.Printf("[RELAY DISPATCH] upstream error: %v", err)
		http.Error(w, err.Error(), http.StatusBadGateway)
		return nil, err
	}
	if resp != nil && resp.Body != nil {
		defer resp.Body.Close()
	}

	usage, bizErr := adaptor.DoResponse(ctx, resp, meta)
	if bizErr != nil {
		log.Printf("[RELAY DISPATCH] response error: %s", bizErr.Error.Message)
		// 若 adaptor 尚未写入响应头，则写入错误信息
		if w.Header().Get("Content-Type") == "" {
			http.Error(w, bizErr.Error.Message, bizErr.StatusCode)
		}
		return usage, errors.New(bizErr.Error.Message)
	}

	return usage, nil
}
