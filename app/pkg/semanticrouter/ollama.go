package semanticrouter

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// 本文件实现「程序自己启动 embedding 后端」：当用户选择 Ollama 作为语义路由后端时，
// 若本机 Ollama 服务未运行，程序自动拉起 `ollama serve` 并等待就绪；如模型未下载，
// 自动执行 `ollama pull` 拉取。全本地、无 Docker。

// defaultOllamaHost Ollama 默认服务地址（HTTP API + OpenAI 兼容端点共用）。
const defaultOllamaHost = "http://127.0.0.1:11434"

// OllamaReadyTimeout 等待 Ollama 就绪的超时。
const OllamaReadyTimeout = 60 * time.Second

// 基础 API 路径
const ollamaVersionPath = "/api/version"
const ollamaListPath = "/api/tags"

// OllamaHost 返回本机 Ollama 地址（可用环境变量 OLLAMA_HOST 覆盖）。
func OllamaHost() string {
	if host := strings.TrimSpace(os.Getenv("OLLAMA_HOST")); host != "" {
		return strings.TrimRight(host, "/")
	}
	return defaultOllamaHost
}

// EnsureOllamaServer 确保 Ollama 服务可用：可达则直接返回；否则自动启动并等待就绪。
// 返回 started（是否由本程序启动）与错误。
func EnsureOllamaServer(host string) (started bool, err error) {
	if host == "" {
		host = OllamaHost()
	}
	if ollamaReachable(host, 800*time.Millisecond) {
		return false, nil
	}

	path, perr := exec.LookPath("ollama")
	if perr != nil {
		return false, errors.New("ollama binary not found in PATH; install Ollama or choose another backend")
	}

	// 以分离方式启动 serve，日志写入用户配置目录
	logPath := ollamaLogPath()
	f, ferr := os.OpenFile(logPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if ferr != nil {
		f = nil
	}
	cmd := exec.Command(path, "serve")
	if f != nil {
		cmd.Stdout = f
		cmd.Stderr = f
	}
	if serr := cmd.Start(); serr != nil {
		if f != nil {
			f.Close()
		}
		return false, fmt.Errorf("start ollama serve: %w", serr)
	}
	if f != nil {
		f.Close()
	}

	// 轮询就绪
	deadline := time.Now().Add(OllamaReadyTimeout)
	for time.Now().Before(deadline) {
		if ollamaReachable(host, 800*time.Millisecond) {
			return true, nil
		}
		time.Sleep(500 * time.Millisecond)
	}
	return false, fmt.Errorf("ollama serve started but not ready within %s (log: %s)", OllamaReadyTimeout, logPath)
}

// ollamaReachable 探测 Ollama 版本接口是否可用。
func ollamaReachable(host string, timeout time.Duration) bool {
	client := &http.Client{Timeout: timeout}
	resp, err := client.Get(host + ollamaVersionPath)
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	return resp.StatusCode >= 200 && resp.StatusCode < 300
}

// OllamaModelInstalled 检查本机是否已安装（已下载）指定模型。
func OllamaModelInstalled(model string) (bool, error) {
	if model == "" {
		return false, errors.New("model is required")
	}
	client := &http.Client{Timeout: 3 * time.Second}
	resp, err := client.Get(OllamaHost() + ollamaListPath)
	if err != nil {
		return false, fmt.Errorf("list ollama models: %w", err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return false, err
	}
	return strings.Contains(string(body), model), nil
}

// EnsureOllamaModel 确保模型已下载；缺失则执行 `ollama pull <model>`。
// 返回 pullStarted（本次是否触发了拉取）与措辞清晰的错误。
func EnsureOllamaModel(model string) (pullStarted bool, err error) {
	if strings.TrimSpace(model) == "" {
		return false, errors.New("embedding model is required")
	}
	installed, err := OllamaModelInstalled(model)
	if err != nil {
		return false, fmt.Errorf("check model: %w", err)
	}
	if installed {
		return false, nil
	}

	cmd := exec.Command("ollama", "pull", model)
	out, err := cmd.CombinedOutput()
	if err != nil {
		return false, fmt.Errorf("ollama pull %s: %w (%s)", model, err, truncateErr(string(out)))
	}
	return true, nil
}

// ollamaLogPath 定位 Ollama serve 日志文件路径。
func ollamaLogPath() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		return filepath.Join(os.TempDir(), "ollama-serve.log")
	}
	return filepath.Join(dir, "token-client", "ollama-serve.log")
}

func truncateErr(s string) string {
	s = strings.TrimSpace(s)
	if len(s) > 200 {
		return s[:200] + "..."
	}
	return s
}
