//go:build linux && !server

package app

import (
	"io"
	"log"
	"os"
	"path/filepath"
	"syscall"
)

// EnsureWritableExecutable 确保当前二进制所在目录可写。
//
// 通过 deb 安装到 /usr/bin 的副本（root 所有）无法被 Wails updater 的 helper
// 替换：helper 在该目录创建备份/改名时会被 permission denied 拒绝，而主程序
// 已经退出，表现就是点击升级后应用直接消失。这里把自身复制到用户可写目录
// （~/.local/bin/token-client）并 exec 过去；之后从系统路径启动时也会自动
// 转交到用户副本，使自动升级可以正常替换并重启。
func EnsureWritableExecutable() {
	if executableDirWritable() {
		return
	}

	exe, err := os.Executable()
	if err != nil {
		log.Printf("[UPDATE] resolve executable failed: %v", err)
		return
	}
	if resolved, err := filepath.EvalSymlinks(exe); err == nil {
		exe = resolved
	}

	userBin, err := userInstallPath()
	if err != nil {
		log.Printf("[UPDATE] resolve user install path failed: %v", err)
		return
	}
	userBin = filepath.Clean(userBin)
	if filepath.Clean(exe) == userBin {
		log.Printf("[UPDATE] %s is not writable, auto-update unavailable", exe)
		return
	}

	copied := false
	if !userCopyPreferred(exe, userBin) {
		if err := copyExecutable(exe, userBin); err != nil {
			log.Printf("[UPDATE] migrate to %s failed: %v", userBin, err)
			return
		}
		copied = true
		log.Printf("[UPDATE] migrated executable %s -> %s", exe, userBin)
	} else {
		log.Printf("[UPDATE] using user install %s (launched from %s)", userBin, exe)
	}

	argv := append([]string{userBin}, os.Args[1:]...)
	if err := syscall.Exec(userBin, argv, os.Environ()); err == nil {
		return
	} else {
		log.Printf("[UPDATE] exec %s failed: %v", userBin, err)
		if !copied {
			if copyErr := copyExecutable(exe, userBin); copyErr != nil {
				log.Printf("[UPDATE] refresh user copy %s failed: %v", userBin, copyErr)
				return
			}
			if execErr := syscall.Exec(userBin, argv, os.Environ()); execErr != nil {
				log.Printf("[UPDATE] exec %s failed after refresh: %v", userBin, execErr)
			}
		}
	}
}

func userInstallPath() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, ".local", "bin", "token-client"), nil
}

// userCopyPreferred 判断是否可直接使用已有的用户副本：文件存在且可执行，
// 并且修改时间不早于当前系统二进制。系统包升级后的二进制通常更新时间更晚，
// 此时会重新复制覆盖用户副本。
func userCopyPreferred(systemExe, userBin string) bool {
	userInfo, err := os.Stat(userBin)
	if err != nil || !userInfo.Mode().IsRegular() || userInfo.Mode().Perm()&0o111 == 0 {
		return false
	}
	sysInfo, err := os.Stat(systemExe)
	if err != nil {
		return true
	}
	return !userInfo.ModTime().Before(sysInfo.ModTime())
}

func copyExecutable(src, dst string) error {
	srcInfo, err := os.Stat(src)
	if err != nil {
		return err
	}
	dir := filepath.Dir(dst)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()

	tmp, err := os.CreateTemp(dir, ".token-client-*")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	cleanup := func() {
		_ = tmp.Close()
		_ = os.Remove(tmpName)
	}
	if _, err := io.Copy(tmp, in); err != nil {
		cleanup()
		return err
	}
	if err := tmp.Sync(); err != nil {
		cleanup()
		return err
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmpName)
		return err
	}
	mode := srcInfo.Mode().Perm()
	if mode&0o111 == 0 {
		mode |= 0o755
	}
	if err := os.Chmod(tmpName, mode); err != nil {
		_ = os.Remove(tmpName)
		return err
	}
	if err := os.Rename(tmpName, dst); err != nil {
		_ = os.Remove(tmpName)
		return err
	}
	return nil
}
