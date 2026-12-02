//go:build !darwin && !ios

package network

import "syscall"

func bindInterfaceControl(_ int, _ bool) func(network, address string, c syscall.RawConn) error {
	return nil
}
