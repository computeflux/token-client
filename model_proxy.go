package main

import (
	"token-wails/internal/proxy"
)

// CheckModelBackend 检查目标 URL 是否有指定模型
func (a *App) CheckModelBackend(modelName, backend, targetURL string) map[string]interface{} {
	available, err := proxy.CheckModelAvailable(modelName, backend, targetURL)
	if err != nil {
		return map[string]interface{}{
			"ok":      false,
			"message": err.Error(),
		}
	}
	return map[string]interface{}{
		"ok":      available,
		"message": "model " + modelName + " found",
	}
}

// StartModelProxy 前端调用：启动模型的转发代理
func (a *App) StartModelProxy(modelName, backend, targetURL string, providerType uint16, apiKey string) map[string]interface{} {
	mp, err := proxyManager.StartProxy(modelName, backend, targetURL, providerType, apiKey)
	if err != nil {
		return map[string]interface{}{
			"error":   err.Error(),
			"running": false,
		}
	}
	return map[string]interface{}{
		"modelName": mp.ModelName,
		"backend":   mp.Backend,
		"localURL":  mp.LocalURL,
		"port":      mp.Port,
		"running":   mp.IsRunning(),
	}
}

// StopModelProxy 前端调用：停止模型的转发代理
func (a *App) StopModelProxy(modelName string) {
	proxyManager.StopProxy(modelName)
}

// GetProxyStatus 前端调用：获取所有代理状态
func (a *App) GetProxyStatus() []map[string]interface{} {
	return proxyManager.GetProxyStatus()
}

// GetProxyTraffic 前端调用：获取所有代理的流量历史
func (a *App) GetProxyTraffic() map[string][]proxy.TrafficPoint {
	return proxyManager.GetProxyTraffic()
}
