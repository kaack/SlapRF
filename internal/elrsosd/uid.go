package elrsosd

import (
	"crypto/md5"
	"encoding/hex"
	"fmt"
	"strconv"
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

// splitSixUIDTokens splits `s` on commas, colons, hyphens, or whitespace into 6 byte tokens,
// also returning the primary separator character (',', ':', '-', or ' ').
func splitSixUIDTokens(s string) (tokens []string, primarySep byte, ok bool) {
	var cur strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c == ',' || c == ':' || c == '-' || c == ' ' || c == '\t' {
			if primarySep == 0 || (primarySep == ' ' && c != ' ' && c != '\t') {
				if c == '\t' {
					primarySep = ' '
				} else {
					primarySep = c
				}
			}
			if cur.Len() > 0 {
				tokens = append(tokens, cur.String())
				cur.Reset()
			}
			continue
		}
		cur.WriteByte(c)
	}
	if cur.Len() > 0 {
		tokens = append(tokens, cur.String())
	}
	if primarySep == 0 || len(tokens) != 6 {
		return nil, 0, false
	}
	return tokens, primarySep, true
}

// parseSixTokenUID parses 6 byte tokens separated by ',', ':', '-', or whitespace in either
// decimal (e.g. HDZero Goggles "0,47,110,115,1,30", "0 47 110 115 1 30", "0:47:110:115:1:30")
// or hex (e.g. "00:2F:6E:73:01:1E", "00,2F,6E,73,01,1E", "00 2F 6E 73 01 1E", "0x00,0x2f,...").
func parseSixTokenUID(s string) (string, bool) {
	tokens, sep, ok := splitSixUIDTokens(s)
	if !ok {
		return "", false
	}

	has0x := false
	hasHexAlpha := false
	hasThreeDigits := false
	hasLeadingZero := false
	allTwoChars := true

	stripped := make([]string, 6)
	for i, tok := range tokens {
		t := tok
		if strings.HasPrefix(t, "0x") || strings.HasPrefix(t, "0X") {
			has0x = true
			t = t[2:]
		}
		if len(t) == 0 || len(t) > 3 {
			return "", false
		}
		if len(t) != 2 {
			allTwoChars = false
		}
		if len(t) == 3 {
			hasThreeDigits = true
		}
		if len(t) >= 2 && t[0] == '0' {
			hasLeadingZero = true
		}
		for j := 0; j < len(t); j++ {
			c := t[j]
			switch {
			case c >= '0' && c <= '9':
			case (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F'):
				hasHexAlpha = true
			default:
				return "", false
			}
		}
		stripped[i] = t
	}

	// Determine base (16 vs 10):
	// - Explicit 0x prefix or any [a-fA-F] nibble -> hex (each token must be 1..2 hex digits).
	// - Any 3-digit token (100..255) -> decimal.
	// - Pure digits (1..2 chars each): colon/hyphen with all 2-digit tokens (e.g. "12:34:56:78:90:12"
	//   or "00:47:60:73:01:30") or leading-zero 2-digit tokens ("00 47 60 73 01 30") -> hex;
	//   otherwise (e.g. HDZero comma decimal "12,34,56,78,90,12" or "0,47,60,73,1,30" or
	//   "0 47 60 73 1 30" or "0:47:60:73:1:30") -> decimal.
	useHex := false
	if has0x || hasHexAlpha {
		if hasThreeDigits {
			return "", false
		}
		useHex = true
	} else if hasThreeDigits {
		useHex = false
	} else if allTwoChars && (sep == ':' || sep == '-' || hasLeadingZero) {
		useHex = true
	}

	var out [6]byte
	base := 10
	if useHex {
		base = 16
	}
	for i, t := range stripped {
		v, err := strconv.ParseUint(t, base, 16)
		if err != nil || v > 255 {
			return "", false
		}
		out[i] = byte(v)
	}
	out[0] &^= 0x01
	return strings.ToUpper(hex.EncodeToString(out[:])), true
}

// ParseUIDHex parses a strict 6-byte UID (either 6 decimal/hex bytes separated by commas, colons,
// spaces, or hyphens — such as HDZero Goggles "0,47,110,115,1,30" or "00:2F:6E:73:01:1E" — or 12
// contiguous hex characters) and normalizes it to 12-char uppercase hex with bit 0 cleared.
// Empty / "OFF" / "CLEAR" / "NONE" returns "".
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
	if uid, ok := parseSixTokenUID(s); ok {
		return uid, nil
	}
	if strings.HasPrefix(s, "0x") || strings.HasPrefix(s, "0X") {
		s = s[2:]
	}
	if len(s) != 12 {
		return "", fmt.Errorf("expected 6-byte ELRS UID (hex or comma/colon/space-separated bytes), got %q", raw)
	}
	decoded, err := hex.DecodeString(s)
	if err != nil || len(decoded) != 6 {
		return "", fmt.Errorf("invalid hex in ELRS UID %q", raw)
	}
	decoded[0] &^= 0x01
	return strings.ToUpper(hex.EncodeToString(decoded)), nil
}

// ParseOrDeriveUID accepts either a 6-byte Bind UID in hex or decimal (e.g. "00:2F:6E:73:01:1E",
// "0,47,110,115,1,30", "00 2F 6E 73 01 1E", or "002F6E73011E") or an ExpressLRS binding phrase
// (hashed immediately via DeriveUIDHex). Prefixing with "phrase:" forces phrase hashing; prefixing
// with "uid:" forces strict UID parsing.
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
	if uid, ok := parseSixTokenUID(s); ok {
		return uid, nil
	}
	if looksLikeContiguousUIDHex(s) {
		if uid, err := ParseUIDHex(s); err == nil {
			return uid, nil
		}
	}
	return DeriveUIDHex(s), nil
}

func looksLikeContiguousUIDHex(s string) bool {
	if strings.HasPrefix(s, "0x") || strings.HasPrefix(s, "0X") {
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
