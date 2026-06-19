package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"os"
	"os/signal"
	"syscall"

	"token-wails/internal/proxy"
)

const defaultGatewayAddr = "test-api.computeflux.ai:19000"

// ModelBackendConfig CLI 使用的单 backend 配置（无 enabled 字段，无需 backends 层级）
type ModelBackendConfig struct {
	URL          string `json:"url"`
	ProviderType uint16 `json:"providerType"` // 0=local, 1=OpenAI, 2=Claude, 3=Gemini
	APIKey       string `json:"apiKey"`
}

// CLIConfig 命令行版本配置文件
type CLIConfig struct {
	APIKey string                                     `json:"apiKey"` // 网关 API key
	Models map[string]map[string]ModelBackendConfig `json:"models"`
}

func main() {
	var (
		config = flag.String("config", "", "path to model config JSON file")
	)
	flag.Parse()

	if *config == "" {
		fmt.Fprintln(os.Stderr, "Error: --config is required")
		flag.Usage()
		os.Exit(1)
	}

	data, err := os.ReadFile(*config)
	if err != nil {
		log.Fatalf("read config: %v", err)
	}

	var cfg CLIConfig
	if err := json.Unmarshal(data, &cfg); err != nil {
		log.Fatalf("parse config: %v", err)
	}
	if cfg.Models == nil {
		log.Fatalf("config has no models")
	}

	gateway := proxy.NewGatewayClient(defaultGatewayAddr, cfg.APIKey, "")
	manager := proxy.NewProxyManager(gateway)

	// Start configured proxies
	started := 0
	for modelName, backends := range cfg.Models {
		for backend, bc := range backends {
			if bc.URL == "" {
				continue
			}
			if bc.ProviderType == 0 {
				available, err := proxy.CheckModelAvailable(modelName, backend, bc.URL)
				if !available {
					msg := "model not reachable"
					if err != nil {
						msg = err.Error()
					}
					log.Printf("[SKIP] %s (%s): %s", modelName, backend, msg)
					continue
				}
			}
			mp, err := manager.StartProxy(modelName, backend, bc.URL, bc.ProviderType, bc.APIKey)
			if err != nil {
				log.Printf("[ERROR] start proxy %s (%s): %v", modelName, backend, err)
				continue
			}
			log.Printf("[STARTED] %s (%s) on %s -> %s", modelName, backend, mp.LocalURL, bc.URL)
			started++
		}
	}

	if started == 0 {
		log.Fatalf("no enabled models could be started")
	}

	// Connect to gateway (RegisterModel already triggers reconnect, but explicitly connect here)
	if err := gateway.Connect(); err != nil {
		log.Printf("[WARN] gateway connect: %v", err)
	}

	manager.StartHealthCheck()

	log.Printf("[CLI] %d model(s) forwarding, gateway=%s", started, defaultGatewayAddr)

	// Wait for interrupt
	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh

	log.Println("[CLI] shutting down...")
	manager.StopAll()
	gateway.Disconnect()
}
