#include <Arduino.h>
#include <DNSServer.h>
#include <EEPROM.h>
#include <MD5Builder.h>
#include <stdarg.h>
#include "web_portal_gz.h"

#if defined(PLATFORM_ESP8266)
  #include <ESP8266WiFi.h>
  #include <ESP8266WebServer.h>
  #include <ESP8266mDNS.h>
  #include <WiFiUdp.h>
  #include <Updater.h>
  using WebServerType = ESP8266WebServer;
#elif defined(PLATFORM_ESP32)
  #include <WiFi.h>
  #include <WebServer.h>
  #include <ESPmDNS.h>
  #include <WiFiUdp.h>
  #include <Update.h>
  #include <esp_ota_ops.h>
  #include <esp_partition.h>
  using WebServerType = WebServer;
#endif

#if defined(PLATFORM_ESP8266)
// Limit boot RF calibration current spike on internal radio module 3.3V rails (same as ELRS)
RF_PRE_INIT()
{
  system_phy_set_powerup_option(2);
}
#endif

static constexpr const char *SLAPRF_BP_VERSION     = "SlapRF-Link v0.1.0";
static constexpr const char *SLAPRF_BP_MSP_VERSION = "SRF v0.1.0";
// Embed ExpressLRS TX Backpack OTA target marker so stock ELRS TX Backpacks accept wireless OTA upgrades cleanly
#if defined(PLATFORM_ESP32)
extern "C" const unsigned char __attribute__((used, aligned(4))) ELRS_OTA_TARGET_MARKER[] PROGMEM = "\xBE\xEF\xCA\xFE" "ESP32C3_TX_BACKPACK";
#else
extern "C" const unsigned char __attribute__((used, aligned(4))) ELRS_OTA_TARGET_MARKER[] PROGMEM = "\xBE\xEF\xCA\xFE" "ESP_TX_BACKPACK";
#endif
static constexpr const char *SLAPRF_AP_PREFIX    = "SlapRF Link";
static constexpr const char *SLAPRF_AP_PASS      = "slaprflink";
static constexpr const char *SLAPRF_MDNS_PREFIX  = "slaprf-link";
static char gApSsid[24]                          = "SlapRF Link";
static char gMdnsHost[24]                        = "slaprf-link";
static char gMdnsFqdn[32]                        = "slaprf-link.local";
static uint8_t gBpMacSuffix[2]                   = {0, 0};
static constexpr const char *DEFAULT_FIELD_SSID  = "SlapRF-Field";
static constexpr const char *DEFAULT_FIELD_PASS  = "slaprf123";

static constexpr uint32_t CFG_MAGIC_V1 = 0x53524231UL; // "SRB1"
static constexpr uint32_t CFG_MAGIC_V2 = 0x53524232UL; // "SRB2" (multi-Wi-Fi profile EEPROM)
static constexpr uint16_t DEFAULT_SLAPRF_PORT = 8090;
static constexpr uint8_t  MAX_SAVED_WIFI      = 5;
static constexpr uint8_t  MAX_SCAN_NETS       = 12;

// ExpressLRS MSPv2 opcodes expected by Main ELRS TX (devBackpack.cpp / tx_main.cpp)
static constexpr uint16_t MSP_ELRS_BIND                      = 0x0009;
static constexpr uint16_t MSP_ELRS_SET_TX_BACKPACK_WIFI_MODE = 0x000C;
static constexpr uint16_t MSP_ELRS_GET_BACKPACK_VERSION      = 0x0010;
static constexpr uint16_t MSP_SET_VTX_CONFIG                 = 0x0059;

// CRSF extended frame constants for EdgeTX SlapRF.lua <-> Backpack bridge
static constexpr uint8_t CRSF_RADIO_ADDR       = 0xEA;
static constexpr uint8_t CRSF_BP_ADDR          = 0xCE;
static constexpr uint8_t CRSF_TYPE_PARAM_WRITE = 0x2D;
static constexpr uint8_t MAX_CRSF_PAYLOAD      = 56;

// Local Backpack CRSF pages & Wi-Fi management opcodes (handled on-chip, works completely offline)
static constexpr uint8_t PAGE_BP_WIFI_PASS          = 0x0E;
static constexpr uint8_t PAGE_BP_WIFI_SCAN          = 0x0F;
static constexpr uint8_t PAGE_BP_LINK               = 0x10;
static constexpr uint8_t CMD_POLL                   = 0x01;
static constexpr uint8_t CMD_BP_WIFI_SCAN           = 0x02;
static constexpr uint8_t CMD_BP_WIFI_JOIN_IDX       = 0x03;
static constexpr uint8_t CMD_BP_WIFI_SET_MANUAL_SSID = 0x04;
static constexpr uint8_t CMD_BP_WIFI_JOIN_MANUAL    = 0x05;
static constexpr uint8_t CMD_BP_WIFI_FORGET         = 0x06;
static constexpr uint8_t CMD_BP_SET_AUTH            = 0x07;
static constexpr uint8_t CMD_BP_SET_SERVER_IP       = 0x08;
static constexpr uint8_t CMD_BP_WIFI_GET_PASS       = 0x09;
static constexpr uint8_t CMD_BP_TRACE               = 0x0A;
static constexpr uint8_t CMD_BP_WIFI_JOIN_DIRECT    = 0x0B;
static constexpr uint8_t CMD_BP_SET_PHRASE          = 0x0C;
static constexpr uint8_t CMD_BP_STOP_AP             = 0x0D;
static constexpr uint8_t CMD_BP_START_AP            = 0x0E;

static constexpr uint8_t TRACE_LOG_CAP = 32;
static char gTraceLog[TRACE_LOG_CAP][48];
static uint8_t gTraceHead = 0;
static uint16_t gTraceSeq = 0;

struct WifiProfile {
  char ssid[33];
  char pass[65];
};

struct PersistedConfig {
  uint32_t magic;
  uint32_t flashDiscriminator;
  char wifiSsid[33];
  char wifiPass[65];
  char slaprfHost[40];
  uint16_t slaprfPort;
  char authB64[96];
  uint8_t lastServerIp[4];
  char uidHex[13];
  uint8_t savedCount;
  WifiProfile savedNets[MAX_SAVED_WIFI];
};

struct ScannedNet {
  char ssid[33];
  int8_t rssi;
  bool secured;
};

static PersistedConfig gCfg;
static WebServerType gWeb(80);
static DNSServer gDns;
static bool gDnsStarted = false;
static bool gMdnsStarted = false;
static bool gApActive = false;
static bool gOtaInProgress = false;
static bool gOtaOk = false;
static String gOtaErr;
static uint32_t gRebootAtMs = 0;
static uint32_t gBootMs = 0;
static bool gWifiSleptIdle = false;
static uint32_t gWifiConnectStartMs = 0;
static uint8_t gBootVerAnnounced = 0;

// Local Wi-Fi scanner, multi-network roaming & active connection attempt state
static ScannedNet gScanList[MAX_SCAN_NETS];
static uint8_t gScanCount = 0;
static bool gScanInProgress = false;
static bool gHasCompletedScan = false;
static uint32_t gScanStartedMs = 0;
static uint8_t gScanRetriesLeft = 0;
static uint32_t gScanRetryAtMs = 0;
static bool gInitialBootScanDone = false;
static bool gSavedViewMode = false;
static bool gAutoRoamPending = false;
static bool gAutoRoamDone = false;
static uint32_t gLastAutoRoamMs = 0;
static uint32_t gLastWifiListPollMs = 0;
static bool gManualConnectPending = false;
static bool gDeferredConnectPending = false;
static bool gManualRetryFired = false;
static bool gPendingSaveOnConnect = false;
static bool gWifiAuthFailed = false;
static char gTargetSsid[33] = "";
static char gPendingSavePass[65] = "";
static char gStagedManualSsid[33] = "";
static uint8_t gBpAckSeq = 0;

// SlapRF Binary BFF connection & cached 54-byte EdgeTX Lua frame
static IPAddress gServerIP(192, 168, 1, 26);
static uint16_t gServerPort = DEFAULT_SLAPRF_PORT;
static bool gServerKnown = false;
static bool gServerAuthRequired = false;
static uint32_t gLastOkMs = 0;
static uint32_t gLastPollMs = 0;
static uint32_t gLastProbeMs = 0;
static uint32_t gLastLinkStatusMs = 0;
static uint32_t gLastLuaSeenMs = 0;

static uint8_t gFrameBuf[MAX_CRSF_PAYLOAD];
static uint8_t gFrameLen = 0;
static bool gIsRaceMode = false;
static char gLabelDiag[12] = "";
static uint8_t gRequestedPage = 0x11;
static uint8_t gRequestedOffset = 0;
static uint8_t gFrameForPage = 0;
static uint8_t gFrameForOffset = 0;
static int16_t gLastVtxPushSeq = -1;

struct PendingCmdFrame {
  bool pending;
  uint8_t retries;
  uint8_t len;
  uint8_t buf[MAX_CRSF_PAYLOAD];
};
static PendingCmdFrame gPending = {false, 0, 0, {0}};

// ---------------- CRC8 (DVB-S2 poly 0xD5, shared by MSPv2 and CRSF) ----------------
static uint8_t crc8DvbS2Step(uint8_t crc, uint8_t a)
{
  crc ^= a;
  for (uint8_t i = 0; i < 8; ++i)
  {
    crc = (crc & 0x80) ? (uint8_t)((crc << 1) ^ 0xD5) : (uint8_t)(crc << 1);
  }
  return crc;
}

static uint8_t crc8DvbS2Buf(const uint8_t *data, size_t len)
{
  uint8_t crc = 0;
  for (size_t i = 0; i < len; ++i)
  {
    crc = crc8DvbS2Step(crc, data[i]);
  }
  return crc;
}

static inline void pulseLed()
{
#ifdef PIN_LED
  static bool ledState = false;
  ledState = !ledState;
  digitalWrite(PIN_LED, ledState ? LOW : HIGH);
#endif
}

// ---------------- Zero-Allocation Flash Tail JSON Reader (UnifiedConfiguration) ----------------
static bool extractJsonStr(const char *json, const char *key, char *out, size_t outCap)
{
  char pat[40];
  snprintf(pat, sizeof(pat), "\"%s\"", key);
  const char *p = strstr(json, pat);
  if (!p) return false;
  p = strchr(p + strlen(pat), ':');
  if (!p) return false;
  p++;
  while (*p == ' ' || *p == '\t') p++;
  if (*p != '"') return false;
  p++;
  size_t pos = 0;
  while (*p && *p != '"' && pos + 1 < outCap)
  {
    if (*p == '\\' && p[1] != 0) p++;
    out[pos++] = *p++;
  }
  out[pos] = 0;
  return true;
}

static bool extractJsonU32(const char *json, const char *key, uint32_t *outVal)
{
  char pat[40];
  snprintf(pat, sizeof(pat), "\"%s\"", key);
  const char *p = strstr(json, pat);
  if (!p) return false;
  p = strchr(p + strlen(pat), ':');
  if (!p) return false;
  p++;
  while (*p == ' ' || *p == '\t') p++;
  if (*p < '0' || *p > '9') return false;
  *outVal = (uint32_t)strtoul(p, nullptr, 10);
  return true;
}

static bool extractJsonUidHex(const char *json, char *outHex13)
{
  const char *p = strstr(json, "\"uid\"");
  if (!p) return false;
  p = strchr(p + 5, '[');
  if (!p) return false;
  p++;
  uint8_t bytes[6] = {0};
  for (int i = 0; i < 6; ++i)
  {
    while (*p == ' ' || *p == '\t' || *p == ',') p++;
    if (*p < '0' || *p > '9') return false;
    bytes[i] = (uint8_t)strtoul(p, (char **)&p, 10);
  }
  snprintf(outHex13, 13, "%02X%02X%02X%02X%02X%02X", bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5]);
  return true;
}

static bool gElrsUidSynced = false;
static bool gWifiAdminUnlocked = false;
static uint32_t gWebSyncReqUntilMs = 0;
static uint32_t gBindSeq = 0;

static bool isBackpackAdminAuthorized()
{
  if (gApActive || gWifiAdminUnlocked || !gElrsUidSynced) return true;
  if (gCfg.uidHex[0] == 0) return true;
  String k = gWeb.header("X-Backpack-Key");
  k.trim();
  k.replace(":", "");
  return k.length() == 12 && strcasecmp(k.c_str(), gCfg.uidHex) == 0;
}

static void refreshElrsUidSyncedFlag()
{
  uint8_t mac[6] = {0};
  WiFi.macAddress(mac);
  char macHex[13];
  snprintf(macHex, sizeof(macHex), "%02X%02X%02X%02X%02X%02X", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
  gElrsUidSynced = (gCfg.uidHex[0] != 0 && strcasecmp(gCfg.uidHex, macHex) != 0);
}

static void saveConfigToEEPROM()
{
  gCfg.magic = CFG_MAGIC_V2;
  gCfg.lastServerIp[0] = gServerIP[0];
  gCfg.lastServerIp[1] = gServerIP[1];
  gCfg.lastServerIp[2] = gServerIP[2];
  gCfg.lastServerIp[3] = gServerIP[3];
  EEPROM.put(0, gCfg);
  EEPROM.commit();
}

static int findSavedWifiIndex(const char *ssid)
{
  if (!ssid || ssid[0] == 0) return -1;
  uint8_t cnt = (gCfg.savedCount <= MAX_SAVED_WIFI) ? gCfg.savedCount : MAX_SAVED_WIFI;
  for (uint8_t i = 0; i < cnt; ++i)
  {
    if (strcmp(gCfg.savedNets[i].ssid, ssid) == 0)
    {
      return (int)i;
    }
  }
  return -1;
}

static void upsertSavedWifi(const char *ssid, const char *pass, bool keepExistingPassIfEmpty)
{
  if (!ssid || ssid[0] == 0) return;
  if (gCfg.savedCount > MAX_SAVED_WIFI) gCfg.savedCount = 0;

  char resolvedPass[65] = {0};
  int existingIdx = findSavedWifiIndex(ssid);
  if (pass && pass[0] != 0)
  {
    strlcpy(resolvedPass, pass, sizeof(resolvedPass));
  }
  else if (keepExistingPassIfEmpty && existingIdx >= 0)
  {
    strlcpy(resolvedPass, gCfg.savedNets[existingIdx].pass, sizeof(resolvedPass));
  }

  if (existingIdx >= 0)
  {
    for (int i = existingIdx; i > 0; --i)
    {
      gCfg.savedNets[i] = gCfg.savedNets[i - 1];
    }
  }
  else
  {
    uint8_t limit = (gCfg.savedCount < MAX_SAVED_WIFI) ? gCfg.savedCount : (MAX_SAVED_WIFI - 1);
    for (int i = (int)limit; i > 0; --i)
    {
      gCfg.savedNets[i] = gCfg.savedNets[i - 1];
    }
    if (gCfg.savedCount < MAX_SAVED_WIFI)
    {
      gCfg.savedCount++;
    }
  }

  strlcpy(gCfg.savedNets[0].ssid, ssid, sizeof(gCfg.savedNets[0].ssid));
  strlcpy(gCfg.savedNets[0].pass, resolvedPass, sizeof(gCfg.savedNets[0].pass));
  strlcpy(gCfg.wifiSsid, gCfg.savedNets[0].ssid, sizeof(gCfg.wifiSsid));
  strlcpy(gCfg.wifiPass, gCfg.savedNets[0].pass, sizeof(gCfg.wifiPass));
  saveConfigToEEPROM();
}

static void forgetSavedWifi(const char *ssid)
{
  int idx = findSavedWifiIndex(ssid);
  if (idx < 0) return;
  for (int i = idx; i + 1 < (int)gCfg.savedCount; ++i)
  {
    gCfg.savedNets[i] = gCfg.savedNets[i + 1];
  }
  if (gCfg.savedCount > 0)
  {
    gCfg.savedCount--;
    memset(&gCfg.savedNets[gCfg.savedCount], 0, sizeof(WifiProfile));
  }
  if (gCfg.savedCount > 0)
  {
    strlcpy(gCfg.wifiSsid, gCfg.savedNets[0].ssid, sizeof(gCfg.wifiSsid));
    strlcpy(gCfg.wifiPass, gCfg.savedNets[0].pass, sizeof(gCfg.wifiPass));
  }
  else
  {
    gCfg.wifiSsid[0] = 0;
    gCfg.wifiPass[0] = 0;
  }
  saveConfigToEEPROM();
}

static void loadConfiguration()
{
  EEPROM.begin(1024);
  EEPROM.get(0, gCfg);
  bool isV2 = (gCfg.magic == CFG_MAGIC_V2);
  bool isV1 = (gCfg.magic == CFG_MAGIC_V1);
  bool eepromValid = (isV2 || isV1);
  if (!eepromValid)
  {
    memset(&gCfg, 0, sizeof(gCfg));
    gCfg.magic = CFG_MAGIC_V2;
    gCfg.slaprfPort = DEFAULT_SLAPRF_PORT;
    gCfg.lastServerIp[0] = 192;
    gCfg.lastServerIp[1] = 168;
    gCfg.lastServerIp[2] = 1;
    gCfg.lastServerIp[3] = 26;
  }
  else if (isV1)
  {
    // Transparently upgrade SRB1 EEPROM to SRB2 multi-Wi-Fi profiles without losing existing credentials.
    // Note: authB64[96] was inserted in V2 where V1 stored lastServerIp/uidHex, so clear authB64 cleanly!
    memset(gCfg.authB64, 0, sizeof(gCfg.authB64));
    gCfg.savedCount = 0;
    memset(gCfg.savedNets, 0, sizeof(gCfg.savedNets));
    if (gCfg.wifiSsid[0] != 0)
    {
      strlcpy(gCfg.savedNets[0].ssid, gCfg.wifiSsid, sizeof(gCfg.savedNets[0].ssid));
      strlcpy(gCfg.savedNets[0].pass, gCfg.wifiPass, sizeof(gCfg.savedNets[0].pass));
      gCfg.savedCount = 1;
    }
    saveConfigToEEPROM();
  }
  // Defensive sanitization against any non-Base64 bytes in authB64 (e.g. from prior V1->V2 upgrade)
  gCfg.authB64[sizeof(gCfg.authB64) - 1] = 0;
  for (size_t i = 0; gCfg.authB64[i] != 0; ++i)
  {
    char c = gCfg.authB64[i];
    bool ok = (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '+' || c == '/' || c == '=';
    if (!ok)
    {
      memset(gCfg.authB64, 0, sizeof(gCfg.authB64));
      saveConfigToEEPROM();
      break;
    }
  }
  // Defensive sanitization for uidHex (must be pure hex)
  gCfg.uidHex[sizeof(gCfg.uidHex) - 1] = 0;
  for (size_t i = 0; gCfg.uidHex[i] != 0; ++i)
  {
    char c = gCfg.uidHex[i];
    bool ok = (c >= '0' && c <= '9') || (c >= 'A' && c <= 'F') || (c >= 'a' && c <= 'f');
    if (!ok)
    {
      memset(gCfg.uidHex, 0, sizeof(gCfg.uidHex));
      saveConfigToEEPROM();
      break;
    }
  }
  if (gCfg.savedCount > MAX_SAVED_WIFI)
  {
    gCfg.savedCount = 0;
    memset(gCfg.savedNets, 0, sizeof(gCfg.savedNets));
  }

  // Read optional 512-byte UnifiedConfiguration JSON tail appended after firmware image
  uint32_t flashAddr = ESP.getSketchSize();
#if defined(PLATFORM_ESP32)
  const esp_partition_t *part = esp_ota_get_running_partition();
  if (part) flashAddr += part->address;
#endif
  uint32_t alignedAddr = flashAddr & ~3UL;
  uint8_t rawTail[580];
  memset(rawTail, 0, sizeof(rawTail));
  if (ESP.flashRead(alignedAddr, (uint32_t *)rawTail, 576))
  {
    const char *jsonStart = nullptr;
    for (size_t i = 0; i < 64; ++i)
    {
      if (rawTail[i] == '{')
      {
        jsonStart = (const char *)&rawTail[i];
        break;
      }
    }
    if (jsonStart)
    {
      uint32_t tailDisc = 0;
      bool hasDisc = extractJsonU32(jsonStart, "flash-discriminator", &tailDisc);
      if (!eepromValid || (hasDisc && tailDisc != 0 && tailDisc != gCfg.flashDiscriminator))
      {
        gCfg.flashDiscriminator = tailDisc;
        char tailSsid[33] = {0};
        char tailPass[65] = {0};
        extractJsonStr(jsonStart, "wifi-ssid", tailSsid, sizeof(tailSsid));
        extractJsonStr(jsonStart, "wifi-password", tailPass, sizeof(tailPass));
        extractJsonStr(jsonStart, "slaprf-host", gCfg.slaprfHost, sizeof(gCfg.slaprfHost));
        extractJsonUidHex(jsonStart, gCfg.uidHex);
        uint32_t p = 0;
        if (extractJsonU32(jsonStart, "slaprf-port", &p) && p > 0 && p <= 65535)
        {
          gCfg.slaprfPort = (uint16_t)p;
        }
        if (tailSsid[0] != 0)
        {
          upsertSavedWifi(tailSsid, tailPass, false);
        }
        else
        {
          saveConfigToEEPROM();
        }
      }
    }
  }

  if (gCfg.savedCount == 0 && gCfg.wifiSsid[0] != 0)
  {
    upsertSavedWifi(gCfg.wifiSsid, gCfg.wifiPass, false);
  }
  else if (gCfg.savedCount > 0)
  {
    strlcpy(gCfg.wifiSsid, gCfg.savedNets[0].ssid, sizeof(gCfg.wifiSsid));
    strlcpy(gCfg.wifiPass, gCfg.savedNets[0].pass, sizeof(gCfg.wifiPass));
  }

  if (gCfg.uidHex[0] == 0)
  {
    uint8_t mac[6] = {0};
    WiFi.macAddress(mac);
    snprintf(gCfg.uidHex, sizeof(gCfg.uidHex), "%02X%02X%02X%02X%02X%02X", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
  }
  refreshElrsUidSyncedFlag();
  if (gCfg.slaprfPort == 0) gCfg.slaprfPort = DEFAULT_SLAPRF_PORT;
  if (gCfg.lastServerIp[0] != 0)
  {
    gServerIP = IPAddress(gCfg.lastServerIp[0], gCfg.lastServerIp[1], gCfg.lastServerIp[2], gCfg.lastServerIp[3]);
  }
  IPAddress parsed;
  if (gCfg.slaprfHost[0] != 0 && parsed.fromString(gCfg.slaprfHost))
  {
    gServerIP = parsed;
  }
  gServerPort = gCfg.slaprfPort;
}

// ---------------- Minimal ExpressLRS MSPv2 Parser & Responder ----------------
static void sendMspV2Response(uint16_t func, const uint8_t *payload, uint16_t payloadLen)
{
  uint8_t hdr[8];
  hdr[0] = '$';
  hdr[1] = 'X';
  hdr[2] = '>';
  hdr[3] = 0; // flags
  hdr[4] = (uint8_t)(func & 0xFF);
  hdr[5] = (uint8_t)(func >> 8);
  hdr[6] = (uint8_t)(payloadLen & 0xFF);
  hdr[7] = (uint8_t)(payloadLen >> 8);

  uint8_t crc = 0;
  for (uint8_t i = 3; i < 8; ++i) crc = crc8DvbS2Step(crc, hdr[i]);
  for (uint16_t i = 0; i < payloadLen; ++i) crc = crc8DvbS2Step(crc, payload[i]);

  Serial.write(hdr, sizeof(hdr));
  if (payloadLen > 0) Serial.write(payload, payloadLen);
  Serial.write(crc);
}

static void sendMspV2Command(uint16_t func, const uint8_t *payload, uint16_t payloadLen)
{
  uint8_t hdr[8];
  hdr[0] = '$';
  hdr[1] = 'X';
  hdr[2] = '<';
  hdr[3] = 0;
  hdr[4] = (uint8_t)(func & 0xFF);
  hdr[5] = (uint8_t)(func >> 8);
  hdr[6] = (uint8_t)(payloadLen & 0xFF);
  hdr[7] = (uint8_t)(payloadLen >> 8);

  uint8_t crc = 0;
  for (uint8_t i = 3; i < 8; ++i) crc = crc8DvbS2Step(crc, hdr[i]);
  for (uint16_t i = 0; i < payloadLen; ++i) crc = crc8DvbS2Step(crc, payload[i]);

  Serial.write(hdr, sizeof(hdr));
  if (payloadLen > 0) Serial.write(payload, payloadLen);
  Serial.write(crc);
}

static void pushVtxConfigToELRS(uint8_t band, uint8_t channel)
{
  // ELRS MSP_SET_VTX_CONFIG (0x0059): [idxLo, idxHi, power=1 (25mW), pitmode=0]
  // Note: ELRS band order in 48-ch table: A=1, B=2, E=3, F=4, R=5, L/I=6; SlapRF domain.Band: R=1, F=2, E=3, A=4, I=5, B=6
  static const uint8_t slaprfBandToBfBand[7] = {0, 5, 4, 3, 1, 6, 2};
  if (band < 1 || band > 6 || channel < 1 || channel > 8) return;
  uint8_t bfBand = slaprfBandToBfBand[band];
  uint16_t idx = (uint16_t)((bfBand - 1) * 8 + (channel - 1));
  uint8_t pay[4] = { (uint8_t)(idx & 0xFF), (uint8_t)(idx >> 8), 1, 0 };
  sendMspV2Command(MSP_SET_VTX_CONFIG, pay, sizeof(pay));
}

static void sendBackpackVersionToELRS()
{
  sendMspV2Response(MSP_ELRS_GET_BACKPACK_VERSION, (const uint8_t *)SLAPRF_BP_MSP_VERSION, (uint16_t)strlen(SLAPRF_BP_MSP_VERSION));
}

static void initDeviceNetworkNames()
{
  uint8_t mac[6] = {0};
  WiFi.macAddress(mac);
  gBpMacSuffix[0] = mac[4];
  gBpMacSuffix[1] = mac[5];
  snprintf(gApSsid, sizeof(gApSsid), "%s %02X%02X", SLAPRF_AP_PREFIX, mac[4], mac[5]);
  snprintf(gMdnsHost, sizeof(gMdnsHost), "%s-%02x%02x", SLAPRF_MDNS_PREFIX, mac[4], mac[5]);
  snprintf(gMdnsFqdn, sizeof(gMdnsFqdn), "%s.local", gMdnsHost);
}

static void resetMdnsIfStarted()
{
  if (!gMdnsStarted) return;
#if defined(PLATFORM_ESP8266)
  MDNS.close();
#else
  MDNS.end();
#endif
  gMdnsStarted = false;
}

static void logBpTrace(const char *fmt, ...)
{
  char msg[44] = {0};
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(msg, sizeof(msg), fmt, ap);
  va_end(ap);
  uint8_t slot = gTraceHead % TRACE_LOG_CAP;
  gTraceSeq++;
  snprintf(gTraceLog[slot], sizeof(gTraceLog[slot]), "#%u @%lus %s", (unsigned)gTraceSeq, (unsigned long)(millis() / 1000), msg);
  gTraceHead = (uint8_t)((gTraceHead + 1) % TRACE_LOG_CAP);
}

static void stopFallbackAP()
{
  if (gDnsStarted)
  {
    gDns.stop();
    gDnsStarted = false;
  }
  if (gApActive)
  {
    WiFi.softAPdisconnect(true);
    gApActive = false;
  }
  WiFi.setAutoReconnect(true);
#if defined(PLATFORM_ESP8266)
  WiFi.setOutputPower(17.5f);
#endif
}

static void startFallbackAP()
{
  if (gApActive) return;
  gWifiSleptIdle = false;
  gAutoRoamPending = false;
  gAutoRoamDone = true;
  gManualConnectPending = false;
  gDeferredConnectPending = false;
  gScanRetriesLeft = 0;
  gScanRetryAtMs = 0;
  if (gScanInProgress)
  {
    WiFi.scanDelete();
    gScanInProgress = false;
  }
  gServerKnown = false;
  gFrameLen = 0;
  resetMdnsIfStarted();
  initDeviceNetworkNames();
  gApActive = true;
  // Switch cleanly into pure WIFI_AP with STA auto-reconnect disabled before starting SoftAP/DHCP:
  // aborts any in-flight 13-channel scan started by the Lua Wi-Fi screen and prevents STA router
  // channel mismatches (e.g. Ch 6/11 vs AP Ch 1) from dropping the phone's first DHCP lease.
  WiFi.setAutoReconnect(false);
  WiFi.disconnect(false);
  WiFi.mode(WIFI_AP);
#if defined(PLATFORM_ESP8266)
  // Match official ExpressLRS devWIFI.cpp (13.5 dBm = 22 mW in AP mode): avoids 350 mA 20.5 dBm PA
  // rail droop on the shared internal RF module 3.3V regulator and close-range phone LNA overload.
  WiFi.setOutputPower(13.5f);
  WiFi.setPhyMode(WIFI_PHY_MODE_11N);
#endif
  delay(25);
  IPAddress apIp(10, 0, 0, 1);
  WiFi.softAPConfig(apIp, apIp, IPAddress(255, 255, 255, 0));
  WiFi.softAP(gApSsid, SLAPRF_AP_PASS, 1, 0, 4);
  if (gDnsStarted)
  {
    gDns.stop();
  }
#if defined(PLATFORM_ESP8266)
  // Per ESP8266 DNSServer.cpp author note, TTL=0 keeps Android captive portal state stable.
  gDns.setTTL(0);
#else
  gDns.setTTL(10);
#endif
  gDns.setErrorReplyCode(DNSReplyCode::NoError);
  gDnsStarted = gDns.start(53, "*", apIp);
  logBpTrace("START_AP '%s' dns=%d", gApSsid, gDnsStarted ? 1 : 0);
}

static void launchPendingStaBegin()
{
  gDeferredConnectPending = false;
  gManualRetryFired = false;
  WiFi.scanDelete();
  gScanInProgress = false;
  stopFallbackAP();
  WiFi.mode(WIFI_STA);
#if defined(PLATFORM_ESP8266)
  WiFi.disconnect(false, false);
#else
  WiFi.disconnect(false);
#endif
  const char *p = (gPendingSavePass[0] != 0) ? gPendingSavePass : nullptr;
  WiFi.begin(gTargetSsid, p);
  gWifiConnectStartMs = millis();
  logBpTrace("BEGIN '%s' plen=%u", gTargetSsid, (unsigned)strlen(gPendingSavePass));
}

static void connectToWifi(const char *ssid, const char *pass, bool isManual)
{
  if (!ssid || ssid[0] == 0) return;
  strlcpy(gTargetSsid, ssid, sizeof(gTargetSsid));
  if (pass != gPendingSavePass)
  {
    strlcpy(gPendingSavePass, pass ? pass : "", sizeof(gPendingSavePass));
  }
  gWifiSleptIdle = false;
  gWifiAuthFailed = false;
  gManualConnectPending = isManual;
  gManualRetryFired = false;
  gServerKnown = false;
  gServerAuthRequired = false;
  gFrameLen = 0;
  gLastOkMs = 0;
  gLastProbeMs = 0;
  gScanRetriesLeft = 0;
  gScanRetryAtMs = 0;
  resetMdnsIfStarted();
  stopFallbackAP();
  WiFi.mode(WIFI_STA);
  // CRITICAL ESP8266 NonOS SDK rule: calling WiFi.begin() (wifi_station_connect) while
  // an async wifi_station_scan() is still sweeping channels silently fails and never connects!
  if (gScanInProgress || WiFi.scanComplete() == WIFI_SCAN_RUNNING)
  {
    gDeferredConnectPending = true;
    gWifiConnectStartMs = millis();
    logBpTrace("DEFER '%s' (scan busy)", gTargetSsid);
    return;
  }
  launchPendingStaBegin();
}

static void seedConnectedWifiIntoScanList()
{
  if (WiFi.status() != WL_CONNECTED) return;
  String cur = WiFi.SSID();
  cur.trim();
  if (cur.length() == 0) return;
  for (uint8_t i = 0; i < gScanCount; ++i)
  {
    if (strcmp(gScanList[i].ssid, cur.c_str()) == 0)
    {
      int32_t r = WiFi.RSSI();
      gScanList[i].rssi = (r < -120) ? -120 : ((r > 0) ? -45 : (int8_t)r);
      return;
    }
  }
  if (gScanCount < MAX_SCAN_NETS)
  {
    strlcpy(gScanList[gScanCount].ssid, cur.c_str(), sizeof(gScanList[gScanCount].ssid));
    int32_t r = WiFi.RSSI();
    gScanList[gScanCount].rssi = (r < -120) ? -120 : ((r > 0) ? -45 : (int8_t)r);
    int sv = findSavedWifiIndex(cur.c_str());
    gScanList[gScanCount].secured = (sv >= 0) ? (gCfg.savedNets[sv].pass[0] != 0) : true;
    gScanCount++;
  }
}

static void triggerAsyncWifiScan(bool forceDisconnectIdleSta, uint8_t retriesOnFail = 3)
{
  gWifiSleptIdle = false;
  seedConnectedWifiIntoScanList();
  if (gScanInProgress || gManualConnectPending) return;
  bool wifiUp = (WiFi.status() == WL_CONNECTED);
  if (!wifiUp)
  {
    WiFi.mode(gApActive ? WIFI_AP_STA : WIFI_STA);
    if (forceDisconnectIdleSta && !gManualConnectPending)
    {
      WiFi.disconnect(false);
      delay(25);
      yield();
    }
  }
  WiFi.scanDelete();
  int res = WiFi.scanNetworks(true, false);
  if (res == WIFI_SCAN_RUNNING || res >= 0)
  {
    gScanInProgress = true;
    gScanStartedMs = millis();
    gScanRetriesLeft = retriesOnFail;
    gScanRetryAtMs = 0;
  }
  else if (retriesOnFail > 0)
  {
    gScanRetriesLeft = (uint8_t)(retriesOnFail - 1);
    gScanRetryAtMs = millis() + 250;
  }
}

static void harvestAsyncWifiScan(uint32_t now)
{
  if (!gScanInProgress)
  {
    if (gScanRetryAtMs != 0 && (int32_t)(now - gScanRetryAtMs) >= 0)
    {
      uint8_t left = gScanRetriesLeft;
      gScanRetryAtMs = 0;
      triggerAsyncWifiScan(true, left);
    }
    return;
  }
  int n = WiFi.scanComplete();
  if (n == WIFI_SCAN_RUNNING)
  {
    if ((now - gScanStartedMs) > 10000)
    {
      WiFi.scanDelete();
      gScanInProgress = false;
      if (gScanRetriesLeft > 0)
      {
        gScanRetryAtMs = now + 200;
      }
    }
    return;
  }

  gScanInProgress = false;
  if (n <= 0)
  {
    WiFi.scanDelete();
    seedConnectedWifiIntoScanList();
    if (gScanRetriesLeft > 0)
    {
      gScanRetryAtMs = now + 250;
    }
    return;
  }
  gScanRetriesLeft = 0;
  gScanRetryAtMs = 0;

  ScannedNet temp[24];
  uint8_t count = 0;
  for (int i = 0; i < n; ++i)
  {
    String s = WiFi.SSID(i);
    s.trim();
    if (s.length() == 0) continue;
    int32_t r = WiFi.RSSI(i);
    int8_t rssi8 = (r < -120) ? -120 : ((r > 0) ? 0 : (int8_t)r);
#if defined(PLATFORM_ESP8266)
    bool sec = (WiFi.encryptionType(i) != ENC_TYPE_NONE);
#else
    bool sec = (WiFi.encryptionType(i) != WIFI_AUTH_OPEN);
#endif

    int dupIdx = -1;
    for (uint8_t k = 0; k < count; ++k)
    {
      if (strcmp(temp[k].ssid, s.c_str()) == 0)
      {
        dupIdx = (int)k;
        break;
      }
    }
    if (dupIdx >= 0)
    {
      if (rssi8 > temp[dupIdx].rssi)
      {
        temp[dupIdx].rssi = rssi8;
        temp[dupIdx].secured = sec;
      }
    }
    else if (count < 24)
    {
      strlcpy(temp[count].ssid, s.c_str(), sizeof(temp[count].ssid));
      temp[count].rssi = rssi8;
      temp[count].secured = sec;
      count++;
    }
  }
  WiFi.scanDelete();

  // Sort strongest signal (least negative dBm) first
  for (uint8_t i = 0; i < count; ++i)
  {
    for (uint8_t j = (uint8_t)(i + 1); j < count; ++j)
    {
      if (temp[j].rssi > temp[i].rssi)
      {
        ScannedNet sw = temp[i];
        temp[i] = temp[j];
        temp[j] = sw;
      }
    }
  }

  gScanCount = (count <= MAX_SCAN_NETS) ? count : MAX_SCAN_NETS;
  for (uint8_t i = 0; i < gScanCount; ++i)
  {
    gScanList[i] = temp[i];
  }
  seedConnectedWifiIntoScanList();
  gHasCompletedScan = true;

  // Multi-network auto-roaming: if disconnected at boot (and Hotspot AP is not active), join the strongest saved network (or SlapRF-Field)
  if (!gApActive && gAutoRoamPending && !gManualConnectPending && WiFi.status() != WL_CONNECTED)
  {
    gAutoRoamPending = false;
    gAutoRoamDone = true;
    for (uint8_t i = 0; i < gScanCount; ++i)
    {
      int sv = findSavedWifiIndex(gScanList[i].ssid);
      if (sv >= 0)
      {
        connectToWifi(gCfg.savedNets[sv].ssid, gCfg.savedNets[sv].pass, false);
        return;
      }
    }
    for (uint8_t i = 0; i < gScanCount; ++i)
    {
      if (strcmp(gScanList[i].ssid, DEFAULT_FIELD_SSID) == 0)
      {
        connectToWifi(DEFAULT_FIELD_SSID, gScanList[i].secured ? DEFAULT_FIELD_PASS : "", false);
        return;
      }
    }
  }
}

static void sendLocalLinkStatusToRadio();

static void processMspByteFromELRS(uint8_t c)
{
  enum State : uint8_t { IDLE, GOT_DOLLAR, GOT_X, HEADER, PAYLOAD, CRC };
  static State st = IDLE;
  static uint8_t hdr[5];
  static uint8_t hdrIdx = 0;
  static uint16_t payLen = 0;
  static uint16_t payIdx = 0;
  static uint16_t func = 0;
  static uint8_t crc = 0;

  static uint8_t payBuf[16];
  switch (st)
  {
    case IDLE:
      if (c == '$') st = GOT_DOLLAR;
      break;
    case GOT_DOLLAR:
      st = (c == 'X') ? GOT_X : IDLE;
      break;
    case GOT_X:
      if (c == '<')
      {
        hdrIdx = 0;
        crc = 0;
        st = HEADER;
      }
      else
      {
        st = IDLE;
      }
      break;
    case HEADER:
      hdr[hdrIdx++] = c;
      crc = crc8DvbS2Step(crc, c);
      if (hdrIdx == 5)
      {
        func = (uint16_t)hdr[1] | ((uint16_t)hdr[2] << 8);
        payLen = (uint16_t)hdr[3] | ((uint16_t)hdr[4] << 8);
        payIdx = 0;
        if (payLen > 128) st = IDLE;
        else st = (payLen == 0) ? CRC : PAYLOAD;
      }
      break;
    case PAYLOAD:
      crc = crc8DvbS2Step(crc, c);
      if (payIdx < sizeof(payBuf)) payBuf[payIdx] = c;
      if (++payIdx >= payLen) st = CRC;
      break;
    case CRC:
      st = IDLE;
      if (crc == c)
      {
        if (func == MSP_ELRS_GET_BACKPACK_VERSION)
        {
          sendBackpackVersionToELRS();
        }
        else if (func == MSP_ELRS_BIND && payLen >= 6)
        {
          uint8_t u0 = payBuf[0] & (uint8_t)~0x01;
          snprintf(gCfg.uidHex, sizeof(gCfg.uidHex), "%02X%02X%02X%02X%02X%02X",
                   u0, payBuf[1], payBuf[2], payBuf[3], payBuf[4], payBuf[5]);
          gElrsUidSynced = true;
          gWebSyncReqUntilMs = 0;
          gBindSeq++;
          saveConfigToEEPROM();
          logBpTrace("MSP_BIND %s", gCfg.uidHex);
        }
        else if (func == MSP_ELRS_SET_TX_BACKPACK_WIFI_MODE)
        {
          gWifiAdminUnlocked = true;
          startFallbackAP();
          sendLocalLinkStatusToRadio();
        }
      }
      break;
  }
}

// ---------------- CRSF 0xCE Framing <-> SlapRF Binary HTTP BFF ----------------
static void sendCrsfToRadio(const uint8_t *payload, uint8_t payloadLen)
{
  if (payloadLen == 0 || payloadLen > MAX_CRSF_PAYLOAD) return;
  uint8_t frame[64];
  frame[0] = CRSF_RADIO_ADDR;
  frame[1] = (uint8_t)(payloadLen + 4);
  frame[2] = CRSF_TYPE_PARAM_WRITE;
  frame[3] = CRSF_RADIO_ADDR;
  frame[4] = CRSF_BP_ADDR;
  memcpy(&frame[5], payload, payloadLen);
  frame[5 + payloadLen] = crc8DvbS2Buf(&frame[2], (size_t)(payloadLen + 3));
  Serial.write(frame, (size_t)(payloadLen + 6));
}

static uint8_t computeBpWifiState()
{
  if (gApActive && !gManualConnectPending) return 2;
  if (WiFi.status() == WL_CONNECTED) return 1;
  if (gWifiAuthFailed) return 3;
  return 0;
}

static uint8_t computeBpFlags(uint32_t now)
{
  uint8_t flags = 0x04 | 0x40; // bit 2: Wi-Fi mgr; bit 6: SlapRF-Link 1.9+ atomic 0x0B SSID+Pass join
  if (gServerKnown && (now - gLastOkMs) < 5000) flags |= 0x01;
  if (gScanInProgress) flags |= 0x02;
  if (gManualConnectPending || (gTargetSsid[0] != 0 && WiFi.status() != WL_CONNECTED && !gWifiAuthFailed && !gApActive))
  {
    flags |= 0x08;
  }
  if (gServerAuthRequired) flags |= 0x10;
  if (gCfg.slaprfHost[0] != 0) flags |= 0x20;
  if (gElrsUidSynced) flags |= 0x80;
  return flags;
}

static void sendLocalLinkStatusToRadio()
{
  uint32_t now = millis();
  uint8_t pkt[47];
  memset(pkt, 0, sizeof(pkt));
  pkt[0] = 'S';
  pkt[1] = PAGE_BP_LINK;
  IPAddress ip(0, 0, 0, 0);
  uint8_t rssiAbs = 0;
  pkt[2] = computeBpWifiState();
  if (gApActive && !gManualConnectPending)
  {
    ip = WiFi.softAPIP();
  }
  else if (WiFi.status() == WL_CONNECTED)
  {
    ip = WiFi.localIP();
    int32_t rssi = WiFi.RSSI();
    rssiAbs = (rssi < 0 && rssi > -127) ? (uint8_t)(-rssi) : 0;
  }
  pkt[3] = rssiAbs;
  pkt[4] = ip[0];
  pkt[5] = ip[1];
  pkt[6] = ip[2];
  pkt[7] = ip[3];
  pkt[8] = computeBpFlags(now);
  pkt[9] = gBpAckSeq;
  pkt[10] = gCfg.savedCount;
  pkt[11] = gScanCount;

  const char *activeSsid = "";
  String liveSsid;
  if (gApActive && !gManualConnectPending)
  {
    activeSsid = gApSsid;
  }
  else if (WiFi.status() == WL_CONNECTED)
  {
    liveSsid = WiFi.SSID();
    activeSsid = liveSsid.c_str();
  }
  else if (gTargetSsid[0] != 0)
  {
    activeSsid = gTargetSsid;
  }
  else if (gCfg.wifiSsid[0] != 0)
  {
    activeSsid = gCfg.wifiSsid;
  }
  size_t slen = strlen(activeSsid);
  if (slen > 18) slen = 18;
  if (slen > 0) memcpy(&pkt[12], activeSsid, slen);

  pkt[30] = gServerIP[0];
  pkt[31] = gServerIP[1];
  pkt[32] = gServerIP[2];
  pkt[33] = gServerIP[3];
  pkt[34] = (uint8_t)(gServerPort & 0xFF);
  pkt[35] = (uint8_t)((gServerPort >> 8) & 0xFF);
  if (strlen(gCfg.uidHex) == 12)
  {
    for (int i = 0; i < 6; ++i)
    {
      char bStr[3] = { gCfg.uidHex[i * 2], gCfg.uidHex[i * 2 + 1], 0 };
      pkt[36 + i] = (uint8_t)strtoul(bStr, nullptr, 16);
    }
    pkt[42] = 0x55;
  }
  if (gWebSyncReqUntilMs != 0 && (int32_t)(gWebSyncReqUntilMs - now) > 0)
  {
    pkt[43] = 0x01; // bit 0: web portal requested ELRS UID sync from radio
  }
  pkt[44] = gBpMacSuffix[0];
  pkt[45] = gBpMacSuffix[1];
  pkt[46] = 0xA5; // presence marker for 2-byte Wi-Fi MAC suffix (slaprf-link-xxxx.local)

  sendCrsfToRadio(pkt, sizeof(pkt));
}

static void sendWifiScanPageToRadio(uint8_t rawOffset)
{
  uint32_t now = millis();
  uint8_t pkt[54];
  memset(pkt, 0, sizeof(pkt));
  pkt[0] = 'S';
  pkt[1] = PAGE_BP_WIFI_SCAN;
  pkt[2] = computeBpWifiState();

  uint8_t flags = 0x40; // bit 6: SlapRF-Link 1.9+ atomic 0x0B SSID+Pass join
  if (gServerKnown && (now - gLastOkMs) < 5000) flags |= 0x01;
  if (gScanInProgress) flags |= 0x02;
  if (gSavedViewMode) flags |= 0x04;
  if (gManualConnectPending) flags |= 0x08;
  pkt[3] = flags;
  pkt[4] = gBpAckSeq;

  uint8_t total = gSavedViewMode ? gCfg.savedCount : gScanCount;
  if (rawOffset >= total && total > 0)
  {
    rawOffset = (uint8_t)(((total - 1) / 2) * 2);
  }
  else if (total == 0)
  {
    rawOffset = 0;
  }
  pkt[5] = rawOffset;
  pkt[6] = total;
  pkt[7] = gCfg.savedCount;

  String liveSsid;
  bool wifiUp = (WiFi.status() == WL_CONNECTED);
  if (wifiUp)
  {
    liveSsid = WiFi.SSID();
    IPAddress ip = WiFi.localIP();
    pkt[52] = ip[2];
    pkt[53] = ip[3];
  }

  for (uint8_t slot = 0; slot < 2; ++slot)
  {
    uint8_t idx = (uint8_t)(rawOffset + slot);
    if (idx >= total) break;
    uint8_t base = (uint8_t)(8 + slot * 22);
    const char *ssid = "";
    uint8_t rssiAbs = 0;
    uint8_t nf = 0x01; // present

    if (gSavedViewMode)
    {
      ssid = gCfg.savedNets[idx].ssid;
      if (gCfg.savedNets[idx].pass[0] != 0) nf |= 0x02;
      nf |= 0x04; // saved
      for (uint8_t s = 0; s < gScanCount; ++s)
      {
        if (strcmp(gScanList[s].ssid, ssid) == 0)
        {
          int8_t r = gScanList[s].rssi;
          rssiAbs = (r < 0) ? (uint8_t)(-r) : 0;
          break;
        }
      }
    }
    else
    {
      ssid = gScanList[idx].ssid;
      int8_t r = gScanList[idx].rssi;
      rssiAbs = (r < 0) ? (uint8_t)(-r) : 0;
      if (gScanList[idx].secured) nf |= 0x02;
      if (findSavedWifiIndex(ssid) >= 0) nf |= 0x04;
    }

    if (wifiUp && strcmp(liveSsid.c_str(), ssid) == 0)
    {
      nf |= 0x08; // connected
    }
    else if (!wifiUp && gManualConnectPending && strcmp(gTargetSsid, ssid) == 0)
    {
      nf |= 0x10; // connecting
    }

    pkt[base] = nf;
    pkt[base + 1] = rssiAbs;
    size_t slen = strlen(ssid);
    if (slen > 20) slen = 20;
    if (slen > 0) memcpy(&pkt[base + 2], ssid, slen);
  }

  sendCrsfToRadio(pkt, sizeof(pkt));
}

static void extractAsciiExtra(const uint8_t *payload, uint8_t payloadLen, char *out, size_t outCap)
{
  if (!out || outCap == 0) return;
  out[0] = 0;
  if (payloadLen <= 6) return;
  size_t pos = 0;
  for (uint8_t i = 6; i < payloadLen && pos + 1 < outCap; ++i)
  {
    uint8_t b = payload[i];
    if (b == 0) break;
    if (b >= 32 && b <= 126)
    {
      out[pos++] = (char)b;
    }
  }
  out[pos] = 0;
}

static void base64EncodeToBuf(const char *src, char *out, size_t outCap)
{
  static const char tbl[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  if (!out || outCap == 0) return;
  out[0] = 0;
  if (!src) return;
  size_t len = strlen(src);
  size_t pos = 0;
  for (size_t i = 0; i < len && pos + 4 < outCap; i += 3)
  {
    uint32_t b0 = (uint8_t)src[i];
    uint32_t b1 = (i + 1 < len) ? (uint8_t)src[i + 1] : 0;
    uint32_t b2 = (i + 2 < len) ? (uint8_t)src[i + 2] : 0;
    uint32_t n = (b0 << 16) | (b1 << 8) | b2;
    out[pos++] = tbl[(n >> 18) & 63];
    out[pos++] = tbl[(n >> 12) & 63];
    out[pos++] = (i + 1 < len) ? tbl[(n >> 6) & 63] : '=';
    out[pos++] = (i + 2 < len) ? tbl[n & 63] : '=';
  }
  out[pos] = 0;
}

static void parseHostAndPort(const char *raw, char *outHost, size_t hostCap, uint16_t *outPort)
{
  if (!outHost || hostCap == 0) return;
  outHost[0] = 0;
  uint16_t port = DEFAULT_SLAPRF_PORT;
  if (!raw || raw[0] == 0)
  {
    if (outPort) *outPort = port;
    return;
  }
  while (*raw == ' ') raw++;
  if (strncmp(raw, "http://", 7) == 0) raw += 7;
  else if (strncmp(raw, "https://", 8) == 0) raw += 8;

  const char *colon = strchr(raw, ':');
  const char *slash = strchr(raw, '/');
  size_t hostLen = strlen(raw);
  if (slash && (size_t)(slash - raw) < hostLen) hostLen = (size_t)(slash - raw);
  if (colon && (!slash || colon < slash))
  {
    hostLen = (size_t)(colon - raw);
    unsigned long pv = strtoul(colon + 1, nullptr, 10);
    if (pv > 0 && pv <= 65535) port = (uint16_t)pv;
  }
  if (hostLen >= hostCap) hostLen = hostCap - 1;
  if (hostLen > 0) memcpy(outHost, raw, hostLen);
  outHost[hostLen] = 0;
  if (outPort) *outPort = port;
}

static bool handleLocalBackpackCommand(uint8_t seq, uint8_t cmd, uint8_t arg0, uint8_t arg1, const uint8_t *payload, uint8_t payloadLen)
{
  if (cmd == CMD_BP_START_AP)
  {
    gBpAckSeq = seq;
    gWifiAdminUnlocked = true;
    startFallbackAP();
    sendLocalLinkStatusToRadio();
    return true;
  }
  if (cmd == CMD_BP_STOP_AP)
  {
    gBpAckSeq = seq;
    stopFallbackAP();
    resetMdnsIfStarted();
    gWifiAdminUnlocked = false;
    gWifiSleptIdle = false;
    gAutoRoamDone = false;
    gAutoRoamPending = false;
    if (WiFi.status() == WL_CONNECTED)
    {
      WiFi.mode(WIFI_STA);
    }
    else if (gCfg.savedCount > 0 && gCfg.savedNets[0].ssid[0] != 0)
    {
      gLastAutoRoamMs = millis();
      connectToWifi(gCfg.savedNets[0].ssid, gCfg.savedNets[0].pass, false);
    }
    else
    {
      WiFi.mode(WIFI_STA);
      triggerAsyncWifiScan(false, 2);
    }
    logBpTrace("STOP_AP");
    sendLocalLinkStatusToRadio();
    return true;
  }
  if (cmd == CMD_BP_SET_PHRASE)
  {
    gBpAckSeq = seq;
    char phrase[49] = {0};
    extractAsciiExtra(payload, payloadLen, phrase, sizeof(phrase));
    if (arg0 == 1)
    {
      // Direct 12-char hex UID read passively from ELRS 4.1+ TX (MSP_ELRS_RXTX_CONFIG::UID 0x7A/0x7B)
      uint8_t rawUid[6] = {0};
      bool validHex = (strlen(phrase) >= 12);
      for (int i = 0; i < 6 && validHex; ++i)
      {
        auto nib = [](char c) -> int {
          if (c >= '0' && c <= '9') return c - '0';
          if (c >= 'a' && c <= 'f') return c - 'a' + 10;
          if (c >= 'A' && c <= 'F') return c - 'A' + 10;
          return -1;
        };
        int hi = nib(phrase[i * 2]);
        int lo = nib(phrase[i * 2 + 1]);
        if (hi < 0 || lo < 0) validHex = false;
        else rawUid[i] = (uint8_t)((hi << 4) | lo);
      }
      if (validHex)
      {
        rawUid[0] &= (uint8_t)~0x01;
        char nextHex[13];
        snprintf(nextHex, sizeof(nextHex), "%02X%02X%02X%02X%02X%02X",
                 rawUid[0], rawUid[1], rawUid[2], rawUid[3], rawUid[4], rawUid[5]);
        if (!gElrsUidSynced || strcmp(gCfg.uidHex, nextHex) != 0)
        {
          strlcpy(gCfg.uidHex, nextHex, sizeof(gCfg.uidHex));
          gElrsUidSynced = true;
          gWebSyncReqUntilMs = 0;
          gBindSeq++;
          saveConfigToEEPROM();
          logBpTrace("SET_UID %s", gCfg.uidHex);
        }
      }
    }
    else if (phrase[0] != 0)
    {
      char buf[80];
      snprintf(buf, sizeof(buf), "-DMY_BINDING_PHRASE=\"%s\"", phrase);
      MD5Builder md5;
      md5.begin();
      md5.add((uint8_t *)buf, (uint16_t)strlen(buf));
      md5.calculate();
      uint8_t digest[16];
      md5.getBytes(digest);
      uint8_t u0 = digest[0] & (uint8_t)~0x01;
      snprintf(gCfg.uidHex, sizeof(gCfg.uidHex), "%02X%02X%02X%02X%02X%02X",
               u0, digest[1], digest[2], digest[3], digest[4], digest[5]);
      gElrsUidSynced = true;
      gWebSyncReqUntilMs = 0;
      gBindSeq++;
      saveConfigToEEPROM();
      logBpTrace("SET_PHRASE %s", gCfg.uidHex);
    }
    sendLocalLinkStatusToRadio();
    return true;
  }
  if (cmd == CMD_BP_TRACE)
  {
    char msg[44] = {0};
    extractAsciiExtra(payload, payloadLen, msg, sizeof(msg));
    uint8_t slot = gTraceHead % TRACE_LOG_CAP;
    gTraceSeq++;
    snprintf(gTraceLog[slot], sizeof(gTraceLog[slot]), "#%u @%lus %s", (unsigned)gTraceSeq, (unsigned long)(millis() / 1000), msg);
    gTraceHead = (uint8_t)((gTraceHead + 1) % TRACE_LOG_CAP);
    if (WiFi.status() == WL_CONNECTED)
    {
      WiFiUDP u;
      if (u.beginPacket(gServerIP, 5499) == 1)
      {
        char line[80];
        int n = snprintf(line, sizeof(line), "[TX16S #%u ms=%lu] %s\n", (unsigned)gTraceSeq, (unsigned long)millis(), msg);
        if (n > 0) u.write((const uint8_t *)line, (size_t)n);
        u.endPacket();
      }
    }
    return true;
  }
  if (cmd == CMD_BP_WIFI_GET_PASS)
  {
    gBpAckSeq = seq;
    char reqSsid[33] = {0};
    extractAsciiExtra(payload, payloadLen, reqSsid, sizeof(reqSsid));
    const char *ssid = nullptr;
    if (reqSsid[0] != 0)
    {
      strlcpy(gStagedManualSsid, reqSsid, sizeof(gStagedManualSsid));
      ssid = gStagedManualSsid;
    }
    else
    {
      bool useSaved = (arg1 == 1) || gSavedViewMode;
      if (useSaved)
      {
        if (arg0 < gCfg.savedCount) ssid = gCfg.savedNets[arg0].ssid;
      }
      else
      {
        if (arg0 < gScanCount) ssid = gScanList[arg0].ssid;
      }
      if (ssid && ssid[0] != 0)
      {
        strlcpy(gStagedManualSsid, ssid, sizeof(gStagedManualSsid));
      }
    }
    const char *pass = "";
    if (ssid && ssid[0] != 0)
    {
      int sv = findSavedWifiIndex(ssid);
      if (sv >= 0) pass = gCfg.savedNets[sv].pass;
    }
    uint8_t pkt[54];
    memset(pkt, 0, sizeof(pkt));
    pkt[0] = 'S';
    pkt[1] = PAGE_BP_WIFI_PASS;
    pkt[2] = gBpAckSeq;
    size_t plen = strlen(pass);
    if (plen > 48) plen = 48;
    pkt[3] = (uint8_t)plen;
    if (plen > 0) memcpy(&pkt[4], pass, plen);
    sendCrsfToRadio(pkt, sizeof(pkt));
    return true;
  }
  if (cmd == CMD_BP_WIFI_SCAN)
  {
    gBpAckSeq = seq;
    if (arg0 == 1)
    {
      gLastWifiListPollMs = millis();
      gSavedViewMode = !gSavedViewMode;
    }
    else if (arg0 == 2)
    {
      // Resume / Retry auto-roam trigger: wake WIFI_OFF, scan 2.4 GHz, and auto-join strongest saved network
      gSavedViewMode = false;
      gWifiAuthFailed = false;
      gAutoRoamDone = false;
      if (!gApActive && !gManualConnectPending && !gDeferredConnectPending && WiFi.status() != WL_CONNECTED)
      {
        gAutoRoamPending = true;
        gLastAutoRoamMs = millis();
        triggerAsyncWifiScan(true);
      }
      sendLocalLinkStatusToRadio();
      return true;
    }
    else
    {
      gLastWifiListPollMs = millis();
      gSavedViewMode = false;
      triggerAsyncWifiScan(true);
    }
    sendWifiScanPageToRadio(0);
    return true;
  }
  if (cmd == CMD_BP_WIFI_JOIN_IDX)
  {
    if (seq != 0 && seq == gBpAckSeq)
    {
      sendWifiScanPageToRadio(0);
      return true;
    }
    gBpAckSeq = seq;
    char explicitSsid[33] = {0};
    const char *ssid = nullptr;
    bool ssidInPayload = ((arg1 & 0x02) != 0);
    if (ssidInPayload)
    {
      extractAsciiExtra(payload, payloadLen, explicitSsid, sizeof(explicitSsid));
      if (explicitSsid[0] != 0) ssid = explicitSsid;
    }
    if (!ssid)
    {
      if (gSavedViewMode)
      {
        if (arg0 < gCfg.savedCount) ssid = gCfg.savedNets[arg0].ssid;
      }
      else
      {
        if (arg0 < gScanCount) ssid = gScanList[arg0].ssid;
      }
    }
    if (ssid && ssid[0] != 0)
    {
      char pass[65] = {0};
      if (!ssidInPayload)
      {
        extractAsciiExtra(payload, payloadLen, pass, sizeof(pass));
      }
      bool useSaved = ((arg1 & 0x01) != 0);
      int svIdx = findSavedWifiIndex(ssid);
      const char *resolvedPass = pass;
      if (pass[0] == 0 && useSaved && svIdx >= 0)
      {
        resolvedPass = gCfg.savedNets[svIdx].pass;
      }
      strlcpy(gPendingSavePass, resolvedPass, sizeof(gPendingSavePass));
      gPendingSaveOnConnect = true;
      connectToWifi(ssid, gPendingSavePass, true);
    }
    sendWifiScanPageToRadio(0);
    return true;
  }
  if (cmd == CMD_BP_WIFI_SET_MANUAL_SSID)
  {
    gBpAckSeq = seq;
    extractAsciiExtra(payload, payloadLen, gStagedManualSsid, sizeof(gStagedManualSsid));
    sendWifiScanPageToRadio(0);
    return true;
  }
  if (cmd == CMD_BP_WIFI_JOIN_DIRECT)
  {
    if (seq != 0 && seq == gBpAckSeq)
    {
      sendWifiScanPageToRadio(0);
      return true;
    }
    gBpAckSeq = seq;
    uint8_t ssidLen = arg0;
    uint8_t avail = (payloadLen > 6) ? (uint8_t)(payloadLen - 6) : 0;
    if (ssidLen > 0 && ssidLen <= 32 && ssidLen <= avail)
    {
      char directSsid[33] = {0};
      size_t sPos = 0;
      for (uint8_t i = 0; i < ssidLen && sPos < 32; ++i)
      {
        uint8_t b = payload[6 + i];
        if (b >= 32 && b <= 126) directSsid[sPos++] = (char)b;
      }
      directSsid[sPos] = 0;

      char directPass[65] = {0};
      size_t pPos = 0;
      for (uint8_t i = ssidLen; i < avail && pPos < 64; ++i)
      {
        uint8_t b = payload[6 + i];
        if (b == 0) break;
        if (b >= 32 && b <= 126) directPass[pPos++] = (char)b;
      }
      directPass[pPos] = 0;

      if (directSsid[0] != 0)
      {
        strlcpy(gStagedManualSsid, directSsid, sizeof(gStagedManualSsid));
        bool useSaved = ((arg1 & 0x01) != 0);
        const char *resolvedPass = directPass;
        if (directPass[0] == 0 && useSaved)
        {
          int svIdx = findSavedWifiIndex(directSsid);
          if (svIdx >= 0) resolvedPass = gCfg.savedNets[svIdx].pass;
        }
        gSavedViewMode = false;
        strlcpy(gPendingSavePass, resolvedPass, sizeof(gPendingSavePass));
        gPendingSaveOnConnect = true;
        logBpTrace("JOIN0B '%s' plen=%u", directSsid, (unsigned)strlen(gPendingSavePass));
        connectToWifi(directSsid, gPendingSavePass, true);
      }
    }
    sendWifiScanPageToRadio(0);
    return true;
  }
  if (cmd == CMD_BP_WIFI_JOIN_MANUAL)
  {
    if (seq != 0 && seq == gBpAckSeq)
    {
      sendWifiScanPageToRadio(0);
      return true;
    }
    gBpAckSeq = seq;
    if (gStagedManualSsid[0] != 0)
    {
      char pass[65] = {0};
      extractAsciiExtra(payload, payloadLen, pass, sizeof(pass));
      bool useSaved = ((arg1 & 0x01) != 0);
      const char *resolvedPass = pass;
      if (pass[0] == 0 && useSaved)
      {
        int svIdx = findSavedWifiIndex(gStagedManualSsid);
        if (svIdx >= 0) resolvedPass = gCfg.savedNets[svIdx].pass;
      }
      gSavedViewMode = false;
      strlcpy(gPendingSavePass, resolvedPass, sizeof(gPendingSavePass));
      gPendingSaveOnConnect = true;
      logBpTrace("JOIN05 '%s' plen=%u", gStagedManualSsid, (unsigned)strlen(gPendingSavePass));
      connectToWifi(gStagedManualSsid, gPendingSavePass, true);
    }
    else
    {
      logBpTrace("JOIN05_EMPTY_SSID!");
    }
    sendWifiScanPageToRadio(0);
    return true;
  }
  if (cmd == CMD_BP_WIFI_FORGET)
  {
    gBpAckSeq = seq;
    const char *ssid = nullptr;
    if (gSavedViewMode)
    {
      if (arg0 < gCfg.savedCount) ssid = gCfg.savedNets[arg0].ssid;
    }
    else
    {
      if (arg0 < gScanCount) ssid = gScanList[arg0].ssid;
    }
    if (ssid && ssid[0] != 0)
    {
      char copySsid[33];
      strlcpy(copySsid, ssid, sizeof(copySsid));
      forgetSavedWifi(copySsid);
    }
    sendWifiScanPageToRadio(0);
    return true;
  }
  if (cmd == CMD_BP_SET_AUTH)
  {
    gBpAckSeq = seq;
    if (arg0 == 1)
    {
      gCfg.authB64[0] = 0;
    }
    else
    {
      char rawCred[64] = {0};
      extractAsciiExtra(payload, payloadLen, rawCred, sizeof(rawCred));
      if (rawCred[0] == 0)
      {
        gCfg.authB64[0] = 0;
      }
      else
      {
        char fullCred[72] = {0};
        if (strchr(rawCred, ':') != nullptr)
        {
          strlcpy(fullCred, rawCred, sizeof(fullCred));
        }
        else
        {
          snprintf(fullCred, sizeof(fullCred), "admin:%s", rawCred);
        }
        base64EncodeToBuf(fullCred, gCfg.authB64, sizeof(gCfg.authB64));
      }
    }
    saveConfigToEEPROM();
    gServerAuthRequired = false;
    gLastProbeMs = 0;
    gLastPollMs = 0;
    sendLocalLinkStatusToRadio();
    return true;
  }
  if (cmd == CMD_BP_SET_SERVER_IP)
  {
    gBpAckSeq = seq;
    char rawHost[48] = {0};
    extractAsciiExtra(payload, payloadLen, rawHost, sizeof(rawHost));
    if (arg0 == 1 || rawHost[0] == 0 || strcasecmp(rawHost, "auto") == 0)
    {
      gCfg.slaprfHost[0] = 0;
      gCfg.slaprfPort = DEFAULT_SLAPRF_PORT;
      gServerPort = DEFAULT_SLAPRF_PORT;
      gServerIP = IPAddress(0, 0, 0, 0);
    }
    else
    {
      uint16_t port = DEFAULT_SLAPRF_PORT;
      parseHostAndPort(rawHost, gCfg.slaprfHost, sizeof(gCfg.slaprfHost), &port);
      gCfg.slaprfPort = port;
      gServerPort = port;
      IPAddress parsed;
      if (gCfg.slaprfHost[0] != 0 && parsed.fromString(gCfg.slaprfHost))
      {
        gServerIP = parsed;
      }
    }
    saveConfigToEEPROM();
    gServerKnown = false;
    gServerAuthRequired = false;
    gFrameLen = 0;
    gLastOkMs = 0;
    gLastProbeMs = 0;
    gLastPollMs = 0;
    sendLocalLinkStatusToRadio();
    return true;
  }
  return false;
}

static bool processCrsfByteFromELRS(uint8_t c, uint32_t now)
{
  static uint8_t rxBuf[64];
  static uint8_t rxPos = 0;
  static uint32_t lastByteMs = 0;

  if (rxPos > 0 && (now - lastByteMs) > 25) rxPos = 0;
  lastByteMs = now;

  if (rxPos == 0)
  {
    if (c == 0xEE || c == 0xEC || c == 0xEA || c == 0xC8)
    {
      rxBuf[rxPos++] = c;
      return true;
    }
    return false;
  }

  rxBuf[rxPos++] = c;
  if (rxPos == 2)
  {
    uint8_t totalLen = (uint8_t)(c + 2);
    if (totalLen < 6 || totalLen > 64)
    {
      rxPos = 0;
      return false;
    }
    return true;
  }
  if (rxPos == 5)
  {
    if (rxBuf[2] != CRSF_TYPE_PARAM_WRITE || rxBuf[3] != CRSF_BP_ADDR)
    {
      rxPos = 0;
      return false;
    }
  }
  uint8_t totalLen = (uint8_t)(rxBuf[1] + 2);
  if (rxPos >= totalLen)
  {
    uint8_t crc = crc8DvbS2Buf(&rxBuf[2], (size_t)(totalLen - 3));
    if (crc == rxBuf[totalLen - 1])
    {
      uint8_t payloadLen = (uint8_t)(totalLen - 6);
      const uint8_t *payload = &rxBuf[5];
      if (payloadLen >= 4 && payloadLen <= MAX_CRSF_PAYLOAD && payload[0] == 'S' && payload[1] == 0x12)
      {
        gLastLuaSeenMs = now;
        uint8_t seq = payload[2];
        uint8_t cmd = payload[3];
        uint8_t arg0 = (payloadLen >= 5) ? payload[4] : 0;
        uint8_t arg1 = (payloadLen >= 6) ? payload[5] : 0;
        if (handleLocalBackpackCommand(seq, cmd, arg0, arg1, payload, payloadLen))
        {
          // Handled on-chip (local Wi-Fi scan / join / forget)
        }
        else if (cmd != CMD_POLL)
        {
          memcpy(gPending.buf, payload, payloadLen);
          gPending.len = payloadLen;
          gPending.retries = 0;
          gPending.pending = true;
        }
        else if (arg0 == PAGE_BP_WIFI_SCAN)
        {
          gLastWifiListPollMs = now;
          if (!gHasCompletedScan && !gScanInProgress && !gManualConnectPending)
          {
            triggerAsyncWifiScan(false);
          }
          sendWifiScanPageToRadio(arg1 & 0x1F);
        }
        else if (arg0 == PAGE_BP_LINK || (gApActive && !gManualConnectPending))
        {
          // When Hotspot AP mode is active, preempt cached server BFF pages so SlapRF.lua immediately detects bpWifiState == 2
          sendLocalLinkStatusToRadio();
        }
        else
        {
          bool contentChanged = false;
          bool armedChanged = false;
          if (arg0 >= 0x11 && arg0 <= 0x3F)
          {
            // Bit 0x40 is Lua's wire-freshness heartbeat toggle; only bits 0x9F select page content
            // and bit 0x20 reports CH5 arming changes to the server.
            contentChanged = (gRequestedPage != arg0) || (((gRequestedOffset ^ arg1) & 0x9F) != 0);
            armedChanged = (((gRequestedOffset ^ arg1) & 0x20) != 0);
            gRequestedPage = arg0;
            gRequestedOffset = arg1;
          }
          if (contentChanged || armedChanged)
          {
            gLastPollMs = 0; // Trigger immediate GET for newly selected page or arm state
          }
          bool cacheMatches = (gFrameForPage == gRequestedPage) && (((gFrameForOffset ^ gRequestedOffset) & 0x9F) == 0);
          if (!contentChanged && cacheMatches && gServerKnown && (now - gLastOkMs) < 2500 && gFrameLen > 0)
          {
            sendCrsfToRadio(gFrameBuf, gFrameLen);
          }
          else if (!gServerKnown || (now - gLastOkMs) >= 2500)
          {
            sendLocalLinkStatusToRadio();
          }
        }
      }
    }
    rxPos = 0;
  }
  return true;
}

static inline void closeClientImmediate(WiFiClient &client)
{
#if defined(PLATFORM_ESP8266)
  client.abort();
#else
  client.stop();
#endif
}

static bool exchangeBinaryFrame(
  const IPAddress &ip,
  uint16_t port,
  const char *method,
  const char *path,
  const uint8_t *reqBody,
  uint8_t reqLen,
  uint16_t timeoutMs
)
{
  WiFiClient client;
  client.setTimeout(timeoutMs);
  if (!client.connect(ip, port))
  {
    return false;
  }
  client.setNoDelay(true);

  // Assemble the entire HTTP request into a single TCP segment for lowest Wi-Fi airtime & zero fragmentation
  uint8_t txPkt[384];
  int hdrLen = 0;
  if (reqBody != nullptr && reqLen > 0)
  {
    if (gCfg.authB64[0] != 0)
    {
      hdrLen = snprintf(
        (char *)txPkt, sizeof(txPkt) - reqLen,
        "%s %s HTTP/1.0\r\nHost: %u.%u.%u.%u:%u\r\nConnection: close\r\nAccept: application/octet-stream\r\nX-SlapRF-UID: %s\r\nX-SlapRF-Host: %s\r\nAuthorization: Basic %s\r\nContent-Type: application/octet-stream\r\nContent-Length: %u\r\n\r\n",
        method, path, ip[0], ip[1], ip[2], ip[3], port, gCfg.uidHex, gMdnsFqdn, gCfg.authB64, (unsigned)reqLen
      );
    }
    else
    {
      hdrLen = snprintf(
        (char *)txPkt, sizeof(txPkt) - reqLen,
        "%s %s HTTP/1.0\r\nHost: %u.%u.%u.%u:%u\r\nConnection: close\r\nAccept: application/octet-stream\r\nX-SlapRF-UID: %s\r\nX-SlapRF-Host: %s\r\nContent-Type: application/octet-stream\r\nContent-Length: %u\r\n\r\n",
        method, path, ip[0], ip[1], ip[2], ip[3], port, gCfg.uidHex, gMdnsFqdn, (unsigned)reqLen
      );
    }
    if (hdrLen <= 0 || (size_t)(hdrLen + reqLen) > sizeof(txPkt))
    {
      closeClientImmediate(client);
      return false;
    }
    memcpy(txPkt + hdrLen, reqBody, reqLen);
    client.write(txPkt, (size_t)(hdrLen + reqLen));
  }
  else
  {
    if (gCfg.authB64[0] != 0)
    {
      hdrLen = snprintf(
        (char *)txPkt, sizeof(txPkt),
        "%s %s HTTP/1.0\r\nHost: %u.%u.%u.%u:%u\r\nConnection: close\r\nAccept: application/octet-stream\r\nX-SlapRF-UID: %s\r\nX-SlapRF-Host: %s\r\nAuthorization: Basic %s\r\n\r\n",
        method, path, ip[0], ip[1], ip[2], ip[3], port, gCfg.uidHex, gMdnsFqdn, gCfg.authB64
      );
    }
    else
    {
      hdrLen = snprintf(
        (char *)txPkt, sizeof(txPkt),
        "%s %s HTTP/1.0\r\nHost: %u.%u.%u.%u:%u\r\nConnection: close\r\nAccept: application/octet-stream\r\nX-SlapRF-UID: %s\r\nX-SlapRF-Host: %s\r\n\r\n",
        method, path, ip[0], ip[1], ip[2], ip[3], port, gCfg.uidHex, gMdnsFqdn
      );
    }
    client.write(txPkt, (size_t)hdrLen);
  }

  uint32_t waitStart = millis();
  while (!client.available() && client.connected() && (millis() - waitStart) < timeoutMs)
  {
    delay(1);
  }
  if (!client.available())
  {
    closeClientImmediate(client);
    return false;
  }

  char line[64];
  size_t n = client.readBytesUntil('\n', line, sizeof(line) - 1);
  line[n] = 0;
  if (strncmp(line, "HTTP/1.", 7) != 0 || n < 12)
  {
    closeClientImmediate(client);
    return false;
  }
  int code = atoi(line + 9);
  if (code == 401 || code == 403)
  {
    gServerIP = ip;
    gServerPort = port;
    gServerAuthRequired = true;
    gServerKnown = false;
    closeClientImmediate(client);
    return false;
  }
  if (code < 200 || code >= 300 || !client.find("\r\n\r\n"))
  {
    closeClientImmediate(client);
    return false;
  }

  uint8_t rx[MAX_CRSF_PAYLOAD];
  size_t got = 0;
  uint32_t bodyStart = millis();
  while (got < MAX_CRSF_PAYLOAD && (millis() - bodyStart) < timeoutMs)
  {
    int avail = client.available();
    if (avail > 0)
    {
      size_t want = MAX_CRSF_PAYLOAD - got;
      if ((size_t)avail < want) want = (size_t)avail;
      got += client.readBytes(rx + got, want);
      if (got >= 54) break;
    }
    else if (!client.connected())
    {
      break;
    }
    else
    {
      delay(1);
    }
  }
  closeClientImmediate(client);

  if (got < 4 || rx[0] != 'S')
  {
    return false;
  }

  memcpy(gFrameBuf, rx, got);
  gFrameLen = (uint8_t)got;
  if (rx[1] == 0x11 && got >= 16)
  {
    gIsRaceMode = (rx[2] & 0x01) != 0;
    memcpy(gLabelDiag, &rx[8], 5);
    gLabelDiag[5] = 0;
  }
  else if ((rx[1] == 0x15 || rx[1] == 0x17) && got >= 36)
  {
    uint8_t vSeq = (rx[1] == 0x15) ? rx[5] : rx[32];
    if (gLastVtxPushSeq >= 0 && (int16_t)vSeq != gLastVtxPushSeq)
    {
      uint8_t bc = rx[4];
      pushVtxConfigToELRS((bc >> 4) & 0x07, bc & 0x0F);
    }
    gLastVtxPushSeq = (int16_t)vSeq;
  }
  gServerAuthRequired = false;
  gLastOkMs = millis();
  return true;
}

static bool verifyServerCandidate(const IPAddress &candidate, uint16_t port)
{
  if (exchangeBinaryFrame(candidate, port, "GET", "/v1/radio/frame", nullptr, 0, 450))
  {
    bool changed = (gServerIP != candidate) || (gServerPort != port);
    gServerIP = candidate;
    gServerPort = port;
    gServerKnown = true;
    gLastPollMs = millis();
    if (changed) saveConfigToEEPROM();
    pulseLed();
    return true;
  }
  return false;
}

static WiFiUDP gDiscUdp;
static bool gDiscUdpOpen = false;

static void stopDiscoveryUdp()
{
  if (gDiscUdpOpen)
  {
    gDiscUdp.stop();
    gDiscUdpOpen = false;
  }
}

static bool pollDiscoveryUdpPacket(uint16_t defaultPort)
{
  if (!gDiscUdpOpen) return false;
  int pktLen = gDiscUdp.parsePacket();
  while (pktLen > 0)
  {
    char rbuf[48] = {0};
    int n = gDiscUdp.read(rbuf, sizeof(rbuf) - 1);
    if (n >= 6 && strncmp(rbuf, "SLAPRF", 6) == 0 && rbuf[6] != '?')
    {
      uint16_t discPort = defaultPort;
      if (n > 7)
      {
        unsigned long pv = strtoul(&rbuf[7], nullptr, 10);
        if (pv > 0 && pv <= 65535) discPort = (uint16_t)pv;
      }
      IPAddress rip = gDiscUdp.remoteIP();
      if (rip[0] != 0 && (verifyServerCandidate(rip, discPort) || gServerAuthRequired))
      {
        stopDiscoveryUdp();
        return true;
      }
    }
    pktLen = gDiscUdp.parsePacket();
  }
  return false;
}

static void probeForSlapRFServer(uint32_t now)
{
  uint16_t port = gCfg.slaprfPort ? gCfg.slaprfPort : DEFAULT_SLAPRF_PORT;

  if (gCfg.slaprfHost[0] != 0)
  {
    stopDiscoveryUdp();
    if ((now - gLastProbeMs) < 1500) return;
    gLastProbeMs = now;
    IPAddress candidate;
    if (WiFi.hostByName(gCfg.slaprfHost, candidate))
    {
      verifyServerCandidate(candidate, port);
    }
    return;
  }

  // Listen passively on UDP :5489 so server-pushed LAN beacons ("SLAPRF <port>\n") are caught
  // immediately even when Windows Firewall blocks inbound "SLAPRF?" broadcast probes.
  if (!gDiscUdpOpen)
  {
    gDiscUdpOpen = (gDiscUdp.begin(5489) != 0) || (gDiscUdp.begin(0) != 0);
  }
  if (pollDiscoveryUdpPacket(port))
  {
    return;
  }

  if ((now - gLastProbeMs) < 1500) return;
  gLastProbeMs = now;

  if (gServerIP[0] != 0 && (verifyServerCandidate(gServerIP, port) || gServerAuthRequired))
  {
    stopDiscoveryUdp();
    return;
  }

  // Fast subnet UDP broadcast + gateway probe ("SLAPRF?" on port 5489) works on Wi-Fi routers and phone hotspots blocking mDNS multicast
  if (gDiscUdpOpen)
  {
    IPAddress bcast(255, 255, 255, 255);
    gDiscUdp.beginPacket(bcast, 5489);
    gDiscUdp.write((const uint8_t *)"SLAPRF?", 7);
    gDiscUdp.endPacket();

    IPAddress lip = WiFi.localIP();
    IPAddress mask = WiFi.subnetMask();
    if (lip[0] != 0 && mask[0] != 0)
    {
      IPAddress subBcast(
        (uint8_t)(lip[0] | (uint8_t)(~mask[0])),
        (uint8_t)(lip[1] | (uint8_t)(~mask[1])),
        (uint8_t)(lip[2] | (uint8_t)(~mask[2])),
        (uint8_t)(lip[3] | (uint8_t)(~mask[3]))
      );
      if (subBcast != bcast)
      {
        gDiscUdp.beginPacket(subBcast, 5489);
        gDiscUdp.write((const uint8_t *)"SLAPRF?", 7);
        gDiscUdp.endPacket();
      }
    }

    IPAddress gw = WiFi.gatewayIP();
    if (gw[0] != 0)
    {
      gDiscUdp.beginPacket(gw, 5489);
      gDiscUdp.write((const uint8_t *)"SLAPRF?", 7);
      gDiscUdp.endPacket();
    }

    uint32_t t0 = millis();
    while ((millis() - t0) < 220)
    {
      if (pollDiscoveryUdpPacket(port))
      {
        return;
      }
      delay(5);
    }
  }

  if (gMdnsStarted)
  {
    int n = MDNS.queryService("slaprf", "tcp");
    for (int i = 0; i < n; ++i)
    {
      IPAddress mip = MDNS.IP(i);
      uint16_t mport = MDNS.port(i);
      if (mip[0] != 0 && (verifyServerCandidate(mip, mport ? mport : port) || gServerAuthRequired))
      {
        stopDiscoveryUdp();
        return;
      }
    }
  }

  // Phone Hotspot fallback: when SlapRF runs on the phone acting as Wi-Fi Hotspot, its IP is the DHCP gateway
  {
    IPAddress gw = WiFi.gatewayIP();
    if (gw[0] != 0 && (verifyServerCandidate(gw, port) || gServerAuthRequired))
    {
      stopDiscoveryUdp();
      return;
    }
  }
}

// ---------------- Lightweight Web Status, Config & Wi-Fi OTA Server ----------------
static String jsonEsc(const char *s)
{
  String out;
  if (!s) return out;
  for (size_t i = 0; s[i] != 0; ++i)
  {
    char c = s[i];
    if (c == '"' || c == '\\') { out += '\\'; out += c; }
    else if ((uint8_t)c >= 32) { out += c; }
  }
  return out;
}

static String buildStatusJson(bool includeUid = false)
{
  bool wifiUp = (WiFi.status() == WL_CONNECTED);
  IPAddress ip = wifiUp ? WiFi.localIP() : WiFi.softAPIP();
  int rssi = wifiUp ? WiFi.RSSI() : 0;
  bool live = gServerKnown && ((millis() - gLastOkMs) < 5000);
  String activeSsid = wifiUp ? WiFi.SSID() : String(gCfg.wifiSsid);

  bool syncPending = (gWebSyncReqUntilMs != 0 && (int32_t)(gWebSyncReqUntilMs - millis()) > 0);
  char buf[760];
  snprintf(
    buf, sizeof(buf),
    "{\"version\":\"%s\",%s\"uidSynced\":%s,\"bindSeq\":%lu,\"syncPending\":%s,\"adminUnlocked\":%s,\"apActive\":%s,\"apSsid\":\"%s\",\"mdnsHost\":\"%s\",\"hasAuth\":%s,"
    "\"ssid\":\"%s\",\"savedCount\":%u,\"ip\":\"%u.%u.%u.%u\",\"rssi\":%d,"
    "\"configuredHost\":\"%s\",\"configuredPort\":%u,\"discoveredIp\":\"%u.%u.%u.%u\","
    "\"serverPort\":%u,\"connected\":%s,\"authRequired\":%s,\"mode\":\"%s\",\"label\":\"%s\","
    "\"frameBytes\":%u,\"freeHeap\":%u}",
    SLAPRF_BP_VERSION,
    includeUid ? (String("\"uid\":\"") + gCfg.uidHex + "\",").c_str() : "",
    gElrsUidSynced ? "true" : "false",
    (unsigned long)gBindSeq,
    syncPending ? "true" : "false",
    includeUid ? "true" : "false",
    gApActive ? "true" : "false",
    jsonEsc(gApSsid).c_str(),
    jsonEsc(gMdnsFqdn).c_str(),
    (gCfg.authB64[0] != 0) ? "true" : "false",
    jsonEsc(activeSsid.c_str()).c_str(),
    (unsigned)gCfg.savedCount,
    ip[0], ip[1], ip[2], ip[3],
    rssi,
    jsonEsc(gCfg.slaprfHost).c_str(),
    (unsigned)gCfg.slaprfPort,
    gServerIP[0], gServerIP[1], gServerIP[2], gServerIP[3],
    (unsigned)gServerPort,
    live ? "true" : "false",
    gServerAuthRequired ? "true" : "false",
    gIsRaceMode ? "race" : "practice",
    jsonEsc(gLabelDiag).c_str(),
    (unsigned)gFrameLen,
    (unsigned)ESP.getFreeHeap()
  );
  return String(buf);
}

static bool isOwnPortalHost(String host)
{
  host.trim();
  int colon = host.indexOf(':');
  if (colon >= 0)
  {
    host = host.substring(0, colon);
  }
  if (host.length() == 0) return true;
  if (host == "10.0.0.1") return true;
  if (host.equalsIgnoreCase(gMdnsFqdn) || host.equalsIgnoreCase(gMdnsHost)) return true;
  if (host.endsWith(".local") || host.endsWith(".LOCAL")) return true;
  if (WiFi.status() == WL_CONNECTED && host == WiFi.localIP().toString()) return true;
  return false;
}

static void sendCaptivePortalRedirect()
{
  gWeb.sendHeader("Cache-Control", "no-cache, no-store, must-revalidate");
  gWeb.sendHeader("Pragma", "no-cache");
  gWeb.sendHeader("Expires", "-1");
  gWeb.sendHeader("Location", "http://10.0.0.1/", true);
  gWeb.send(302, "text/plain", "");
}

static void setupWebRoutes()
{
#if defined(PLATFORM_ESP8266)
  // Prevent synchronous single-socket ESP8266WebServer from holding HTTP/1.1 keep-alive sockets open
  // for HTTP_MAX_CLOSE_WAIT (2000 ms) and starving SoftAP beacons / DNSServer during captive portal boot.
  gWeb.addHook([](const String &, const String &, WiFiClient *, WebServerType::ContentTypeFunction) {
    gWeb.keepAlive(false);
    return WebServerType::CLIENT_REQUEST_CAN_CONTINUE;
  });
#endif

  auto handleRootOrCaptive = []() {
    if (gApActive && !isOwnPortalHost(gWeb.hostHeader()))
    {
      sendCaptivePortalRedirect();
      return;
    }
    gWeb.sendHeader("Content-Encoding", "gzip");
    gWeb.sendHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    gWeb.sendHeader("Pragma", "no-cache");
    gWeb.sendHeader("Expires", "-1");
    gWeb.send_P(200, "text/html; charset=utf-8", (const char *)INDEX_HTML_GZ, INDEX_HTML_GZ_LEN);
  };

  gWeb.on("/", HTTP_GET, handleRootOrCaptive);
  // Official ExpressLRS captive portal detection endpoints across Android, iOS/macOS, Windows, Linux & Firefox
  gWeb.on("/generate_204", HTTP_GET, handleRootOrCaptive);
  gWeb.on("/gen_204", HTTP_GET, handleRootOrCaptive);
  gWeb.on("/hotspot-detect.html", HTTP_GET, handleRootOrCaptive);
  gWeb.on("/library/test/success.html", HTTP_GET, handleRootOrCaptive);
  gWeb.on("/connectivity-check.html", HTTP_GET, handleRootOrCaptive);
  gWeb.on("/check_network_status.txt", HTTP_GET, handleRootOrCaptive);
  gWeb.on("/ncsi.txt", HTTP_GET, handleRootOrCaptive);
  gWeb.on("/canonical.html", HTTP_GET, handleRootOrCaptive);
  gWeb.on("/fwlink", HTTP_GET, handleRootOrCaptive);
  gWeb.on("/redirect", HTTP_GET, handleRootOrCaptive);
  gWeb.on("/connecttest.txt", HTTP_GET, []() {
    if (gApActive)
    {
      gWeb.sendHeader("Location", "http://logout.net", true);
      gWeb.send(302, "text/plain", "");
      return;
    }
    gWeb.send(404, "text/plain", "Not found");
  });
  gWeb.on("/wpad.dat", HTTP_GET, []() { gWeb.send(404, "text/plain", ""); });
  gWeb.on("/favicon.ico", HTTP_GET, []() { gWeb.send(204, "text/plain", ""); });

  gWeb.on("/config", HTTP_GET, []() {
    // Keep /config compatible with ELRS network scanners too
    String out = String("{\"config\":{\"ssid\":\"") + gCfg.wifiSsid +
                 "\",\"mode\":\"" + ((WiFi.status() == WL_CONNECTED) ? "STA" : "AP") +
                 "\",\"product_name\":\"SlapRF Radio Link Backpack\",\"version\":\"" + SLAPRF_BP_VERSION + "\"}}";
    gWeb.send(200, "application/json", out);
  });

  auto handleSlaprf = []() {
    bool wifiChanged = false;
    bool srvChanged = false;
    String newSsid = gCfg.wifiSsid;
    String newPass = "";
    bool hasPassArg = false;
    bool wantsMutate = gWeb.hasArg("ssid") || gWeb.hasArg("pass") || gWeb.hasArg("host") || gWeb.hasArg("port") || gWeb.hasArg("auth");
    bool authed = isBackpackAdminAuthorized();
    if (wantsMutate && !authed)
    {
      gWeb.send(401, "application/json", "{\"status\":\"error\",\"msg\":\"Unauthorized\"}");
      return;
    }
    if (gWeb.hasArg("ssid"))
    {
      String s = gWeb.arg("ssid");
      s.trim();
      if (s.length() > 0)
      {
        if (strcmp(s.c_str(), gCfg.wifiSsid) != 0) wifiChanged = true;
        newSsid = s;
      }
    }
    if (gWeb.hasArg("pass"))
    {
      String p = gWeb.arg("pass");
      if (p.length() > 0)
      {
        newPass = p;
        hasPassArg = true;
        wifiChanged = true;
      }
    }
    if (gWeb.hasArg("host"))
    {
      String h = gWeb.arg("host");
      h.trim();
      if (h.length() == 0 || h.equalsIgnoreCase("auto"))
      {
        gCfg.slaprfHost[0] = 0;
        gServerIP = IPAddress(0, 0, 0, 0);
      }
      else
      {
        strlcpy(gCfg.slaprfHost, h.c_str(), sizeof(gCfg.slaprfHost));
        IPAddress parsed;
        if (parsed.fromString(gCfg.slaprfHost))
        {
          gServerIP = parsed;
        }
      }
      srvChanged = true;
    }
    if (gWeb.hasArg("port"))
    {
      uint16_t p = (uint16_t)gWeb.arg("port").toInt();
      gCfg.slaprfPort = (p > 0) ? p : DEFAULT_SLAPRF_PORT;
      gServerPort = gCfg.slaprfPort;
      srvChanged = true;
    }
    if (gWeb.hasArg("auth"))
    {
      String a = gWeb.arg("auth");
      if (a == "clear") gCfg.authB64[0] = 0;
      else strlcpy(gCfg.authB64, a.c_str(), sizeof(gCfg.authB64));
      gServerAuthRequired = false;
      srvChanged = true;
    }
    if (wifiChanged && newSsid.length() > 0)
    {
      upsertSavedWifi(newSsid.c_str(), newPass.c_str(), !hasPassArg);
      gServerKnown = false;
    }
    else if (srvChanged)
    {
      gServerKnown = false;
      saveConfigToEEPROM();
    }
    gWeb.send(200, "application/json", buildStatusJson(authed));
    if (wifiChanged && newSsid.length() > 0)
    {
      connectToWifi(gCfg.savedNets[0].ssid, gCfg.savedNets[0].pass, true);
    }
  };

  gWeb.on("/slaprf", HTTP_GET, handleSlaprf);
  gWeb.on("/status", HTTP_GET, handleSlaprf);

  gWeb.on("/wifi/scan", HTTP_GET, []() {
    if (!isBackpackAdminAuthorized())
    {
      gWeb.send(401, "application/json", "{\"status\":\"error\",\"msg\":\"Unauthorized\"}");
      return;
    }
    if (gWeb.hasArg("trigger") && gWeb.arg("trigger") == "1")
    {
      triggerAsyncWifiScan(false, 1);
    }
    String out = String("{\"scanning\":") + (gScanInProgress ? "true" : "false") + ",\"networks\":[";
    for (uint8_t i = 0; i < gScanCount; ++i)
    {
      if (i > 0) out += ",";
      bool isSaved = (findSavedWifiIndex(gScanList[i].ssid) >= 0);
      out += "{\"ssid\":\"" + jsonEsc(gScanList[i].ssid) + "\",\"rssi\":" + String((int)gScanList[i].rssi) +
             ",\"secured\":" + (gScanList[i].secured ? "true" : "false") +
             ",\"saved\":" + (isSaved ? "true" : "false") + "}";
    }
    out += "]}";
    gWeb.send(200, "application/json", out);
  });

  gWeb.on("/wifi/saved", HTTP_GET, []() {
    if (!isBackpackAdminAuthorized())
    {
      gWeb.send(401, "application/json", "{\"status\":\"error\",\"msg\":\"Unauthorized\"}");
      return;
    }
    String cur = (WiFi.status() == WL_CONNECTED) ? WiFi.SSID() : "";
    String out = "{\"networks\":[";
    for (uint8_t i = 0; i < gCfg.savedCount && i < MAX_SAVED_WIFI; ++i)
    {
      if (i > 0) out += ",";
      bool active = (cur.length() > 0 && cur == gCfg.savedNets[i].ssid);
      out += "{\"ssid\":\"" + jsonEsc(gCfg.savedNets[i].ssid) +
             "\",\"pass\":\"" + jsonEsc(gCfg.savedNets[i].pass) +
             "\",\"active\":" + (active ? "true" : "false") + "}";
    }
    out += "]}";
    gWeb.send(200, "application/json", out);
  });

  gWeb.on("/wifi/connect", HTTP_POST, []() {
    if (!isBackpackAdminAuthorized())
    {
      gWeb.send(401, "application/json", "{\"status\":\"error\",\"msg\":\"Unauthorized\"}");
      return;
    }
    String ssid = gWeb.arg("ssid");
    ssid.trim();
    if (ssid.length() == 0)
    {
      gWeb.send(400, "application/json", "{\"status\":\"error\",\"msg\":\"Missing ssid\"}");
      return;
    }
    String pass = gWeb.arg("pass");
    bool useSaved = (gWeb.arg("useSaved") == "1") || (pass.length() == 0);
    upsertSavedWifi(ssid.c_str(), pass.c_str(), useSaved);
    gServerKnown = false;
    gWeb.send(200, "application/json", String("{\"status\":\"ok\",\"ssid\":\"") + jsonEsc(ssid.c_str()) + "\"}");
    connectToWifi(gCfg.savedNets[0].ssid, gCfg.savedNets[0].pass, true);
  });

  gWeb.on("/wifi/forget", HTTP_POST, []() {
    if (!isBackpackAdminAuthorized())
    {
      gWeb.send(401, "application/json", "{\"status\":\"error\",\"msg\":\"Unauthorized\"}");
      return;
    }
    String ssid = gWeb.arg("ssid");
    ssid.trim();
    if (ssid.length() > 0)
    {
      forgetSavedWifi(ssid.c_str());
    }
    gWeb.send(200, "application/json", "{\"status\":\"ok\"}");
  });

  gWeb.on("/set-phrase", HTTP_POST, []() {
    if (!isBackpackAdminAuthorized())
    {
      gWeb.send(401, "application/json", "{\"status\":\"error\",\"msg\":\"Unauthorized\"}");
      return;
    }
    String phrase = gWeb.arg("phrase");
    phrase.trim();
    if (phrase.length() == 0)
    {
      gWeb.send(400, "application/json", "{\"status\":\"error\",\"msg\":\"Missing phrase\"}");
      return;
    }
    char buf[96];
    snprintf(buf, sizeof(buf), "-DMY_BINDING_PHRASE=\"%s\"", phrase.c_str());
    MD5Builder md5;
    md5.begin();
    md5.add((uint8_t *)buf, (uint16_t)strlen(buf));
    md5.calculate();
    uint8_t digest[16];
    md5.getBytes(digest);
    uint8_t u0 = digest[0] & (uint8_t)~0x01;
    snprintf(gCfg.uidHex, sizeof(gCfg.uidHex), "%02X%02X%02X%02X%02X%02X",
             u0, digest[1], digest[2], digest[3], digest[4], digest[5]);
    gElrsUidSynced = true;
    saveConfigToEEPROM();
    logBpTrace("WEB_PHRASE %s", gCfg.uidHex);
    gWeb.send(200, "application/json", buildStatusJson(true));
  });

  gWeb.on("/reboot", HTTP_POST, []() {
    if (!isBackpackAdminAuthorized())
    {
      gWeb.send(401, "application/json", "{\"status\":\"error\",\"msg\":\"Unauthorized\"}");
      return;
    }
    gWeb.send(200, "application/json", "{\"status\":\"ok\",\"msg\":\"Rebooting...\"}");
    gRebootAtMs = millis() + 300;
  });

  gWeb.on("/factory-reset", HTTP_POST, []() {
    if (!isBackpackAdminAuthorized())
    {
      gWeb.send(401, "application/json", "{\"status\":\"error\",\"msg\":\"Unauthorized\"}");
      return;
    }
    memset(&gCfg, 0, sizeof(gCfg));
    gCfg.magic = CFG_MAGIC_V2;
    gCfg.slaprfPort = DEFAULT_SLAPRF_PORT;
    uint8_t mac[6] = {0};
    WiFi.macAddress(mac);
    snprintf(gCfg.uidHex, sizeof(gCfg.uidHex), "%02X%02X%02X%02X%02X%02X", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
    gElrsUidSynced = false;
    gServerKnown = false;
    saveConfigToEEPROM();
    gWeb.send(200, "application/json", "{\"status\":\"ok\",\"msg\":\"Factory reset complete. Rebooting...\"}");
    gRebootAtMs = millis() + 400;
  });

  gWeb.onNotFound([]() {
    if (gApActive && !isOwnPortalHost(gWeb.hostHeader()))
    {
      sendCaptivePortalRedirect();
      return;
    }
    gWeb.sendHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    gWeb.send(404, "text/plain", "Not found");
  });

  gWeb.on("/reset-uid", HTTP_POST, []() {
    if (!isBackpackAdminAuthorized())
    {
      gWeb.send(401, "application/json", "{\"status\":\"error\",\"msg\":\"Unauthorized\"}");
      return;
    }
    uint8_t mac[6] = {0};
    WiFi.macAddress(mac);
    snprintf(gCfg.uidHex, sizeof(gCfg.uidHex), "%02X%02X%02X%02X%02X%02X", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
    gElrsUidSynced = false;
    gWebSyncReqUntilMs = 0;
    saveConfigToEEPROM();
    logBpTrace("RESET_UID %s", gCfg.uidHex);
    gWeb.send(200, "application/json", buildStatusJson(true));
  });

  gWeb.on("/sync-uid", HTTP_POST, []() {
    if (!isBackpackAdminAuthorized())
    {
      gWeb.send(401, "application/json", "{\"status\":\"error\",\"msg\":\"Unauthorized\"}");
      return;
    }
    gWebSyncReqUntilMs = millis() + 30000;
    logBpTrace("WEB_SYNC_REQ");
    gWeb.send(200, "application/json", String("{\"status\":\"waiting\",\"bindSeq\":") + String((unsigned long)gBindSeq) + "}");
  });
  gWeb.on("/trace", HTTP_GET, []() {
    if (!isBackpackAdminAuthorized())
    {
      gWeb.send(401, "application/json", "{\"status\":\"error\",\"msg\":\"Unauthorized\"}");
      return;
    }
    String out = "";
    for (uint8_t i = 0; i < TRACE_LOG_CAP; ++i)
    {
      uint8_t idx = (uint8_t)((gTraceHead + i) % TRACE_LOG_CAP);
      if (gTraceLog[idx][0] != 0)
      {
        out += gTraceLog[idx];
        out += "\n";
      }
    }
    gWeb.send(200, "text/plain", out.length() > 0 ? out : "(no traces yet)\n");
  });

  gWeb.on(
    "/update", HTTP_POST,
    []() {
      gOtaInProgress = false;
      if (gOtaOk && !Update.hasError())
      {
        gWeb.send(200, "application/json", "{\"status\":\"ok\",\"msg\":\"Flashed! Rebooting...\"}");
        gRebootAtMs = millis() + 350;
      }
      else
      {
        int code = (gOtaErr == "Unauthorized") ? 401 : 500;
        String msg = String("{\"status\":\"error\",\"msg\":\"") + gOtaErr + "\"}";
        gWeb.send(code, "application/json", msg);
      }
    },
    []() {
      HTTPUpload &up = gWeb.upload();
      if (up.status == UPLOAD_FILE_START)
      {
        gOtaInProgress = true;
        gOtaOk = false;
        gOtaErr = "";
        if (!isBackpackAdminAuthorized())
        {
          gOtaErr = "Unauthorized";
          return;
        }
#if defined(PLATFORM_ESP8266)
        if (gDnsStarted)
        {
          gDns.stop();
          gDnsStarted = false;
        }
        WiFiUDP::stopAll();
        uint32_t maxSpace = (ESP.getFreeSketchSpace() - 0x1000) & 0xFFFFF000;
        if (!Update.begin(maxSpace, U_FLASH))
#else
        if (!Update.begin(UPDATE_SIZE_UNKNOWN, U_FLASH))
#endif
        {
          gOtaErr = "Update.begin failed";
        }
      }
      else if (up.status == UPLOAD_FILE_WRITE && gOtaErr.length() == 0)
      {
        if (Update.write(up.buf, up.currentSize) != up.currentSize)
        {
          gOtaErr = "Update.write failed";
        }
      }
      else if (up.status == UPLOAD_FILE_END && gOtaErr.length() == 0)
      {
        if (Update.end(true))
        {
          gOtaOk = true;
        }
        else
        {
          gOtaErr = "Update.end failed";
        }
      }
    }
  );

  const char *collectHdrs[] = { "X-Backpack-Key" };
  gWeb.collectHeaders(collectHdrs, (size_t)1);
  gWeb.begin();
}

static void startWifiOnBoot()
{
  initDeviceNetworkNames();
  WiFi.persistent(false);
  WiFi.setAutoReconnect(true);
#if defined(PLATFORM_ESP8266)
  WiFi.setOutputPower(17.5f);
  WiFi.setPhyMode(WIFI_PHY_MODE_11N);
  WiFi.setSleepMode(WIFI_NONE_SLEEP);
  WiFi.hostname(gMdnsHost);
#elif defined(PLATFORM_ESP32)
  WiFi.setSleep(false);
  WiFi.setHostname(gMdnsHost);
#endif

  if (gCfg.savedCount > 0 && gCfg.savedNets[0].ssid[0] != 0)
  {
    strlcpy(gTargetSsid, gCfg.savedNets[0].ssid, sizeof(gTargetSsid));
    WiFi.mode(WIFI_STA);
    WiFi.begin(gCfg.savedNets[0].ssid, gCfg.savedNets[0].pass[0] ? gCfg.savedNets[0].pass : nullptr);
    gWifiConnectStartMs = millis();
  }
  else
  {
    // Match stock ELRS backpack RF etiquette: stay completely silent (WIFI_OFF) when unconfigured
    // until the user opens SlapRF-Link Lua (Scan/Join) or explicitly taps "Enable Backpack WiFi" in ELRS Lua.
    WiFi.mode(WIFI_OFF);
    gWifiSleptIdle = true;
  }
}

void setup()
{
  // Retain ELRS_OTA_TARGET_MARKER against --gc-sections while using a 32-bit aligned pgm_read_dword
  // on Xtensa ESP8266/ESP8285 (where 1-byte l8ui loads from .irom0.text PROGMEM throw Exception 3).
#if defined(PLATFORM_ESP32)
  (void)*(volatile const unsigned char *)ELRS_OTA_TARGET_MARKER;
#else
  volatile uint32_t otaGuard = pgm_read_dword(ELRS_OTA_TARGET_MARKER);
  (void)otaGuard;
#endif
#ifdef PIN_LED
  pinMode(PIN_LED, OUTPUT);
  digitalWrite(PIN_LED, LOW);
#endif
#if defined(PLATFORM_ESP8266)
  Serial.setRxBufferSize(1024);
#endif
  Serial.begin(460800);

  gBootMs = millis();
  loadConfiguration();
  startWifiOnBoot();
  setupWebRoutes();
}

void loop()
{
  uint32_t now = millis();

  if (gRebootAtMs != 0 && (int32_t)(now - gRebootAtMs) >= 0)
  {
    delay(50);
    ESP.restart();
  }

  // Always service incoming UART from Main ELRS (both CRSF 0xCE and MSPv2) first
  while (Serial.available())
  {
    uint8_t c = (uint8_t)Serial.read();
    if (processCrsfByteFromELRS(c, now))
    {
      continue;
    }
    processMspByteFromELRS(c);
  }

  // Proactively announce Backpack version to Main ELRS at 1.2s and 3.0s after boot
  // so ExpressLRS Lua always shows "SlapRF-1.0" even if Main ELRS booted earlier.
  if (gBootVerAnnounced == 0 && (now - gBootMs) >= 1200)
  {
    gBootVerAnnounced = 1;
    sendBackpackVersionToELRS();
  }
  else if (gBootVerAnnounced == 1 && (now - gBootMs) >= 3000)
  {
    gBootVerAnnounced = 2;
    sendBackpackVersionToELRS();
  }

  if (gApActive && gDnsStarted && !gOtaInProgress)
  {
    for (uint8_t i = 0; i < 8; ++i)
    {
      gDns.processNextRequest();
    }
  }
  gWeb.handleClient();
  if (gOtaInProgress)
  {
    return;
  }
#if defined(PLATFORM_ESP8266)
  if (gApActive)
  {
    delay(1);
  }
#endif

  harvestAsyncWifiScan(now);

  if (gDeferredConnectPending && WiFi.scanComplete() != WIFI_SCAN_RUNNING)
  {
    launchPendingStaBegin();
  }

  // Refresh `now` after UART CRSF commands and WiFi.begin() (which takes ~105ms in ESP8266 SDK),
  // preventing `now - gWifiConnectStartMs` from underflowing to 4294967191 and killing the join!
  now = millis();

  wl_status_t wst = WiFi.status();
  bool wifiConnected = (wst == WL_CONNECTED) && !gDeferredConnectPending;
  if (wifiConnected)
  {
    if (gPendingSaveOnConnect && gTargetSsid[0] != 0)
    {
      gPendingSaveOnConnect = false;
      upsertSavedWifi(gTargetSsid, gPendingSavePass, false);
    }
    if (gManualConnectPending || gWifiAuthFailed)
    {
      gManualConnectPending = false;
      gWifiAuthFailed = false;
      gLastProbeMs = 0;
    }
    gAutoRoamDone = true;
    if (!gMdnsStarted)
    {
      if (MDNS.begin(gMdnsHost))
      {
        MDNS.addService("http", "tcp", 80);
        gMdnsStarted = true;
      }
    }
  }
  else
  {
    if (gManualConnectPending && !gDeferredConnectPending)
    {
      int32_t signedElapsed = (int32_t)(now - gWifiConnectStartMs);
      uint32_t elapsed = (signedElapsed > 0) ? (uint32_t)signedElapsed : 0;
      bool hardFail = false;
#if defined(PLATFORM_ESP8266) && defined(WL_WRONG_PASSWORD)
      if (gManualRetryFired && elapsed > 8500 && wst == WL_WRONG_PASSWORD) hardFail = true;
#endif
      if (!hardFail && !gManualRetryFired && elapsed > 5500 && wst != WL_CONNECTED)
      {
        gManualRetryFired = true;
        const char *p = (gPendingSavePass[0] != 0) ? gPendingSavePass : nullptr;
        WiFi.begin(gTargetSsid, p);
        logBpTrace("RETRY '%s' wst=%d", gTargetSsid, (int)wst);
      }
      if (hardFail || elapsed > 18000)
      {
        logBpTrace("FAIL '%s' wst=%d el=%lu", gTargetSsid, (int)wst, (unsigned long)elapsed);
        gManualConnectPending = false;
        gPendingSaveOnConnect = false;
        gWifiAuthFailed = true;
        WiFi.disconnect(false);
      }
    }
    else if (!gApActive && !gAutoRoamPending && !gScanInProgress && gCfg.savedCount > 0)
    {
      bool luaWaitingForWifi = (gLastLuaSeenMs > 0) && ((now - gLastLuaSeenMs) < 3000) && ((now - gLastWifiListPollMs) > 2500);
      if ((!gAutoRoamDone && (now - gWifiConnectStartMs) > 6500) ||
          (luaWaitingForWifi && (now - gWifiConnectStartMs) > 9500 && (now - gLastAutoRoamMs) > 10000))
      {
        // Primary MRU Wi-Fi didn't answer (or Lua Resume/Discovery is actively waiting) — scan to auto-roam onto any saved Wi-Fi
        gAutoRoamPending = true;
        gLastAutoRoamMs = now;
        triggerAsyncWifiScan(true);
      }
    }
  }
  if ((wifiConnected || gApActive) && !gMdnsStarted)
  {
    if (MDNS.begin(gMdnsHost))
    {
      MDNS.addService("http", "tcp", 80);
      gMdnsStarted = true;
    }
  }
#if defined(PLATFORM_ESP8266)
  if (gMdnsStarted)
  {
    MDNS.update();
  }
#endif

  bool luaActive = (gLastLuaSeenMs > 0) && ((now - gLastLuaSeenMs) < 3000);

  // Wake out of 25s idle WIFI_OFF as soon as EdgeTX SlapRF.lua starts polling (e.g. Resume or Discovery screen)
  if (luaActive && gWifiSleptIdle && !gApActive && !gManualConnectPending && !gDeferredConnectPending)
  {
    gWifiSleptIdle = false;
    gWifiAuthFailed = false;
    gAutoRoamDone = false;
    if (gCfg.savedCount > 0 && gCfg.savedNets[0].ssid[0] != 0 && (now - gLastWifiListPollMs) > 2500)
    {
      gLastAutoRoamMs = now;
      connectToWifi(gCfg.savedNets[0].ssid, gCfg.savedNets[0].pass, false);
    }
    else
    {
      WiFi.mode(WIFI_STA);
    }
  }

  // Never auto-start SoftAP on timeout (avoids 2.4 GHz RF interference at race venues).
  // If no saved Wi-Fi is reachable after 25s and Lua isn't open, power down Wi-Fi until requested.
  if (!wifiConnected && !gApActive && !gManualConnectPending && !gScanInProgress && !luaActive && !gWifiSleptIdle && (now - gWifiConnectStartMs) > 25000)
  {
    WiFi.disconnect(false);
    WiFi.mode(WIFI_OFF);
    gWifiSleptIdle = true;
  }

  if (luaActive && (now - gLastLinkStatusMs) >= 1500)
  {
    gLastLinkStatusMs = now;
    sendLocalLinkStatusToRadio();
  }

  if (!wifiConnected || (gApActive && !gManualConnectPending))
  {
    stopDiscoveryUdp();
    return;
  }

  // Never trigger an unsolicited 13-channel background Wi-Fi scan while Lua is actively polling,
  // as single-radio channel hopping pauses HTTP BFF polling for ~2.5s.
  if (!gInitialBootScanDone && !gScanInProgress && !luaActive && (now - gBootMs) > 4500)
  {
    gInitialBootScanDone = true;
    triggerAsyncWifiScan(false, 2);
  }

  // Pause TCP/UDP/mDNS traffic while an active 2.4 GHz channel-hop Wi-Fi scan is in flight
  // so ESP8285 single-radio PHY never aborts wifi_station_scan() mid-sweep!
  if (gScanInProgress || gScanRetryAtMs != 0)
  {
    stopDiscoveryUdp();
    return;
  }

  if (!gServerKnown || (now - gLastOkMs) > 6000)
  {
    gServerKnown = false;
    probeForSlapRFServer(now);
    if (gServerKnown && luaActive && gFrameLen > 0)
    {
      sendCrsfToRadio(gFrameBuf, gFrameLen);
    }
    return;
  }

  char pagePath[40];
  snprintf(pagePath, sizeof(pagePath), "/v1/radio:frame?p=0x%02X&o=%u", (unsigned)gRequestedPage, (unsigned)gRequestedOffset);
  if (gPending.pending)
  {
    PendingCmdFrame p = gPending;
    gPending.pending = false;
    uint8_t reqPage = gRequestedPage, reqOff = gRequestedOffset;
    if (exchangeBinaryFrame(gServerIP, gServerPort, "POST", pagePath, p.buf, p.len, 800))
    {
      gFrameForPage = reqPage;
      gFrameForOffset = reqOff;
      gLastPollMs = millis();
      if (gFrameLen > 0)
      {
        sendCrsfToRadio(gFrameBuf, gFrameLen);
      }
    }
    else if (!gPending.pending && p.retries < 1)
    {
      p.retries++;
      gPending = p;
      gPending.pending = true;
    }
    return;
  }

  uint32_t pollInterval = luaActive ? 420 : 2000;
  if (gLastPollMs != 0 && (now - gLastPollMs) < pollInterval)
  {
    return;
  }
  gLastPollMs = now;

  snprintf(pagePath, sizeof(pagePath), "/v1/radio/frame?p=0x%02X&o=%u", (unsigned)gRequestedPage, (unsigned)gRequestedOffset);
  uint8_t getPage = gRequestedPage, getOff = gRequestedOffset;
  if (exchangeBinaryFrame(gServerIP, gServerPort, "GET", pagePath, nullptr, 0, 500))
  {
    gFrameForPage = getPage;
    gFrameForOffset = getOff;
    if (luaActive && gFrameLen > 0)
    {
      sendCrsfToRadio(gFrameBuf, gFrameLen);
    }
  }
}
