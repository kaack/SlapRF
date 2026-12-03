//go:build !linux || android

package network

import "context"

func ensureLinuxEthernetLinkLocalFallback(_ context.Context) {}
