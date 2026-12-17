//go:build darwin || ios

package network

import (
	"net"
	"syscall"
)

// bindInterfaceControl returns a `net.ListenConfig.Control` / `net.Dialer.Control` callback
// that sets Darwin's `IP_BOUND_IF` socket option (and `SO_BROADCAST`) when `ifIndex > 0`.
// On macOS and iPadOS, secondary Ethernet adapters (such as USB-C Ethernet dongles on `169.254.x.x`
// alongside active Wi-Fi on `en0`) install an `RTF_IFSCOPE` link-local route, so unscoped UDP
// broadcasts and TCP/UDP `169.254.x.x` connections otherwise egress out `en0` instead of the adapter.
func bindInterfaceControl(ifIndex int, broadcast bool) func(network, address string, c syscall.RawConn) error {
	return func(_ string, _ string, c syscall.RawConn) error {
		return c.Control(func(fd uintptr) {
			if ifIndex > 0 {
				_ = syscall.SetsockoptInt(int(fd), syscall.IPPROTO_IP, syscall.IP_BOUND_IF, ifIndex)
			}
			if broadcast {
				_ = syscall.SetsockoptInt(int(fd), syscall.SOL_SOCKET, syscall.SO_BROADCAST, 1)
			}
		})
	}
}

func configureTCPDeadPeerDetection(*net.TCPConn) {}
