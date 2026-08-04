package errlog

import (
	"sync"
	"time"
)

// Stage 错误发生的阶段
const (
	StageStart    = "start"    // 代理启动失败
	StageHealth   = "health"   // 健康检查/模型下线
	StageRequest  = "request"  // 请求转换或上游请求失败
	StageResponse = "response" // 响应转换或上游返回错误
	StageUpstream = "upstream" // 本地模型反向代理上游错误
	StageGateway  = "gateway"  // 网关隧道转发错误
)

// Entry 一条调用错误日志。
type Entry struct {
	ID         int64  `json:"id"`
	Time       string `json:"time"` // RFC3339
	Model      string `json:"model,omitempty"`
	Provider   string `json:"provider,omitempty"` // openai / anthropic / gemini / local
	Stage      string `json:"stage"`
	StatusCode int    `json:"statusCode,omitempty"`
	Message    string `json:"message"`
}

// maxEntries 内存中最多保留的错误条数。
const maxEntries = 500

var (
	mu      sync.RWMutex
	entries []Entry
	nextID  int64 = 1

	// Notify 有新错误时回调（由 main 设置，用于向 UI 推送事件）。
	Notify func(Entry)
)

// Record 记录一条错误日志，并通过 Notify 回调推送给 UI。
func Record(e Entry) {
	if e.Time == "" {
		e.Time = time.Now().Format(time.RFC3339)
	}
	mu.Lock()
	e.ID = nextID
	nextID++
	entries = append(entries, e)
	if len(entries) > maxEntries {
		entries = entries[len(entries)-maxEntries:]
	}
	mu.Unlock()

	if Notify != nil {
		Notify(e)
	}
}

// List 返回全部错误日志（新 → 旧）。
func List() []Entry {
	mu.RLock()
	defer mu.RUnlock()
	out := make([]Entry, len(entries))
	for i := range entries {
		out[len(entries)-1-i] = entries[i]
	}
	return out
}

// Clear 清空错误日志，返回被清除的条数。
func Clear() int {
	mu.Lock()
	defer mu.Unlock()
	n := len(entries)
	entries = nil
	return n
}
