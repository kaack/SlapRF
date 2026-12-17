package firmware

import (
	"bytes"
	"io"
	"time"
)

// EspressifUSBVID is the USB Vendor ID for Seeed Studio XIAO ESP32-C5 USB-Serial-JTAG.
const EspressifUSBVID uint16 = 0x303A

// TimerReadout summarizes the `SLAPRF02` config block read from a XIAO ESP32-C5.
//
// Flashing and erasing run in the browser (esptool-js over WebSerial, see
// web/src/services/esptool_flasher.ts). The server only reads config blocks from running timers.
type TimerReadout struct {
	Chip            string   `json:"chip"`
	Role            string   `json:"role"` // "hub" | "spoke"
	TimerLabel      string   `json:"timerLabel"`
	FrequenciesMHz  []uint16 `json:"frequenciesMHz"`
	FirmwareVersion string   `json:"firmwareVersion"`
	Fingerprint     string   `json:"fingerprint"`
}

// SerialPort abstracts an OS or mock USB serial port.
type SerialPort interface {
	io.ReadWriteCloser
	SetDTR(dtr bool) error
	SetRTS(rts bool) error
	SetReadTimeout(t time.Duration) error
}

// SerialOpener opens a named OS serial port.
type SerialOpener func(portName string, baud int) (SerialPort, error)

// AtomicDTRRTSSetter is an optional extension implemented by USB serial ports (such as the
// Android USB CDC-ACM shim) that can update DTR and RTS together in a single USB control transfer.
type AtomicDTRRTSSetter interface {
	SetDTRRTS(dtr, rts bool) error
}

// BaudRateSetter is an optional extension implemented by OS serial ports that can switch UART line
// speed in place on an open file descriptor without closing/reopening the device (avoiding Linux
// cdc_acm / WCH CH343 DTR/RTS pulses that would reset an ESP32-P4 out of its RAM flasher stub).
type BaudRateSetter interface {
	SetBaudRate(baud int) error
}

// SetUSBSerialDTRRTS sets `(dtr, rts)` atomically when supported, or sets RTS before DTR so Windows
// `usbser.sys` caches RTS and flushes the exact pair in one USB `SET_CONTROL_LINE_STATE` packet
// without transient download-latch glitches.
func SetUSBSerialDTRRTS(p SerialPort, dtr, rts bool) {
	if p == nil {
		return
	}
	if atomicPort, ok := p.(AtomicDTRRTSSetter); ok {
		_ = atomicPort.SetDTRRTS(dtr, rts)
		return
	}
	_ = p.SetRTS(rts)
	_ = p.SetDTR(dtr)
}

// DisarmUSBJtagLatch steps `(1,1) -> (1,0) -> (0,0)` so closing the port never traps ESP32-C5 in ROM bootloader mode.
func DisarmUSBJtagLatch(p SerialPort) {
	if p == nil {
		return
	}
	SetUSBSerialDTRRTS(p, true, false)
	SetUSBSerialDTRRTS(p, false, false)
}

// AppRebooter is an optional interface implemented by transports (such as the ESP32-P4 PoE Bridge)
// that can execute an atomic hardware reset out of ROM download mode into SPI flash app mode.
type AppRebooter interface {
	RebootIntoApp() bool
}

// RebootESP32C5IntoApp toggles USB-Serial-JTAG DTR/RTS `(0,0) -> (1,1) -> (0,1) -> (0,0) -> (1,0)`
// so an ESP32-C5 trapped in ROM bootloader (`waiting for download`) resets into SPI flash app mode.
func RebootESP32C5IntoApp(p SerialPort) {
	if p == nil {
		return
	}
	if r, ok := p.(AppRebooter); ok && r.RebootIntoApp() {
		return
	}
	SetUSBSerialDTRRTS(p, false, false)
	time.Sleep(40 * time.Millisecond)
	SetUSBSerialDTRRTS(p, true, true)
	time.Sleep(50 * time.Millisecond)
	SetUSBSerialDTRRTS(p, false, true)
	time.Sleep(100 * time.Millisecond)
	SetUSBSerialDTRRTS(p, false, false)
	time.Sleep(120 * time.Millisecond)
	SetUSBSerialDTRRTS(p, true, false)
}

// ParseConfigReadout scans `raw` for a valid 160-byte `SLAPRF02` block and converts it to `TimerReadout`.
func ParseConfigReadout(raw []byte) (*TimerReadout, bool) {
	idx := bytes.Index(raw, []byte(ConfigMagic))
	if idx < 0 || idx+configLen > len(raw) {
		return nil, false
	}
	cfg, err := InspectConfig(raw[idx : idx+configLen])
	if err != nil {
		return nil, false
	}
	role := "spoke"
	if cfg.Role == RoleHubTimer {
		role = "hub"
	}
	freqs := make([]uint16, len(cfg.SlotFreqsMHz))
	copy(freqs, cfg.SlotFreqsMHz[:])
	return &TimerReadout{
		Chip:            "Seeed XIAO ESP32-C5 (RISC-V 240 MHz)",
		Role:            role,
		TimerLabel:      cfg.TimerLabel,
		FrequenciesMHz:  freqs,
		FirmwareVersion: cfg.FirmwareVersion,
		Fingerprint:     FormatFingerprint(cfg.Fingerprint),
	}, true
}
