package relay

import (
	"fmt"
	"io"
	"log"
	"net/http"
	"path/filepath"
	"strings"

	"token-wails/internal/gateway/protocol"
)

// ── GeminiAdaptor ────────────────────────────────────────

type GeminiAdaptor struct{}

func (a *GeminiAdaptor) Init(meta *Meta) {}

func (a *GeminiAdaptor) GetRequestURL(meta *Meta) (string, error) {
	base := strings.TrimRight(meta.BaseURL, "/")
	// 去重：base 末尾已是 /v1 时去掉，避免 .../v1/v1beta/...
	if filepath.Base(base) == "v1" {
		base = strings.TrimSuffix(base, "/v1")
	}
	action := "generateContent"
	if meta.IsStream {
		action = "streamGenerateContent?alt=sse"
	}
	return fmt.Sprintf("%s/v1beta/models/%s:%s", base, meta.OriginModelName, action), nil
}

func (a *GeminiAdaptor) SetupRequestHeader(ctx *RelayContext, req *http.Request, meta *Meta) error {
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-goog-api-key", meta.APIKey)
	return nil
}

func (a *GeminiAdaptor) DoRequest(ctx *RelayContext, meta *Meta, body io.Reader) (*http.Response, error) {
	raw, err := io.ReadAll(body)
	if err != nil {
		return nil, err
	}

	gemBody, err := protocol.ConvertOpenAIRequestToGemini(raw, meta.ProviderType)
	if err != nil {
		log.Printf("[GEMINI] convert request error: %v", err)
		return nil, err
	}

	url, _ := a.GetRequestURL(meta)
	log.Printf("[GEMINI] → POST %s (providerType=%d body=%d bytes)", url, meta.ProviderType, len(gemBody))
	req, err := http.NewRequestWithContext(ctx.Context(), "POST", url, strings.NewReader(string(gemBody)))
	if err != nil {
		return nil, err
	}
	a.SetupRequestHeader(ctx, req, meta)
	return DoHTTP(req)
}

func (a *GeminiAdaptor) DoResponse(ctx *RelayContext, resp *http.Response, meta *Meta) (*Usage, *ErrorWithStatusCode) {
	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		return nil, &ErrorWithStatusCode{
			StatusCode: resp.StatusCode,
			Error:      ErrorDetail{Message: string(body), Type: "upstream_error"},
		}
	}
	if meta.IsStream {
		return a.handleGeminiStream(ctx, resp)
	}
	return a.handleGeminiNormal(ctx, resp)
}

func (a *GeminiAdaptor) handleGeminiNormal(ctx *RelayContext, resp *http.Response) (*Usage, *ErrorWithStatusCode) {
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, &ErrorWithStatusCode{
			StatusCode: http.StatusInternalServerError,
			Error:      ErrorDetail{Message: err.Error(), Type: "read_error"},
		}
	}

	out, usage, err := protocol.ConvertGeminiResponseToOpenAI(body)
	if err != nil {
		log.Printf("[GEMINI] convert response error: %v", err)
		return nil, &ErrorWithStatusCode{
			StatusCode: http.StatusInternalServerError,
			Error:      ErrorDetail{Message: err.Error(), Type: "conversion_error"},
		}
	}

	ctx.W.Header().Set("Content-Type", "application/json")
	if _, err := ctx.W.Write(out); err != nil {
		log.Printf("[GEMINI] write response error: %v", err)
	}
	return bifrostUsageToRelay(usage), nil
}

func (a *GeminiAdaptor) handleGeminiStream(ctx *RelayContext, resp *http.Response) (*Usage, *ErrorWithStatusCode) {
	ctx.W.Header().Set("Content-Type", "text/event-stream")
	ctx.W.Header().Set("Cache-Control", "no-cache")

	usage, err := protocol.StreamGeminiResponseToOpenAI(resp.Body, ctx.W)
	if err != nil {
		log.Printf("[GEMINI] stream convert error: %v", err)
		return nil, &ErrorWithStatusCode{
			StatusCode: http.StatusInternalServerError,
			Error:      ErrorDetail{Message: err.Error(), Type: "conversion_error"},
		}
	}
	return bifrostUsageToRelay(usage), nil
}

func (a *GeminiAdaptor) GetProviderName() string {
	return "gemini"
}
