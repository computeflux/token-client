//go:build !linux || server

package app

// EnsureWritableExecutable 在非 Linux（或 server 构建）上不做迁移。
func EnsureWritableExecutable() {}
