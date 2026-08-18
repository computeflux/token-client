package main

import (
	"crypto/md5"
	"encoding/hex"
	"fmt"
	"time"
)

// MiningTask 挖矿列表条目。
// 字段以网关实际 schema 为准（MEW §9 Q1），当前为 mock 结构。
type MiningTask struct {
	ModelName string  `json:"modelName"`
	Compute   string  `json:"compute"`             // 算力描述（GPU 型号/数量等）
	Earnings  float64 `json:"earnings"`            // 收益（单位待确认）
	Status    string  `json:"status"`              // running / stopped ...
	ShareLink string  `json:"shareLink,omitempty"` // 共享开启时的私有链接
}

// ShareLink 私有链接信息（无价格共享）
type ShareLink struct {
	URL       string `json:"url"`
	ModelName string `json:"modelName"`
	CreatedAt int64  `json:"createdAt"`
}

// GetMiningTasks 获取挖矿列表（算力共享）。
// 未登录返回 {ok:false, reason:"not_logged_in"}。
//
// TODO(MEW P5-1): 网关已有挖矿列表接口，接入前返回 mock 数据（§9 Q1 待确认 schema）。
func (a *App) GetMiningTasks() map[string]interface{} {
	if a.getAccessToken() == "" {
		return map[string]interface{}{"ok": false, "reason": "not_logged_in"}
	}

	// MOCK: 接口确认前返回占位数据
	return map[string]interface{}{
		"ok": true,
		"tasks": []MiningTask{
			{ModelName: "qwen2.5:14b", Compute: "RTX 4090 ×1", Earnings: 12.34, Status: "running"},
			{ModelName: "llama3.1:8b", Compute: "RTX 3090 ×1", Earnings: 5.67, Status: "running"},
			{ModelName: "deepseek-r1:7b", Compute: "A100 ×1", Earnings: 0, Status: "stopped"},
		},
	}
}

// CreateShareLink 生成共享私有链接（无价格共享）。
//
// TODO(MEW P5-2): 私有链接生成接口待确认（§9 Q2），当前为 mock（本地生成占位链接）。
func (a *App) CreateShareLink(modelName string) map[string]interface{} {
	if a.getAccessToken() == "" {
		return map[string]interface{}{"ok": false, "reason": "not_logged_in"}
	}

	link := ShareLink{
		URL:       fmt.Sprintf("https://test.computeflux.ai/share/%s/%s", modelName, mockShareToken(modelName)),
		ModelName: modelName,
		CreatedAt: time.Now().Unix(),
	}
	return map[string]interface{}{"ok": true, "link": link}
}

// RevokeShareLink 撤销共享链接。
//
// TODO(MEW P5-2): 撤销接口待确认（§9 Q3），当前为 mock。
func (a *App) RevokeShareLink(modelName string) map[string]interface{} {
	if a.getAccessToken() == "" {
		return map[string]interface{}{"ok": false, "reason": "not_logged_in"}
	}
	return map[string]interface{}{"ok": true}
}

// mockShareToken 生成占位分享令牌（mock 用）
func mockShareToken(modelName string) string {
	h := md5.Sum([]byte(modelName + "|" + time.Now().Format("20060102")))
	return hex.EncodeToString(h[:4])
}
