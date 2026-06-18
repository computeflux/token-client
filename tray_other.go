//go:build !darwin

package main

// prepareTrayIcon is a no-op on non-macOS platforms.
// On Windows and Linux, the icon is used as-is without padding.
func prepareTrayIcon(data []byte) []byte {
	return data
}
