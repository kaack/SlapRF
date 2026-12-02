//go:build ios || android || js

package network

func readARPNeighborsByInterface() map[string][]string {
	return nil
}
