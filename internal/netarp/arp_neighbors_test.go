//go:build !ios && !android && !js

package netarp

import (
	"reflect"
	"testing"
)

func TestParseARPNeighborsAcrossPlatforms(t *testing.T) {
	t.Run("linux proc net arp", func(t *testing.T) {
		proc := `IP address       HW type     Flags       HW address            Mask     Device
169.254.137.195  0x1         0x2         80:f1:b2:d5:c3:88     *        eth0
169.254.255.255  0x1         0x2         ff:ff:ff:ff:ff:ff     *        eth0
192.168.1.44     0x1         0x0         00:00:00:00:00:00     *        wlan0
`
		got := make(map[string][]string)
		parseLinuxProcARP(proc, got)
		want := map[string][]string{
			"eth0": {"169.254.137.195"},
		}
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("got %v, want %v", got, want)
		}
	})

	t.Run("macos bsd arp -an", func(t *testing.T) {
		bsd := `? (169.254.88.14) at 80:f1:b2:d5:c3:88 on en9 ifscope [ethernet]
? (169.254.88.99) at (incomplete) on en9 ifscope [ethernet]
`
		got := make(map[string][]string)
		parseARPTableOutput(bsd, got)
		want := map[string][]string{
			"en9": {"169.254.88.14"},
		}
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("got %v, want %v", got, want)
		}
	})

	t.Run("windows arp -a", func(t *testing.T) {
		win := `
Interface: 169.254.12.5 --- 0xe
  Internet Address      Physical Address      Type
  169.254.137.195       80-f1-b2-d5-c3-88     dynamic
  169.254.255.255       ff-ff-ff-ff-ff-ff     static
`
		got := make(map[string][]string)
		parseARPTableOutput(win, got)
		want := map[string][]string{
			"arp": {"169.254.137.195"},
		}
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("got %v, want %v", got, want)
		}
	})
}
