//go:build !darwin

package main

import "log"

func preventSleep(enable bool) {
	if enable {
		log.Printf("[POWER] sleep prevention requested (no-op on this platform)")
	}
}
