package main

import (
	"encoding/json"
	"log"
	"os"
	"path/filepath"
)

// AppConfig 应用级配置（从 config.json 读取）
type AppConfigFile struct {
	Gateway struct {
		Addr   string `json:"addr"`
		APIKey string `json:"apiKey"`
	} `json:"gateway"`
	API struct {
		BaseURL string `json:"baseURL"`
	} `json:"api"`
	Auth struct {
		LoginURL string `json:"loginURL"`
	} `json:"auth"`
}

var appConfig AppConfigFile

func (a *App) loadAppConfig() {
	paths := []string{
		"config.json",
		"config/config.json",
		filepath.Join(a.getConfigDir(), "config.json"),
	}
	var data []byte
	var err error
	for _, p := range paths {
		data, err = os.ReadFile(p)
		if err == nil {
			log.Printf("[CONFIG] found at %s", p)
			break
		}
	}
	if err != nil {
		log.Printf("[CONFIG] no config file found, using defaults")
		appConfig = AppConfigFile{}
		appConfig.Gateway.Addr = "localhost:19000"
		return
	}

	if err := json.Unmarshal(data, &appConfig); err != nil {
		log.Printf("[CONFIG] parse error: %v", err)
		return
	}

	// 应用配置
	if appConfig.Gateway.Addr != "" {
		gatewayClient.SetAddr(appConfig.Gateway.Addr)
		gatewayClient.SetAPIKey(appConfig.Gateway.APIKey)
	}

	log.Printf("[CONFIG] loaded: gateway=%s api=%s", appConfig.Gateway.Addr, appConfig.API.BaseURL)
}

// SetAddr 设置网关地址
func (gc *GatewayClient) SetAddr(addr string) {
	gc.mu.Lock()
	defer gc.mu.Unlock()
	gc.addr = addr
}

// SetAPIKey 设置 API Key
func (gc *GatewayClient) SetAPIKey(key string) {
	gc.mu.Lock()
	defer gc.mu.Unlock()
	gc.apiKey = key
}

// GetLoginURL 获取配置的登录页地址
func (a *App) GetLoginURL() string {
	if appConfig.Auth.LoginURL != "" {
		return appConfig.Auth.LoginURL
	}
	return "http://192.168.110.205:5174/login"
}

// getLoginToken 从 App 获取登录 token
func (gc *GatewayClient) getLoginToken() string {
	if gc.tokenProvider != nil {
		return gc.tokenProvider()
	}
	return ""
}

// getConfigDir 返回配置目录
func (a *App) getConfigDir() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		return "."
	}
	return filepath.Join(dir, "token-client")
}
