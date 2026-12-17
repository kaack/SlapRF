//go:build linux

package network

import (
	"encoding/binary"
	"net"
	"syscall"
)

const (
	// linuxIPUnicastIF (IP_UNICAST_IF = 50 on Linux 3.4+) binds outbound IPv4 packets to `ifIndex`
	// without requiring CAP_NET_RAW / root privileges (unlike SO_BINDTODEVICE), and expects `ifIndex`
	// encoded in network byte order (`htonl(ifIndex)`).
	linuxIPUnicastIF = 50
	// linuxTCPUserTimeout (TCP_USER_TIMEOUT = 18) aborts a TCP connection when transmitted data
	// remains unacknowledged for more than N milliseconds instead of waiting ~15 minutes (`tcp_retries2`).
	linuxTCPUserTimeout = 18
)

func bindInterfaceControl(ifIndex int, broadcast bool) func(network, address string, c syscall.RawConn) error {
	if ifIndex <= 0 && !broadcast {
		return nil
	}
	return func(_ string, _ string, c syscall.RawConn) error {
		return c.Control(func(fd uintptr) {
			if ifIndex > 0 {
				var netOrder [4]byte
				binary.BigEndian.PutUint32(netOrder[:], uint32(ifIndex))
				val := int(int32(binary.NativeEndian.Uint32(netOrder[:])))
				_ = syscall.SetsockoptInt(int(fd), syscall.IPPROTO_IP, linuxIPUnicastIF, val)
			}
			if broadcast {
				_ = syscall.SetsockoptInt(int(fd), syscall.SOL_SOCKET, syscall.SO_BROADCAST, 1)
			}
		})
	}
}

func configureTCPDeadPeerDetection(tcpConn *net.TCPConn) {
	if tcpConn == nil {
		return
	}
	rc, err := tcpConn.SyscallConn()
	if err != nil {
		return
	}
	_ = rc.Control(func(fd uintptr) {
		_ = syscall.SetsockoptInt(int(fd), syscall.IPPROTO_TCP, linuxTCPUserTimeout, 4000)
		_ = syscall.SetsockoptInt(int(fd), syscall.IPPROTO_TCP, syscall.TCP_KEEPIDLE, 2)
		_ = syscall.SetsockoptInt(int(fd), syscall.IPPROTO_TCP, syscall.TCP_KEEPINTVL, 1)
		_ = syscall.SetsockoptInt(int(fd), syscall.IPPROTO_TCP, syscall.TCP_KEEPCNT, 3)
	})
}
