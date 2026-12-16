package portable

import "testing"

func TestParseNmcliWiFiOutputFilters24GHzAndDeduplicates(t *testing.T) {
	sample := "" +
		" :nevertrump2016:2412 MHz:100:WPA2\n" +
		" :hillary2016:5765 MHz:100:WPA2\n" +
		" :ATT2j28NmD:2412 MHz:99:WPA2\n" +
		" :ATT2j28NmD:5680 MHz:85:WPA2\n" +
		" ::2412 MHz:77:WPA2\n" +
		"*:Club\\:Track:2437 MHz:72:WPA2 WPA3\n" +
		" :nevertrump2016:2462 MHz:60:WPA2\n"

	got := parseNmcliWiFiOutput(sample)
	if len(got) != 3 {
		t.Fatalf("expected 3 unique 2.4 GHz networks, got %d: %+v", len(got), got)
	}
	if got[0].SSID != "Club:Track" || !got[0].InUse {
		t.Fatalf("expected connected SSID first with unescaped colon, got %+v", got[0])
	}
	if got[1].SSID != "nevertrump2016" || got[1].Signal != 100 {
		t.Fatalf("expected strongest nevertrump2016 second, got %+v", got[1])
	}
	if got[2].SSID != "ATT2j28NmD" || got[2].Signal != 99 {
		t.Fatalf("expected ATT2j28NmD third, got %+v", got[2])
	}
}
