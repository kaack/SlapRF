package elrsosd

import (
	"crypto/md5"
	"encoding/hex"
	"fmt"
	"strings"

	"slaprf/internal/domain"
)

// DeriveUIDBytes computes the 6-byte ExpressLRS Backpack UID from a binding phrase:
//
//	MD5(`-DMY_BINDING_PHRASE="` + phrase + `"`)[:6]
//
// with the IEEE 802.11 multicast bit cleared on byte 0 (`uid[0] &^= 0x01`) so the UID is a valid
// unicast ESP-NOW MAC address, matching ExpressLRS Backpack firmware (`Vrx_main.cpp` / `Tx_main.cpp`).
func DeriveUIDBytes(phrase string) [6]byte {
	sum := md5.Sum([]byte(`-DMY_BINDING_PHRASE="` + phrase + `"`))
	var out [6]byte
	copy(out[:], sum[:6])
	out[0] &^= 0x01
	return out
}

// DeriveUIDHex returns the 12-character uppercase hex ExpressLRS UID for a binding phrase.
func DeriveUIDHex(phrase string) string {
	b := DeriveUIDBytes(phrase)
	return strings.ToUpper(hex.EncodeToString(b[:]))
}

// ParseUIDHex parses a strict 6-byte hex UID (12 hex characters, optionally separated by colons,
// hyphens, commas, or spaces, or prefixed with "0x"/"uid:") and normalizes it to 12-char uppercase
// hex with the multicast bit cleared (`uid[0] &^= 0x01`). Empty / "OFF" / "CLEAR" / "NONE" returns "".
func ParseUIDHex(raw string) (string, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "", nil
	}
	upper := strings.ToUpper(s)
	if upper == "OFF" || upper == "CLEAR" || upper == "NONE" {
		return "", nil
	}
	if strings.HasPrefix(upper, "UID:") {
		s = strings.TrimSpace(s[4:])
	}
	if strings.HasPrefix(s, "0x") || strings.HasPrefix(s, "0X") {
		s = s[2:]
	}
	replacer := strings.NewReplacer(":", "", "-", "", " ", "", ",", "")
	cleaned := replacer.Replace(s)
	if len(cleaned) != 12 {
		return "", fmt.Errorf("expected 6-byte (12-hex-digit) ELRS UID, got %q", raw)
	}
	decoded, err := hex.DecodeString(cleaned)
	if err != nil || len(decoded) != 6 {
		return "", fmt.Errorf("invalid hex in ELRS UID %q", raw)
	}
	decoded[0] &^= 0x01
	return strings.ToUpper(hex.EncodeToString(decoded)), nil
}

// ParseOrDeriveUID accepts either a 6-byte hex UID (e.g. "00:2F:6E:73:01:1E" or "002F6E73011E")
// or an ExpressLRS binding phrase (hashed immediately via DeriveUIDHex). Prefixing with "phrase:"
// forces phrase hashing even if the phrase happens to be 12 hex characters; prefixing with "uid:"
// forces strict hex UID parsing.
func ParseOrDeriveUID(input string) (string, error) {
	s := strings.TrimSpace(input)
	if s == "" {
		return "", nil
	}
	upper := strings.ToUpper(s)
	if upper == "OFF" || upper == "CLEAR" || upper == "NONE" {
		return "", nil
	}
	if strings.HasPrefix(strings.ToLower(s), "phrase:") {
		p := s[len("phrase:"):]
		if p == "" {
			return "", nil
		}
		return DeriveUIDHex(p), nil
	}
	if strings.HasPrefix(strings.ToLower(s), "uid:") {
		return ParseUIDHex(s)
	}
	if looksLikeExplicitUIDHex(s) {
		if uid, err := ParseUIDHex(s); err == nil {
			return uid, nil
		}
	}
	return DeriveUIDHex(s), nil
}

func looksLikeExplicitUIDHex(s string) bool {
	if strings.HasPrefix(s, "0x") || strings.HasPrefix(s, "0X") {
		_, err := ParseUIDHex(s)
		return err == nil
	}
	// Colon-separated or hyphen-separated 6-byte pairs: XX:XX:XX:XX:XX:XX or XX-XX-XX-XX-XX-XX
	if len(s) == 17 && (strings.Count(s, ":") == 5 || strings.Count(s, "-") == 5) {
		_, err := ParseUIDHex(s)
		return err == nil
	}
	// Bare 12-char hex string (e.g. "002F6E73011E"): treat as UID when all 12 chars are hex digits
	// and it either has no lowercase letters or contains at least one digit 0-9.
	if len(s) == 12 {
		hasDigit := false
		hasLower := false
		for i := 0; i < len(s); i++ {
			c := s[i]
			switch {
			case c >= '0' && c <= '9':
				hasDigit = true
			case c >= 'A' && c <= 'F':
			case c >= 'a' && c <= 'f':
				hasLower = true
			default:
				return false
			}
		}
		return !hasLower || hasDigit
	}
	return false
}

// FormatUIDColon formats a 12-char hex UID as "00:2F:6E:73:01:1E" for human display.
func FormatUIDColon(uid12 string) string {
	norm, err := ParseUIDHex(uid12)
	if err != nil || len(norm) != 12 {
		return ""
	}
	return fmt.Sprintf("%s:%s:%s:%s:%s:%s", norm[0:2], norm[2:4], norm[4:6], norm[6:8], norm[8:10], norm[10:12])
}

// BandChannelToELRSIndex maps a SlapRF (Band, 1-based Channel) pair to the standard 48-channel
// ExpressLRS / Betaflight VTX table index (`A=0..7, B=8..15, E=16..23, F=24..31, R=32..39`).
// Returns (0, false) for unassigned channels (`channel == 0`) or non-standard bands (`BandIMD6`).
func BandChannelToELRSIndex(band domain.Band, channel uint8) (uint8, bool) {
	if channel < 1 || channel > 8 {
		return 0, false
	}
	offset := channel - 1
	switch band {
	case domain.BandBoscamA:
		return 0 + offset, true
	case domain.BandBoscamB:
		return 8 + offset, true
	case domain.BandBoscamE:
		return 16 + offset, true
	case domain.BandFatshark:
		return 24 + offset, true
	case 0, domain.BandRaceband:
		return 32 + offset, true
	default:
		return 0, false
	}
}
