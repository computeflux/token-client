//go:build !darwin

package main

// startSystrayOnMainThread calls the systray start function directly.
// On non-macOS platforms, there's no main-thread restriction for systray initialization.
func startSystrayOnMainThread(start func()) {
	start()
}
