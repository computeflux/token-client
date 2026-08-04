package relay

import (
	"io"
	"log"
	"net/http"
	"path/filepath"
	"strings"

	"token-wails/internal/gateway/protocol"
)

// ── AnthropicAdaptor ─────────────────────────────────────
// 协议转换全部由本地 protocol 包完成（基于 github.com/maximhq/bifrost），
// 参考 tee-node pkg/api/gateway/relay_handler.go 的 convertRequest / convertResponse 模式。

type AnthropicAdaptor struct {
	OpenAIAdaptor
}

func (a *AnthropicAdaptor) Init(meta *Meta) {}

func (a *AnthropicAdaptor) GetRequestURL(meta *Meta) (string, error) {
	base := strings.TrimRight(meta.BaseURL, "/")
	// 去重：base 末尾已是 /v1 时不再重复拼接，避免 .../v1/v1/messages
	if filepath.Base(base) == "v1" {
		return base + "/messages", nil
	}
	return base + "/v1/messages", nil
}

func (a *AnthropicAdaptor) SetupRequestHeader(ctx *RelayContext, req *http.Request, meta *Meta) error {
	req.Header.Set("x-api-key", meta.APIKey)
	req.Header.Set("anthropic-version", "2023-06-01")
	req.Header.Set("Content-Type", "application/json")
	return nil
}

func (a *AnthropicAdaptor) DoRequest(ctx *RelayContext, meta *Meta, body io.Reader) (*http.Response, error) {
	raw, err := io.ReadAll(body)
	if err != nil {
		return nil, err
	}

	antBody, err := protocol.ConvertOpenAIRequestToAnthropic(raw, meta.ProviderType)
	if err != nil {
		log.Printf("[ANTHROPIC] convert request error: %v", err)
		return nil, err
	}

	url, _ := a.GetRequestURL(meta)
	log.Printf("[ANTHROPIC] → POST %s (providerType=%d body=%d bytes)", url, meta.ProviderType, len(antBody))
	req, err := http.NewRequestWithContext(ctx.Context(), "POST", url, strings.NewReader(string(antBody)))
	if err != nil {
		return nil, err
	}
	a.SetupRequestHeader(ctx, req, meta)
	return DoHTTP(req)
}

func (a *AnthropicAdaptor) DoResponse(ctx *RelayContext, resp *http.Response, meta *Meta) (*Usage, *ErrorWithStatusCode) {
	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		return nil, &ErrorWithStatusCode{
			StatusCode: resp.StatusCode,
			Error:      ErrorDetail{Message: string(body), Type: "upstream_error"},
		}
	}
	if meta.IsStream {
		return a.handleAnthropicStream(ctx, resp)
	}
	return a.handleAnthropicNormal(ctx, resp)
}

func (a *AnthropicAdaptor) handleAnthropicNormal(ctx *RelayContext, resp *http.Response) (*Usage, *ErrorWithStatusCode) {
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, &ErrorWithStatusCode{
			StatusCode: http.StatusInternalServerError,
			Error:      ErrorDetail{Message: err.Error(), Type: "read_error"},
		}
	}

	out, usage, err := protocol.ConvertAnthropicResponseToOpenAI(body)
	if err != nil {
		log.Printf("[ANTHROPIC] convert response error: %v", err)
		return nil, &ErrorWithStatusCode{
			StatusCode: http.StatusInternalServerError,
			Error:      ErrorDetail{Message: err.Error(), Type: "conversion_error"},
		}
	}

	ctx.W.Header().Set("Content-Type", "application/json")
	if _, err := ctx.W.Write(out); err != nil {
		log.Printf("[ANTHROPIC] write response error: %v", err)
	}
	return bifrostUsageToRelay(usage), nil
}

func (a *AnthropicAdaptor) handleAnthropicStream(ctx *RelayContext, resp *http.Response) (*Usage, *ErrorWithStatusCode) {
	ctx.W.Header().Set("Content-Type", "text/event-stream")
	ctx.W.Header().Set("Cache-Control", "no-cache")

	usage, err := protocol.StreamAnthropicResponseToOpenAI(resp.Body, ctx.W)
	if err != nil {
		log.Printf("[ANTHROPIC] stream convert error: %v", err)
		return nil, &ErrorWithStatusCode{
			StatusCode: http.StatusInternalServerError,
			Error:      ErrorDetail{Message: err.Error(), Type: "conversion_error"},
		}
	}
	return bifrostUsageToRelay(usage), nil
}

func (a *AnthropicAdaptor) GetProviderName() string {
	return "anthropic"
}
