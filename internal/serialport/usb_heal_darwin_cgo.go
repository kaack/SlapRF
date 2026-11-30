//go:build darwin && !ios && !js && cgo

package serialport

/*
#cgo CFLAGS: -Wno-deprecated-declarations
#cgo LDFLAGS: -framework CoreFoundation -framework IOKit

#include <CoreFoundation/CoreFoundation.h>
#include <IOKit/IOKitLib.h>
#include <IOKit/IOCFPlugIn.h>
#include <IOKit/serial/IOSerialKeys.h>
#include <IOKit/usb/IOUSBLib.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

static io_service_t slaprf_find_serial_service(const char *callout_path, uint64_t *out_entry_id) {
    if (out_entry_id) {
        *out_entry_id = 0;
    }
    CFMutableDictionaryRef matching = IOServiceMatching(kIOSerialBSDServiceValue);
    if (!matching) {
        return 0;
    }
    CFStringRef cfPath = CFStringCreateWithCString(kCFAllocatorDefault, callout_path, kCFStringEncodingUTF8);
    if (!cfPath) {
        CFRelease(matching);
        return 0;
    }
    CFDictionarySetValue(matching, CFSTR(kIOCalloutDeviceKey), cfPath);
    CFRelease(cfPath);

    io_iterator_t iter = 0;
    if (IOServiceGetMatchingServices(kIOMainPortDefault, matching, &iter) != KERN_SUCCESS) {
        return 0;
    }
    io_service_t svc = IOIteratorNext(iter);
    IOObjectRelease(iter);
    if (svc && out_entry_id) {
        IORegistryEntryGetRegistryEntryID(svc, out_entry_id);
    }
    return svc;
}

static uint64_t slaprf_get_serial_entry_id(const char *callout_path) {
    uint64_t entry_id = 0;
    io_service_t svc = slaprf_find_serial_service(callout_path, &entry_id);
    if (svc) {
        IOObjectRelease(svc);
    }
    return entry_id;
}

static io_service_t slaprf_find_esp_usb_jtag_device(io_service_t start_svc) {
    io_service_t cur = start_svc;
    IOObjectRetain(cur);
    while (cur) {
        if (IOObjectConformsTo(cur, kIOUSBDeviceClassName)) {
            CFNumberRef vidNum = IORegistryEntryCreateCFProperty(cur, CFSTR(kUSBVendorID), kCFAllocatorDefault, 0);
            CFNumberRef pidNum = IORegistryEntryCreateCFProperty(cur, CFSTR(kUSBProductID), kCFAllocatorDefault, 0);
            int vid = 0;
            int pid = 0;
            if (vidNum) {
                CFNumberGetValue(vidNum, kCFNumberIntType, &vid);
                CFRelease(vidNum);
            }
            if (pidNum) {
                CFNumberGetValue(pidNum, kCFNumberIntType, &pid);
                CFRelease(pidNum);
            }
            // Espressif built-in USB-Serial/JTAG controller (0x303a:0x1001).
            if (vid == 0x303a && pid == 0x1001) {
                return cur;
            }
        }
        io_service_t parent = 0;
        if (IORegistryEntryGetParentEntry(cur, kIOServicePlane, &parent) != KERN_SUCCESS) {
            IOObjectRelease(cur);
            break;
        }
        IOObjectRelease(cur);
        cur = parent;
    }
    return 0;
}

// slaprf_probe_and_reenum_esp_usb sends a read-only USB Chapter 9 GET_STATUS control request to
// EP0 when callout_path belongs to an Espressif USB-Serial/JTAG (0x303a:0x1001) device.
//
// On healthy devices this completes in <1 ms with zero side effects and returns 0.
// When macOS XHCI / USB-Serial/JTAG loses pipe sync while the callout device was closed
// (kIOReturnNotResponding / 0xe00002ed), it triggers an IOKit USB bus reset + re-enumeration
// without toggling CHIP_RST (so the ESP32-C5 CPU and RF/TDMA state keep running uninterrupted)
// and returns 1 with *out_old_entry_id populated so the caller can wait for the fresh BSD node.
static int slaprf_probe_and_reenum_esp_usb(const char *callout_path, uint64_t *out_old_entry_id) {
    uint64_t old_id = 0;
    io_service_t serialSvc = slaprf_find_serial_service(callout_path, &old_id);
    if (!serialSvc) {
        return 0;
    }
    io_service_t dev = slaprf_find_esp_usb_jtag_device(serialSvc);
    IOObjectRelease(serialSvc);
    if (!dev) {
        return 0;
    }

    IOCFPlugInInterface **plug = NULL;
    SInt32 score = 0;
    IOReturn kr = IOCreatePlugInInterfaceForService(dev, kIOUSBDeviceUserClientTypeID, kIOCFPlugInInterfaceID, &plug, &score);
    IOObjectRelease(dev);
    if (kr != KERN_SUCCESS || !plug) {
        return 0;
    }

    IOUSBDeviceInterface187 **usbDev = NULL;
    HRESULT hr = (*plug)->QueryInterface(plug, CFUUIDGetUUIDBytes(kIOUSBDeviceInterfaceID187), (LPVOID *)&usbDev);
    (*plug)->Release(plug);
    if (hr != S_OK || !usbDev) {
        return 0;
    }

    UInt16 status = 0;
    IOUSBDevRequestTO req;
    memset(&req, 0, sizeof(req));
    req.bmRequestType = USBmakebmRequestType(kUSBIn, kUSBStandard, kUSBDevice);
    req.bRequest = kUSBRqGetStatus;
    req.wValue = 0;
    req.wIndex = 0;
    req.wLength = sizeof(status);
    req.pData = &status;
    req.noDataTimeout = 150;
    req.completionTimeout = 200;

    kr = (*usbDev)->DeviceRequestTO(usbDev, &req);
    if (kr == kIOReturnSuccess) {
        (*usbDev)->Release(usbDev);
        return 0;
    }

    if (out_old_entry_id) {
        *out_old_entry_id = old_id;
    }
    IOReturn seizeKr = (*usbDev)->USBDeviceOpenSeize(usbDev);
    if (seizeKr == kIOReturnSuccess) {
        (void)(*usbDev)->ResetDevice(usbDev);
        (void)(*usbDev)->USBDeviceReEnumerate(usbDev, 0);
    }
    (*usbDev)->Release(usbDev);
    return (seizeKr == kIOReturnSuccess) ? 1 : -1;
}
*/
import "C"

import (
	"log"
	"strings"
	"time"
	"unsafe"

	"golang.org/x/sys/unix"
)

func healDarwinUSBPortIfNeeded(portName string) {
	callout := strings.TrimSpace(portName)
	if strings.HasPrefix(callout, "/dev/tty.") {
		callout = "/dev/cu." + strings.TrimPrefix(callout, "/dev/tty.")
	}
	if !strings.HasPrefix(callout, "/dev/cu.") {
		return
	}

	cPath := C.CString(callout)
	defer C.free(unsafe.Pointer(cPath))

	var oldEntryID C.uint64_t
	rc := C.slaprf_probe_and_reenum_esp_usb(cPath, &oldEntryID)
	if rc != 1 {
		return
	}

	log.Printf("[Serial:darwin] Unresponsive Espressif USB-Serial/JTAG pipe on %s (oldEntry=0x%x); re-enumerating USB bus without rebooting MCU", portName, uint64(oldEntryID))
	// Allow up to 8s in case macOS Sequoia+ pauses BSD node creation on a one-time
	// "Allow accessory to connect?" prompt; normal re-enumeration completes in ~250-350 ms.
	deadline := time.Now().Add(8000 * time.Millisecond)
	for time.Now().Before(deadline) {
		time.Sleep(25 * time.Millisecond)
		newID := C.slaprf_get_serial_entry_id(cPath)
		if newID != 0 && newID != oldEntryID {
			if unix.Access(portName, unix.R_OK|unix.W_OK) == nil {
				time.Sleep(35 * time.Millisecond)
				log.Printf("[Serial:darwin] USB re-enumeration complete on %s (newEntry=0x%x)", portName, uint64(newID))
				return
			}
		}
	}
	log.Printf("[Serial:darwin] WARN: Timed out waiting for %s to re-appear after USB re-enumeration", portName)
}
