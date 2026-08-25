package app

import (
	"encoding/json"
	"log"
	"os"
	"path/filepath"
)

// 窗口默认/最小尺寸（main.go 创建窗口与原生约束共用）
const (
	DefaultWindowWidth  = 800
	DefaultWindowHeight = 540
	MinWindowWidth      = 750
	MinWindowHeight     = 500
)

// windowStatePath 窗口状态持久化路径（与其余配置同目录 token-client/）。
// 测试可覆盖 windowStateDir 注入临时目录。
var windowStateDir = ""

func windowStatePath() string {
	dir := windowStateDir
	if dir == "" {
		var err error
		dir, err = os.UserConfigDir()
		if err != nil {
			dir = os.TempDir()
		}
	}
	path := filepath.Join(dir, "token-client")
	os.MkdirAll(path, 0o700)
	return filepath.Join(path, "window.json")
}

// LoadWindowSize 读取上次保存的窗口尺寸；无记录或值非法时返回 0,0（调用方用默认值）。
func LoadWindowSize() (width, height int) {
	f, err := os.Open(windowStatePath())
	if err != nil {
		return 0, 0
	}
	defer f.Close()

	var st struct {
		Width  int `json:"width"`
		Height int `json:"height"`
	}
	if err := json.NewDecoder(f).Decode(&st); err != nil {
		return 0, 0
	}
	if st.Width <= 0 || st.Height <= 0 {
		return 0, 0
	}
	return st.Width, st.Height
}

// saveWindowSize 写入窗口尺寸；非法值直接忽略。
// wails 的 WindowClosing 会同步销毁窗口导致 Size() 返回 (0,0)，故主要靠
// WindowDidResize 防抖保存，这里对 0 值做保护。
func saveWindowSize(width, height int) {
	if width <= 0 || height <= 0 {
		return
	}
	data, err := json.Marshal(map[string]int{"width": width, "height": height})
	if err != nil {
		return
	}
	if err := os.WriteFile(windowStatePath(), data, 0o600); err != nil {
		log.Printf("[WINDOW] save size failed: %v", err)
	}
}
