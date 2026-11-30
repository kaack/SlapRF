//go:build darwin && !ios && !js && !cgo

package serialport

func healDarwinUSBPortIfNeeded(string) {}
