//go:build darwin && !ios && !js

package serialport

import (
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unsafe"

	"golang.org/x/sys/unix"

	"slaprf/internal/firmware"
)

const (
	darwinWriteTimeout = 1500 * time.Millisecond
	// IOSSIOSPEED (_IOW('T', 2, speed_t)) sets arbitrary baud rates (e.g. 460800, 921600) on macOS IOKit serial ports.
	darwinIOSSIOSPEED = 0x80085402
)

var darwinBaudMap = map[int]uint64{
	50:     unix.B50,
	75:     unix.B75,
	110:    unix.B110,
	134:    unix.B134,
	150:    unix.B150,
	200:    unix.B200,
	300:    unix.B300,
	600:    unix.B600,
	1200:   unix.B1200,
	1800:   unix.B1800,
	2400:   unix.B2400,
	4800:   unix.B4800,
	9600:   unix.B9600,
	19200:  unix.B19200,
	38400:  unix.B38400,
	57600:  unix.B57600,
	115200: unix.B115200,
	230400: unix.B230400,
}

// darwinSerialPort implements firmware.SerialPort and firmware.AtomicDTRRTSSetter directly on top
// of non-blocking macOS termios/tty syscalls so:
//  1. DTR and RTS updates execute in a single atomic TIOCMSET ioctl (one USB SET_CONTROL_LINE_STATE
//     packet on AppleUSBSerial, eliminating intermediate (0,1)->(1,1) edges that re-latch ESP32-C5
//     into ROM download mode during post-flash reboot).
//  2. HUPCL is cleared so close() never drops DTR/RTS or resets/re-enumerates the board on macOS.
//  3. O_NONBLOCK stays set + TIOCFLUSH runs before close() so close() and Write() never hang.
type darwinSerialPort struct {
	fd          int
	wakeR       int
	wakeW       int
	mu          sync.RWMutex
	readTimeout atomic.Int64 // nanoseconds; <= 0 means block until data or Close()
	closed      atomic.Bool
}

func openUSBSerialPort(portName string, baud int) (firmware.SerialPort, error) {
	portName = strings.TrimSpace(portName)
	if portName == "" {
		return nil, fmt.Errorf("missing serial port name")
	}
	if baud <= 0 {
		baud = 115200
	}

	healDarwinUSBPortIfNeeded(portName)

	fd, err := unix.Open(portName, unix.O_RDWR|unix.O_NOCTTY|unix.O_NONBLOCK|unix.O_CLOEXEC, 0)
	if err != nil {
		if errors.Is(err, unix.EBUSY) {
			return nil, fmt.Errorf("serial port %s is busy", portName)
		}
		return nil, err
	}

	var pipeFds [2]int
	if pErr := unix.Pipe(pipeFds[:]); pErr != nil {
		_ = unix.Close(fd)
		return nil, fmt.Errorf("create serial wake pipe: %w", pErr)
	}
	unix.CloseOnExec(pipeFds[0])
	unix.CloseOnExec(pipeFds[1])
	_ = unix.SetNonblock(pipeFds[0], true)
	_ = unix.SetNonblock(pipeFds[1], true)

	_ = unix.IoctlSetInt(fd, unix.TIOCEXCL, 0)

	if cfgErr := configureDarwinRawTermios(fd, baud); cfgErr != nil {
		_ = unix.IoctlSetInt(fd, unix.TIOCNXCL, 0)
		_ = unix.Close(pipeFds[0])
		_ = unix.Close(pipeFds[1])
		_ = unix.Close(fd)
		return nil, fmt.Errorf("configure serial port %s: %w", portName, cfgErr)
	}

	return &darwinSerialPort{
		fd:    fd,
		wakeR: pipeFds[0],
		wakeW: pipeFds[1],
	}, nil
}

func configureDarwinRawTermios(fd int, baud int) error {
	t, err := unix.IoctlGetTermios(fd, unix.TIOCGETA)
	if err != nil {
		return err
	}

	// Raw 8N1 with HUPCL explicitly cleared so closing the fd on macOS never toggles DTR/RTS.
	t.Cflag &^= unix.PARENB | unix.PARODD | unix.CSTOPB | unix.CSIZE | unix.CRTSCTS | unix.HUPCL
	t.Cflag |= unix.CLOCAL | unix.CREAD | unix.CS8

	t.Lflag &^= unix.ICANON | unix.ECHO | unix.ECHOE | unix.ECHOK | unix.ECHONL |
		unix.ECHOCTL | unix.ECHOPRT | unix.ECHOKE | unix.ISIG | unix.IEXTEN

	t.Iflag &^= unix.IXON | unix.IXOFF | unix.IXANY | unix.INPCK | unix.IGNPAR |
		unix.PARMRK | unix.ISTRIP | unix.IGNBRK | unix.BRKINT | unix.INLCR | unix.IGNCR |
		unix.ICRNL

	t.Oflag &^= unix.OPOST
	t.Cc[unix.VMIN] = 0
	t.Cc[unix.VTIME] = 0

	if cbaud, ok := darwinBaudMap[baud]; ok {
		t.Ispeed = cbaud
		t.Ospeed = cbaud
		return unix.IoctlSetTermios(fd, unix.TIOCSETA, t)
	}

	t.Ispeed = unix.B115200
	t.Ospeed = unix.B115200
	if err := unix.IoctlSetTermios(fd, unix.TIOCSETA, t); err != nil {
		return err
	}
	spd := uintptr(baud)
	_, _, errno := unix.Syscall(unix.SYS_IOCTL, uintptr(fd), darwinIOSSIOSPEED, uintptr(unsafe.Pointer(&spd)))
	if errno != 0 {
		return errno
	}
	return nil
}

func (p *darwinSerialPort) SetReadTimeout(d time.Duration) error {
	if d < 0 {
		p.readTimeout.Store(-1)
	} else {
		p.readTimeout.Store(int64(d))
	}
	return nil
}

func (p *darwinSerialPort) Read(b []byte) (int, error) {
	if len(b) == 0 {
		return 0, nil
	}
	p.mu.RLock()
	defer p.mu.RUnlock()
	if p.closed.Load() {
		return 0, os.ErrClosed
	}

	timeoutNs := p.readTimeout.Load()
	hasDeadline := timeoutNs > 0
	var deadline time.Time
	if hasDeadline {
		deadline = time.Now().Add(time.Duration(timeoutNs))
	}

	pollFds := []unix.PollFd{
		{Fd: int32(p.fd), Events: unix.POLLIN},
		{Fd: int32(p.wakeR), Events: unix.POLLIN},
	}

	for {
		if p.closed.Load() {
			return 0, os.ErrClosed
		}

		waitMs := -1
		if timeoutNs == 0 {
			waitMs = 0
		} else if hasDeadline {
			rem := time.Until(deadline)
			if rem <= 0 {
				return 0, nil
			}
			waitMs = int((rem + time.Millisecond - 1) / time.Millisecond)
		}

		pollFds[0].Revents = 0
		pollFds[1].Revents = 0
		nReady, pErr := unix.Poll(pollFds, waitMs)
		if errors.Is(pErr, unix.EINTR) {
			continue
		}
		if pErr != nil {
			return 0, pErr
		}
		if pollFds[1].Revents != 0 || p.closed.Load() {
			return 0, os.ErrClosed
		}
		if nReady == 0 {
			return 0, nil
		}

		if pollFds[0].Revents&(unix.POLLERR|unix.POLLHUP|unix.POLLNVAL) != 0 && pollFds[0].Revents&unix.POLLIN == 0 {
			return 0, io.EOF
		}

		n, rErr := unix.Read(p.fd, b)
		if errors.Is(rErr, unix.EINTR) {
			continue
		}
		if errors.Is(rErr, unix.EAGAIN) || errors.Is(rErr, unix.EWOULDBLOCK) {
			if timeoutNs == 0 {
				return 0, nil
			}
			continue
		}
		if rErr != nil {
			return 0, rErr
		}
		if n == 0 {
			return 0, io.EOF
		}
		return n, nil
	}
}

func (p *darwinSerialPort) Write(b []byte) (int, error) {
	if len(b) == 0 {
		return 0, nil
	}
	p.mu.RLock()
	defer p.mu.RUnlock()
	if p.closed.Load() {
		return 0, os.ErrClosed
	}

	deadline := time.Now().Add(darwinWriteTimeout)
	pollFds := []unix.PollFd{
		{Fd: int32(p.fd), Events: unix.POLLOUT},
		{Fd: int32(p.wakeR), Events: unix.POLLIN},
	}

	written := 0
	for written < len(b) {
		if p.closed.Load() {
			return written, os.ErrClosed
		}
		n, wErr := unix.Write(p.fd, b[written:])
		if n > 0 {
			written += n
			if written == len(b) {
				return written, nil
			}
		}
		if wErr == nil {
			continue
		}
		if errors.Is(wErr, unix.EINTR) {
			continue
		}
		if !errors.Is(wErr, unix.EAGAIN) && !errors.Is(wErr, unix.EWOULDBLOCK) {
			return written, wErr
		}

		rem := time.Until(deadline)
		if rem <= 0 {
			return written, fmt.Errorf("serial write timed out after %s", darwinWriteTimeout)
		}
		pollFds[0].Revents = 0
		pollFds[1].Revents = 0
		_, pErr := unix.Poll(pollFds, int((rem+time.Millisecond-1)/time.Millisecond))
		if errors.Is(pErr, unix.EINTR) {
			continue
		}
		if pErr != nil {
			return written, pErr
		}
		if pollFds[1].Revents != 0 || p.closed.Load() {
			return written, os.ErrClosed
		}
		if pollFds[0].Revents&(unix.POLLERR|unix.POLLHUP|unix.POLLNVAL) != 0 {
			return written, io.ErrClosedPipe
		}
	}
	return written, nil
}

func (p *darwinSerialPort) SetDTR(v bool) error {
	p.mu.RLock()
	defer p.mu.RUnlock()
	if p.closed.Load() {
		return os.ErrClosed
	}
	status, err := unix.IoctlGetInt(p.fd, unix.TIOCMGET)
	if err != nil {
		return err
	}
	if v {
		status |= unix.TIOCM_DTR
	} else {
		status &^= unix.TIOCM_DTR
	}
	return unix.IoctlSetPointerInt(p.fd, unix.TIOCMSET, status)
}

func (p *darwinSerialPort) SetRTS(v bool) error {
	p.mu.RLock()
	defer p.mu.RUnlock()
	if p.closed.Load() {
		return os.ErrClosed
	}
	status, err := unix.IoctlGetInt(p.fd, unix.TIOCMGET)
	if err != nil {
		return err
	}
	if v {
		status |= unix.TIOCM_RTS
	} else {
		status &^= unix.TIOCM_RTS
	}
	return unix.IoctlSetPointerInt(p.fd, unix.TIOCMSET, status)
}

// SetDTRRTS updates both DTR and RTS in a single TIOCMSET ioctl so AppleUSBSerial emits one atomic
// USB SET_CONTROL_LINE_STATE packet without glitching intermediate line states.
func (p *darwinSerialPort) SetDTRRTS(dtr, rts bool) error {
	p.mu.RLock()
	defer p.mu.RUnlock()
	if p.closed.Load() {
		return os.ErrClosed
	}
	status, err := unix.IoctlGetInt(p.fd, unix.TIOCMGET)
	if err != nil {
		return err
	}
	if dtr {
		status |= unix.TIOCM_DTR
	} else {
		status &^= unix.TIOCM_DTR
	}
	if rts {
		status |= unix.TIOCM_RTS
	} else {
		status &^= unix.TIOCM_RTS
	}
	return unix.IoctlSetPointerInt(p.fd, unix.TIOCMSET, status)
}

func (p *darwinSerialPort) ResetInputBuffer() error {
	p.mu.RLock()
	defer p.mu.RUnlock()
	if p.closed.Load() {
		return os.ErrClosed
	}
	const FREAD = 0x1
	return unix.IoctlSetPointerInt(p.fd, unix.TIOCFLUSH, FREAD)
}

func (p *darwinSerialPort) ResetOutputBuffer() error {
	p.mu.RLock()
	defer p.mu.RUnlock()
	if p.closed.Load() {
		return os.ErrClosed
	}
	const FWRITE = 0x2
	return unix.IoctlSetPointerInt(p.fd, unix.TIOCFLUSH, FWRITE)
}

func (p *darwinSerialPort) SetBaudRate(baud int) error {
	if baud <= 0 {
		return fmt.Errorf("invalid baud rate %d", baud)
	}
	p.mu.RLock()
	defer p.mu.RUnlock()
	if p.closed.Load() {
		return os.ErrClosed
	}
	return configureDarwinRawTermios(p.fd, baud)
}

func (p *darwinSerialPort) Close() error {
	if !p.closed.CompareAndSwap(false, true) {
		return nil
	}
	_, _ = unix.Write(p.wakeW, []byte{1})

	p.mu.Lock()
	defer p.mu.Unlock()

	const FREAD_FWRITE = 0x3
	_ = unix.IoctlSetPointerInt(p.fd, unix.TIOCFLUSH, FREAD_FWRITE)
	_ = unix.IoctlSetInt(p.fd, unix.TIOCNXCL, 0)
	closeErr := unix.Close(p.fd)
	_ = unix.Close(p.wakeR)
	_ = unix.Close(p.wakeW)
	return closeErr
}
