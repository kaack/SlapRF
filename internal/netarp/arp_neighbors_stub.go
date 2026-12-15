//go:build ios || android || js

package netarp

// ReadARPNeighborsByInterface returns nil on sandboxed mobile/browser runtimes without OS ARP table access.
func ReadARPNeighborsByInterface() map[string][]string {
	return nil
}
