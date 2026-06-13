package main

import "log"

const (
	defaultGatewayAddr = "test-api.computeflux.ai:19000"
	defaultLoginURL    = "https://test.computeflux.ai/login"
	defaultAPIBaseURL  = "https://test-api.computeflux.ai:88"
)

func (a *App) loadAppConfig() {
	gatewayClient.SetAddr(defaultGatewayAddr)
	gatewayClient.SetAPIKey("")
	log.Printf("[CONFIG] initialized: gateway=%s api=%s", defaultGatewayAddr, defaultAPIBaseURL)
}

func (gc *GatewayClient) SetAddr(addr string) {
	gc.mu.Lock()
	defer gc.mu.Unlock()
	gc.addr = addr
}

func (gc *GatewayClient) SetAPIKey(key string) {
	gc.mu.Lock()
	defer gc.mu.Unlock()
	gc.apiKey = key
}

func (a *App) GetLoginURL() string {
	return defaultLoginURL
}

func (gc *GatewayClient) getLoginToken() string {
	if gc.tokenProvider != nil {
		return gc.tokenProvider()
	}
	return ""
}
