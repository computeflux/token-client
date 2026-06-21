//go:build darwin

package main

/*
#cgo LDFLAGS: -framework IOKit -framework CoreFoundation
#include <IOKit/pwr_mgt/IOPMLib.h>
#include <CoreFoundation/CoreFoundation.h>
*/
import "C"
import "log"

var sleepAssertion C.IOPMAssertionID

func preventSleep(enable bool) {
	if enable {
		if sleepAssertion != 0 {
			return // already active
		}
		reason := C.CFStringCreateWithCString(0, C.CString("Token Client proxy service is running"), C.kCFStringEncodingUTF8)
		defer C.CFRelease(C.CFTypeRef(reason))
		ret := C.IOPMAssertionCreateWithName(C.kIOPMAssertionTypePreventUserIdleSystemSleep,
			C.kIOPMAssertionLevelOn, reason, &sleepAssertion)
		if ret == C.kIOReturnSuccess {
			log.Printf("[POWER] sleep prevention enabled (assertion %d)", sleepAssertion)
		} else {
			log.Printf("[POWER] failed to enable sleep prevention: %d", ret)
		}
	} else {
		if sleepAssertion == 0 {
			return
		}
		C.IOPMAssertionRelease(sleepAssertion)
		log.Printf("[POWER] sleep prevention disabled (assertion %d)", sleepAssertion)
		sleepAssertion = 0
	}
}
