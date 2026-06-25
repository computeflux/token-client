package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"log"
	"os"
	"os/signal"
	"strings"
	"syscall"

	"token-wails/internal/proxy"
)

const defaultGatewayAddr = "test-api.computeflux.ai:19000"
const defaultAPIBaseURL = "https://test-api.computeflux.ai:88"

// ANSI color codes
const (
	reset   = "\033[0m"
	bold    = "\033[1m"
	gray    = "\033[90m"
	red     = "\033[91m"
	green   = "\033[92m"
	yellow  = "\033[93m"
	blue    = "\033[94m"
	magenta = "\033[95m"
	cyan    = "\033[96m"
)

// ModelBackendConfig CLI 使用的单 backend 配置（无 enabled 字段，无需 backends 层级）
type ModelBackendConfig struct {
	URL          string `json:"url"`
	ProviderType uint16 `json:"providerType"` // 0=local, 1=OpenAI, 2=Claude, 3=Gemini
	APIKey       string `json:"apiKey"`
}

// CLIConfig 命令行版本配置文件
type CLIConfig struct {
	APIKey string                                   `json:"apiKey"` // 网关 API key
	Models map[string]map[string]ModelBackendConfig `json:"models"`
}

type proxyResult struct {
	modelName string
	backend   string
	localURL  string
	targetURL string
	status    string
	detail    string
}

func main() {
	// Silence internal proxy/gateway logs for a clean CLI output
	log.SetOutput(io.Discard)

	var config = flag.String("config", "", "path to model config JSON file")
	flag.Parse()

	if *config == "" {
		printError("--config is required")
		flag.Usage()
		os.Exit(1)
	}

	printBanner()

	data, err := os.ReadFile(*config)
	if err != nil {
		printError("read config: %v", err)
		os.Exit(1)
	}

	var cfg CLIConfig
	if err := json.Unmarshal(data, &cfg); err != nil {
		printError("parse config: %v", err)
		os.Exit(1)
	}
	if cfg.Models == nil {
		printError("config has no models")
		os.Exit(1)
	}

	fmt.Printf("%s Gateway:%s %s\n", bold, reset, defaultGatewayAddr)
	fmt.Printf("%s Config: %s %s\n\n", bold, reset, *config)

	gateway := proxy.NewGatewayClient(defaultGatewayAddr, cfg.APIKey, "")

	// 从网关拉取已注册模型列表
	fmt.Printf("%s Fetching registered models from gateway...%s\n", cyan, reset)
	gatewayModels, err := proxy.FetchGatewayModels(defaultAPIBaseURL, cfg.APIKey)
	if err != nil {
		printError("fetch gateway models: %v", err)
		os.Exit(1)
	}
	fmt.Printf("%s  → %d model(s) registered on gateway%s\n\n", green, len(gatewayModels), reset)

	manager := proxy.NewProxyManager(gateway)

	var results []proxyResult
	started := 0

	for modelName, backends := range cfg.Models {
		// 检查模型是否在网关注册列表中
		if !gatewayModels[modelName] {
			for backend, bc := range backends {
				results = append(results, proxyResult{
					modelName: modelName,
					backend:   backend,
					targetURL: bc.URL,
					status:    "SKIP",
					detail:    "not register",
				})
			}
			continue
		}

		for backend, bc := range backends {
			if bc.URL == "" {
				results = append(results, proxyResult{
					modelName: modelName,
					backend:   backend,
					status:    "SKIP",
					detail:    "empty URL",
				})
				continue
			}

			if bc.ProviderType == 0 {
				available, err := proxy.CheckModelAvailable(modelName, backend, bc.URL)
				if !available {
					msg := "model not reachable"
					if err != nil {
						msg = err.Error()
					}
					results = append(results, proxyResult{
						modelName: modelName,
						backend:   backend,
						targetURL: bc.URL,
						status:    "SKIP",
						detail:    msg,
					})
					continue
				}
			} else {
				available, err := proxy.CheckCommercialModelAvailable(bc.ProviderType, bc.APIKey, bc.URL, modelName)
				if !available {
					msg := "API key or model invalid"
					if err != nil {
						msg = err.Error()
					}
					results = append(results, proxyResult{
						modelName: modelName,
						backend:   backend,
						targetURL: bc.URL,
						status:    "SKIP",
						detail:    msg,
					})
					continue
				}
			}

			mp, err := manager.StartProxy(modelName, backend, bc.URL, bc.ProviderType, bc.APIKey)
			if err != nil {
				results = append(results, proxyResult{
					modelName: modelName,
					backend:   backend,
					targetURL: bc.URL,
					status:    "ERROR",
					detail:    err.Error(),
				})
				continue
			}

			results = append(results, proxyResult{
				modelName: modelName,
				backend:   backend,
				localURL:  mp.LocalURL,
				targetURL: bc.URL,
				status:    "OK",
			})
			started++
		}
	}

	printResults(results)

	if started == 0 {
		printError("no models could be started")
		os.Exit(1)
	}

	// 连接网关 — 同时验证 API key 是否可用
	fmt.Printf("\n%s Connecting to gateway...%s\n", cyan, reset)
	if err := gateway.Connect(); err != nil {
		printError("gateway connect failed: %v", err)
		manager.StopAll()
		os.Exit(1)
	}
	fmt.Printf("%s  → connected, registered %d model(s)%s\n", green, gateway.GetGatewayStatus().ModelCount, reset)

	fmt.Printf("\n%s Starting health check...%s\n", cyan, reset)
	manager.StartHealthCheck()

	fmt.Printf("\n%s%d model(s) forwarding. Press Ctrl+C to stop.%s\n\n", green, started, reset)

	// Wait for interrupt
	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh

	fmt.Printf("\n%s%s Shutting down...%s\n", bold, yellow, reset)
	manager.StopAll()
	gateway.Disconnect()
	fmt.Printf("%s Done.%s\n", green, reset)
}

func printBanner() {
	fmt.Println()
	fmt.Printf("%s", cyan)
	fmt.Println("╔══════════════════════════════════════════╗")
	fmt.Println("║     Token Client — CLI Model Proxy       ║")
	fmt.Println("╚══════════════════════════════════════════╝")
	fmt.Printf("%s", reset)
	fmt.Println()
}

func printResults(results []proxyResult) {
	fmt.Printf("%s%s Proxy status:%s\n", bold, blue, reset)
	fmt.Println(strings.Repeat("─", 80))
	fmt.Printf(" %-20s %-14s %-10s %-32s\n", "Model", "Backend", "Status", "Local URL / Detail")
	fmt.Println(strings.Repeat("─", 80))

	for _, r := range results {
		statusColor := green
		if r.status == "SKIP" {
			statusColor = yellow
		} else if r.status == "ERROR" {
			statusColor = red
		}

		detail := r.localURL
		if detail == "" {
			detail = truncate(r.detail, 32)
		}

		fmt.Printf(
			" %-20s %-14s %s%-10s%s %-32s\n",
			truncate(r.modelName, 20),
			truncate(r.backend, 14),
			statusColor,
			r.status,
			reset,
			truncate(detail, 32),
		)
	}
	fmt.Println(strings.Repeat("─", 80))
}

func printError(format string, args ...interface{}) {
	fmt.Fprintf(os.Stderr, "%sError:%s %s\n", red, reset, fmt.Sprintf(format, args...))
}

func truncate(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return s[:max-1] + "…"
}
