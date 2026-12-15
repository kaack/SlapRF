//go:build !ios && !android && !js

package network

import "slaprf/internal/netarp"

func readARPNeighborsByInterface() map[string][]string {
	return netarp.ReadARPNeighborsByInterface()
}
