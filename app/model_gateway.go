package app

import (
	"time"

	"token-wails/app/pkg/proxy"
)

// SetGatewayConfig 配置网关地址和 API Key
func (a *App) SetGatewayConfig(addr, apiKey string) {
	gatewayClient.SetConfig(addr, apiKey)

	if gatewayClient.GetGatewayStatus().ModelCount > 0 {
		gatewayClient.Disconnect()
		go gatewayClient.Connect()
	}
}

// GetGatewayStatus 获取网关连接状态
func (a *App) GetGatewayStatus() proxy.GatewayStatus {
	return gatewayClient.GetGatewayStatus()
}

// emitGatewayStatus 向前端推送网关状态
func (a *App) emitGatewayStatus() {
	if a.wailsApp != nil {
		a.wailsApp.Event.Emit("gateway:status", gatewayClient.GetGatewayStatus())
	}
}

// gatewayMonitor 定期检查网关状态并推送事件
func (a *App) gatewayMonitor() {
	// 初始状态
	a.emitGatewayStatus()

	last := gatewayClient.GetGatewayStatus()
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()
	for range ticker.C {
		cur := gatewayClient.GetGatewayStatus()
		if cur == last {
			continue
		}
		last = cur
		if a.wailsApp != nil {
			a.wailsApp.Event.Emit("gateway:status", cur)
		}
	}
}
