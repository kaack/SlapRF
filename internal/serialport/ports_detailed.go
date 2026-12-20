//go:build (windows || (linux && !android) || (darwin && !ios && cgo)) && !js

package serialport

import (
	"strings"

	"go.bug.st/serial"
	"go.bug.st/serial/enumerator"
)

func listUSBPorts() ([]PortInfo, error) {
	details, err := enumerator.GetDetailedPortsList()
	if err != nil {
		names, fallbackErr := serial.GetPortsList()
		if fallbackErr != nil {
			return nil, err
		}
		out := make([]PortInfo, 0, len(names))
		for _, n := range names {
			out = append(out, PortInfo{Name: n})
		}
		SortPorts(out)
		return out, nil
	}
	hasCU := make(map[string]bool, len(details))
	for _, d := range details {
		if strings.HasPrefix(d.Name, "/dev/cu.") {
			hasCU[strings.TrimPrefix(d.Name, "/dev/cu.")] = true
		}
	}
	out := make([]PortInfo, 0, len(details))
	for _, d := range details {
		if strings.HasPrefix(d.Name, "/dev/tty.") && hasCU[strings.TrimPrefix(d.Name, "/dev/tty.")] {
			continue
		}
		lowerName := strings.ToLower(d.Name)
		if strings.Contains(lowerName, "bluetooth-incoming-port") || strings.Contains(lowerName, "debug-console") {
			continue
		}
		vid := strings.ToUpper(strings.TrimSpace(d.VID))
		pid := strings.ToUpper(strings.TrimSpace(d.PID))
		isCH343P4 := vid == "1A86" && pid == "55D3"
		isEsp := vid == EspressifVID || isCH343P4
		prod := strings.TrimSpace(d.Product)
		if vid == EspressifVID && (prod == "" || strings.HasPrefix(strings.ToLower(prod), "usb serial device") || strings.HasPrefix(strings.ToLower(prod), "usb jtag") || strings.Contains(strings.ToLower(prod), "seeed xiao") || strings.Contains(strings.ToLower(prod), "esp32-c5")) {
			prod = "ESP32-C5"
		} else if isCH343P4 && (prod == "" || strings.EqualFold(prod, "USB Single Serial") || strings.HasPrefix(strings.ToLower(prod), "usb serial")) {
			prod = "ESP32-P4 (CH343)"
		}
		out = append(out, PortInfo{
			Name:         d.Name,
			IsUSB:        d.IsUSB,
			VID:          vid,
			PID:          pid,
			SerialNumber: strings.TrimSpace(d.SerialNumber),
			Product:      prod,
			IsEspressif:  isEsp,
		})
	}
	SortPorts(out)
	return out, nil
}
