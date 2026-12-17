//go:build !darwin && !ios && !linux

package network

import (
	"net"
	"syscall"
)

func bindInterfaceControl(_ int, _ bool) func(network, address string, c syscall.RawConn) error {
	return nil
}

func configureTCPDeadPeerDetection(*net.TCPConn) {}
