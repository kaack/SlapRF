//go:build !linux && !darwin && !android && !ios && !js

package serialport

import (
	"fmt"
	"strings"
	"time"

	"go.bug.st/serial"

	"slaprf/internal/firmware"
)

type osSerialPort struct {
	port serial.Port
}

func (p *osSerialPort) Read(b []byte) (int, error)  { return p.port.Read(b) }
func (p *osSerialPort) Write(b []byte) (int, error) { return p.port.Write(b) }
func (p *osSerialPort) Close() error {
	_ = p.port.ResetOutputBuffer()
	_ = p.port.ResetInputBuffer()
	return p.port.Close()
}
func (p *osSerialPort) SetDTR(v bool) error { return p.port.SetDTR(v) }
func (p *osSerialPort) SetRTS(v bool) error { return p.port.SetRTS(v) }
func (p *osSerialPort) SetReadTimeout(t time.Duration) error {
	return p.port.SetReadTimeout(t)
}
func (p *osSerialPort) ResetInputBuffer() error  { return p.port.ResetInputBuffer() }
func (p *osSerialPort) ResetOutputBuffer() error { return p.port.ResetOutputBuffer() }
func (p *osSerialPort) SetBaudRate(baud int) error {
	if baud <= 0 {
		return fmt.Errorf("invalid baud rate %d", baud)
	}
	return p.port.SetMode(&serial.Mode{
		BaudRate: baud,
		DataBits: 8,
		Parity:   serial.NoParity,
		StopBits: serial.OneStopBit,
	})
}

func openUSBSerialPort(portName string, baud int) (firmware.SerialPort, error) {
	portName = strings.TrimSpace(portName)
	if portName == "" {
		return nil, fmt.Errorf("missing serial port name")
	}
	if baud <= 0 {
		baud = 115200
	}
	mode := &serial.Mode{
		BaudRate:          baud,
		DataBits:          8,
		Parity:            serial.NoParity,
		StopBits:          serial.OneStopBit,
		InitialStatusBits: &serial.ModemOutputBits{DTR: false, RTS: false},
	}
	p, err := serial.Open(portName, mode)
	if err != nil {
		return nil, err
	}
	return &osSerialPort{port: p}, nil
}
