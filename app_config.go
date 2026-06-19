package main

import "log"

const (
	defaultGatewayAddr = "test-api.computeflux.ai:19000"
	defaultLoginURL    = "https://test.computeflux.ai/login"
	defaultAPIBaseURL  = "https://test-api.computeflux.ai:88"
)

func (a *App) loadAppConfig() {
	gatewayClient.SetConfig(defaultGatewayAddr, "")
	log.Printf("[CONFIG] initialized: gateway=%s api=%s", defaultGatewayAddr, defaultAPIBaseURL)
}

func (a *App) GetLoginURL() string {
	return defaultLoginURL
}
