//go:build darwin

package main

/*
#cgo LDFLAGS: -framework Cocoa

// nativeStart is the C function from fyne.io/systray that sets up the NSStatusBar.
// It must be called on the main thread because it creates NSWindow objects internally.
extern void nativeStart(void);

#include <dispatch/dispatch.h>

static void runSystrayStartOnMainThread(void) {
	dispatch_sync(dispatch_get_main_queue(), ^{
		nativeStart();
	});
}
*/
import "C"

// startSystrayOnMainThread dispatches systray startup to the Cocoa main thread via GCD.
// On macOS, Wails' OnStartup runs in a goroutine (not the main thread), but NSStatusBar
// creation requires the main thread. Using dispatch_sync blocks until the main thread
// completes the setup.
// The start parameter (from RunWithExternalLoop) is ignored — we bypass it and call
// nativeStart directly via GCD.
func startSystrayOnMainThread(start func()) {
	C.runSystrayStartOnMainThread()
}
