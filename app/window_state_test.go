package app

import (
	"os"
	"path/filepath"
	"testing"
)

func TestWindowStateRoundTrip(t *testing.T) {
	dir := t.TempDir()
	windowStateDir = filepath.Join(dir, "userconf")
	defer func() { windowStateDir = "" }()

	// 初始无记录 → 0,0（调用方回退默认）
	if w, h := LoadWindowSize(); w != 0 || h != 0 {
		t.Fatalf("expected 0,0 on missing state, got %d,%d", w, h)
	}

	saveWindowSize(1024, 768)
	w, h := LoadWindowSize()
	if w != 1024 || h != 768 {
		t.Fatalf("expected 1024x768, got %dx%d", w, h)
	}

	// 覆盖保存
	saveWindowSize(800, 600)
	w, h = LoadWindowSize()
	if w != 800 || h != 600 {
		t.Fatalf("expected 800x600 after overwrite, got %dx%d", w, h)
	}
}

func TestWindowStateGuards(t *testing.T) {
	dir := t.TempDir()
	windowStateDir = filepath.Join(dir, "userconf")
	defer func() { windowStateDir = "" }()

	// 非法值（0 / 负数）不落盘，也不影响读取
	saveWindowSize(0, 0)
	saveWindowSize(-10, 500)
	if _, err := os.Stat(windowStatePath()); !os.IsNotExist(err) {
		t.Fatalf("state file should not be created for invalid sizes: %v", err)
	}

	// 损坏的 JSON 视为无记录
	path := windowStatePath()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("not-json{"), 0o600); err != nil {
		t.Fatal(err)
	}
	if w, h := LoadWindowSize(); w != 0 || h != 0 {
		t.Fatalf("expected 0,0 for corrupt state, got %d,%d", w, h)
	}
}
