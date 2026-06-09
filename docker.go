package main

import (
	"fmt"
	"log"
	"os/exec"
	"strings"
)

func runDockerCmd(args ...string) (string, error) {
	log.Printf("docker %s", strings.Join(args, " "))
	cmd := exec.Command("docker", args...)
	out, err := cmd.CombinedOutput()
	if err != nil {
		log.Printf("docker error: %s output: %s", err, string(out))
	}
	return strings.TrimSpace(string(out)), err
}

func containerName(model string) string {
	return "ollama-" + model
}

func (a *App) CreateModel(model string, port int) OllamaModelInfo {
	name := containerName(model)
	log.Printf("CreateModel: %s port=%d", model, port)

	// Stop + remove existing
	runDockerCmd("stop", name)
	runDockerCmd("rm", "-f", name)

	// Run container (docker run auto-pulls if image missing)
	out, err := runDockerCmd("run", "-d",
		"--name", name,
		"-p", fmt.Sprintf("%d:11434", port),
		"ollama/ollama:latest")
	if err != nil {
		return OllamaModelInfo{Name: model, Port: port, Error: fmt.Sprintf("%s: %s", err, out)}
	}

	log.Printf("Container created: %s", out)
	return OllamaModelInfo{
		Name:        model,
		ContainerID: out[:12],
		Port:        port,
		IsActive:    true,
	}
}

func (a *App) ListModels() []OllamaModelInfo {
	out, err := runDockerCmd("ps", "-a", "--filter", "name=ollama-",
		"--format", "{{.Names}}|{{.ID}}|{{.Status}}|{{.Ports}}")
	if err != nil {
		return nil
	}
	var models []OllamaModelInfo
	for _, line := range strings.Split(out, "\n") {
		if line == "" {
			continue
		}
		parts := strings.SplitN(line, "|", 4)
		if len(parts) < 3 {
			continue
		}
		name := parts[0]
		cid := parts[1]
		status := parts[2]
		ports := ""
		if len(parts) > 3 {
			ports = parts[3]
		}

		model := strings.TrimPrefix(name, "ollama-")
		isActive := strings.HasPrefix(status, "Up")

		port := 11434
		if p := strings.Index(ports, ":11434->"); p > 0 {
			start := strings.LastIndex(ports[:p], ":")
			if start >= 0 {
				fmt.Sscanf(ports[start+1:p], "%d", &port)
			}
		}

		models = append(models, OllamaModelInfo{
			Name:        model,
			ContainerID: cid[:12],
			Port:        port,
			IsActive:    isActive,
		})
	}
	return models
}

func (a *App) StartModel(model string) OllamaModelInfo {
	name := containerName(model)
	_, err := runDockerCmd("start", name)
	if err != nil {
		return OllamaModelInfo{Name: model, Error: err.Error()}
	}
	return OllamaModelInfo{Name: model, IsActive: true}
}

func (a *App) StopModel(model string) OllamaModelInfo {
	name := containerName(model)
	_, err := runDockerCmd("stop", name)
	if err != nil {
		return OllamaModelInfo{Name: model, Error: err.Error()}
	}
	return OllamaModelInfo{Name: model, IsActive: false}
}

func (a *App) DeleteModel(model string) string {
	name := containerName(model)
	runDockerCmd("stop", name)
	_, err := runDockerCmd("rm", "-f", name)
	if err != nil {
		return "Error: " + err.Error()
	}
	return fmt.Sprintf("Deleted %s", model)
}
