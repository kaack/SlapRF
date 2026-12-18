import { downloadBinaryFile, isAndroidHostApp } from "../core/android_bridge";
import { Component } from "../core/component";
import { openCustomSelect } from "../core/custom_select";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import { subscribeAppTheme } from "../core/theme";
import { ApiClient } from "../services/api_client";
import { capabilitiesSnapshot, resolveBackendUrl } from "../services/capabilities";
import {
  AntennaMode,
  BoardSelection,
  FIRMWARE_POE_BRIDGE_IMAGE_NAME,
  FIRMWARE_S3_POE_BRIDGE_IMAGE_NAME,
  FlashProgress,
  HubLink,
  LATEST_FIRMWARE_VERSION,
  PoeBoardSelection,
  PoeBridgeChip,
  TIMER_BOARDS,
  TimerBoard,
  TimerBoardSpec,
  TimerReadout,
  boardSupportsNetwork,
  cancelActiveFlash,
  fetchPoeBridgeFirmwareBin,
  firmwareImageNameFor,
  flashXiaoC5OverWebSerial,
  getTimerBoardSpec,
  isWebSerialSupported,
  parseBoardSelection,
  parsePoeBoardSelection,
  probeBleFirmwareImage,
  probeBoardFirmwareImage,
  probeP4PoeBridgeFirmwareImage,
  probePoeBridgeFirmwareImage,
  probeS3PoeBridgeFirmwareImage,
  probeWifiFirmwareImage,
} from "../services/esp_flasher";
import {
  FLASHER_NEEDS_WEBSERIAL,
  WebSerialPort,
  acquireEspSerialPort,
  acquirePoeBridgeSerialPort,
  detectAnyFlasherBoardWithWebSerial,
  detectPoeBoardWithWebSerial,
  detectTimerBoardWithWebSerial,
  flashAutoPoeDeviceWithEsptool,
  flashPoeBridgeWithEsptool,
  flashXiaoC5WithEsptool,
  flasherUsesWebSerial,
  hasBrowserWebSerial,
  isBackendRawWebSerialPort,
  isUnknownEspBoardError,
  readIdentityOverWebSerial,
  resolveFlasherSerialPort,
} from "../services/esptool_flasher";
import { createBackendPortHandle, isSimulatedUsbMode, pickUsbPort } from "../services/sim_serial_port";
import { recordKnownTimerReadout, usbPool } from "../services/timer_console";
import { AppStore } from "../state/store";

type WizardStepId = "device" | "network" | "identity" | "flash";

/** localStorage key for the last Hub / fleet connection choice ("usb" | "ble" | "wifi"). */
export const HUB_LINK_STORAGE_KEY = "slaprf.flasher.hubLink";

/** localStorage key for the selected ESP32-C5 timer board ("xiao_c5" | "waveshare_c5_zero"). */
export const BOARD_STORAGE_KEY = "slaprf.flasher.board";

/** localStorage key for the Waveshare ESP32-C5-Zero RF antenna switch ("ceramic" | "external"). */
export const ANTENNA_STORAGE_KEY = "slaprf.flasher.antenna";

function loadStoredHubLink(): HubLink {
  try {
    const raw = window.localStorage.getItem(HUB_LINK_STORAGE_KEY);
    if (raw === "ble" || raw === "wifi" || raw === "network") return raw;
    return "usb";
  } catch {
    return "usb";
  }
}

function storeHubLink(link: HubLink): void {
  try {
    window.localStorage.setItem(HUB_LINK_STORAGE_KEY, link);
  } catch {
    // Storage unavailable (private mode); the choice just isn't remembered.
  }
}

function storeBoardSelection(board: BoardSelection): void {
  try {
    window.localStorage.setItem(BOARD_STORAGE_KEY, board);
  } catch {
    // Storage unavailable (private mode).
  }
  if (board !== "auto" && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("slaprf:board-change", { detail: board }));
  }
}

function loadStoredAntenna(): AntennaMode {
  try {
    return window.localStorage.getItem(ANTENNA_STORAGE_KEY) === "external" ? "external" : "ceramic";
  } catch {
    return "ceramic";
  }
}

function storeAntennaMode(mode: AntennaMode): void {
  try {
    window.localStorage.setItem(ANTENNA_STORAGE_KEY, mode);
  } catch {
    // Storage unavailable (private mode).
  }
}

/**
 * Interactive firmware flasher wizard for ESP32-C5 Gate Timers and the
 * Waveshare ESP32-P4-NANO-WIFI6-DB P4 Gate Timer (plus hidden legacy PoE Bridge support).
 *
 *   - Timer flow (4 steps): `network` (Hub vs Spoke) -> `device` (C5 vs P4 + Auto-detect) -> `identity` -> `flash`.
 *   - Hidden PoE Bridge flow (`selectRole("poe_bridge")`, 2 steps): `device` -> `flash`.
 */
export class TimerFlasher extends Component {
  private readonly store: AppStore;
  private readonly api: ApiClient;
  private readonly onReadout?: (readout: TimerReadout) => void;
  private readonly hideTips: boolean;

  private step: WizardStepId = "network";
  private slideDir: "next" | "prev" | "none" = "none";
  private deviceKind: "timer" | "poe_timer" | "s3_board" | "p4_board" | "poe_bridge" = "timer";
  private timerRole: "hub" | "spoke" = "hub";
  private showOtherBoards = false;
  private deviceCarouselPage: 0 | 1 = 0;
  private flashedNodes = new Set<string>();
  private timerLabel = "H1";

  private get role(): "hub" | "spoke" | "poe_bridge" {
    return this.deviceKind === "poe_bridge" ? "poe_bridge" : this.timerRole;
  }
  /** Keep the board's existing fingerprint when reflashing (vs. mint a new one). */
  private keepFingerprint = true;
  /** Selected ESP32-C5 gate timer board; always defaults to `"auto"` so users do not have to guess. */
  private boardSelection: BoardSelection = "auto";
  /** Selected PoE board in the P4 + C5 Board flow; defaults to `"auto"` (legacy bridge boards stay hidden until auto-detected). */
  private poeBoardSelection: PoeBoardSelection = "auto";
  /** True once `Detect` or `Auto-detect` discovers a legacy `ESP32-P4-WIFI6-POE-ETH` PoE Bridge. */
  private p4BridgeDetected = false;
  /** True once `Detect` or `Auto-detect` discovers a legacy `ESP32-S3-ETH` PoE Bridge. */
  private s3PoeDetected = false;
  /** Selected RF antenna path for boards with an SPDT antenna switch (persisted). */
  private antennaMode: AntennaMode = loadStoredAntenna();
  /** Hub connection choice (persisted). Spokes always flash universal Spoke firmware. */
  private hubLink: HubLink = loadStoredHubLink();
  /** Wi-Fi Hub mode: "ap" (Create Hotspot, default) or "sta" (Join existing 2.4 GHz Wi-Fi Network). */
  private wifiMode: "ap" | "sta" = "ap";
  /** Pre-filled editable Wi-Fi Network ID (AP default "SlapRF-H1"; STA requires the 2.4 GHz router SSID). */
  private wifiSsid = "SlapRF-H1";
  /** Optional WPA2-PSK SoftAP password for Wi-Fi Hubs (8–39 UTF-8 bytes; empty = Open AP). */
  private wifiPass = "";
  private revealWifiPass = false;
  /** Nearby 2.4 GHz Wi-Fi networks scanned from the host OS (when supported by the backend). */
  private wifiNetworksSupported = false;
  private wifiNetworksLoaded = false;
  private wifiNetworksLoading = false;
  private wifiNetworks: Array<{ ssid: string; signal: number; security?: string; inUse?: boolean }> = [];
  private wifiSsidMenuOpen = false;
  /** Whether the XIAO Bluetooth Hub image is served (null while the probe is running). */
  private bleImageAvailable: boolean | null = null;
  /** Whether the XIAO Wi-Fi Hub image is served (null while the probe is running). */
  private wifiImageAvailable: boolean | null = null;
  /** Whether the Waveshare C5-Zero USB image is served (null while the probe is running). */
  private waveshareUsbImageAvailable: boolean | null = null;
  /** Whether the Waveshare C5-Zero Bluetooth Hub image is served (null while the probe is running). */
  private waveshareBleImageAvailable: boolean | null = null;
  /** Whether the Waveshare C5-Zero Wi-Fi Hub image is served (null while the probe is running). */
  private waveshareWifiImageAvailable: boolean | null = null;
  /** Whether the Waveshare C5-WIFI6-KIT USB image is served (null while the probe is running). */
  private waveshareKitUsbImageAvailable: boolean | null = null;
  /** Whether the Waveshare C5-WIFI6-KIT Bluetooth Hub image is served (null while the probe is running). */
  private waveshareKitBleImageAvailable: boolean | null = null;
  /** Whether the Waveshare C5-WIFI6-KIT Wi-Fi Hub image is served (null while the probe is running). */
  private waveshareKitWifiImageAvailable: boolean | null = null;
  /** Whether the Waveshare C5-MINI-KIT USB image is served (null while the probe is running). */
  private waveshareMiniKitUsbImageAvailable: boolean | null = null;
  /** Whether the Waveshare C5-MINI-KIT Bluetooth Hub image is served (null while the probe is running). */
  private waveshareMiniKitBleImageAvailable: boolean | null = null;
  /** Whether the Waveshare C5-MINI-KIT Wi-Fi Hub image is served (null while the probe is running). */
  private waveshareMiniKitWifiImageAvailable: boolean | null = null;
  /** Whether the Waveshare C5-Pico USB image is served (null while the probe is running). */
  private wavesharePicoUsbImageAvailable: boolean | null = null;
  /** Whether the Waveshare C5-Pico Bluetooth Hub image is served (null while the probe is running). */
  private wavesharePicoBleImageAvailable: boolean | null = null;
  /** Whether the Waveshare C5-Pico Wi-Fi Hub image is served (null while the probe is running). */
  private wavesharePicoWifiImageAvailable: boolean | null = null;
  /** Whether the Waveshare ESP32-P4-NANO-WIFI6-DB Network/USB image is served (null while the probe is running). */
  private p4NanoUsbImageAvailable: boolean | null = null;
  /** Whether the Waveshare ESP32-P4-NANO-WIFI6-DB Bluetooth Hub image is served (null while the probe is running). */
  private p4NanoBleImageAvailable: boolean | null = null;
  /** Whether the Waveshare ESP32-P4-NANO-WIFI6-DB Wi-Fi Hub image is served (null while the probe is running). */
  private p4NanoWifiImageAvailable: boolean | null = null;
  /** Whether at least one PoE Bridge image is served (null while the probe is running). */
  private poeBridgeImageAvailable: boolean | null = null;
  /** Whether the ESP32-P4 PoE Bridge image (`slaprf-p4-poe-bridge.bin`) is served. */
  private p4PoeBridgeImageAvailable: boolean | null = null;
  /** Whether the ESP32-S3-ETH PoE Bridge image (`slaprf-s3-eth-poe-bridge.bin`) is served. */
  private s3PoeBridgeImageAvailable: boolean | null = null;
  private hubLinkExplicitlyChosen = false;
  private detectingBoard = false;
  private detectSuccessMsg: string | null = null;
  private busy = false;
  private progress: FlashProgress | null = null;
  private lastSuccessMsg: string | null = null;
  private errorMsg: string | null = null;
  private showAllPorts = false;
  private lastHtml = "";

  constructor(
    el: HTMLElement,
    store: AppStore,
    api: ApiClient,
    onReadout?: (readout: TimerReadout) => void,
    options?: { hideTips?: boolean }
  ) {
    super(el);
    this.store = store;
    this.api = api;
    this.onReadout = onReadout;
    this.hideTips = !!options?.hideTips;

    this.listen(el, "click", (e) => {
      const t = e.target as HTMLElement;

      if (t.closest("[data-cancel-flash]")) {
        cancelActiveFlash();
        if (!flasherUsesWebSerial()) {
          void usbPool.mainConsole.disconnectCleanly().catch(() => undefined);
        }
        this.busy = false;
        this.progress = null;
        this.errorMsg = null;
        this.slideDir = "none";
        this.render();
        return;
      }

      if (this.busy) return;

      const gotoStepBtn = t.closest<HTMLElement>("[data-goto-step]");
      if (gotoStepBtn) {
        const targetStep = gotoStepBtn.dataset.gotoStep as WizardStepId;
        this.navigateToStep(targetStep);
        return;
      }

      const carouselBtn = t.closest<HTMLButtonElement>("[data-device-carousel-dir]");
      if (carouselBtn) {
        if (carouselBtn.disabled) return;
        const dir: 0 | 1 = carouselBtn.dataset.deviceCarouselDir === "next" ? 1 : 0;
        if (dir !== this.deviceCarouselPage) {
          this.setDeviceCarouselPageInDom(el, dir);
        }
        return;
      }

      const pickDevice = t.closest<HTMLElement>("[data-pick-device]");
      if (pickDevice) {
        const rawDevice = pickDevice.dataset.pickDevice;
        const nextDevice: "timer" | "poe_timer" | "s3_board" | "p4_board" | "poe_bridge" =
          rawDevice === "poe_timer"
            ? "poe_timer"
            : rawDevice === "s3_board"
              ? "s3_board"
              : rawDevice === "p4_board"
                ? "p4_board"
                : rawDevice === "poe_bridge"
                  ? "poe_bridge"
                  : "timer";
        const clearingDetectedBridge =
          nextDevice === "poe_timer" &&
          (this.p4BridgeDetected ||
            this.s3PoeDetected ||
            this.poeBoardSelection === "p4_poe_bridge" ||
            this.poeBoardSelection === "s3_eth_poe_bridge");
        if (nextDevice !== this.deviceKind || clearingDetectedBridge) {
          this.deviceKind = nextDevice;
          this.p4BridgeDetected = false;
          this.s3PoeDetected = false;
          if (this.poeBoardSelection === "p4_poe_bridge" || this.poeBoardSelection === "s3_eth_poe_bridge") {
            this.poeBoardSelection = "auto";
          }
          if (nextDevice === "s3_board") {
            this.showOtherBoards = true;
            this.deviceCarouselPage = 1;
            this.poeBoardSelection = "s3_eth_poe_bridge";
          } else if (nextDevice === "p4_board") {
            this.showOtherBoards = true;
            this.deviceCarouselPage = 1;
            this.poeBoardSelection = "p4_poe_bridge";
          } else if (nextDevice === "poe_timer") {
            if (!this.hubLinkExplicitlyChosen || this.hubLink === "usb") {
              this.hubLink = "network";
              storeHubLink("network");
            }
          } else if (nextDevice === "timer") {
            if (this.boardSelection === "waveshare_p4_nano_wifi6_db") {
              this.boardSelection = "auto";
            }
            if (this.hubLink === "network") {
              this.hubLink = "usb";
              storeHubLink("usb");
            }
          }
          this.timerLabel =
            nextDevice === "poe_bridge"
              ? "PoE Bridge"
              : this.timerRole === "hub"
                ? "H1"
                : this.suggestSpokeLabel();
          this.errorMsg = null;
          this.detectSuccessMsg = null;
          this.lastSuccessMsg = null;
          this.slideDir = "none";
          this.render();
        }
        return;
      }

      const pickRole = t.closest<HTMLElement>("[data-pick-role]");
      if (pickRole) {
        const rawRole = pickRole.dataset.pickRole;
        if (rawRole === "poe_bridge") {
          this.deviceKind = "poe_bridge";
          this.timerLabel = "PoE Bridge";
          this.errorMsg = null;
          this.lastSuccessMsg = null;
          this.slideDir = "none";
          this.render();
          return;
        }
        const nextRole: "hub" | "spoke" = rawRole === "spoke" ? "spoke" : "hub";
        if (this.deviceKind === "poe_bridge" || nextRole !== this.timerRole) {
          if (this.deviceKind === "poe_bridge") {
            this.deviceKind = "timer";
          }
          this.timerRole = nextRole;
          if (nextRole === "spoke") {
            if (this.deviceKind === "s3_board" || this.deviceKind === "p4_board") {
              this.deviceKind = "timer";
              this.deviceCarouselPage = 0;
            }
            if (this.poeBoardSelection === "p4_poe_bridge" || this.poeBoardSelection === "s3_eth_poe_bridge") {
              this.poeBoardSelection = "auto";
              this.p4BridgeDetected = false;
              this.s3PoeDetected = false;
            }
          }
          this.timerLabel = nextRole === "hub" ? "H1" : this.suggestSpokeLabel();
          this.errorMsg = null;
          this.detectSuccessMsg = null;
          this.lastSuccessMsg = null;
          this.slideDir = "none";
          this.render();
        }
        return;
      }

      const pickHubLink = t.closest<HTMLButtonElement>("[data-hub-link]");
      if (pickHubLink) {
        if (pickHubLink.disabled) return;
        const rawLink = pickHubLink.dataset.hubLink;
        const next: HubLink =
          rawLink === "ble" ? "ble" : rawLink === "wifi" ? "wifi" : rawLink === "network" ? "network" : "usb";
        const rawWifiMode = pickHubLink.dataset.hubWifiMode;
        const nextWifiMode: "ap" | "sta" =
          next === "wifi" ? (rawWifiMode === "sta" ? "sta" : "ap") : this.wifiMode;
        this.applyHubLinkSelection(next, nextWifiMode);
        return;
      }

      const pickWifiNet = t.closest<HTMLButtonElement>("[data-pick-wifi-ssid]");
      if (pickWifiNet) {
        this.wifiSsid = pickWifiNet.dataset.pickWifiSsid ?? "";
        this.wifiSsidMenuOpen = false;
        this.errorMsg = null;
        this.slideDir = "none";
        this.render();
        el.querySelector<HTMLInputElement>("[data-wifi-ssid]")?.focus();
        return;
      }

      if (t.closest("[data-clear-wifi-ssid]")) {
        this.wifiSsid = "";
        this.errorMsg = null;
        this.wifiSsidMenuOpen = this.wifiNetworksSupported;
        this.slideDir = "none";
        this.render();
        if (this.wifiMode === "sta" && !this.wifiNetworksLoaded && !this.wifiNetworksLoading) {
          void this.loadHostWiFiNetworks(false);
        }
        el.querySelector<HTMLInputElement>("[data-wifi-ssid]")?.focus();
        return;
      }

      if (t.closest("[data-toggle-wifi-ssid-menu]")) {
        this.wifiSsidMenuOpen = !this.wifiSsidMenuOpen;
        if (this.wifiSsidMenuOpen && !this.wifiNetworksLoaded && !this.wifiNetworksLoading) {
          void this.loadHostWiFiNetworks(false);
        }
        this.slideDir = "none";
        this.render();
        return;
      }

      if (t.closest("[data-refresh-wifi-networks]")) {
        void this.loadHostWiFiNetworks(true);
        return;
      }

      if (this.wifiSsidMenuOpen && !t.closest("[data-wifi-ssid-combobox]")) {
        this.wifiSsidMenuOpen = false;
        this.slideDir = "none";
        this.render();
      }

      const pickAntenna = t.closest<HTMLButtonElement>("[data-antenna-mode]");
      if (pickAntenna) {
        if (pickAntenna.disabled) return;
        const nextAnt: AntennaMode = pickAntenna.dataset.antennaMode === "external" ? "external" : "ceramic";
        if (nextAnt !== this.antennaMode) {
          this.antennaMode = nextAnt;
          storeAntennaMode(nextAnt);
          this.errorMsg = null;
          this.lastSuccessMsg = null;
          this.slideDir = "none";
          this.render();
        }
        return;
      }

      const pickWifiMode = t.closest<HTMLButtonElement>("[data-wifi-mode]");
      if (pickWifiMode) {
        if (pickWifiMode.disabled) return;
        const nextMode: "ap" | "sta" = pickWifiMode.dataset.wifiMode === "sta" ? "sta" : "ap";
        if (nextMode !== this.wifiMode) {
          this.wifiMode = nextMode;
          if (nextMode === "sta" && this.wifiSsid.trim() === "SlapRF-H1") {
            this.wifiSsid = "";
          } else if (nextMode === "ap" && this.wifiSsid.trim() === "") {
            this.wifiSsid = "SlapRF-H1";
          }
          this.errorMsg = null;
          this.lastSuccessMsg = null;
          this.slideDir = "none";
          this.render();
        }
        return;
      }

      if (t.closest("[data-toggle-wifi-pass]")) {
        this.revealWifiPass = !this.revealWifiPass;
        const input = el.querySelector<HTMLInputElement>("[data-wifi-pass]");
        const btn = el.querySelector<HTMLButtonElement>("[data-toggle-wifi-pass]");
        if (input && btn) {
          input.classList.toggle("is-masked-key", !this.revealWifiPass);
          btn.innerHTML = this.revealWifiPass ? icons.eyeOff(14) : icons.eye(14);
          btn.title = this.revealWifiPass ? "Hide Wi-Fi password" : "Show Wi-Fi password";
          btn.setAttribute("aria-label", btn.title);
          input.focus();
        } else {
          this.slideDir = "none";
          this.render();
        }
        return;
      }

      if (t.closest("[data-wizard-next]")) {
        this.advanceStep();
        return;
      }

      if (t.closest("[data-wizard-prev]")) {
        this.retreatStep();
        return;
      }

      if (t.closest("[data-finish-wizard]") || t.closest("[data-flash-another]")) {
        this.errorMsg = null;
        this.detectSuccessMsg = null;
        this.lastSuccessMsg = null;
        this.progress = null;
        if (this.role === "spoke") {
          this.timerLabel = this.suggestSpokeLabel();
        }
        this.goToStep("network", "prev");
        return;
      }

      if (t.closest("[data-autodetect-advance]")) {
        void this.autoDetectAndAdvance();
        return;
      }

      if (t.closest("[data-detect-board]")) {
        void this.detectBoardNow();
        return;
      }

      if (t.closest("[data-flash-usb]")) {
        void this.flashUsb();
        return;
      }

      if (t.closest("[data-download-bin]")) {
        void this.downloadBin();
        return;
      }
    });

    this.listen(el, "keydown", (e) => {
      if (e.key === "Escape" && this.wifiSsidMenuOpen) {
        e.preventDefault();
        this.wifiSsidMenuOpen = false;
        this.slideDir = "none";
        this.render();
        return;
      }
      if (e.key === "Enter") {
        const target = e.target as HTMLElement;
        if (target.matches("[data-timer-label]") || target.matches("[data-wifi-ssid]") || target.matches("[data-wifi-pass]")) {
          e.preventDefault();
          this.wifiSsidMenuOpen = false;
          this.advanceStep();
        }
      }
    });

    this.listen(el, "input", (e) => {
      const target = e.target as HTMLInputElement;
      if (target.matches("[data-wifi-ssid]")) {
        const prevEmpty = this.wifiSsid.length === 0;
        this.wifiSsid = target.value;
        const nowEmpty = this.wifiSsid.length === 0;
        if (this.errorMsg) {
          this.errorMsg = null;
          el.querySelectorAll(".flasher-banner.is-err").forEach((b) => b.remove());
        }
        if (prevEmpty !== nowEmpty && this.wifiMode === "sta") {
          const clearBtn = el.querySelector<HTMLButtonElement>("[data-clear-wifi-ssid]");
          if (clearBtn) {
            clearBtn.hidden = nowEmpty;
          }
          const wrap = el.querySelector<HTMLElement>("[data-wifi-ssid-wrap]");
          if (wrap) {
            wrap.classList.toggle("has-two-actions", !nowEmpty && this.wifiNetworksSupported);
          }
        }
        return;
      }
      if (target.matches("[data-wifi-pass]")) {
        this.wifiPass = target.value;
        if (this.errorMsg) {
          this.errorMsg = null;
          el.querySelectorAll(".flasher-banner.is-err").forEach((b) => b.remove());
        }
      }
    });

    this.listen(el, "change", (e) => {
      const target = e.target as HTMLInputElement | HTMLSelectElement;
      if (target.matches("[data-hub-link-select]")) {
        const rawVal = (target as HTMLSelectElement).value;
        if (rawVal === "wifi:sta") {
          this.applyHubLinkSelection("wifi", "sta");
        } else if (rawVal === "wifi:ap") {
          this.applyHubLinkSelection("wifi", "ap");
        } else if (rawVal === "ble") {
          this.applyHubLinkSelection("ble", this.wifiMode);
        } else if (rawVal === "network") {
          this.applyHubLinkSelection("network", this.wifiMode);
        } else {
          this.applyHubLinkSelection("usb", this.wifiMode);
        }
        return;
      }
      if (target.matches("[data-timer-label]")) {
        this.timerLabel = (target as HTMLSelectElement).value;
        this.errorMsg = null;
        return;
      }
      if (target.matches("[data-firmware-board]")) {
        const nextSel: BoardSelection = parseBoardSelection((target as HTMLSelectElement).value);
        if (nextSel !== this.boardSelection) {
          this.boardSelection = nextSel;
          storeBoardSelection(nextSel);
          if (
            nextSel === "waveshare_p4_nano_wifi6_db" &&
            !this.hubLinkExplicitlyChosen &&
            this.hubLink === "usb" &&
            (this.p4NanoUsbImageAvailable === true || isSimulatedUsbMode())
          ) {
            this.hubLink = "network";
            storeHubLink("network");
          }
          this.errorMsg = null;
          this.detectSuccessMsg = null;
          this.lastSuccessMsg = null;
          this.slideDir = "none";
          this.render();
        }
        return;
      }
      if (target.matches("[data-poe-board]")) {
        const nextPoe = parsePoeBoardSelection((target as HTMLSelectElement).value);
        if (nextPoe !== this.poeBoardSelection) {
          this.poeBoardSelection = nextPoe;
          if (nextPoe === "p4_poe_bridge") {
            this.p4BridgeDetected = true;
          } else if (nextPoe === "s3_eth_poe_bridge") {
            this.s3PoeDetected = true;
          }
          if (nextPoe === "waveshare_p4_nano_wifi6_db" && typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("slaprf:board-change", { detail: "waveshare_p4_nano_wifi6_db" }));
          }
          this.errorMsg = null;
          this.detectSuccessMsg = null;
          this.lastSuccessMsg = null;
          this.slideDir = "none";
          this.render();
        }
        return;
      }
      if (target.matches("[data-show-other-boards]")) {
        const checked = (target as HTMLInputElement).checked;
        this.showOtherBoards = checked;
        if (!checked) {
          this.deviceCarouselPage = 0;
          if (this.deviceKind === "s3_board" || this.deviceKind === "p4_board") {
            this.deviceKind = "timer";
            this.poeBoardSelection = "auto";
            this.p4BridgeDetected = false;
            this.s3PoeDetected = false;
          }
        }
        this.errorMsg = null;
        this.slideDir = "none";
        this.render();
        return;
      }
      if (target.matches("[data-erase-before-flash]")) {
        this.keepFingerprint = !(target as HTMLInputElement).checked;
        this.slideDir = "none";
        this.render();
      }
    });

    const unsubPool = usbPool.onChange(() => {
      if (!this.busy && this.step === "flash") {
        this.slideDir = "none";
        this.render();
      }
    });
    this.onDispose(unsubPool);
    let disposed = false;
    this.onDispose(() => {
      disposed = true;
    });
    void probeBleFirmwareImage().then((ok) => {
      if (disposed) return;
      this.bleImageAvailable = ok;
      if (!this.busy) {
        this.slideDir = "none";
        this.render();
      }
    });
    void probeWifiFirmwareImage().then((ok) => {
      if (disposed) return;
      this.wifiImageAvailable = ok;
      if (!this.busy) {
        this.slideDir = "none";
        this.render();
      }
    });
    void probeBoardFirmwareImage("waveshare_c5_zero", "usb").then((ok) => {
      if (disposed) return;
      this.waveshareUsbImageAvailable = ok;
      if (!this.busy) {
        this.slideDir = "none";
        this.render();
      }
    });
    void probeBoardFirmwareImage("waveshare_c5_zero", "ble").then((ok) => {
      if (disposed) return;
      this.waveshareBleImageAvailable = ok;
      if (!this.busy) {
        this.slideDir = "none";
        this.render();
      }
    });
    void probeBoardFirmwareImage("waveshare_c5_zero", "wifi").then((ok) => {
      if (disposed) return;
      this.waveshareWifiImageAvailable = ok;
      if (!this.busy) {
        this.slideDir = "none";
        this.render();
      }
    });
    void probeBoardFirmwareImage("waveshare_c5_wifi6_kit", "usb").then((ok) => {
      if (disposed) return;
      this.waveshareKitUsbImageAvailable = ok;
      if (!this.busy) {
        this.slideDir = "none";
        this.render();
      }
    });
    void probeBoardFirmwareImage("waveshare_c5_wifi6_kit", "ble").then((ok) => {
      if (disposed) return;
      this.waveshareKitBleImageAvailable = ok;
      if (!this.busy) {
        this.slideDir = "none";
        this.render();
      }
    });
    void probeBoardFirmwareImage("waveshare_c5_wifi6_kit", "wifi").then((ok) => {
      if (disposed) return;
      this.waveshareKitWifiImageAvailable = ok;
      if (!this.busy) {
        this.slideDir = "none";
        this.render();
      }
    });
    void probeBoardFirmwareImage("waveshare_c5_mini_kit", "usb").then((ok) => {
      if (disposed) return;
      this.waveshareMiniKitUsbImageAvailable = ok;
      if (!this.busy) {
        this.slideDir = "none";
        this.render();
      }
    });
    void probeBoardFirmwareImage("waveshare_c5_mini_kit", "ble").then((ok) => {
      if (disposed) return;
      this.waveshareMiniKitBleImageAvailable = ok;
      if (!this.busy) {
        this.slideDir = "none";
        this.render();
      }
    });
    void probeBoardFirmwareImage("waveshare_c5_mini_kit", "wifi").then((ok) => {
      if (disposed) return;
      this.waveshareMiniKitWifiImageAvailable = ok;
      if (!this.busy) {
        this.slideDir = "none";
        this.render();
      }
    });
    void probeBoardFirmwareImage("waveshare_c5_pico", "usb").then((ok) => {
      if (disposed) return;
      this.wavesharePicoUsbImageAvailable = ok;
      if (!this.busy) {
        this.slideDir = "none";
        this.render();
      }
    });
    void probeBoardFirmwareImage("waveshare_c5_pico", "ble").then((ok) => {
      if (disposed) return;
      this.wavesharePicoBleImageAvailable = ok;
      if (!this.busy) {
        this.slideDir = "none";
        this.render();
      }
    });
    void probeBoardFirmwareImage("waveshare_c5_pico", "wifi").then((ok) => {
      if (disposed) return;
      this.wavesharePicoWifiImageAvailable = ok;
      if (!this.busy) {
        this.slideDir = "none";
        this.render();
      }
    });
    void probeBoardFirmwareImage("waveshare_p4_nano_wifi6_db", "usb").then((ok) => {
      if (disposed) return;
      this.p4NanoUsbImageAvailable = ok;
      if (!this.busy) {
        this.slideDir = "none";
        this.render();
      }
    });
    void probeBoardFirmwareImage("waveshare_p4_nano_wifi6_db", "ble").then((ok) => {
      if (disposed) return;
      this.p4NanoBleImageAvailable = ok;
      if (!this.busy) {
        this.slideDir = "none";
        this.render();
      }
    });
    void probeBoardFirmwareImage("waveshare_p4_nano_wifi6_db", "wifi").then((ok) => {
      if (disposed) return;
      this.p4NanoWifiImageAvailable = ok;
      if (!this.busy) {
        this.slideDir = "none";
        this.render();
      }
    });
    void probePoeBridgeFirmwareImage().then((ok) => {
      if (disposed) return;
      this.poeBridgeImageAvailable = ok;
      if (!this.busy) {
        this.slideDir = "none";
        this.render();
      }
    });
    void probeP4PoeBridgeFirmwareImage().then((ok) => {
      if (disposed) return;
      this.p4PoeBridgeImageAvailable = ok;
      if (!this.busy) {
        this.slideDir = "none";
        this.render();
      }
    });
    void probeS3PoeBridgeFirmwareImage().then((ok) => {
      if (disposed) return;
      this.s3PoeBridgeImageAvailable = ok;
      if (!this.busy) {
        this.slideDir = "none";
        this.render();
      }
    });
    this.onDispose(
      subscribeAppTheme(() => {
        if (!this.busy) {
          this.slideDir = "none";
          this.render();
        }
      })
    );

    this.render();
  }

  private get orderedSteps(): Array<{ id: WizardStepId; title: string; short: string }> {
    if (this.deviceKind === "poe_bridge") {
      return [
        { id: "device", title: "Select device", short: "Device" },
        { id: "flash", title: "Flash bridge", short: "Flash" },
      ];
    }
    return [
      { id: "network", title: "Select role", short: "Role" },
      { id: "device", title: "Select device", short: "Device" },
      { id: "identity", title: "Configure timer", short: "Configure" },
      { id: "flash", title: "Flash timer", short: "Flash" },
    ];
  }

  private goToStep(next: WizardStepId, dir: "next" | "prev" | "none"): void {
    this.step = next;
    this.slideDir = dir;
    this.errorMsg = null;
    this.detectSuccessMsg = null;
    this.lastSuccessMsg = null;
    this.progress = null;
    this.render();
  }

  private navigateToStep(target: WizardStepId): void {
    const steps = this.orderedSteps.map((s) => s.id);
    const curIdx = steps.indexOf(this.step);
    const targetIdx = steps.indexOf(target);
    if (targetIdx === -1 || targetIdx === curIdx) return;

    if (targetIdx > curIdx && this.deviceKind !== "poe_bridge") {
      const idIdx = steps.indexOf("identity");
      if (idIdx >= 0 && curIdx <= idIdx && targetIdx > idIdx) {
        if (!this.validateIdentityStep()) return;
      }
    }

    this.goToStep(target, targetIdx > curIdx ? "next" : "prev");
  }

  private labelOptionsForRole(role: "hub" | "spoke" | "poe_bridge" = this.role): string[] {
    if (role === "poe_bridge") return ["PoE Bridge"];
    return role === "hub" ? ["H1"] : ["T1", "T2", "T3", "T4", "T5", "T6"];
  }

  private normalizeLabelForRole(raw: string, role: "hub" | "spoke" | "poe_bridge" = this.role): string {
    if (role === "poe_bridge") return "PoE Bridge";
    if (role === "hub") return "H1";
    const clean = raw.trim().toUpperCase();
    const opts = this.labelOptionsForRole("spoke");
    if (opts.includes(clean)) return clean;
    return this.suggestSpokeLabel();
  }

  private validateWifiSsid(ssid: string, mode: "ap" | "sta" = this.wifiMode): string | null {
    const clean = ssid.trim();
    if (!clean) {
      return mode === "sta" ? "Enter the 2.4 GHz Wi-Fi Network ID to join." : null;
    }
    if (new TextEncoder().encode(clean).length > 32) {
      return "Wi-Fi Network ID must be 32 characters or fewer.";
    }
    return null;
  }

  private validateWifiPassword(pass: string): string | null {
    if (!pass) return null;
    const bytes = new TextEncoder().encode(pass).length;
    if (bytes < 8 || bytes > 39) {
      return "Wi-Fi Network Password must be 8–39 characters, or leave blank for an open network.";
    }
    return null;
  }

  private get isS3BridgeSelected(): boolean {
    return (
      this.deviceKind === "s3_board" ||
      (this.deviceKind === "poe_timer" && this.poeBoardSelection === "s3_eth_poe_bridge")
    );
  }

  private get isP4BridgeSelected(): boolean {
    return (
      this.deviceKind === "p4_board" ||
      (this.deviceKind === "poe_timer" && this.poeBoardSelection === "p4_poe_bridge")
    );
  }

  private get isPoeBridgeBoardSelected(): boolean {
    return this.isS3BridgeSelected || this.isP4BridgeSelected;
  }

  private validateIdentityStep(): boolean {
    if (this.isPoeBridgeBoardSelected) {
      return true;
    }
    this.timerLabel = this.normalizeLabelForRole(this.timerLabel, this.role);
    if (this.role === "hub" && this.effectiveHubLink === "wifi") {
      const ssidErr = this.validateWifiSsid(this.wifiSsid);
      if (ssidErr) {
        this.errorMsg = ssidErr;
        this.slideDir = "none";
        this.render();
        return false;
      }
      const err = this.validateWifiPassword(this.wifiPass);
      if (err) {
        this.errorMsg = err;
        this.slideDir = "none";
        this.render();
        return false;
      }
    }
    return true;
  }

  private advanceStep(): void {
    if (this.step === "network") {
      this.goToStep("device", "next");
      return;
    }
    if (this.step === "device") {
      if (this.deviceKind === "poe_bridge") {
        this.goToStep("flash", "next");
      } else {
        this.goToStep("identity", "next");
      }
      return;
    }
    if (this.step === "identity") {
      if (!this.validateIdentityStep()) return;
      this.goToStep("flash", "next");
    }
  }

  private retreatStep(): void {
    if (this.step === "flash") {
      this.goToStep(this.deviceKind === "poe_bridge" ? "device" : "identity", "prev");
      return;
    }
    if (this.step === "identity") {
      this.goToStep("device", "prev");
      return;
    }
    if (this.step === "device") {
      this.goToStep("network", "prev");
    }
  }

  private get roleLabel(): string {
    return this.role === "hub" ? "Hub" : this.role === "poe_bridge" ? "PoE Bridge" : "Spoke";
  }

  private get resolvedBoard(): TimerBoard {
    if (this.deviceKind === "poe_timer") return "waveshare_p4_nano_wifi6_db";
    return this.boardSelection === "auto" ? "xiao_c5" : this.boardSelection;
  }

  private get selectedBoardSpec(): TimerBoardSpec {
    return getTimerBoardSpec(this.resolvedBoard);
  }

  private get effectiveAntennaMode(): AntennaMode {
    return this.boardSelection !== "auto" && this.selectedBoardSpec.hasAntennaSwitch ? this.antennaMode : "ceramic";
  }

  private bleImageAvailableForBoard(board: TimerBoard): boolean | null {
    if (board === "waveshare_c5_zero") return this.waveshareBleImageAvailable;
    if (board === "waveshare_c5_wifi6_kit") return this.waveshareKitBleImageAvailable;
    if (board === "waveshare_c5_mini_kit") return this.waveshareMiniKitBleImageAvailable;
    if (board === "waveshare_c5_pico") return this.wavesharePicoBleImageAvailable;
    if (board === "waveshare_p4_nano_wifi6_db") return this.p4NanoBleImageAvailable;
    return this.bleImageAvailable;
  }

  private get currentBleImageAvailable(): boolean | null {
    if (this.deviceKind === "poe_timer") return this.p4NanoBleImageAvailable;
    if (this.boardSelection === "auto") return this.bleImageAvailable;
    return this.bleImageAvailableForBoard(this.boardSelection);
  }

  private wifiImageAvailableForBoard(board: TimerBoard): boolean | null {
    if (board === "waveshare_c5_zero") return this.waveshareWifiImageAvailable;
    if (board === "waveshare_c5_wifi6_kit") return this.waveshareKitWifiImageAvailable;
    if (board === "waveshare_c5_mini_kit") return this.waveshareMiniKitWifiImageAvailable;
    if (board === "waveshare_c5_pico") return this.wavesharePicoWifiImageAvailable;
    if (board === "waveshare_p4_nano_wifi6_db") return this.p4NanoWifiImageAvailable;
    return this.wifiImageAvailable;
  }

  private get currentWifiImageAvailable(): boolean | null {
    if (this.deviceKind === "poe_timer") return this.p4NanoWifiImageAvailable;
    if (this.boardSelection === "auto") return this.wifiImageAvailable;
    return this.wifiImageAvailableForBoard(this.boardSelection);
  }

  private get currentNetworkImageAvailable(): boolean | null {
    if (this.deviceKind !== "poe_timer" && (this.boardSelection === "auto" || !boardSupportsNetwork(this.boardSelection))) {
      return false;
    }
    return isSimulatedUsbMode() ? true : this.p4NanoUsbImageAvailable;
  }

  /** Hub link actually used for the next flash on the selected board (Spokes always use universal `"usb"`). */
  private get effectiveHubLink(): HubLink {
    if (this.role === "hub" && this.hubLink === "network" && this.currentNetworkImageAvailable === true) {
      return "network";
    }
    if (this.role === "hub" && this.hubLink === "wifi" && this.currentWifiImageAvailable === true) {
      return "wifi";
    }
    if (this.role === "hub" && this.hubLink === "ble" && this.currentBleImageAvailable === true) {
      return "ble";
    }
    return "usb";
  }

  /** Firmware image file the next flash / download will use (resolves `"auto"` to the default XIAO image until USB probe runs). */
  public get selectedImageName(): string {
    if (this.isS3BridgeSelected) {
      return FIRMWARE_S3_POE_BRIDGE_IMAGE_NAME;
    }
    if (this.role === "poe_bridge" || this.isP4BridgeSelected) {
      return FIRMWARE_POE_BRIDGE_IMAGE_NAME;
    }
    return firmwareImageNameFor(this.role, this.effectiveHubLink, this.resolvedBoard);
  }

  /**
   * Step 2 (`Select device`) one-click `Auto-detect`: probes any connected `ESP32-C5`, `ESP32-P4`, or `ESP32-S3`
   * board over USB-C, picks `C5 Gate Timer` vs `P4 Gate Timer`, pre-selects the detected model in Step 3's dropdown,
   * and advances straight to Step 3 (`Configure`).
   */
  private async autoDetectAndAdvance(): Promise<void> {
    if (this.busy || this.detectingBoard) return;
    const useEsptool = flasherUsesWebSerial();
    if (!useEsptool && !isSimulatedUsbMode()) {
      this.errorMsg = FLASHER_NEEDS_WEBSERIAL;
      this.slideDir = "none";
      this.render();
      return;
    }
    const pendingPortPromise = useEsptool ? acquirePoeBridgeSerialPort() : null;
    this.detectingBoard = true;
    this.errorMsg = null;
    this.detectSuccessMsg = null;
    this.lastSuccessMsg = null;
    this.slideDir = "none";
    this.render();
    let advanceToIdentity = false;
    try {
      if (useEsptool && pendingPortPromise) {
        const detected = await detectAnyFlasherBoardWithWebSerial(pendingPortPromise);
        if (detected.family === "c5") {
          this.deviceKind = "timer";
          this.deviceCarouselPage = 0;
          this.boardSelection = detected.board;
          storeBoardSelection(detected.board);
          if (this.hubLink === "network") {
            this.hubLink = "usb";
            storeHubLink("usb");
          }
          this.detectSuccessMsg = `Detected ${detected.boardName} (${detected.reason}).`;
          advanceToIdentity = true;
        } else {
          if (
            this.timerRole === "spoke" &&
            (detected.poeBoard === "p4_poe_bridge" || detected.poeBoard === "s3_eth_poe_bridge")
          ) {
            throw new Error(
              `Detected ${detected.boardName} (PoE Bridge), which bridges a Hub to Ethernet and cannot run as a wireless Spoke.`
            );
          }
          this.poeBoardSelection = detected.poeBoard;
          if (detected.poeBoard === "p4_poe_bridge") {
            this.deviceKind = "p4_board";
            this.showOtherBoards = true;
            this.deviceCarouselPage = 1;
            this.p4BridgeDetected = true;
          } else if (detected.poeBoard === "s3_eth_poe_bridge") {
            this.deviceKind = "s3_board";
            this.showOtherBoards = true;
            this.deviceCarouselPage = 1;
            this.s3PoeDetected = true;
          } else if (detected.poeBoard === "waveshare_p4_nano_wifi6_db") {
            this.deviceKind = "poe_timer";
            this.deviceCarouselPage = 0;
            this.boardSelection = "waveshare_p4_nano_wifi6_db";
            storeBoardSelection("waveshare_p4_nano_wifi6_db");
            if (
              !this.hubLinkExplicitlyChosen &&
              this.hubLink === "usb" &&
              (this.p4NanoUsbImageAvailable === true || isSimulatedUsbMode())
            ) {
              this.hubLink = "network";
              storeHubLink("network");
            }
          }
          this.detectSuccessMsg = `Detected ${detected.boardName} (${detected.reason}).`;
          advanceToIdentity = true;
        }
      } else {
        const simPort = await pickUsbPort({ showAllPorts: this.showAllPorts, transport: "usb" });
        const existingSlot = usbPool.findOwnerOfPort(simPort);
        const snap =
          existingSlot && existingSlot.connected
            ? await existingSlot.readSnapshot().catch(() => null)
            : await readIdentityOverWebSerial(simPort as unknown as WebSerialPort, 350).catch(() => null);
        const simBoard: TimerBoard =
          snap?.status?.board === "waveshare_c5_zero" ||
          snap?.status?.board === "waveshare_c5_wifi6_kit" ||
          snap?.status?.board === "waveshare_c5_mini_kit" ||
          snap?.status?.board === "waveshare_c5_pico" ||
          snap?.status?.board === "waveshare_p4_nano_wifi6_db"
            ? snap.status.board
            : "xiao_c5";
        const spec = getTimerBoardSpec(simBoard);
        if (simBoard === "waveshare_p4_nano_wifi6_db") {
          this.deviceKind = "poe_timer";
          this.poeBoardSelection = "waveshare_p4_nano_wifi6_db";
          this.boardSelection = "waveshare_p4_nano_wifi6_db";
          storeBoardSelection("waveshare_p4_nano_wifi6_db");
          if (!this.hubLinkExplicitlyChosen || this.hubLink === "usb") {
            this.hubLink = "network";
            storeHubLink("network");
          }
        } else {
          this.deviceKind = "timer";
          this.boardSelection = simBoard;
          storeBoardSelection(simBoard);
          if (this.hubLink === "network") {
            this.hubLink = "usb";
            storeHubLink("usb");
          }
        }
        this.detectSuccessMsg = `Detected ${spec.name}.`;
        advanceToIdentity = true;
      }
    } catch (err) {
      if (isUnknownEspBoardError(err)) {
        this.errorMsg = null;
        this.showUndetectedBoardModal();
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (!/No port selected|aborted|cancelled/i.test(msg)) {
        this.errorMsg = msg;
      }
    } finally {
      this.detectingBoard = false;
      if (advanceToIdentity) {
        this.step = "identity";
        this.slideDir = "next";
      } else {
        this.slideDir = "none";
      }
      this.render();
    }
  }

  private async detectBoardNow(): Promise<void> {
    if (this.busy || this.detectingBoard) return;
    const useEsptool = flasherUsesWebSerial();
    if (!useEsptool && !isSimulatedUsbMode()) {
      this.errorMsg = FLASHER_NEEDS_WEBSERIAL;
      this.slideDir = "none";
      this.render();
      return;
    }
    const isPoeMode =
      this.deviceKind === "poe_timer" || this.deviceKind === "s3_board" || this.deviceKind === "p4_board";
    const pendingPortPromise = useEsptool
      ? isPoeMode
        ? acquirePoeBridgeSerialPort()
        : acquireEspSerialPort()
      : null;
    this.detectingBoard = true;
    this.errorMsg = null;
    this.detectSuccessMsg = null;
    this.lastSuccessMsg = null;
    this.slideDir = "none";
    this.render();
    try {
      if (useEsptool && pendingPortPromise) {
        if (isPoeMode) {
          const detectedPoe = await detectPoeBoardWithWebSerial(pendingPortPromise);
          if (
            this.timerRole === "spoke" &&
            (detectedPoe.poeBoard === "p4_poe_bridge" || detectedPoe.poeBoard === "s3_eth_poe_bridge")
          ) {
            throw new Error(
              `Detected ${detectedPoe.boardName} (PoE Bridge), which bridges a Hub to Ethernet and cannot run as a wireless Spoke.`
            );
          }
          this.poeBoardSelection = detectedPoe.poeBoard;
          if (detectedPoe.poeBoard === "p4_poe_bridge") {
            this.deviceKind = "p4_board";
            this.showOtherBoards = true;
            this.deviceCarouselPage = 1;
            this.p4BridgeDetected = true;
          } else if (detectedPoe.poeBoard === "s3_eth_poe_bridge") {
            this.deviceKind = "s3_board";
            this.showOtherBoards = true;
            this.deviceCarouselPage = 1;
            this.s3PoeDetected = true;
          } else if (detectedPoe.poeBoard === "waveshare_p4_nano_wifi6_db") {
            this.deviceKind = "poe_timer";
            this.deviceCarouselPage = 0;
            this.boardSelection = "waveshare_p4_nano_wifi6_db";
            storeBoardSelection("waveshare_p4_nano_wifi6_db");
            if (
              !this.hubLinkExplicitlyChosen &&
              this.hubLink === "usb" &&
              (this.p4NanoUsbImageAvailable === true || isSimulatedUsbMode())
            ) {
              this.hubLink = "network";
              storeHubLink("network");
            }
          }
          this.detectSuccessMsg = `Detected ${detectedPoe.boardName} (${detectedPoe.reason}).`;
        } else {
          const detected = await detectTimerBoardWithWebSerial(pendingPortPromise);
          this.boardSelection = detected.board;
          storeBoardSelection(detected.board);
          if (detected.board === "waveshare_p4_nano_wifi6_db") {
            this.deviceKind = "poe_timer";
            this.poeBoardSelection = "waveshare_p4_nano_wifi6_db";
            if (
              !this.hubLinkExplicitlyChosen &&
              this.hubLink === "usb" &&
              (this.p4NanoUsbImageAvailable === true || isSimulatedUsbMode())
            ) {
              this.hubLink = "network";
              storeHubLink("network");
            }
          } else {
            this.deviceKind = "timer";
          }
          this.detectSuccessMsg = `Detected ${detected.boardName} (${detected.reason}).`;
        }
      } else {
        const simPort = await pickUsbPort({ showAllPorts: this.showAllPorts, transport: "usb" });
        const existingSlot = usbPool.findOwnerOfPort(simPort);
        const snap =
          existingSlot && existingSlot.connected
            ? await existingSlot.readSnapshot().catch(() => null)
            : await readIdentityOverWebSerial(simPort as unknown as WebSerialPort, 350).catch(() => null);
        if (isPoeMode) {
          const spec = getTimerBoardSpec("waveshare_p4_nano_wifi6_db");
          this.poeBoardSelection = "waveshare_p4_nano_wifi6_db";
          this.boardSelection = "waveshare_p4_nano_wifi6_db";
          storeBoardSelection("waveshare_p4_nano_wifi6_db");
          this.detectSuccessMsg = `Detected ${spec.name}.`;
        } else {
          const simBoard: TimerBoard =
            snap?.status?.board === "waveshare_c5_zero" ||
            snap?.status?.board === "waveshare_c5_wifi6_kit" ||
            snap?.status?.board === "waveshare_c5_mini_kit" ||
            snap?.status?.board === "waveshare_c5_pico" ||
            snap?.status?.board === "waveshare_p4_nano_wifi6_db"
              ? snap.status.board
              : "xiao_c5";
          const spec = getTimerBoardSpec(simBoard);
          this.boardSelection = simBoard;
          storeBoardSelection(simBoard);
          this.deviceKind = simBoard === "waveshare_p4_nano_wifi6_db" ? "poe_timer" : "timer";
          if (simBoard === "waveshare_p4_nano_wifi6_db") {
            this.poeBoardSelection = "waveshare_p4_nano_wifi6_db";
          }
          this.detectSuccessMsg = `Detected ${spec.name}.`;
        }
      }
    } catch (err) {
      if (isUnknownEspBoardError(err)) {
        this.errorMsg = null;
        this.showUndetectedBoardModal();
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (!/No port selected|aborted|cancelled/i.test(msg)) {
        this.errorMsg = msg;
      }
    } finally {
      this.detectingBoard = false;
      this.slideDir = "none";
      this.render();
    }
  }

  private getModalMountParent(): HTMLElement {
    const rootNode = this.el.getRootNode();
    return rootNode instanceof ShadowRoot
      ? rootNode.querySelector<HTMLElement>(".docs-flasher-theme-root") ?? document.body
      : document.body;
  }

  /**
   * Prompts the user at flash time when `Auto-detect` discovers a board with two physical antennas
   * (`Waveshare ESP32-C5-Zero`: onboard ceramic vs external U.FL / IPEX-1), defaulting to `ceramic`.
   * Uses the standard `.slaprf-modal-backdrop` + `.slaprf-modal.card` structure and updates selection
   * in place so touch / mobile view gestures never lose their DOM target.
   */
  private promptDualAntennaChoice(boardName: string): Promise<AntennaMode> {
    const mountParent = this.getModalMountParent();

    return new Promise<AntennaMode>((resolve, reject) => {
      let selected: AntennaMode = "ceramic";
      const backdrop = document.createElement("div");
      backdrop.className = "slaprf-modal-backdrop";
      backdrop.dataset.antennaPromptModal = "1";
      backdrop.setAttribute("role", "dialog");
      backdrop.setAttribute("aria-modal", "true");
      backdrop.setAttribute("aria-label", "Choose Antenna");

      backdrop.innerHTML = `
        <div class="slaprf-modal card" role="document">
          <div class="slaprf-modal-head">
            <div class="slaprf-modal-title-row">
              <span class="slaprf-modal-icon">${icons.wifi(17)}</span>
              <h3>Choose Antenna</h3>
            </div>
            <button type="button" class="btn btn-ghost btn-xs" data-antenna-prompt-cancel="1" aria-label="Close">
              ${icons.close(15)}
            </button>
          </div>
          <div class="slaprf-modal-body">
            <div class="slaprf-modal-msg">
              <p>Detected <strong>${esc(boardName)}</strong>. This board contains two antennas. Which antenna do you want to use?</p>
            </div>
            <div class="flasher-ant-choice-list" role="radiogroup" aria-label="5.8 GHz antenna">
              <button
                type="button"
                role="radio"
                aria-checked="true"
                class="flasher-ant-choice-row is-selected"
                data-antenna-prompt-pick="ceramic"
              >
                <span class="flasher-ant-choice-radio" aria-hidden="true"></span>
                <span class="flasher-ant-choice-copy">
                  <strong>Onboard Ceramic</strong>
                  <span>Uses the built-in 2.4 / 5 GHz ceramic antenna on the board.</span>
                </span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked="false"
                class="flasher-ant-choice-row"
                data-antenna-prompt-pick="external"
              >
                <span class="flasher-ant-choice-radio" aria-hidden="true"></span>
                <span class="flasher-ant-choice-copy">
                  <strong>External U.FL / IPEX</strong>
                  <span>Uses an external 2.4 / 5 GHz antenna connected to the IPEX-1 socket.</span>
                </span>
              </button>
            </div>
          </div>
          <div class="slaprf-modal-foot">
            <button type="button" class="btn btn-ghost" data-antenna-prompt-cancel="1">Cancel</button>
            <button type="button" class="btn btn-armed" data-antenna-prompt-confirm="1">
              ${icons.check(15)}
              <span>Continue &amp; Flash</span>
            </button>
          </div>
        </div>`;

      const syncSelection = () => {
        backdrop.querySelectorAll<HTMLElement>("[data-antenna-prompt-pick]").forEach((btn) => {
          const isSel = btn.dataset.antennaPromptPick === selected;
          btn.classList.toggle("is-selected", isSel);
          btn.setAttribute("aria-checked", isSel ? "true" : "false");
        });
      };

      const cleanup = () => {
        window.removeEventListener("keydown", onKeyDown, true);
        backdrop.remove();
      };
      const cancel = () => {
        cleanup();
        reject(new Error("Cancelled."));
      };
      const onKeyDown = (ev: KeyboardEvent) => {
        if (ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          cancel();
        }
      };

      backdrop.addEventListener("click", (ev) => {
        const t = ev.target as HTMLElement | null;
        if (!t) return;
        if (t === backdrop || t.closest("[data-antenna-prompt-cancel]")) {
          cancel();
          return;
        }
        const pickBtn = t.closest<HTMLElement>("[data-antenna-prompt-pick]");
        if (pickBtn) {
          selected = pickBtn.dataset.antennaPromptPick === "external" ? "external" : "ceramic";
          syncSelection();
          return;
        }
        if (t.closest("[data-antenna-prompt-confirm]")) {
          cleanup();
          resolve(selected);
        }
      });

      window.addEventListener("keydown", onKeyDown, true);
      mountParent.appendChild(backdrop);
      backdrop.querySelector<HTMLButtonElement>("[data-antenna-prompt-confirm]")?.focus();
    });
  }

  /**
   * Shown when `Auto-detect` connects to an ESP32-C5 board whose exact variant could not be identified,
   * offering a one-click jump back to Step 3 (`Configure Hub` / `Configure Spoke`) to select firmware manually.
   */
  private showUndetectedBoardModal(): void {
    const mountParent = this.getModalMountParent();
    mountParent.querySelectorAll("[data-undetected-board-modal]").forEach((el) => el.remove());

    const backdrop = document.createElement("div");
    backdrop.className = "slaprf-modal-backdrop";
    backdrop.dataset.undetectedBoardModal = "1";
    backdrop.setAttribute("role", "dialog");
    backdrop.setAttribute("aria-modal", "true");
    backdrop.setAttribute("aria-label", "Could Not Auto-Detect Board");

    backdrop.innerHTML = `
      <div class="slaprf-modal card" role="document">
        <div class="slaprf-modal-head">
          <div class="slaprf-modal-title-row">
            <span class="slaprf-modal-icon">${icons.alertTriangle(17)}</span>
            <h3>Could Not Auto-Detect Board</h3>
          </div>
          <button type="button" class="btn btn-ghost btn-xs" data-undetected-close="1" aria-label="Close">
            ${icons.close(15)}
          </button>
        </div>
        <div class="slaprf-modal-body">
          <div class="slaprf-modal-msg">
            <p>SlapRF connected to an ESP32-C5 chip over USB, but could not automatically identify which board model it is.</p>
            <p>Go back to Step 3 and select your board firmware from the <strong>Firmware</strong> dropdown.</p>
          </div>
        </div>
        <div class="slaprf-modal-foot">
          <button type="button" class="btn btn-ghost" data-undetected-close="1">Cancel</button>
          <button type="button" class="btn btn-armed" data-undetected-goto-step3="1">
            <span>Select Firmware in Step 3</span>
            ${icons.chevronRight(15)}
          </button>
        </div>
      </div>`;

    const cleanup = () => {
      window.removeEventListener("keydown", onKeyDown, true);
      backdrop.remove();
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        cleanup();
      }
    };

    backdrop.addEventListener("click", (ev) => {
      const t = ev.target as HTMLElement | null;
      if (!t) return;
      if (t === backdrop || t.closest("[data-undetected-close]")) {
        cleanup();
        return;
      }
      if (t.closest("[data-undetected-goto-step3]")) {
        cleanup();
        this.errorMsg = null;
        if (this.step !== "identity") {
          this.goToStep("identity", "prev");
        }
        window.requestAnimationFrame(() => {
          const sel = this.el.querySelector<HTMLSelectElement>("[data-firmware-board], [data-poe-board]");
          if (sel) openCustomSelect(sel);
        });
      }
    });

    window.addEventListener("keydown", onKeyDown, true);
    mountParent.appendChild(backdrop);
    backdrop.querySelector<HTMLButtonElement>("[data-undetected-goto-step3]")?.focus();
  }

  /** Next spoke name (T1–T6) not already used by a detected timer or one flashed this session. */
  private suggestSpokeLabel(): string {
    const taken = new Set<string>();
    for (const d of this.store.detectedTimers) {
      if (!d.isHub && d.timerLabel) taken.add(d.timerLabel.trim().toUpperCase());
    }
    for (const key of this.flashedNodes) {
      if (key.startsWith("spoke:")) taken.add(key.slice(6));
    }
    for (let n = 1; n <= 6; n++) {
      if (!taken.has(`T${n}`)) return `T${n}`;
    }
    return "T1";
  }

  public applyReadout(info: TimerReadout): void {
    recordKnownTimerReadout(info);
    if (this.busy) return;
    const isP4Nano = info.status?.board === "waveshare_p4_nano_wifi6_db";
    this.deviceKind = isP4Nano ? "poe_timer" : "timer";
    if (isP4Nano) {
      this.poeBoardSelection = "waveshare_p4_nano_wifi6_db";
    }
    this.timerRole = info.role;
    this.timerLabel = this.normalizeLabelForRole(info.timerLabel || "", info.role);
    if (
      info.status?.board === "waveshare_c5_zero" ||
      info.status?.board === "waveshare_c5_wifi6_kit" ||
      info.status?.board === "waveshare_c5_mini_kit" ||
      info.status?.board === "waveshare_c5_pico" ||
      info.status?.board === "waveshare_p4_nano_wifi6_db"
    ) {
      this.boardSelection = info.status.board;
      storeBoardSelection(this.boardSelection);
    } else if (info.status && !info.status.board) {
      this.boardSelection = "xiao_c5";
      storeBoardSelection(this.boardSelection);
    }
    const readAnt = info.status?.ant ?? info.antennaMode;
    if (readAnt === "external" || readAnt === "ceramic") {
      this.antennaMode = readAnt;
      storeAntennaMode(readAnt);
    }
    if (info.role === "hub" && (info.wifiMode === "ap" || info.wifiMode === "sta")) {
      this.wifiMode = info.wifiMode;
    }
    if (info.role === "hub" && typeof info.wifiSsid === "string" && info.wifiSsid.trim()) {
      this.wifiSsid = info.wifiSsid.trim();
    }
    if (info.role === "hub" && typeof info.wifiPass === "string" && info.wifiPass.length >= 8) {
      this.wifiPass = info.wifiPass;
    }
    this.slideDir = "none";
    this.render();
  }

  /** Re-reads stored antenna and Hub link preferences while keeping Firmware on `Auto-detect` by default. */
  public syncStoredPrefs(): void {
    if (this.busy) return;
    this.antennaMode = loadStoredAntenna();
    const docBoard = typeof document !== "undefined" ? document.documentElement?.dataset?.docBoard : undefined;
    this.poeBoardSelection = "auto";
    this.p4BridgeDetected = false;
    this.s3PoeDetected = false;
    this.showOtherBoards = false;
    this.deviceCarouselPage = 0;
    if (docBoard === "waveshare_p4_nano_wifi6_db") {
      this.deviceKind = "poe_timer";
      this.boardSelection = "waveshare_p4_nano_wifi6_db";
      const storedLink = loadStoredHubLink();
      this.hubLink = storedLink === "usb" && !this.hubLinkExplicitlyChosen ? "network" : storedLink;
    } else {
      this.deviceKind = "timer";
      this.boardSelection = "auto";
      const storedLink = loadStoredHubLink();
      this.hubLink = storedLink === "network" ? "usb" : storedLink;
    }
    this.slideDir = "none";
    this.render();
  }

  /** Pre-selects a board role ("hub" | "spoke" | "poe_timer" | "poe_bridge") when launched from contextual docs buttons. */
  public selectRole(nextRole: "hub" | "spoke" | "poe_timer" | "poe_bridge"): void {
    if (this.busy) return;
    if (nextRole === "poe_bridge") {
      this.deviceKind = "poe_bridge";
      this.timerLabel = "PoE Bridge";
      this.step = "flash";
    } else if (nextRole === "poe_timer") {
      this.deviceKind = "poe_timer";
      this.poeBoardSelection = "auto";
      this.p4BridgeDetected = false;
      this.s3PoeDetected = false;
    this.p4BridgeDetected = false;
    this.s3PoeDetected = false;
      this.boardSelection = "waveshare_p4_nano_wifi6_db";
      this.timerRole = "hub";
      this.hubLink = "network";
      this.timerLabel = "H1";
      this.step = "identity";
    } else {
      if (this.deviceKind === "poe_bridge") {
        this.deviceKind = "timer";
      }
      this.timerRole = nextRole;
      if (
        nextRole === "spoke" &&
        (this.poeBoardSelection === "p4_poe_bridge" || this.poeBoardSelection === "s3_eth_poe_bridge")
      ) {
        this.poeBoardSelection = "auto";
    this.p4BridgeDetected = false;
    this.s3PoeDetected = false;
    this.showOtherBoards = false;
    this.deviceCarouselPage = 0;
      }
      this.timerLabel = nextRole === "hub" ? "H1" : this.suggestSpokeLabel();
      this.step = "device";
    }
    this.errorMsg = null;
    this.detectSuccessMsg = null;
    this.lastSuccessMsg = null;
    this.progress = null;
    this.slideDir = "none";
    this.render();
  }

  /**
   * Non-interactive remote board auto-detection driven by MCP (`POST /v1/firmware:detect`)
   * inside the open `#/flasher` UI tab. Updates the wizard's Firmware dropdown and status banner live on screen.
   */
  public async runRemoteDetect(rawPortName?: string): Promise<Record<string, unknown>> {
    if (this.busy || this.detectingBoard) {
      throw new Error("Flasher UI is currently busy with another operation.");
    }
    this.deviceKind = "timer";
    this.step = "identity";
    this.detectingBoard = true;
    this.errorMsg = null;
    this.detectSuccessMsg = null;
    this.lastSuccessMsg = null;
    this.slideDir = "none";
    this.render();

    try {
      const { port, portName } = await resolveFlasherSerialPort(rawPortName, false);
      const detected = await detectTimerBoardWithWebSerial(Promise.resolve(port));
      this.boardSelection = detected.board;
      storeBoardSelection(detected.board);
      this.detectSuccessMsg = `Detected ${detected.boardName} (${detected.reason}).`;
      return {
        ok: true,
        portName,
        detectedBoard: detected,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.errorMsg = msg;
      throw err instanceof Error ? err : new Error(msg);
    } finally {
      this.detectingBoard = false;
      this.slideDir = "none";
      this.render();
    }
  }

  /**
   * Non-interactive remote firmware flash driven by MCP (`POST /v1/firmware:flash`)
   * inside the open `#/flasher` UI tab. Switches the wizard to Step 4 (`Ready to flash`),
   * renders live `0% -> 100%` progress bars on screen via `esptool-js`, and returns the verified readout.
   */
  public async runRemoteFlash(params: {
    portName?: string;
    target?: string;
    board?: string;
    role?: string;
    hubLink?: string;
    timerLabel?: string;
    keepFingerprint?: boolean;
    fingerprint?: string;
    antennaMode?: string;
    wifiMode?: string;
    wifiSsid?: string;
    wifiPass?: string;
  }): Promise<Record<string, unknown>> {
    if (this.busy || this.detectingBoard) {
      throw new Error("Flasher UI is currently busy with another operation.");
    }
    const rawTarget = (params.target || "").trim().toLowerCase();
    const isBridgeTarget = rawTarget === "p4_poe_bridge" || rawTarget === "s3_eth_poe_bridge" || rawTarget === "poe_bridge";

    if (isBridgeTarget) {
      this.deviceKind = "poe_bridge";
      this.timerLabel = "PoE Bridge";
      this.step = "flash";
      this.busy = true;
      this.errorMsg = null;
      this.lastSuccessMsg = null;
      this.slideDir = "none";
      this.progress = {
        stage: "connecting",
        percent: 1,
        detail: "Preparing PoE Bridge USB serial port…",
      };
      this.render();

      const onProgress = (p: FlashProgress) => {
        this.progress = p;
        this.slideDir = "none";
        if (!this.updateProgressInPlace("PoE Bridge")) {
          this.render();
        }
      };

      try {
        const { port, portName } = await resolveFlasherSerialPort(params.portName, true);
        let explicitBytes: Uint8Array | null = null;
        if (rawTarget === "s3_eth_poe_bridge") {
          explicitBytes = (await fetchPoeBridgeFirmwareBin("esp32s3")).bytes;
        } else if (rawTarget === "p4_poe_bridge") {
          explicitBytes = (await fetchPoeBridgeFirmwareBin("esp32p4")).bytes;
        }
        const verified = await flashPoeBridgeWithEsptool(port, explicitBytes, onProgress);
        this.flashedNodes.add("poe_bridge");
        const ipPart = verified?.ip && verified.ip !== "0.0.0.0" ? ` · IP ${verified.ip}:5480` : "";
        this.lastSuccessMsg = verified
          ? `PoE Bridge flashed (${verified.board} · ${verified.fw}${ipPart}). Connect over Ethernet on Network → SlapRF (Network).`
          : "PoE Bridge flashed. Connect your Hub and PoE Ethernet cable, then connect on Network → SlapRF (Network).";
        return {
          ok: true,
          portName,
          target: verified?.board && /S3/i.test(verified.board) ? "s3_eth_poe_bridge" : "p4_poe_bridge",
          verified,
          message: this.lastSuccessMsg,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.errorMsg = msg;
        throw err instanceof Error ? err : new Error(msg);
      } finally {
        this.busy = false;
        this.progress = null;
        this.slideDir = "none";
        this.render();
      }
    }

    const nextRole: "hub" | "spoke" = (params.role || "").trim().toLowerCase() === "spoke" ? "spoke" : "hub";
    const rawHubLink = (params.hubLink || "").trim().toLowerCase();
    const nextLink: HubLink =
      nextRole === "hub" &&
      (rawHubLink === "network" || rawHubLink === "eth" || rawHubLink === "ethernet" || rawHubLink === "poe")
        ? "network"
        : nextRole === "hub" &&
            (rawHubLink === "wifi" || rawHubLink === "wi-fi" || rawHubLink === "wifi_ap" || rawHubLink === "slaprf_wifi")
          ? "wifi"
          : nextRole === "hub" && (rawHubLink === "ble" || rawHubLink === "bluetooth")
            ? "ble"
            : "usb";
    const rawBoard = (params.board || "").trim().toLowerCase();
    const parsedBoard: BoardSelection =
      rawBoard === "xiao_c5" ||
      rawBoard === "waveshare_c5_zero" ||
      rawBoard === "waveshare_c5_wifi6_kit" ||
      rawBoard === "waveshare_c5_mini_kit" ||
      rawBoard === "waveshare_c5_pico" ||
      rawBoard === "waveshare_p4_nano_wifi6_db"
        ? rawBoard
        : "auto";
    const explicitFP = /^[0-9a-f]{8}$/i.test((params.fingerprint || "").trim())
      ? params.fingerprint!.trim().toUpperCase()
      : undefined;
    const rawAnt = (params.antennaMode || "").trim().toLowerCase();
    const explicitAnt: AntennaMode | undefined =
      rawAnt === "external" || rawAnt === "ufl" || rawAnt === "ipex"
        ? "external"
        : rawAnt === "onboard" || rawAnt === "ceramic"
          ? "ceramic"
          : undefined;

    const isP4Target = parsedBoard === "waveshare_p4_nano_wifi6_db" || nextLink === "network";
    this.deviceKind = isP4Target ? "poe_timer" : "timer";
    this.timerRole = nextRole;
    this.hubLink = nextLink;
    this.boardSelection = isP4Target && parsedBoard === "auto" ? "waveshare_p4_nano_wifi6_db" : parsedBoard;
    if (explicitAnt) {
      this.antennaMode = explicitAnt;
      storeAntennaMode(explicitAnt);
    }
    const rawWifiMode = (params.wifiMode || "").trim().toLowerCase();
    const remoteWifiMode: "ap" | "sta" =
      rawWifiMode === "sta" || rawWifiMode === "station" || rawWifiMode === "join" ? "sta" : "ap";
    const remoteWifiSsid = nextRole === "hub" && nextLink === "wifi" ? (params.wifiSsid ?? "").trim() : "";
    const ssidErr = nextRole === "hub" && nextLink === "wifi" ? this.validateWifiSsid(remoteWifiSsid, remoteWifiMode) : null;
    if (ssidErr) {
      throw new Error(ssidErr);
    }
    if (params.wifiMode !== undefined) {
      this.wifiMode = remoteWifiMode;
    }
    if (params.wifiSsid !== undefined) {
      this.wifiSsid = remoteWifiSsid;
    }
    const remoteWifiPass = nextRole === "hub" && nextLink === "wifi" ? params.wifiPass ?? "" : "";
    const passErr = this.validateWifiPassword(remoteWifiPass);
    if (passErr) {
      throw new Error(passErr);
    }
    if (params.wifiPass !== undefined) {
      this.wifiPass = remoteWifiPass;
    }
    const cleanLabel = this.normalizeLabelForRole(
      (params.timerLabel || "").trim() || (nextRole === "hub" ? "H1" : this.suggestSpokeLabel()),
      nextRole
    );
    this.timerLabel = cleanLabel;
    this.keepFingerprint = explicitFP ? false : params.keepFingerprint !== false;
    this.step = "flash";
    this.busy = true;
    this.errorMsg = null;
    this.lastSuccessMsg = null;
    this.slideDir = "none";
    this.progress = {
      stage: "connecting",
      percent: 1,
      detail: `Preparing USB port to flash ${cleanLabel}…`,
    };
    this.render();

    const bleHub = this.role === "hub" && nextLink === "ble";
    const wifiHub = this.role === "hub" && nextLink === "wifi";
    const netHub = this.role === "hub" && nextLink === "network";
    const label = `${
      this.role === "hub"
        ? netHub
          ? "PoE / Network Hub"
          : wifiHub
            ? "Wi-Fi Hub"
            : bleHub
              ? "Bluetooth Hub"
              : "Hub"
        : "Spoke"
    } "${cleanLabel}"`;
    const onProgress = (p: FlashProgress) => {
      this.progress = p;
      this.slideDir = "none";
      if (!this.updateProgressInPlace(cleanLabel)) {
        this.render();
      }
    };

    try {
      const { port: flashedPort, portName } = await resolveFlasherSerialPort(params.portName, false);
      let autoDetectedLabel = "";
      let resolvedBoardId: TimerBoard = this.resolvedBoard;
      let resolvedLink: HubLink = "usb";

      const written =
        this.boardSelection === "auto"
          ? await flashXiaoC5WithEsptool(
              flashedPort,
              async (detected, existing) => {
                const targetBoard = detected.board;
                resolvedBoardId = targetBoard;
                autoDetectedLabel = detected.boardName;
                const targetSpec = getTimerBoardSpec(targetBoard);
                if (this.role === "hub" && this.hubLink === "network" && !targetSpec.supportsNetwork) {
                  throw new Error(
                    `${detected.boardName} does not have an onboard Ethernet port. Choose USB, Bluetooth, or Wi-Fi in Step 3, or connect a Waveshare ESP32-P4-NANO-WIFI6-DB.`
                  );
                }
                if (this.role === "hub" && this.hubLink === "wifi" && !targetSpec.wifiImageName) {
                  throw new Error(
                    `Wi-Fi firmware is not available for ${detected.boardName} in this build.`
                  );
                }
                const targetBleOk = this.bleImageAvailableForBoard(targetBoard);
                const targetWifiOk = this.wifiImageAvailableForBoard(targetBoard);
                const targetLink: HubLink =
                  this.role === "hub" && this.hubLink === "network" && Boolean(targetSpec.supportsNetwork)
                    ? "network"
                    : this.role === "hub" && this.hubLink === "wifi" && targetWifiOk !== false
                      ? "wifi"
                      : this.role === "hub" && this.hubLink === "ble" && targetBleOk !== false
                        ? "ble"
                        : "usb";
                resolvedLink = targetLink;
                let targetAnt: AntennaMode = "ceramic";
                if (targetSpec.hasAntennaSwitch) {
                  const existingAnt = existing?.status?.ant ?? existing?.antennaMode;
                  targetAnt =
                    explicitAnt ?? (existingAnt === "external" ? "external" : this.antennaMode === "external" ? "external" : "ceramic");
                  this.antennaMode = targetAnt;
                  storeAntennaMode(targetAnt);
                }
                onProgress({
                  stage: "bootloader",
                  percent: 13,
                  detail: `Preparing ${detected.boardName} firmware image…`,
                });
                const { bytes } = await this.api.fetchFirmwareImage(
                  this.role,
                  cleanLabel,
                  explicitFP,
                  targetLink,
                  targetBoard,
                  targetAnt,
                  targetLink === "wifi" ? remoteWifiPass || undefined : undefined,
                  targetLink === "wifi" ? remoteWifiSsid || undefined : undefined,
                  targetLink === "wifi" ? remoteWifiMode : undefined
                );
                return { bytes, boardName: detected.boardName };
              },
              label,
              onProgress,
              this.keepFingerprint,
              true
            )
          : await flashXiaoC5WithEsptool(
              flashedPort,
              async (detected) => {
                const explicitBoard = this.boardSelection as TimerBoard;
                resolvedBoardId = explicitBoard;
                const explicitSpec = getTimerBoardSpec(explicitBoard);
                if (explicitBoard === "waveshare_p4_nano_wifi6_db" && detected.board !== "waveshare_p4_nano_wifi6_db") {
                  throw new Error(
                    `Connected board is ${detected.boardName} (ESP32-C5), which cannot run Waveshare ESP32-P4-NANO-WIFI6-DB firmware. Select Auto-detect or ${detected.boardName} in Step 3.`
                  );
                }
                if (explicitBoard !== "waveshare_p4_nano_wifi6_db" && detected.board === "waveshare_p4_nano_wifi6_db") {
                  throw new Error(
                    "Connected board is Waveshare ESP32-P4-NANO-WIFI6-DB, which requires its dual-chip P4+C5 firmware. Select Auto-detect or Waveshare ESP32-P4-NANO-WIFI6-DB in Step 3."
                  );
                }
                if (explicitBoard === "waveshare_c5_wifi6_kit" && detected.flashMB > 0 && detected.flashMB < 16) {
                  throw new Error(
                    `Connected board has ${detected.flashMB} MB flash (${detected.boardName}), which cannot run Waveshare ESP32-C5-WIFI6-KIT (16 MB) firmware.`
                  );
                }
                if (this.role === "hub" && this.hubLink === "wifi" && !explicitSpec.wifiImageName) {
                  throw new Error(
                    `Wi-Fi firmware is not available for ${explicitSpec.name} in this build.`
                  );
                }
                const targetLink: HubLink =
                  this.role === "hub" && this.hubLink === "network" && Boolean(explicitSpec.supportsNetwork)
                    ? "network"
                    : this.role === "hub" && this.hubLink === "wifi" && this.wifiImageAvailableForBoard(explicitBoard) !== false
                      ? "wifi"
                      : this.role === "hub" && this.hubLink === "ble" && this.bleImageAvailableForBoard(explicitBoard) !== false
                        ? "ble"
                        : "usb";
                resolvedLink = targetLink;
                onProgress({
                  stage: "bootloader",
                  percent: 13,
                  detail: `Preparing ${detected.boardName} firmware image…`,
                });
                const { bytes } = await this.api.fetchFirmwareImage(
                  this.role,
                  cleanLabel,
                  explicitFP,
                  targetLink,
                  explicitBoard,
                  explicitAnt ?? this.effectiveAntennaMode,
                  targetLink === "wifi" ? remoteWifiPass || undefined : undefined,
                  targetLink === "wifi" ? remoteWifiSsid || undefined : undefined,
                  targetLink === "wifi" ? remoteWifiMode : undefined
                );
                return { bytes, boardName: explicitSpec.name };
              },
              label,
              onProgress,
              this.keepFingerprint
            );

      if (written) {
        recordKnownTimerReadout(written);
        this.onReadout?.(written);
      }
      if (!this.store.simulatorRunning) {
        await this.api.provisionTimer(this.role, cleanLabel, written?.fingerprint ?? "");
      }
      this.flashedNodes.add(this.role === "hub" ? "hub" : `spoke:${cleanLabel.toUpperCase()}`);
      this.flashedNodes.add(this.deviceKind === "poe_timer" ? `dev:poe:${this.role}:${cleanLabel.toUpperCase()}` : `dev:c5:${this.role}:${cleanLabel.toUpperCase()}`);

      const flashedBleHub = this.role === "hub" && resolvedLink === "ble";
      const flashedWifiHub = this.role === "hub" && resolvedLink === "wifi";
      const flashedNetHub = this.role === "hub" && resolvedLink === "network";
      let autoConnectedHub = false;
      if (
        this.role === "hub" &&
        !flashedBleHub &&
        !flashedWifiHub &&
        !flashedNetHub &&
        !this.store.simulatorRunning &&
        capabilitiesSnapshot().portable &&
        isBackendRawWebSerialPort(flashedPort) &&
        !usbPool.slots.some((s) => s.connected)
      ) {
        const slot0 = usbPool.slots[0];
        if (slot0) {
          await slot0
            .connectWithPort(createBackendPortHandle(flashedPort.portName), false, 2400)
            .catch(() => undefined);
          autoConnectedHub = slot0.connected;
        }
      }

      const fpNote = written?.fingerprintKept
        ? `kept its fingerprint ${written.fingerprint}`
        : `got new fingerprint ${written?.fingerprint ?? ""}`;
      const verified = written?.verified;
      const verifyNote = verified
        ? ` Read back OK: ${verified.timerLabel || cleanLabel} · ${verified.role === "hub" ? "Hub" : "Spoke"} · ${verified.firmwareVersion}.`
        : " The board did not answer the readback yet.";
      const ssidSuffix = (written?.fingerprint || "").slice(-4).toUpperCase();
      const wifiSsid =
        remoteWifiSsid || (ssidSuffix.length === 4 ? `SlapRF-${cleanLabel}-${ssidSuffix}` : `SlapRF-${cleanLabel}-xxxx`);
      const readyNote = autoConnectedHub
        ? " Hub H1 is now connected over USB and ready to time laps."
        : flashedNetHub
          ? " Connect the RJ45 Ethernet cable and select Network -> SlapRF (Network)."
          : flashedBleHub
            ? " Connect to it from the SlapRF app over Bluetooth."
            : flashedWifiHub
              ? ` Join Wi-Fi network "${wifiSsid}", then connect in SlapRF (Wi-Fi).`
              : "";
      const autoPrefix = autoDetectedLabel ? `Auto-detected ${autoDetectedLabel} · ` : "";
      this.lastSuccessMsg = `${autoPrefix}${label} flashed (${fpNote}).${verifyNote}${readyNote}`;

      return {
        ok: true,
        portName,
        target: "timer",
        board: resolvedBoardId,
        role: this.role,
        hubLink: resolvedLink,
        timerLabel: cleanLabel,
        fingerprint: written?.fingerprint ?? "",
        fingerprintKept: Boolean(written?.fingerprintKept),
        firmwareVersion: written?.firmwareVersion || LATEST_FIRMWARE_VERSION,
        detectedBoard: written?.detectedBoard ?? null,
        verified: verified ?? null,
        autoConnectedHub,
        message: this.lastSuccessMsg,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.errorMsg = msg;
      throw err instanceof Error ? err : new Error(msg);
    } finally {
      this.busy = false;
      this.progress = null;
      this.slideDir = "none";
      this.render();
    }
  }

  private async flashUsb(): Promise<void> {
    if (!this.validateIdentityStep()) {
      return;
    }
    if (this.role === "poe_bridge") {
      await this.flashPoeBridge();
      return;
    }
    if (this.isPoeBridgeBoardSelected) {
      await this.flashPoeBridge(this.isS3BridgeSelected ? "esp32s3" : "esp32p4");
      return;
    }
    const cleanLabel = this.timerLabel.trim();
    const bleHub = this.role === "hub" && this.effectiveHubLink === "ble";
    const wifiHub = this.role === "hub" && this.effectiveHubLink === "wifi";
    const netHub = this.role === "hub" && this.effectiveHubLink === "network";
    const label = `${
      this.role === "hub"
        ? netHub
          ? "PoE / Network Hub"
          : wifiHub
            ? "Wi-Fi Hub"
            : bleHub
              ? "Bluetooth Hub"
              : "Hub"
        : "Spoke"
    } "${cleanLabel}"`;
    const useEsptool = flasherUsesWebSerial();
    const isPoeAuto = this.deviceKind === "poe_timer" && this.poeBoardSelection === "auto";
    // Acquire the WebSerial port synchronously inside the click handler before re-rendering DOM.
    const pendingPortPromise = useEsptool
      ? this.deviceKind === "poe_timer"
        ? acquirePoeBridgeSerialPort()
        : acquireEspSerialPort()
      : null;

    this.busy = true;
    this.errorMsg = null;
    this.lastSuccessMsg = null;
    this.slideDir = "none";
    this.progress = {
      stage: "connecting",
      percent: 1,
      detail: isPoeAuto
        ? "Select the ESP32-P4 USB-C port to auto-detect and flash…"
        : this.deviceKind === "timer" && this.boardSelection === "auto"
          ? "Select the ESP32-C5 USB port to auto-detect and flash…"
          : `Select the ${this.selectedBoardSpec.shortName} USB port to flash…`,
    };
    this.render();

    const onProgress = (p: FlashProgress) => {
      this.progress = p;
      this.slideDir = "none";
      if (!this.updateProgressInPlace(cleanLabel)) {
        this.render();
      }
    };

    try {
      let written: TimerReadout | null;
      let flashedPort: WebSerialPort | null = null;
      let autoDetectedLabel = "";
      let resolvedLink: HubLink = this.effectiveHubLink;
      if (useEsptool && pendingPortPromise) {
        flashedPort = await pendingPortPromise;
        if (isPoeAuto) {
          const outcome = await flashAutoPoeDeviceWithEsptool(
            flashedPort,
            async () => {
              resolvedLink = this.effectiveHubLink;
              const { bytes } = await this.api.fetchFirmwareImage(
                this.role,
                cleanLabel,
                undefined,
                resolvedLink,
                "waveshare_p4_nano_wifi6_db",
                "ceramic",
                resolvedLink === "wifi" ? this.wifiPass || undefined : undefined,
                resolvedLink === "wifi" ? this.wifiSsid.trim() || undefined : undefined,
                resolvedLink === "wifi" ? this.wifiMode : undefined
              );
              return { bytes, label };
            },
            onProgress,
            this.keepFingerprint,
            this.timerRole === "hub"
          );
          if (outcome.kind === "poe_bridge") {
            this.poeBoardSelection = outcome.detectedPoe.poeBoard;
            if (outcome.detectedPoe.poeBoard === "p4_poe_bridge") {
              this.deviceKind = "p4_board";
              this.showOtherBoards = true;
              this.deviceCarouselPage = 1;
              this.p4BridgeDetected = true;
            } else if (outcome.detectedPoe.poeBoard === "s3_eth_poe_bridge") {
              this.deviceKind = "s3_board";
              this.showOtherBoards = true;
              this.deviceCarouselPage = 1;
              this.s3PoeDetected = true;
            }
            this.flashedNodes.add("poe_bridge");
            this.flashedNodes.add(`dev:poe:bridge:${outcome.detectedPoe.poeBoard}`);
            const verifiedBridge = outcome.verified;
            const isS3Bridge =
              outcome.detectedPoe.poeBoard === "s3_eth_poe_bridge" ||
              Boolean(verifiedBridge?.board && /S3/i.test(verifiedBridge.board));
            const ipPart = verifiedBridge?.ip && verifiedBridge.ip !== "0.0.0.0" ? ` · IP ${verifiedBridge.ip}:5480` : "";
            const usbPart = verifiedBridge?.usbConnected
              ? isS3Bridge
                ? " · UART Hub attached"
                : ` · USB-A attached (${verifiedBridge.usbVid}:${verifiedBridge.usbPid})`
              : "";
            this.lastSuccessMsg = verifiedBridge
              ? `Auto-detected ${outcome.detectedPoe.boardName} · PoE Bridge flashed (${verifiedBridge.board} · ${verifiedBridge.fw}${ipPart}${usbPart}). Connect over Ethernet on Network → SlapRF (Network).`
              : `Auto-detected ${outcome.detectedPoe.boardName} · PoE Bridge flashed. Connect your Hub and PoE Ethernet cable, then connect on Network → SlapRF (Network).`;
            return;
          }
          autoDetectedLabel = outcome.detectedPoe.boardName;
          written = outcome.result;
        } else {
          const effectiveBoardSel: BoardSelection =
            this.deviceKind === "poe_timer" ? "waveshare_p4_nano_wifi6_db" : this.boardSelection;
          if (effectiveBoardSel === "auto") {
            written = await flashXiaoC5WithEsptool(
              flashedPort,
              async (detected) => {
                const targetBoard = detected.board;
                if (this.deviceKind === "timer" && targetBoard === "waveshare_p4_nano_wifi6_db") {
                  throw new Error(
                    "Connected board is Waveshare ESP32-P4-NANO-WIFI6-DB (ESP32-P4 + C5). Go back to Step 2 and select P4 + C5 Board."
                  );
                }
                autoDetectedLabel = detected.boardName;
                const targetSpec = getTimerBoardSpec(targetBoard);
                if (this.role === "hub" && this.hubLink === "network" && !targetSpec.supportsNetwork) {
                  throw new Error(
                    `${detected.boardName} does not have an onboard Ethernet port. Choose USB, Bluetooth, or Wi-Fi in Step 3, or connect a Waveshare ESP32-P4-NANO-WIFI6-DB.`
                  );
                }
                if (this.role === "hub" && this.hubLink === "wifi" && !targetSpec.wifiImageName) {
                  throw new Error(
                    `Wi-Fi firmware is not available for ${detected.boardName} in this build.`
                  );
                }
                const targetBleOk = this.bleImageAvailableForBoard(targetBoard);
                const targetWifiOk = this.wifiImageAvailableForBoard(targetBoard);
                const targetLink: HubLink =
                  this.role === "hub" && this.hubLink === "network" && Boolean(targetSpec.supportsNetwork)
                    ? "network"
                    : this.role === "hub" && this.hubLink === "wifi" && targetWifiOk === true
                      ? "wifi"
                      : this.role === "hub" && this.hubLink === "ble" && targetBleOk === true
                        ? "ble"
                        : "usb";
                resolvedLink = targetLink;
                let targetAnt: AntennaMode = "ceramic";
                if (targetSpec.hasAntennaSwitch) {
                  onProgress({
                    stage: "bootloader",
                    percent: 13,
                    detail: `Detected ${detected.boardName} · waiting for antenna choice…`,
                  });
                  targetAnt = await this.promptDualAntennaChoice(detected.boardName);
                  this.antennaMode = targetAnt;
                  storeAntennaMode(targetAnt);
                }
                onProgress({
                  stage: "bootloader",
                  percent: 13,
                  detail: `Preparing ${detected.boardName} firmware image…`,
                });
                const { bytes } = await this.api.fetchFirmwareImage(
                  this.role,
                  cleanLabel,
                  undefined,
                  targetLink,
                  targetBoard,
                  targetAnt,
                  targetLink === "wifi" ? this.wifiPass || undefined : undefined,
                  targetLink === "wifi" ? this.wifiSsid.trim() || undefined : undefined,
                  targetLink === "wifi" ? this.wifiMode : undefined
                );
                return { bytes, boardName: detected.boardName };
              },
              label,
              onProgress,
              this.keepFingerprint,
              true
            );
          } else {
            const explicitBoard = effectiveBoardSel;
            written = await flashXiaoC5WithEsptool(
              flashedPort,
              async (detected) => {
                if (explicitBoard === "waveshare_p4_nano_wifi6_db" && detected.board !== "waveshare_p4_nano_wifi6_db") {
                  throw new Error(
                    `Connected board is ${detected.boardName} (ESP32-C5). Go back to Step 2 and select C5 Board.`
                  );
                }
                if (explicitBoard !== "waveshare_p4_nano_wifi6_db" && detected.board === "waveshare_p4_nano_wifi6_db") {
                  throw new Error(
                    "Connected board is Waveshare ESP32-P4-NANO-WIFI6-DB (ESP32-P4 + C5). Go back to Step 2 and select P4 + C5 Board."
                  );
                }
                if (explicitBoard === "waveshare_c5_wifi6_kit" && detected.flashMB > 0 && detected.flashMB < 16) {
                  throw new Error(
                    `Connected board has ${detected.flashMB} MB flash (${detected.boardName}), which cannot run Waveshare ESP32-C5-WIFI6-KIT (16 MB) firmware. Select Auto-detect or ${detected.boardName} in Step 3.`
                  );
                }
                resolvedLink = this.effectiveHubLink;
                onProgress({
                  stage: "bootloader",
                  percent: 13,
                  detail: `Preparing ${detected.boardName} firmware image…`,
                });
                const { bytes } = await this.api.fetchFirmwareImage(
                  this.role,
                  cleanLabel,
                  undefined,
                  resolvedLink,
                  explicitBoard,
                  this.effectiveAntennaMode,
                  resolvedLink === "wifi" ? this.wifiPass || undefined : undefined,
                  resolvedLink === "wifi" ? this.wifiSsid.trim() || undefined : undefined,
                  resolvedLink === "wifi" ? this.wifiMode : undefined
                );
                return { bytes, boardName: getTimerBoardSpec(explicitBoard).name };
              },
              label,
              onProgress,
              this.keepFingerprint
            );
          }
        }
      } else {
        if (!isSimulatedUsbMode()) throw new Error(FLASHER_NEEDS_WEBSERIAL);
        // Simulation / Demo mode: always open the USB device picker so the user chooses which simulated
        // board (such as a newly added Unflashed board or an existing timer) to flash.
        const simPort = await pickUsbPort({
          showAllPorts: this.showAllPorts,
          transport: "usb",
        });
        let simBoard: TimerBoard = this.resolvedBoard;
        let simAnt: AntennaMode = this.effectiveAntennaMode;
        if (this.boardSelection === "auto") {
          const existingSlotForAuto = usbPool.findOwnerOfPort(simPort);
          const snap =
            existingSlotForAuto && existingSlotForAuto.connected
              ? await existingSlotForAuto.readSnapshot().catch(() => null)
              : await readIdentityOverWebSerial(simPort as unknown as WebSerialPort, 350).catch(() => null);
          if (
            snap?.status?.board === "waveshare_c5_zero" ||
            snap?.status?.board === "waveshare_c5_wifi6_kit" ||
            snap?.status?.board === "waveshare_c5_mini_kit" ||
            snap?.status?.board === "waveshare_c5_pico" ||
            snap?.status?.board === "waveshare_p4_nano_wifi6_db"
          ) {
            simBoard = snap.status.board;
          }
          const detectedSimSpec = getTimerBoardSpec(simBoard);
          autoDetectedLabel = detectedSimSpec.name;
          if (detectedSimSpec.hasAntennaSwitch) {
            onProgress({
              stage: "bootloader",
              percent: 13,
              detail: `Detected ${detectedSimSpec.name} · waiting for antenna choice…`,
            });
            simAnt = await this.promptDualAntennaChoice(detectedSimSpec.name);
            this.antennaMode = simAnt;
            storeAntennaMode(simAnt);
          } else {
            simAnt = "ceramic";
          }
        }
        const simBleOk = this.bleImageAvailableForBoard(simBoard);
        const simWifiOk = this.wifiImageAvailableForBoard(simBoard);
        const simLink: HubLink =
          this.role === "hub" && this.hubLink === "network" && boardSupportsNetwork(simBoard)
            ? "network"
            : this.role === "hub" && this.hubLink === "wifi" && simWifiOk === true
              ? "wifi"
              : this.role === "hub" && this.hubLink === "ble" && simBleOk === true
                ? "ble"
                : "usb";
        resolvedLink = simLink;
        onProgress({ stage: "connecting", percent: 1, detail: `Building ${label} firmware image…` });
        const { bytes } = await this.api.fetchFirmwareImage(
          this.role,
          cleanLabel,
          undefined,
          simLink,
          simBoard,
          simAnt,
          simLink === "wifi" ? this.wifiPass || undefined : undefined,
          simLink === "wifi" ? this.wifiSsid.trim() || undefined : undefined,
          simLink === "wifi" ? this.wifiMode : undefined
        );
        const existingSlot = usbPool.findOwnerOfPort(simPort);
        const portOwner =
          existingSlot && existingSlot.connected
            ? {
                takeActivePort: async () => {
                  const p = await existingSlot.releasePortForWrite();
                  if (!p) return null;
                  return {
                    port: p,
                    reopen: (opts?: { expectApp?: boolean }) =>
                      existingSlot.reopenPortAfterFlash(p, opts?.expectApp ?? true),
                  };
                },
              }
            : {
                takeActivePort: async () => ({
                  port: simPort,
                  reopen: async () => undefined,
                }),
              };
        written = await flashXiaoC5OverWebSerial(
          bytes,
          label,
          onProgress,
          this.showAllPorts,
          this.keepFingerprint,
          portOwner
        );
        if (this.store.simulatorRunning) {
          await this.api.refresh();
        }
        const verifiedSim =
          existingSlot && existingSlot.connected
            ? await existingSlot.readSnapshot().catch(() => null)
            : await readIdentityOverWebSerial(simPort as unknown as WebSerialPort, 450).catch(() => null);
        if (verifiedSim && written) {
          written = {
            ...written,
            ...verifiedSim,
            fingerprintKept: written.fingerprintKept,
          };
        }
      }

      if (written) {
        recordKnownTimerReadout(written);
        this.onReadout?.(written);
      }
      if (!this.store.simulatorRunning) {
        await this.api.provisionTimer(this.role, cleanLabel, written?.fingerprint ?? "");
      }
      this.flashedNodes.add(this.role === "hub" ? "hub" : `spoke:${cleanLabel.toUpperCase()}`);
      this.flashedNodes.add(this.deviceKind === "poe_timer" ? `dev:poe:${this.role}:${cleanLabel.toUpperCase()}` : `dev:c5:${this.role}:${cleanLabel.toUpperCase()}`);

      // When flashing Hub H1 on Android or a local SlapRF Server with no Hub connected yet,
      // automatically bring the newly flashed USB Hub online so the user can jump straight to timing laps.
      const flashedBleHub = this.role === "hub" && resolvedLink === "ble";
      const flashedWifiHub = this.role === "hub" && resolvedLink === "wifi";
      const flashedNetHub = this.role === "hub" && resolvedLink === "network";
      let autoConnectedHub = false;
      if (
        this.role === "hub" &&
        !flashedBleHub &&
        !flashedWifiHub &&
        !flashedNetHub &&
        !this.store.simulatorRunning &&
        capabilitiesSnapshot().portable &&
        flashedPort &&
        isBackendRawWebSerialPort(flashedPort) &&
        !usbPool.slots.some((s) => s.connected)
      ) {
        const slot0 = usbPool.slots[0];
        if (slot0) {
          await slot0
            .connectWithPort(createBackendPortHandle(flashedPort.portName), false, 2400)
            .catch(() => undefined);
          autoConnectedHub = slot0.connected;
        }
      }

      const fpNote = written?.fingerprintKept
        ? `kept its fingerprint ${written.fingerprint}`
        : `got new fingerprint ${written?.fingerprint ?? ""}`;
      const verified = useEsptool ? (written as { verified?: TimerReadout | null } | null)?.verified : undefined;
      const verifyNote =
        verified === undefined
          ? ""
          : verified
            ? ` Read back OK: ${verified.timerLabel || cleanLabel} · ${verified.role === "hub" ? "Hub" : "Spoke"} · ${verified.firmwareVersion}.`
            : " The board did not answer the readback; unplug and replug it, then use Reader to check.";
      const ssidSuffix = (written?.fingerprint || "").slice(-4).toUpperCase();
      const wifiSsid =
        this.wifiSsid.trim() ||
        (ssidSuffix.length === 4 ? `SlapRF-${cleanLabel}-${ssidSuffix}` : `SlapRF-${cleanLabel}-xxxx`);
      const readyNote = autoConnectedHub
        ? " Hub H1 is now connected over USB and ready to time laps."
        : flashedNetHub
          ? " Connect the RJ45 Ethernet cable and select Network -> SlapRF (Network)."
          : flashedBleHub
            ? " Connect to it from the SlapRF app over Bluetooth."
            : flashedWifiHub
              ? ` Join Wi-Fi network "${wifiSsid}", then connect in SlapRF (Wi-Fi).`
              : "";
      const autoPrefix = autoDetectedLabel ? `Auto-detected ${autoDetectedLabel} · ` : "";
      this.lastSuccessMsg = `${autoPrefix}${label} flashed (${fpNote}).${verifyNote}${readyNote}`;
    } catch (err) {
      if (isUnknownEspBoardError(err)) {
        this.errorMsg = null;
        this.showUndetectedBoardModal();
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        if (/No port selected|aborted|cancelled/i.test(msg)) {
          this.errorMsg = null;
        } else {
          this.errorMsg = msg;
        }
      }
    } finally {
      this.busy = false;
      this.progress = null;
      this.slideDir = "none";
      this.render();
    }
  }

  private updateProgressInPlace(cleanLabel: string): boolean {
    if (this.step !== "flash" || !this.progress) return false;
    const statusEl = this.el.querySelector<HTMLElement>(".flasher-progress-status");
    const pctEl = this.el.querySelector<HTMLElement>(".flasher-progress-pct");
    const fillEl = this.el.querySelector<HTMLElement>(".flasher-meter .meter-fill");
    const btnTextEl = this.el.querySelector<HTMLElement>(".flasher-btn-flash span:last-child");
    if (!statusEl || !pctEl || !fillEl) return false;
    const pct = Math.max(0, Math.min(100, Math.round(this.progress.percent)));
    statusEl.textContent = this.progress.detail;
    pctEl.textContent = `${pct}%`;
    fillEl.style.width = `${pct}%`;
    if (btnTextEl) {
      btnTextEl.textContent = `Flashing ${cleanLabel}… (${pct}%)`;
    }
    return true;
  }

  private async flashPoeBridge(expectedChip?: PoeBridgeChip): Promise<void> {
    const useEsptool = flasherUsesWebSerial();
    if (!useEsptool && !isSimulatedUsbMode()) {
      this.errorMsg = FLASHER_NEEDS_WEBSERIAL;
      this.render();
      return;
    }
    const pendingPortPromise = useEsptool ? acquirePoeBridgeSerialPort() : null;

    this.busy = true;
    this.errorMsg = null;
    this.lastSuccessMsg = null;
    this.slideDir = "none";
    this.progress = {
      stage: "connecting",
      percent: 1,
      detail: "Select the PoE Bridge USB-C port to flash…",
    };
    this.render();

    const onProgress = (p: FlashProgress) => {
      this.progress = p;
      this.slideDir = "none";
      if (!this.updateProgressInPlace("PoE Bridge")) {
        this.render();
      }
    };

    try {
      if (useEsptool && pendingPortPromise) {
        const port = await pendingPortPromise;
        const explicitBytes = expectedChip ? (await fetchPoeBridgeFirmwareBin(expectedChip)).bytes : null;
        const verified = await flashPoeBridgeWithEsptool(port, explicitBytes, onProgress, expectedChip);
        this.flashedNodes.add("poe_bridge");
        if (this.deviceKind === "poe_timer" || this.deviceKind === "s3_board" || this.deviceKind === "p4_board") {
          this.flashedNodes.add(`dev:poe:bridge:${expectedChip ?? "auto"}`);
        }
        const isS3Bridge = expectedChip === "esp32s3" || Boolean(verified?.board && /S3/i.test(verified.board));
        if (isS3Bridge) {
          this.s3PoeDetected = true;
        }
        const ipPart = verified?.ip && verified.ip !== "0.0.0.0" ? ` · IP ${verified.ip}:5480` : "";
        const usbPart = verified?.usbConnected
          ? isS3Bridge
            ? " · UART Hub attached"
            : ` · USB-A attached (${verified.usbVid}:${verified.usbPid})`
          : "";
        this.lastSuccessMsg = verified
          ? `PoE Bridge flashed (${verified.board} · ${verified.fw}${ipPart}${usbPart}). Connect over Ethernet on Network → SlapRF (Network).`
          : "PoE Bridge flashed. Connect your Hub and PoE Ethernet cable, then connect on Network → SlapRF (Network).";
      } else {
        await fetchPoeBridgeFirmwareBin(expectedChip ?? "esp32p4");
        this.flashedNodes.add("poe_bridge");
        if (this.deviceKind === "poe_timer" || this.deviceKind === "s3_board" || this.deviceKind === "p4_board") {
          this.flashedNodes.add(`dev:poe:bridge:${expectedChip ?? "auto"}`);
        }
        this.lastSuccessMsg = "Simulated PoE Bridge ready on 192.168.1.110:5480.";
      }
    } catch (err) {
      if (isUnknownEspBoardError(err)) {
        this.errorMsg = null;
        this.showUndetectedBoardModal();
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        if (/No port selected|aborted|cancelled/i.test(msg)) {
          this.errorMsg = null;
        } else {
          this.errorMsg = msg;
        }
      }
    } finally {
      this.busy = false;
      this.progress = null;
      this.slideDir = "none";
      this.render();
    }
  }

  private async downloadBin(): Promise<void> {
    if (!this.validateIdentityStep()) {
      return;
    }
    try {
      if (this.role === "poe_bridge" || this.isPoeBridgeBoardSelected) {
        const chip: PoeBridgeChip = this.isS3BridgeSelected ? "esp32s3" : "esp32p4";
        const { bytes, filename } = await fetchPoeBridgeFirmwareBin(chip);
        downloadBinaryFile(filename, "application/octet-stream", bytes);
        return;
      }
      const cleanLabel = this.timerLabel.trim();
      const { bytes, filename } = await this.api.fetchFirmwareImage(
        this.role,
        cleanLabel,
        undefined,
        this.effectiveHubLink,
        this.resolvedBoard,
        this.effectiveAntennaMode,
        this.effectiveHubLink === "wifi" ? this.wifiPass || undefined : undefined,
        this.effectiveHubLink === "wifi" ? this.wifiSsid.trim() || undefined : undefined,
        this.effectiveHubLink === "wifi" ? this.wifiMode : undefined
      );
      downloadBinaryFile(filename, "application/octet-stream", bytes);
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : String(err);
      this.slideDir = "none";
      this.render();
    }
  }

  private renderStepper(): string {
    const steps = this.orderedSteps;
    const currentIndex = steps.findIndex((s) => s.id === this.step);
    const checkSvg = `<svg class="flasher-step-check" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4.5 12.5 9.5 17.5 19.5 7"/></svg>`;

    return `
      <div class="flasher-wizard-stepper" role="tablist" aria-label="Firmware flasher steps">
        ${steps
          .map((s, idx) => {
            const isCurrent = idx === currentIndex;
            const isDone = idx < currentIndex;
            const stateCls = isCurrent ? "is-current" : isDone ? "is-done" : "is-upcoming";
            const badgeInner = isDone
              ? checkSvg
              : `<span class="flasher-step-digit">${idx + 1}</span>`;
            return `
              <button
                type="button"
                class="flasher-step-pill ${stateCls}"
                data-goto-step="${s.id}"
                ${this.busy ? "disabled" : ""}
                aria-current="${isCurrent ? "step" : "false"}"
              >
                <span class="flasher-step-circle">${badgeInner}</span>
                <span class="flasher-step-label-full">${esc(s.title)}</span>
                <span class="flasher-step-label-short">${esc(s.short)}</span>
              </button>`;
          })
          .join(`<span class="flasher-step-divider" aria-hidden="true"></span>`)}
      </div>`;
  }

  /**
   * Smoothly animates Step 2's 2-page device carousel in-place without re-mounting DOM
   * so CSS `transition: transform` slides seamlessly between Page 0 and Page 1.
   */
  private setDeviceCarouselPageInDom(root: HTMLElement, nextPage: 0 | 1): void {
    this.deviceCarouselPage = nextPage;
    const track = root.querySelector<HTMLElement>("[data-device-carousel-track]");
    if (track) {
      track.dataset.carouselPage = String(nextPage);
    }
    const prevBtn = root.querySelector<HTMLButtonElement>('[data-device-carousel-dir="prev"]');
    if (prevBtn) {
      prevBtn.hidden = nextPage === 0;
    }
    const nextBtn = root.querySelector<HTMLButtonElement>('[data-device-carousel-dir="next"]');
    if (nextBtn) {
      nextBtn.hidden = nextPage === 1;
    }
    root.querySelectorAll<HTMLElement>("[data-carousel-page-slot]").forEach((pageEl) => {
      const slot = Number(pageEl.dataset.carouselPageSlot);
      const isOffscreen = slot !== nextPage;
      pageEl.setAttribute("aria-hidden", isOffscreen ? "true" : "false");
      pageEl.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
        if (isOffscreen) b.setAttribute("tabindex", "-1");
        else b.removeAttribute("tabindex");
      });
    });
  }

  /**
   * Step 2: Device picker using spacious 2-column pictorial cards, an optional `Show Other Boards`
   * 2-page carousel for two-board S3 / P4 Ethernet bridges, plus a subtle `Auto-detect` button.
   */
  private renderStepDevice(): string {
    const isTimer = this.deviceKind === "timer";
    const isPoeTimer = this.deviceKind === "poe_timer";
    const isS3Board = this.deviceKind === "s3_board";
    const isP4Board = this.deviceKind === "p4_board";
    const isHubRole = this.timerRole === "hub";
    const carouselActive = isHubRole && this.showOtherBoards;
    const page: 0 | 1 = carouselActive ? this.deviceCarouselPage : 0;
    const flashedC5 = [...this.flashedNodes].filter((k) => k.startsWith("dev:c5:")).length;
    const flashedP4Nano = [...this.flashedNodes].filter((k) => k.startsWith("dev:poe:") && !k.startsWith("dev:poe:bridge:")).length;
    const flashedS3Bridge = this.flashedNodes.has("dev:poe:bridge:s3_eth_poe_bridge") || this.flashedNodes.has("dev:poe:bridge:esp32s3");
    const flashedP4Bridge = this.flashedNodes.has("dev:poe:bridge:p4_poe_bridge") || this.flashedNodes.has("dev:poe:bridge:esp32p4");
    const totalSteps = this.orderedSteps.length;
    const stepNum = Math.max(1, this.orderedSteps.findIndex((s) => s.id === "device") + 1);
    const canAutoDetect = flasherUsesWebSerial() || isSimulatedUsbMode();
    const controlsDisabled = this.busy || this.detectingBoard;

    const page0CardsHtml = `
          <button
            type="button"
            role="radio"
            aria-checked="${isTimer}"
            class="flasher-pictorial-card ${isTimer ? "is-active" : ""}"
            data-pick-device="timer"
            ${page !== 0 ? 'tabindex="-1"' : ""}
            ${controlsDisabled ? "disabled" : ""}
          >
            <div class="flasher-pictorial-head">
              <span class="flasher-pictorial-title">C5 Board</span>
              <span class="badge ${isTimer ? "tone-good" : ""}">${
                flashedC5 > 0 ? `✓ ${flashedC5} flashed` : "ESP32-C5"
              }</span>
            </div>
            <div class="flasher-pictorial-art">
              ${this.renderPictorialDeviceTimer()}
            </div>
            <p class="flasher-pictorial-desc">
              Single-chip ESP32-C5 board (Seeed Studio XIAO ESP32-C5, Waveshare C5-Zero, C5-MINI-KIT, C5-Pico, or C5-WIFI6-KIT).
            </p>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked="${isPoeTimer}"
            class="flasher-pictorial-card ${isPoeTimer ? "is-active" : ""}"
            data-pick-device="poe_timer"
            ${page !== 0 ? 'tabindex="-1"' : ""}
            ${controlsDisabled ? "disabled" : ""}
          >
            <div class="flasher-pictorial-head">
              <span class="flasher-pictorial-title">P4 + C5 Board</span>
              <span class="badge ${isPoeTimer ? "tone-good" : ""}">${
                flashedP4Nano > 0 ? `✓ ${flashedP4Nano} flashed` : "ESP32-P4 + C5"
              }</span>
            </div>
            <div class="flasher-pictorial-art">
              ${this.renderPictorialDevicePoeTimer()}
            </div>
            <p class="flasher-pictorial-desc">
              Dual-chip ESP32-P4 board with built-in RJ45 Ethernet port and onboard ESP32-C5 radio (Waveshare ESP32-P4-NANO-WIFI6-DB).
            </p>
          </button>`;

    const page1CardsHtml = `
          <button
            type="button"
            role="radio"
            aria-checked="${isS3Board}"
            class="flasher-pictorial-card ${isS3Board ? "is-active" : ""}"
            data-pick-device="s3_board"
            ${page !== 1 ? 'tabindex="-1"' : ""}
            ${controlsDisabled ? "disabled" : ""}
          >
            <div class="flasher-pictorial-head">
              <span class="flasher-pictorial-title">S3-ETH Board</span>
              <span class="badge ${isS3Board ? "tone-good" : ""}">${
                flashedS3Bridge ? "✓ Flashed" : "ESP32-S3-ETH"
              }</span>
            </div>
            <div class="flasher-pictorial-art">
              ${this.renderPictorialDeviceS3Board()}
            </div>
            <p class="flasher-pictorial-desc">
              Waveshare ESP32-S3-ETH Ethernet board wired over UART to a separate ESP32-C5 board (FPVGate S3-ETH builds).
            </p>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked="${isP4Board}"
            class="flasher-pictorial-card ${isP4Board ? "is-active" : ""}"
            data-pick-device="p4_board"
            ${page !== 1 ? 'tabindex="-1"' : ""}
            ${controlsDisabled ? "disabled" : ""}
          >
            <div class="flasher-pictorial-head">
              <span class="flasher-pictorial-title">P4-POE-ETH Board</span>
              <span class="badge ${isP4Board ? "tone-good" : ""}">${
                flashedP4Bridge ? "✓ Flashed" : "ESP32-P4-POE-ETH"
              }</span>
            </div>
            <div class="flasher-pictorial-art">
              ${this.renderPictorialDeviceP4BridgeBoard()}
            </div>
            <p class="flasher-pictorial-desc">
              Waveshare ESP32-P4-WIFI6-POE-ETH PoE Ethernet board connected over USB-A to a separate ESP32-C5 board.
            </p>
          </button>`;

    const cardsBlockHtml = carouselActive
      ? `<div class="flasher-device-carousel" role="radiogroup" aria-label="Target device">
          <button
            type="button"
            class="flasher-carousel-chevron is-prev"
            data-device-carousel-dir="prev"
            aria-label="Show primary boards"
            title="Show primary boards"
            ${page === 0 ? "hidden" : ""}
            ${controlsDisabled ? "disabled" : ""}
          >
            ${icons.chevronLeft(16)}
          </button>
          <div class="flasher-device-carousel-viewport">
            <div class="flasher-device-carousel-track" data-device-carousel-track="1" data-carousel-page="${page}">
              <div class="flasher-pictorial-grid flasher-device-carousel-page" data-carousel-page-slot="0" aria-hidden="${page !== 0}">
                ${page0CardsHtml}
              </div>
              <div class="flasher-pictorial-grid flasher-device-carousel-page" data-carousel-page-slot="1" aria-hidden="${page !== 1}">
                ${page1CardsHtml}
              </div>
            </div>
          </div>
          <button
            type="button"
            class="flasher-carousel-chevron is-next"
            data-device-carousel-dir="next"
            aria-label="Show other boards"
            title="Show other boards"
            ${page === 1 ? "hidden" : ""}
            ${controlsDisabled ? "disabled" : ""}
          >
            ${icons.chevronRight(16)}
          </button>
        </div>`
      : `<div class="flasher-pictorial-grid" role="radiogroup" aria-label="Target device">
          ${page0CardsHtml}
        </div>`;

    return `
      <div class="flasher-wizard-body">
        <div class="flasher-wizard-intro">
          <div class="flasher-wizard-head">
            <h3 class="flasher-pane-title">What board are you flashing?</h3>
            <span class="note flasher-step-count">Step ${stepNum} of ${totalSteps}</span>
          </div>
          <p>Select the board family connected over USB-C.</p>
        </div>

        ${cardsBlockHtml}

        ${
          isHubRole
            ? `<div class="flasher-device-more-row">
                <label class="flasher-show-other-toggle">
                  <input
                    type="checkbox"
                    data-show-other-boards="1"
                    ${this.showOtherBoards ? "checked" : ""}
                    ${controlsDisabled ? "disabled" : ""}
                  />
                  <span>Show Other Boards</span>
                </label>
              </div>`
            : ""
        }

        <div class="flasher-wizard-nav">
          <button type="button" class="btn" data-wizard-prev="1" ${controlsDisabled ? "disabled" : ""}>
            ${icons.chevronLeft(15)}
            <span>Back</span>
          </button>
          <div class="flasher-wizard-nav-actions">
            ${
              canAutoDetect
                ? `<button
                    type="button"
                    class="btn btn-ghost flasher-autodetect-nav-btn"
                    data-autodetect-advance="1"
                    ${controlsDisabled ? "disabled" : ""}
                    title="Detect your connected USB-C board and continue to Configure"
                  >
                    ${this.detectingBoard ? icons.spinner(14) : icons.target(14)}
                    <span>${this.detectingBoard ? "Detecting…" : "Auto-detect"}</span>
                  </button>`
                : ""
            }
            <button type="button" class="btn" data-wizard-next="1" ${controlsDisabled ? "disabled" : ""}>
              <span>Next</span>
              ${icons.chevronRight(15)}
            </button>
          </div>
        </div>
      </div>`;
  }

  /**
   * Step 1: Role picker using 2-column pictorial cards.
   * Pick **Hub** (one per network) or **Spoke** (up to 6 track timers).
   */
  private renderStepNetwork(): string {
    const isHub = this.timerRole === "hub";
    const isSpoke = this.timerRole === "spoke";
    const isAndroid = isAndroidHostApp();
    const hostNoun = isAndroid ? "this phone" : "this computer";
    const hubFlashed = this.flashedNodes.has("hub");
    const flashedSpokes = [...this.flashedNodes].filter((k) => k.startsWith("spoke:")).length;

    return `
      <div class="flasher-wizard-body">
        <div class="flasher-wizard-intro">
          <div class="flasher-wizard-head">
            <h3 class="flasher-pane-title">What role will this timer play?</h3>
            <span class="note flasher-step-count">Step 1 of 4</span>
          </div>
          <p>One <strong>Hub</strong> connects to ${hostNoun} or Ethernet and collects passes from up to 6 <strong>Spokes</strong> on the track.</p>
        </div>

        <div class="flasher-pictorial-grid" role="radiogroup" aria-label="Timer role">
          <button
            type="button"
            role="radio"
            aria-checked="${isHub}"
            class="flasher-pictorial-card ${isHub ? "is-active" : ""}"
            data-pick-role="hub"
            ${this.busy ? "disabled" : ""}
          >
            <div class="flasher-pictorial-head">
              <span class="flasher-pictorial-title">Hub</span>
              <span class="badge ${isHub ? "tone-good" : ""}">${hubFlashed ? "✓ Flashed" : "H1 · 1 per track"}</span>
            </div>
            <div class="flasher-pictorial-art">
              ${this.renderPictorialRoleHub()}
            </div>
            <p class="flasher-pictorial-desc">
              Start / Finish gate timer connected over USB-C, Bluetooth, Wi-Fi, or Ethernet. Collects every Spoke's passes over ESP-NOW.
            </p>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked="${isSpoke}"
            class="flasher-pictorial-card ${isSpoke ? "is-active" : ""}"
            data-pick-role="spoke"
            ${this.busy ? "disabled" : ""}
          >
            <div class="flasher-pictorial-head">
              <span class="flasher-pictorial-title">Spoke</span>
              <span class="badge ${isSpoke ? "tone-good" : ""}">${
                flashedSpokes > 0 ? `✓ ${flashedSpokes} flashed` : "Up to 6 · Track timers"
              }</span>
            </div>
            <div class="flasher-pictorial-art">
              ${this.renderPictorialRoleSpoke()}
            </div>
            <p class="flasher-pictorial-desc">
              Placed around the track to time split gates. Sends its passes wirelessly to Hub H1 over ESP-NOW.
            </p>
          </button>
        </div>

        ${
          this.hideTips
            ? ""
            : `<div class="flasher-tips" role="note" aria-label="Tips for a reliable flash">
          <div class="flasher-tips-head">${icons.info(14)}<span>Tips for a reliable flash</span></div>
          <ul class="flasher-tips-list">
            <li><strong>Use a USB-C data cable</strong> rather than a charge-only lead.</li>
            <li><strong>${isAndroid ? "Plug straight into your phone" : "Plug straight into the computer"}</strong> without unpowered USB hubs.</li>
            <li><strong>Flash one board at a time</strong>${hasBrowserWebSerial() ? " in Chrome, Edge, or Opera" : ""}; power-cycle if unresponsive.</li>
          </ul>
        </div>`
        }

        <div class="flasher-wizard-nav is-end">
          <button type="button" class="btn" data-wizard-next="1" ${this.busy ? "disabled" : ""}>
            <span>Next</span>
            ${icons.chevronRight(15)}
          </button>
        </div>
      </div>`;
  }

  private applyHubLinkSelection(next: HubLink, nextWifiMode: "ap" | "sta"): void {
    if (this.role === "spoke" && next === "usb" && this.hubLink === "ble") {
      return;
    }
    this.hubLinkExplicitlyChosen = true;
    if (next !== this.hubLink || (next === "wifi" && nextWifiMode !== this.wifiMode)) {
      this.hubLink = next;
      storeHubLink(next);
      if (next === "wifi" && nextWifiMode !== this.wifiMode) {
        this.wifiMode = nextWifiMode;
        this.wifiSsidMenuOpen = false;
        if (nextWifiMode === "sta" && this.wifiSsid.trim() === "SlapRF-H1") {
          this.wifiSsid = "";
        } else if (nextWifiMode === "ap" && this.wifiSsid.trim() === "") {
          this.wifiSsid = "SlapRF-H1";
        }
      }
      if (next === "wifi" && this.wifiMode === "sta" && !this.wifiNetworksLoaded && !this.wifiNetworksLoading) {
        void this.loadHostWiFiNetworks(false);
      }
      this.errorMsg = null;
      this.lastSuccessMsg = null;
      this.slideDir = "none";
      this.render();
    }
  }

  /**
   * Hub connection choice (Hub role):
   * - On `Gate Timer` (`ESP32-C5`): USB cable, Bluetooth, Create Hotspot, Join Wi-Fi Network.
   * - On `PoE Timer` (`ESP32-P4 + C5`): Ethernet / PoE (default), USB cable, Bluetooth, Create Hotspot, Join Wi-Fi Network.
   */
  private renderHubLinkChoice(): string {
    const isPoeTimer = this.deviceKind === "poe_timer";
    const bleAvail = this.currentBleImageAvailable;
    const wifiAvail = this.currentWifiImageAvailable;
    const netAvail = this.currentNetworkImageAvailable;
    const bleMissing = bleAvail === false;
    const wifiMissing = wifiAvail === false;
    const netMissing = isPoeTimer && netAvail === false;
    const checking =
      (this.hubLink === "ble" && bleAvail === null) ||
      (this.hubLink === "wifi" && wifiAvail === null) ||
      (isPoeTimer && this.hubLink === "network" && netAvail === null);
    const bleImgName = firmwareImageNameFor("hub", "ble", this.resolvedBoard);
    const wifiImgName = firmwareImageNameFor("hub", "wifi", this.resolvedBoard);
    const netImgName = firmwareImageNameFor("hub", "network", "waveshare_p4_nano_wifi6_db");
    const link = this.effectiveHubLink;
    const isWifiHotspot = link === "wifi" && this.wifiMode !== "sta";
    const isWifiJoin = link === "wifi" && this.wifiMode === "sta";
    const helper =
      isPoeTimer && this.hubLink === "network" && netMissing
        ? "Ethernet hub firmware is not included in this build yet."
        : this.hubLink === "wifi" && wifiMissing
          ? "Wi-Fi hub firmware is not included in this build yet. Use the USB cable for now."
          : bleMissing && (this.hubLink === "ble" || wifiAvail !== true)
            ? "Bluetooth hub firmware is not included in this build yet. Use the USB cable for now."
            : checking
              ? "Checking for hub firmware images."
              : link === "network"
                ? "Connect over a wired 100 Mbps RJ45 Ethernet cable."
                : isWifiJoin
                  ? "Joins an existing 2.4 GHz Wi-Fi router on your LAN."
                  : isWifiHotspot
                    ? "Hosts its own 2.4 GHz Wi-Fi hotspot (no router)."
                    : link === "ble"
                      ? "Connect wirelessly from the app over Bluetooth LE."
                      : "Connect directly to this device over a USB-C cable.";
    const netDisabled = this.busy || netAvail !== true;
    const bleDisabled = this.busy || bleAvail !== true;
    const wifiDisabled = this.busy || wifiAvail !== true;
    const netTitle = netMissing
      ? `Ethernet hub firmware (${esc(netImgName)}) is not available in this build`
      : "";
    const wifiTitle = wifiMissing
      ? `Wi-Fi hub firmware (${esc(wifiImgName)}) is not available in this build`
      : "";
    const netBtnHtml = isPoeTimer
      ? `<button
              type="button"
              role="radio"
              aria-checked="${link === "network"}"
              class="${link === "network" ? "is-active" : ""}"
              data-hub-link="network"
              ${netDisabled ? "disabled" : ""}
              ${netTitle ? `title="${netTitle}"` : ""}
            >Ethernet</button>`
      : "";
    const netOptHtml = isPoeTimer
      ? `<option value="network" ${link === "network" ? "selected" : ""} ${netDisabled ? "disabled" : ""}>Ethernet</option>`
      : "";
    return `
        <div class="flasher-hub-link is-hub-connection" data-hub-link-choice="1">
          <div class="flasher-hub-link-text">
            <strong id="flasher-hub-link-label">Hub connection</strong>
            <span data-hub-link-help="1">${esc(helper)}</span>
          </div>
          <div class="flasher-hub-link-select-wrap">
            <select
              class="input"
              data-hub-link-select="1"
              aria-labelledby="flasher-hub-link-label"
              ${this.busy ? "disabled" : ""}
            >
              ${netOptHtml}
              <option value="usb" ${link === "usb" ? "selected" : ""}>USB cable</option>
              <option value="ble" ${link === "ble" ? "selected" : ""} ${bleDisabled ? "disabled" : ""}>Bluetooth</option>
              <option value="wifi:ap" ${isWifiHotspot ? "selected" : ""} ${wifiDisabled ? "disabled" : ""}>Create Hotspot</option>
              <option value="wifi:sta" ${isWifiJoin ? "selected" : ""} ${wifiDisabled ? "disabled" : ""}>Join Wi-Fi Network</option>
            </select>
          </div>
          <div class="segmented" role="radiogroup" aria-labelledby="flasher-hub-link-label">
            ${netBtnHtml}
            <button
              type="button"
              role="radio"
              aria-checked="${link === "usb"}"
              class="${link === "usb" ? "is-active" : ""}"
              data-hub-link="usb"
              ${this.busy ? "disabled" : ""}
            >USB cable</button>
            <button
              type="button"
              role="radio"
              aria-checked="${link === "ble"}"
              class="${link === "ble" ? "is-active" : ""}"
              data-hub-link="ble"
              ${bleDisabled ? "disabled" : ""}
              ${bleMissing ? `title="Bluetooth hub firmware (${esc(bleImgName)}) is not available in this build"` : ""}
            >Bluetooth</button>
            <button
              type="button"
              role="radio"
              aria-checked="${isWifiHotspot}"
              class="${isWifiHotspot ? "is-active" : ""}"
              data-hub-link="wifi"
              data-hub-wifi-mode="ap"
              ${wifiDisabled ? "disabled" : ""}
              ${wifiTitle ? `title="${wifiTitle}"` : ""}
            >Create Hotspot</button>
            <button
              type="button"
              role="radio"
              aria-checked="${isWifiJoin}"
              class="${isWifiJoin ? "is-active" : ""}"
              data-hub-link="wifi"
              data-hub-wifi-mode="sta"
              ${wifiDisabled ? "disabled" : ""}
              ${wifiTitle ? `title="${wifiTitle}"` : ""}
            >Join Wi-Fi Network</button>
          </div>
        </div>`;
  }

  private async loadHostWiFiNetworks(rescan: boolean): Promise<void> {
    if (!capabilitiesSnapshot().portable) {
      this.wifiNetworksSupported = false;
      this.wifiNetworksLoaded = true;
      return;
    }
    this.wifiNetworksLoading = true;
    this.slideDir = "none";
    this.render();
    try {
      const url = resolveBackendUrl(rescan ? "/v1/wifi/networks?rescan=1" : "/v1/wifi/networks");
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) {
        this.wifiNetworksSupported = false;
        this.wifiNetworks = [];
      } else {
        const data = (await res.json()) as {
          supported?: boolean;
          networks?: Array<{ ssid: string; signal: number; security?: string; inUse?: boolean }>;
        };
        this.wifiNetworksSupported = Boolean(data.supported);
        this.wifiNetworks = Array.isArray(data.networks) ? data.networks : [];
      }
    } catch {
      this.wifiNetworksSupported = false;
      this.wifiNetworks = [];
    } finally {
      this.wifiNetworksLoading = false;
      this.wifiNetworksLoaded = true;
      this.slideDir = "none";
      this.render();
    }
  }

  /**
   * Wi-Fi Network ID and optional WPA2-PSK Wi-Fi Network Password inputs,
   * shown only when flashing a Wi-Fi Hub (Create Hotspot or Join Wi-Fi Network).
   */
  private renderWifiSettingsSection(): string {
    const isSta = this.wifiMode === "sta";
    const hasClear = isSta && this.wifiSsid.length > 0;
    const hasDropdown = isSta && this.wifiNetworksSupported;
    const wrapClass = hasClear && hasDropdown
      ? "flasher-pass-wrap has-two-actions"
      : hasClear || hasDropdown
        ? "flasher-pass-wrap"
        : "";
    const inputClass = hasClear || hasDropdown ? "input flasher-pass-input mono" : "input mono";

    const menuItemsHtml = this.wifiNetworksLoading
      ? `<div class="flasher-wifi-menu-empty">Scanning 2.4 GHz Wi-Fi networks…</div>`
      : this.wifiNetworks.length === 0
        ? `<div class="flasher-wifi-menu-empty">No 2.4 GHz networks found. Type a network name above.</div>`
        : this.wifiNetworks
            .map((n) => {
              const selected = n.ssid === this.wifiSsid.trim();
              const secLabel = n.security ? n.security : "Open";
              return `
                <button
                  type="button"
                  role="option"
                  aria-selected="${selected}"
                  class="flasher-wifi-menu-item${selected ? " is-selected" : ""}"
                  data-pick-wifi-ssid="${esc(n.ssid)}"
                >
                  <span class="flasher-wifi-menu-ssid mono">${esc(n.ssid)}</span>
                  <span class="flasher-wifi-menu-meta">${n.inUse ? "Connected · " : ""}${esc(secLabel)} · ${n.signal}%</span>
                </button>`;
            })
            .join("");

    const ssidFieldControl = isSta
      ? `<div class="flasher-wifi-combobox" data-wifi-ssid-combobox="1">
          <div class="${wrapClass || "flasher-pass-wrap"}" data-wifi-ssid-wrap="1">
            <input
              id="flasher-wifi-ssid-input"
              type="text"
              class="${inputClass}"
              data-wifi-ssid="1"
              aria-label="Wi-Fi Network ID"
              autocomplete="off"
              autocapitalize="off"
              autocorrect="off"
              spellcheck="false"
              maxlength="32"
              placeholder="Select or type 2.4 GHz Wi-Fi name"
              value="${esc(this.wifiSsid)}"
              ${this.busy ? "disabled" : ""}
            />
            <div class="flasher-inline-actions">
              <button
                type="button"
                class="flasher-pass-toggle"
                data-clear-wifi-ssid="1"
                title="Clear Wi-Fi Network ID"
                aria-label="Clear Wi-Fi Network ID"
                ${hasClear ? "" : "hidden"}
                ${this.busy ? "disabled" : ""}
              >${icons.close(13)}</button>
              ${
                hasDropdown
                  ? `<button
                      type="button"
                      class="flasher-pass-toggle"
                      data-toggle-wifi-ssid-menu="1"
                      aria-expanded="${this.wifiSsidMenuOpen}"
                      title="Choose a nearby 2.4 GHz Wi-Fi network"
                      aria-label="Choose a nearby 2.4 GHz Wi-Fi network"
                      ${this.busy ? "disabled" : ""}
                    >${icons.chevronDown(14)}</button>`
                  : ""
              }
            </div>
          </div>
          ${
            hasDropdown && this.wifiSsidMenuOpen
              ? `<div class="flasher-wifi-menu" role="listbox" aria-label="Nearby 2.4 GHz Wi-Fi networks">
                  <div class="flasher-wifi-menu-list">${menuItemsHtml}</div>
                  <div class="flasher-wifi-menu-foot">
                    <span class="note">2.4 GHz networks only</span>
                    <button
                      type="button"
                      class="btn btn-xs btn-ghost"
                      data-refresh-wifi-networks="1"
                      ${this.wifiNetworksLoading ? "disabled" : ""}
                    >${this.wifiNetworksLoading ? "Scanning…" : "Rescan"}</button>
                  </div>
                </div>`
              : ""
          }
        </div>`
      : `<input
          id="flasher-wifi-ssid-input"
          type="text"
          class="input mono"
          data-wifi-ssid="1"
          aria-label="Wi-Fi Network ID"
          autocomplete="off"
          autocapitalize="off"
          autocorrect="off"
          spellcheck="false"
          maxlength="32"
          placeholder="SlapRF-H1-xxxx (auto)"
          value="${esc(this.wifiSsid)}"
          ${this.busy ? "disabled" : ""}
        />`;

    return `
        <div class="flasher-wifi-inputs flasher-two-col" data-wifi-settings-section="1">
          <div class="flasher-field">
            <label class="flasher-field-label" for="flasher-wifi-ssid-input">Wi-Fi Network ID</label>
            ${ssidFieldControl}
            <span class="flasher-field-help">${
              isSta
                ? "2.4 GHz Wi-Fi network name to join (required, max 32 characters)."
                : 'Network name broadcast by this Hub (max 32 characters). Leave blank for auto <code class="mono">SlapRF-H1-xxxx</code>.'
            }</span>
          </div>

          <div class="flasher-field">
            <label class="flasher-field-label" for="flasher-wifi-pass-input">Wi-Fi Network Password</label>
            <div class="flasher-pass-wrap">
              <input
                id="flasher-wifi-pass-input"
                type="text"
                class="input flasher-pass-input mono${!this.revealWifiPass ? " is-masked-key" : ""}"
                data-wifi-pass="1"
                aria-label="Wi-Fi Network Password"
                autocomplete="off"
                autocapitalize="off"
                autocorrect="off"
                spellcheck="false"
                data-lpignore="true"
                data-1p-ignore="true"
                data-bwignore="true"
                data-form-type="other"
                maxlength="39"
                placeholder="${isSta ? "Network password (if protected)" : "Open network (optional)"}"
                value="${esc(this.wifiPass)}"
                ${this.busy ? "disabled" : ""}
              />
              <button
                type="button"
                class="flasher-pass-toggle"
                data-toggle-wifi-pass="1"
                title="${this.revealWifiPass ? "Hide Wi-Fi password" : "Show Wi-Fi password"}"
                aria-label="${this.revealWifiPass ? "Hide Wi-Fi password" : "Show Wi-Fi password"}"
                ${this.busy ? "disabled" : ""}
              >${this.revealWifiPass ? icons.eyeOff(14) : icons.eye(14)}</button>
            </div>
            <span class="flasher-field-help">${
              isSta
                ? "WPA2 password (8–39 characters). Leave blank if the network is open."
                : "Optional WPA2 password (8–39 characters). Leave blank for an open network."
            }</span>
          </div>
        </div>`;
  }

  /**
   * RF antenna path choice, rendered only for boards with an onboard SPDT RF switch (GPIO26 on
   * Waveshare ESP32-C5-Zero) so users with an external U.FL / IPEX-1 5.8 GHz antenna route RF cleanly.
   */
  private renderAntennaChoice(): string {
    if (!this.selectedBoardSpec.hasAntennaSwitch) return "";
    const ant = this.antennaMode;
    const helper =
      ant === "external"
        ? "Uses the external IPEX-1 (U.FL) connector. Attach a 5.8 GHz antenna before powering on."
        : "Uses the onboard ceramic antenna (no external U.FL antenna required).";
    return `
        <div class="flasher-hub-link" data-antenna-choice="1">
          <div class="flasher-hub-link-text">
            <strong id="flasher-antenna-label">5.8 GHz antenna</strong>
            <span data-antenna-help="1">${esc(helper)}</span>
          </div>
          <div class="segmented" role="radiogroup" aria-labelledby="flasher-antenna-label">
            <button
              type="button"
              role="radio"
              aria-checked="${ant === "ceramic"}"
              class="${ant === "ceramic" ? "is-active" : ""}"
              data-antenna-mode="ceramic"
              ${this.busy ? "disabled" : ""}
            >Onboard ceramic</button>
            <button
              type="button"
              role="radio"
              aria-checked="${ant === "external"}"
              class="${ant === "external" ? "is-active" : ""}"
              data-antenna-mode="external"
              ${this.busy ? "disabled" : ""}
            >External U.FL / IPEX</button>
          </div>
        </div>`;
  }

  /** Renders a detailed QFN microchip SVG package (`38×38` body, inner die bevel, pin-1 dot, and 5 pins per edge) centered at `(cx, cy)`. */
  private renderPicChip(cx: number, cy: number, label: string): string {
    const offsets = [-11, -5.5, 0, 5.5, 11];
    const pins = offsets
      .map(
        (d) =>
          `<line x1="${cx + d}" y1="${cy - 19}" x2="${cx + d}" y2="${cy - 23.2}" class="flasher-pic-chip-pin" />` +
          `<line x1="${cx + d}" y1="${cy + 19}" x2="${cx + d}" y2="${cy + 23.2}" class="flasher-pic-chip-pin" />` +
          `<line x1="${cx - 19}" y1="${cy + d}" x2="${cx - 23.2}" y2="${cy + d}" class="flasher-pic-chip-pin" />` +
          `<line x1="${cx + 19}" y1="${cy + d}" x2="${cx + 23.2}" y2="${cy + d}" class="flasher-pic-chip-pin" />`
      )
      .join("");
    return `
          ${pins}
          <rect x="${cx - 19}" y="${cy - 19}" width="38" height="38" rx="4.5" class="flasher-pic-subchip" />
          <rect x="${cx - 14.5}" y="${cy - 14.5}" width="29" height="29" rx="2.5" class="flasher-pic-chip-die" />
          <circle cx="${cx - 10.5}" cy="${cy - 10.5}" r="1.4" class="flasher-pic-chip-dot" />
          <text x="${cx}" y="${cy + 4}" text-anchor="middle" class="flasher-pic-subchip-title">${esc(label)}</text>`;
  }

  /** Pictorial for the C5 Board device card: standalone single-chip ESP32-C5 PCB. */
  private renderPictorialDeviceTimer(): string {
    return `
      <svg class="flasher-pic-svg" viewBox="0 0 280 68" fill="none" aria-hidden="true">
        <g transform="translate(140, 34)">
          <rect x="-56" y="-8" width="6" height="16" rx="1.8" class="flasher-pic-pcb-port" />
          <rect x="-52" y="-30" width="104" height="60" rx="9" class="flasher-pic-node is-hub-node is-host-node is-dual-board" />
          <circle cx="-43" cy="-21" r="2.1" class="flasher-pic-pcb-via" />
          <circle cx="43" cy="-21" r="2.1" class="flasher-pic-pcb-via" />
          <circle cx="-43" cy="21" r="2.1" class="flasher-pic-pcb-via" />
          <circle cx="43" cy="21" r="2.1" class="flasher-pic-pcb-via" />
          <line x1="-46" y1="-5.5" x2="-24" y2="-5.5" class="flasher-pic-pcb-trace" />
          <line x1="-46" y1="0" x2="-24" y2="0" class="flasher-pic-pcb-trace" />
          <line x1="-46" y1="5.5" x2="-24" y2="5.5" class="flasher-pic-pcb-trace" />
          <path d="M 24 0 H 33 V -9 H 39 V 9 H 44 V -5" class="flasher-pic-pcb-trace" />
          ${this.renderPicChip(0, 0, "C5")}
        </g>
      </svg>`;
  }

  /** Pictorial for the Hub role: Spokes ──▶ Hub ◀── Laptop (USB-C). */
  private renderPictorialRoleHub(): string {
    return `
      <svg class="flasher-pic-svg" viewBox="0 0 280 68" fill="none" aria-hidden="true">
        <defs>
          <marker id="pic-arrow-role-hub" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="currentColor" />
          </marker>
        </defs>

        <line x1="52" y1="14" x2="114" y2="30" class="flasher-pic-link is-dim" marker-end="url(#pic-arrow-role-hub)" />
        <line x1="52" y1="34" x2="114" y2="34" class="flasher-pic-link is-dim" marker-end="url(#pic-arrow-role-hub)" />
        <line x1="52" y1="54" x2="114" y2="38" class="flasher-pic-link is-dim" marker-end="url(#pic-arrow-role-hub)" />
        <line x1="214" y1="34" x2="166" y2="34" class="flasher-pic-link" marker-end="url(#pic-arrow-role-hub)" />

        <g transform="translate(40, 14)"><circle r="9" class="flasher-pic-node is-dim-node" /></g>
        <g transform="translate(40, 34)"><circle r="9" class="flasher-pic-node is-dim-node" /></g>
        <g transform="translate(40, 54)"><circle r="9" class="flasher-pic-node is-dim-node" /></g>

        <g transform="translate(140, 34)">
          <circle r="22" class="flasher-pic-node is-hub-node is-host-node" />
          <text y="3.5" text-anchor="middle" class="flasher-pic-node-title is-host-title">Hub</text>
        </g>

        <g transform="translate(238, 34)">
          <rect x="-22" y="-20" width="44" height="40" rx="8" class="flasher-pic-node" />
          <rect x="-11" y="-8" width="22" height="13" rx="1.5" stroke="currentColor" stroke-width="1.5" />
          <path d="M-15 8 H15" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
        </g>
      </svg>`;
  }

  /** Pictorial for the Spoke role: Spoke ──ESP-NOW──▶ Hub. */
  private renderPictorialRoleSpoke(): string {
    return `
      <svg class="flasher-pic-svg" viewBox="0 0 280 68" fill="none" aria-hidden="true">
        <defs>
          <marker id="pic-arrow-role-spoke" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="currentColor" />
          </marker>
        </defs>

        <line x1="96" y1="34" x2="182" y2="34" class="flasher-pic-link" marker-end="url(#pic-arrow-role-spoke)" />
        <text x="139" y="26" text-anchor="middle" class="flasher-pic-link-label">ESP-NOW LR</text>

        <g transform="translate(72, 34)">
          <circle r="20" class="flasher-pic-node is-host-node" />
          <text y="3.5" text-anchor="middle" class="flasher-pic-node-title is-host-title">Spoke</text>
        </g>

        <g transform="translate(208, 34)">
          <circle r="20" class="flasher-pic-node is-dim-node" />
          <text y="3.5" text-anchor="middle" class="flasher-pic-node-title is-dim">Hub</text>
        </g>
      </svg>`;
  }

  /** Renders a compact grayed-out companion `C5` chip (`26×26` body, 3 pins per edge) inside a separate wired companion board. */
  private renderPicCompanionC5(cx: number, cy: number): string {
    const offsets = [-6.5, 0, 6.5];
    const pins = offsets
      .map(
        (d) =>
          `<line x1="${cx + d}" y1="${cy - 13}" x2="${cx + d}" y2="${cy - 16.2}" class="flasher-pic-chip-pin is-companion" />` +
          `<line x1="${cx + d}" y1="${cy + 13}" x2="${cx + d}" y2="${cy + 16.2}" class="flasher-pic-chip-pin is-companion" />` +
          `<line x1="${cx - 13}" y1="${cy + d}" x2="${cx - 16.2}" y2="${cy + d}" class="flasher-pic-chip-pin is-companion" />` +
          `<line x1="${cx + 13}" y1="${cy + d}" x2="${cx + 16.2}" y2="${cy + d}" class="flasher-pic-chip-pin is-companion" />`
      )
      .join("");
    return `
          ${pins}
          <rect x="${cx - 13}" y="${cy - 13}" width="26" height="26" rx="3.5" class="flasher-pic-subchip is-companion" />
          <text x="${cx}" y="${cy + 3.2}" text-anchor="middle" class="flasher-pic-subchip-title is-companion">C5</text>`;
  }

  /** Pictorial for the S3-ETH Board device card: main S3-ETH board wired with 4 leads (5V, GND, TX, RX) to a separate grayed-out C5 board. */
  private renderPictorialDeviceS3Board(): string {
    return `
      <svg class="flasher-pic-svg" viewBox="0 0 280 68" fill="none" aria-hidden="true">
        <g transform="translate(82, 34)">
          <rect x="-56" y="-12" width="8" height="24" rx="2" class="flasher-pic-pcb-port" />
          <rect x="-49" y="-30" width="98" height="60" rx="9" class="flasher-pic-node is-hub-node is-host-node is-dual-board" />
          <circle cx="-40" cy="-21" r="2" class="flasher-pic-pcb-via" />
          <circle cx="40" cy="-21" r="2" class="flasher-pic-pcb-via" />
          <circle cx="-40" cy="21" r="2" class="flasher-pic-pcb-via" />
          <circle cx="40" cy="21" r="2" class="flasher-pic-pcb-via" />
          <line x1="-43" y1="-5.5" x2="-24" y2="-5.5" class="flasher-pic-pcb-trace" />
          <line x1="-43" y1="0" x2="-24" y2="0" class="flasher-pic-pcb-trace" />
          <line x1="-43" y1="5.5" x2="-24" y2="5.5" class="flasher-pic-pcb-trace" />
          <line x1="24" y1="-11" x2="42" y2="-11.5" class="flasher-pic-pcb-trace" />
          <line x1="24" y1="-5.5" x2="42" y2="-3.8" class="flasher-pic-pcb-trace" />
          <line x1="24" y1="5.5" x2="42" y2="3.8" class="flasher-pic-pcb-trace" />
          <line x1="24" y1="11" x2="42" y2="11.5" class="flasher-pic-pcb-trace" />
          <circle cx="43" cy="-11.5" r="1.65" class="flasher-pic-wire-pad" />
          <circle cx="43" cy="-3.8" r="1.65" class="flasher-pic-wire-pad" />
          <circle cx="43" cy="3.8" r="1.65" class="flasher-pic-wire-pad" />
          <circle cx="43" cy="11.5" r="1.65" class="flasher-pic-wire-pad" />
          ${this.renderPicChip(0, 0, "S3")}
        </g>

        <path d="M 125 22.5 C 141 22.5, 153 20.5, 169 23.5" class="flasher-pic-wire" />
        <path d="M 125 30.2 C 141 30.2, 153 29.2, 169 30.5" class="flasher-pic-wire" />
        <path d="M 125 37.8 C 141 37.8, 153 38.8, 169 37.5" class="flasher-pic-wire" />
        <path d="M 125 45.5 C 141 45.5, 153 47.5, 169 44.5" class="flasher-pic-wire" />

        <g transform="translate(206, 34)" class="flasher-pic-companion-board">
          <rect x="-43" y="-26" width="86" height="52" rx="8" class="flasher-pic-node is-companion-pcb" />
          <circle cx="-37" cy="-10.5" r="1.6" class="flasher-pic-wire-pad" />
          <circle cx="-37" cy="-3.5" r="1.6" class="flasher-pic-wire-pad" />
          <circle cx="-37" cy="3.5" r="1.6" class="flasher-pic-wire-pad" />
          <circle cx="-37" cy="10.5" r="1.6" class="flasher-pic-wire-pad" />
          <line x1="-35" y1="-10.5" x2="-15" y2="-6.5" class="flasher-pic-pcb-trace" />
          <line x1="-35" y1="-3.5" x2="-15" y2="-2.2" class="flasher-pic-pcb-trace" />
          <line x1="-35" y1="3.5" x2="-15" y2="2.2" class="flasher-pic-pcb-trace" />
          <line x1="-35" y1="10.5" x2="-15" y2="6.5" class="flasher-pic-pcb-trace" />
          <path d="M 19 0 H 27 V -7 H 33 V 7 H 37" class="flasher-pic-pcb-trace" />
          ${this.renderPicCompanionC5(2, 0)}
        </g>
      </svg>`;
  }

  /** Pictorial for the P4-POE-ETH Board card: main P4-POE-ETH board connected via a molded USB-A to USB-C cable to a separate grayed-out C5 board. */
  private renderPictorialDeviceP4BridgeBoard(): string {
    return `
      <svg class="flasher-pic-svg" viewBox="0 0 280 68" fill="none" aria-hidden="true">
        <g transform="translate(75, 34)">
          <rect x="-54" y="-12" width="8" height="24" rx="2" class="flasher-pic-pcb-port" />
          <rect x="44" y="-8.5" width="5.5" height="17" rx="1.4" class="flasher-pic-pcb-port" />
          <rect x="-47" y="-30" width="94" height="60" rx="9" class="flasher-pic-node is-hub-node is-host-node is-dual-board" />
          <circle cx="-38" cy="-21" r="2" class="flasher-pic-pcb-via" />
          <circle cx="38" cy="-21" r="2" class="flasher-pic-pcb-via" />
          <circle cx="-38" cy="21" r="2" class="flasher-pic-pcb-via" />
          <circle cx="38" cy="21" r="2" class="flasher-pic-pcb-via" />
          <line x1="-41" y1="-5.5" x2="-24" y2="-5.5" class="flasher-pic-pcb-trace" />
          <line x1="-41" y1="0" x2="-24" y2="0" class="flasher-pic-pcb-trace" />
          <line x1="-41" y1="5.5" x2="-24" y2="5.5" class="flasher-pic-pcb-trace" />
          <line x1="24" y1="-4" x2="43" y2="-4" class="flasher-pic-pcb-trace" />
          <line x1="24" y1="4" x2="43" y2="4" class="flasher-pic-pcb-trace" />
          ${this.renderPicChip(0, 0, "P4")}
        </g>

        <path d="M 136 34 C 143 29.5, 150 38.5, 157 34" class="flasher-pic-usb-cord-jacket" />
        <path d="M 136 34 C 143 29.5, 150 38.5, 157 34" class="flasher-pic-usb-cord-core" />
        <rect x="124.5" y="27.5" width="9.5" height="13" rx="2" class="flasher-pic-usb-plug" />
        <line x1="128.5" y1="30.8" x2="128.5" y2="37.2" class="flasher-pic-usb-plug-grip" />
        <line x1="131" y1="30.8" x2="131" y2="37.2" class="flasher-pic-usb-plug-grip" />
        <rect x="134" y="30.5" width="2.8" height="7" rx="1" class="flasher-pic-usb-boot" />
        <rect x="156.2" y="31" width="2.8" height="6" rx="1" class="flasher-pic-usb-boot" />
        <rect x="159" y="28.5" width="8" height="11" rx="2" class="flasher-pic-usb-plug" />
        <line x1="163" y1="31.5" x2="163" y2="36.5" class="flasher-pic-usb-plug-grip" />

        <g transform="translate(213, 34)" class="flasher-pic-companion-board">
          <rect x="-46" y="-6.5" width="5" height="13" rx="1.4" class="flasher-pic-pcb-port" />
          <rect x="-42" y="-26" width="84" height="52" rx="8" class="flasher-pic-node is-companion-pcb" />
          <line x1="-37" y1="-4" x2="-15" y2="-4" class="flasher-pic-pcb-trace" />
          <line x1="-37" y1="4" x2="-15" y2="4" class="flasher-pic-pcb-trace" />
          <path d="M 19 0 H 27 V -7 H 33 V 7 H 37" class="flasher-pic-pcb-trace" />
          ${this.renderPicCompanionC5(2, 0)}
        </g>
      </svg>`;
  }

  /** Pictorial for the P4 + C5 Board device card: standalone dual-chip ESP32-P4 + ESP32-C5 PCB. */
  private renderPictorialDevicePoeTimer(): string {
    return `
      <svg class="flasher-pic-svg" viewBox="0 0 280 68" fill="none" aria-hidden="true">
        <g transform="translate(140, 34)">
          <rect x="-86" y="-8" width="6" height="16" rx="1.8" class="flasher-pic-pcb-port" />
          <rect x="78" y="-12" width="9" height="24" rx="2" class="flasher-pic-pcb-port" />
          <rect x="-82" y="-30" width="164" height="60" rx="9" class="flasher-pic-node is-hub-node is-host-node is-dual-board" />
          <circle cx="-73" cy="-21" r="2.1" class="flasher-pic-pcb-via" />
          <circle cx="71" cy="-21" r="2.1" class="flasher-pic-pcb-via" />
          <circle cx="-73" cy="21" r="2.1" class="flasher-pic-pcb-via" />
          <circle cx="71" cy="21" r="2.1" class="flasher-pic-pcb-via" />
          <line x1="-76" y1="-5.5" x2="-54" y2="-5.5" class="flasher-pic-pcb-trace" />
          <line x1="-76" y1="0" x2="-54" y2="0" class="flasher-pic-pcb-trace" />
          <line x1="-76" y1="5.5" x2="-54" y2="5.5" class="flasher-pic-pcb-trace" />
          <line x1="-6" y1="-5.5" x2="6" y2="-5.5" class="flasher-pic-pcb-trace" />
          <line x1="-6" y1="0" x2="6" y2="0" class="flasher-pic-pcb-trace" />
          <line x1="-6" y1="5.5" x2="6" y2="5.5" class="flasher-pic-pcb-trace" />
          <line x1="54" y1="-5.5" x2="75" y2="-5.5" class="flasher-pic-pcb-trace" />
          <line x1="54" y1="0" x2="75" y2="0" class="flasher-pic-pcb-trace" />
          <line x1="54" y1="5.5" x2="75" y2="5.5" class="flasher-pic-pcb-trace" />
          ${this.renderPicChip(-30, 0, "P4")}
          ${this.renderPicChip(30, 0, "C5")}
        </g>
      </svg>`;
  }

  private renderStepIdentity(): string {
    const isHub = this.timerRole === "hub";
    const isPoeTimer = this.deviceKind === "poe_timer";
    const isS3Board = this.isS3BridgeSelected;
    const isP4Board = this.isP4BridgeSelected;
    const isPoeBridgeBoard = this.isPoeBridgeBoardSelected;
    const options = this.labelOptionsForRole(this.timerRole);
    const currentLabel = this.normalizeLabelForRole(this.timerLabel, this.timerRole);
    this.timerLabel = currentLabel;
    const c5Boards = TIMER_BOARDS.filter((b) => !b.supportsNetwork);
    const poeBoardHelp =
      this.poeBoardSelection === "auto"
        ? "Detects your connected ESP32-P4 + C5 board automatically when flashing over USB."
        : "All-in-one 100 Mbps Ethernet timer with onboard ESP32-C5 coprocessor.";

    const paneTitle = isS3Board
      ? "Configure S3-ETH Board"
      : isP4Board
        ? "Configure P4-POE-ETH Board"
        : isPoeBridgeBoard
          ? "Configure PoE Bridge"
          : isHub
            ? "Configure Hub"
            : "Configure Spoke";
    const paneIntro = isS3Board
      ? "Bridges a UART-wired <strong>ESP32-C5</strong> Hub (<strong>H1</strong>) to 100 Mbps Ethernet (<strong>:5480</strong>) on <strong>Waveshare ESP32-S3-ETH</strong>. Flash the separate C5 board as <strong>Hub → C5 Board → USB cable</strong>."
      : isP4Board
        ? "Bridges a USB-A connected <strong>ESP32-C5</strong> Hub (<strong>H1</strong>) to 100 Mbps PoE Ethernet (<strong>:5480</strong>) on <strong>Waveshare ESP32-P4-WIFI6-POE-ETH</strong>. Flash the separate C5 board as <strong>Hub → C5 Board → USB cable</strong>."
        : isHub
          ? isPoeTimer
            ? "The Hub is always named <strong>H1</strong>. Choose <strong>Ethernet</strong>, USB, Bluetooth, or Wi-Fi."
            : "The Hub is always named <strong>H1</strong>. Choose whether this Hub will connect over USB, Bluetooth, or Wi-Fi."
          : "Pick a timer label (<strong>T1</strong>-<strong>T6</strong>) shown across Track, Network, and Debug.";
    const boardFieldLabel = isS3Board ? "S3-ETH Board" : isP4Board ? "P4-POE-ETH Board" : isPoeTimer ? "P4 + C5 Board" : "C5 Board";

    return `
      <div class="flasher-wizard-body">
        <div class="flasher-wizard-intro">
          <div class="flasher-wizard-head">
            <h3 class="flasher-pane-title">${paneTitle}</h3>
            <span class="note flasher-step-count">Step 3 of 4</span>
          </div>
          <p>${paneIntro}</p>
        </div>

        <div class="flasher-wifi-inputs flasher-two-col">
          <div class="flasher-field">
            <label class="flasher-field-label">Timer name</label>
            ${
              isPoeBridgeBoard
                ? `<div class="input input-readonly mono" aria-label="Timer name" aria-readonly="true">
                    <span>PoE Bridge</span>
                    <span class="badge">Bridge</span>
                  </div>
                  <span class="flasher-field-help">${
                    isS3Board
                      ? "Read-only · Bridges UART Hub H1 to Ethernet (:5480)."
                      : "Read-only · Bridges USB-A Hub H1 to Ethernet (:5480)."
                  }</span>`
                : isHub
                  ? `<div class="input input-readonly mono" aria-label="Timer name" aria-readonly="true">
                      <span>H1</span>
                      <span class="badge">Fixed</span>
                    </div>
                    <span class="flasher-field-help">Read-only · The track Hub is always H1.</span>`
                  : `<select
                      class="input mono"
                      data-timer-label="1"
                      aria-label="Timer name"
                      ${this.busy ? "disabled" : ""}
                    >
                      ${options
                        .map(
                          (opt) =>
                            `<option value="${esc(opt)}" ${opt === currentLabel ? "selected" : ""}>${esc(opt)}</option>`
                        )
                        .join("")}
                    </select>
                    <span class="flasher-field-help">Pick T1-T6 for each Spoke timer on your track.</span>`
            }
          </div>

          <div class="flasher-field">
            <label class="flasher-field-label">${boardFieldLabel}</label>
            ${
              isS3Board || isP4Board
                ? `<div class="flasher-board-row">
                    <div class="input input-readonly" aria-label="${boardFieldLabel}" aria-readonly="true">
                      <span>${
                        isS3Board ? "Waveshare ESP32-S3-ETH" : "Waveshare ESP32-P4-WIFI6-POE-ETH"
                      }</span>
                    </div>
                    ${
                      flasherUsesWebSerial() || isSimulatedUsbMode()
                        ? `<button
                            type="button"
                            class="btn flasher-detect-btn"
                            data-detect-board="1"
                            ${this.busy || this.detectingBoard ? "disabled" : ""}
                            title="Verify connected board over USB now"
                          >
                            ${this.detectingBoard ? icons.spinner(14) : icons.target(14)}
                            <span>${this.detectingBoard ? "Detecting…" : "Detect"}</span>
                          </button>`
                        : ""
                    }
                  </div>
                  <span class="flasher-field-help">${
                    isS3Board
                      ? "Bridges a 3.3V UART ESP32-C5 Hub H1 to 100 Mbps Ethernet (:5480)."
                      : "Bridges a USB-A ESP32-C5 Hub H1 to 100 Mbps Ethernet (:5480)."
                  }</span>`
                : isPoeTimer
                  ? `<div class="flasher-board-row">
                    <select
                      class="input"
                      data-poe-board="1"
                      aria-label="P4 Board"
                      ${this.busy || this.detectingBoard ? "disabled" : ""}
                    >
                      <option value="auto" ${this.poeBoardSelection === "auto" ? "selected" : ""}>Auto-detect</option>
                      <option value="waveshare_p4_nano_wifi6_db" ${this.poeBoardSelection === "waveshare_p4_nano_wifi6_db" ? "selected" : ""}>Waveshare ESP32-P4-NANO-WIFI6-DB</option>
                    </select>
                    ${
                      flasherUsesWebSerial() || isSimulatedUsbMode()
                        ? `<button
                            type="button"
                            class="btn flasher-detect-btn"
                            data-detect-board="1"
                            ${this.busy || this.detectingBoard ? "disabled" : ""}
                            title="Detect connected ESP32-P4 + C5 board over USB now"
                          >
                            ${this.detectingBoard ? icons.spinner(14) : icons.target(14)}
                            <span>${this.detectingBoard ? "Detecting…" : "Detect"}</span>
                          </button>`
                        : ""
                    }
                  </div>
                  <span class="flasher-field-help">${esc(poeBoardHelp)}</span>`
                  : `<div class="flasher-board-row">
                    <select
                      class="input"
                      data-firmware-board="1"
                      aria-label="C5 Board"
                      ${this.busy || this.detectingBoard ? "disabled" : ""}
                    >
                      <option value="auto" ${this.boardSelection === "auto" ? "selected" : ""}>Auto-detect</option>
                      ${c5Boards
                        .map(
                          (b) =>
                            `<option value="${esc(b.id)}" ${b.id === this.boardSelection ? "selected" : ""}>${esc(b.name)}</option>`
                        )
                        .join("")}
                    </select>
                    ${
                      flasherUsesWebSerial() || isSimulatedUsbMode()
                        ? `<button
                            type="button"
                            class="btn flasher-detect-btn"
                            data-detect-board="1"
                            ${this.busy || this.detectingBoard ? "disabled" : ""}
                            title="Detect connected ESP32-C5 board over USB now"
                          >
                            ${this.detectingBoard ? icons.spinner(14) : icons.target(14)}
                            <span>${this.detectingBoard ? "Detecting…" : "Detect"}</span>
                          </button>`
                        : ""
                    }
                  </div>
                  <span class="flasher-field-help">${
                    this.boardSelection === "auto"
                      ? "Detects your connected ESP32-C5 board automatically when flashing over USB."
                      : this.boardSelection === "waveshare_c5_zero"
                        ? "Waveshare ESP32-C5-Zero firmware (onboard RGB LED + selectable 5.8 GHz antenna)."
                        : this.boardSelection === "waveshare_c5_wifi6_kit"
                          ? "Waveshare ESP32-C5-WIFI6-KIT firmware (onboard RGB LED · use USB port next to RST)."
                          : this.boardSelection === "waveshare_c5_mini_kit"
                            ? "Waveshare ESP32-C5-MINI-KIT firmware (onboard RGB LED + external antenna)."
                            : this.boardSelection === "waveshare_c5_pico"
                              ? "Waveshare ESP32-C5-Pico firmware (onboard RGB LED + external antenna)."
                              : "Official firmware for Seeed Studio XIAO ESP32-C5."
                  }</span>`
            }
          </div>
        </div>

        ${isHub && !isPoeBridgeBoard ? this.renderHubLinkChoice() : ""}
        ${isHub && !isPoeBridgeBoard && this.effectiveHubLink === "wifi" ? this.renderWifiSettingsSection() : ""}
        ${isPoeTimer || isPoeBridgeBoard ? "" : this.renderAntennaChoice()}

        <div class="flasher-wizard-nav">
          <button type="button" class="btn" data-wizard-prev="1" ${this.busy ? "disabled" : ""}>
            ${icons.chevronLeft(15)}
            <span>Back</span>
          </button>
          <button type="button" class="btn" data-wizard-next="1" ${this.busy ? "disabled" : ""}>
            <span>Next</span>
            ${icons.chevronRight(15)}
          </button>
        </div>
      </div>`;
  }

  private renderStepFlash(webSerialOk: boolean): string {
    const isPoeTimer = this.deviceKind === "poe_timer";
    const isExplicitS3Bridge = this.isS3BridgeSelected;
    const isExplicitP4Bridge = this.isP4BridgeSelected;
    const isBridge = this.role === "poe_bridge" || isExplicitS3Bridge || isExplicitP4Bridge;
    const bridgeFirmwareName = isExplicitS3Bridge ? FIRMWARE_S3_POE_BRIDGE_IMAGE_NAME : FIRMWARE_POE_BRIDGE_IMAGE_NAME;
    const bridgeBoardTitle = isExplicitS3Bridge ? "Waveshare ESP32-S3-ETH" : "Waveshare ESP32-P4-WIFI6-POE-ETH";
    const bridgeMissing =
      isBridge &&
      !isSimulatedUsbMode() &&
      (isExplicitS3Bridge
        ? this.s3PoeBridgeImageAvailable === false
        : isExplicitP4Bridge
          ? this.p4PoeBridgeImageAvailable === false
          : this.poeBridgeImageAvailable === false);
    const isHub = this.role === "hub";
    const isAndroid = isAndroidHostApp();
    const isAutoBoard =
      !isBridge && ((isPoeTimer && this.poeBoardSelection === "auto") || (!isPoeTimer && this.boardSelection === "auto"));
    const boardSpec = this.selectedBoardSpec;
    const cleanLabel = isBridge ? "PoE Bridge" : this.timerLabel.trim() || (isHub ? "H1" : this.suggestSpokeLabel());
    const bleHub = isHub && this.effectiveHubLink === "ble";
    const wifiHub = isHub && this.effectiveHubLink === "wifi";
    const netHub = isHub && this.effectiveHubLink === "network";
    const boardMissing =
      !isBridge &&
      !isAutoBoard &&
      !isSimulatedUsbMode() &&
      ((wifiHub && this.currentWifiImageAvailable === false) ||
        ((isPoeTimer || this.boardSelection === "waveshare_p4_nano_wifi6_db") &&
          (bleHub ? this.p4NanoBleImageAvailable === false : !wifiHub && this.p4NanoUsbImageAvailable === false)) ||
        (this.boardSelection === "waveshare_c5_zero" &&
          (bleHub ? this.waveshareBleImageAvailable === false : !wifiHub && this.waveshareUsbImageAvailable === false)) ||
        (this.boardSelection === "waveshare_c5_wifi6_kit" &&
          (bleHub ? this.waveshareKitBleImageAvailable === false : !wifiHub && this.waveshareKitUsbImageAvailable === false)) ||
        (this.boardSelection === "waveshare_c5_mini_kit" &&
          (bleHub
            ? this.waveshareMiniKitBleImageAvailable === false
            : !wifiHub && this.waveshareMiniKitUsbImageAvailable === false)) ||
        (this.boardSelection === "waveshare_c5_pico" &&
          (bleHub
            ? this.wavesharePicoBleImageAvailable === false
            : !wifiHub && this.wavesharePicoUsbImageAvailable === false)));
    const imageMissing = bridgeMissing || boardMissing;
    const baseLinkSummary = isBridge
      ? isExplicitS3Bridge
        ? "UART ↔ PoE Ethernet (:5480)"
        : "USB-A ↔ PoE Ethernet (:5480)"
      : isHub
        ? netHub
          ? "Ethernet (:5480)"
          : wifiHub
            ? this.wifiMode === "sta"
              ? `Wi-Fi Network · ${this.wifiSsid.trim() || "2.4 GHz"}`
              : `${isAndroid ? "Wi-Fi → Phone" : "Wi-Fi → App"} · ${this.wifiPass ? "WPA2" : "Open"}`
            : bleHub
              ? isAndroid ? "Bluetooth → Phone" : "Bluetooth → App"
              : isAndroid ? "USB-C → Phone" : "USB-C → Computer"
        : "2.4 GHz ESP-NOW → Hub";
    const linkSummary =
      !isBridge && !isAutoBoard && boardSpec.hasAntennaSwitch
        ? `${baseLinkSummary} · ${this.antennaMode === "external" ? "U.FL" : "Ceramic"}`
        : baseLinkSummary;
    const eraseBeforeFlash = !this.keepFingerprint;
    const totalSteps = this.orderedSteps.length;

    const pct = this.progress ? this.progress.percent : this.lastSuccessMsg ? 100 : 0;
    const statusText = this.progress
      ? this.progress.detail
      : this.lastSuccessMsg
        ? `✓ ${this.lastSuccessMsg}`
        : bridgeMissing
          ? `PoE Bridge firmware image (${bridgeFirmwareName}) is not included in this build.`
          : boardMissing
            ? `${boardSpec.name} firmware image (${this.selectedImageName}) is not included in this build.`
            : isAutoBoard
              ? `Ready to auto-detect and flash ${cleanLabel}. Choose the USB port after clicking Flash ${cleanLabel} to USB.`
              : `Ready to flash ${cleanLabel}. Choose the USB board when prompted after clicking Flash ${cleanLabel} to USB.`;

    return `
      <div class="flasher-wizard-body">
        <div class="flasher-wizard-intro">
          <div class="flasher-wizard-head">
            <h3 class="flasher-pane-title">Ready to flash ${esc(cleanLabel)}</h3>
            <span class="note flasher-step-count">Step ${totalSteps} of ${totalSteps}</span>
          </div>
          <p>${
            isBridge
              ? `Plug your <strong>${esc(bridgeBoardTitle)}</strong> USB-C port into this computer and click <strong>Flash PoE Bridge to USB</strong>.`
              : isAutoBoard
                ? `Plug in your <strong>${isPoeTimer ? "ESP32-P4" : "ESP32-C5"}</strong> timer board over USB-C and ${hasBrowserWebSerial() || isSimulatedUsbMode() ? "click" : "tap"} <strong>Flash ${esc(cleanLabel)} to USB</strong>. SlapRF detects your board model automatically and verifies it after flashing.`
                : hasBrowserWebSerial() || isSimulatedUsbMode()
                  ? `Plug in your <strong>${esc(boardSpec.name)}</strong> and click <strong>Flash ${esc(cleanLabel)} to USB</strong> to select the target USB board. After flashing, the board is read back once to confirm it works.`
                  : `Plug in your <strong>${esc(boardSpec.name)}</strong> over USB-C and tap <strong>Flash ${esc(cleanLabel)} to USB</strong> to select the target USB board. After flashing, the board is read back once to confirm it works.`
          }</p>
        </div>

        <div class="flasher-summary-grid">
          <div class="flasher-summary-cell">
            <span class="flasher-summary-label">${isBridge ? "Device" : "Timer"}</span>
            <strong class="flasher-summary-value mono">${esc(cleanLabel)}</strong>
          </div>
          <div class="flasher-summary-cell">
            <span class="flasher-summary-label">Role</span>
            <span class="flasher-summary-value"><span class="badge ${isHub || isBridge ? "tone-good" : ""}">${isBridge ? (isExplicitS3Bridge ? "ESP32-S3 · UART Bridge" : "ESP32-P4 · Serial Bridge") : isHub ? "Hub · Slot 1" : "Spoke · Slots 2–7"}</span></span>
          </div>
          <div class="flasher-summary-cell">
            <span class="flasher-summary-label">${isBridge ? "Firmware" : "Board"}</span>
            <span class="flasher-summary-value mono">${isBridge ? esc(bridgeFirmwareName) : `${isAutoBoard ? "Auto-detect" : esc(boardSpec.shortName)} · ${LATEST_FIRMWARE_VERSION}`}</span>
          </div>
          <div class="flasher-summary-cell">
            <span class="flasher-summary-label">Link</span>
            <span class="flasher-summary-value">${esc(linkSummary)}</span>
          </div>
        </div>

        ${
          isBridge
            ? ""
            : `<label class="flasher-erase-toggle-row">
          <div class="flasher-erase-toggle-text">
            <strong>Erase before flash</strong>
            <span>Wipe existing board identity and assign a brand-new ID (leave off when updating an existing timer).</span>
          </div>
          <span class="switch">
            <input
              type="checkbox"
              data-erase-before-flash="1"
              ${eraseBeforeFlash ? "checked" : ""}
              ${this.busy ? "disabled" : ""}
            />
            <span></span>
          </span>
        </label>`
        }

        <div class="flasher-progress ${this.busy ? "is-flashing" : ""} ${this.lastSuccessMsg && !this.busy ? "is-complete" : ""}">
          <div class="flasher-progress-top">
            <span class="flasher-progress-status">${esc(statusText)}</span>
            <span class="mono flasher-progress-pct">${pct}%</span>
          </div>
          <div class="meter flasher-meter">
            <span class="meter-fill ${this.lastSuccessMsg && !this.busy ? "tone-good" : ""}" style="width:${pct}%"></span>
          </div>
          <div class="flasher-progress-foot">
            <span class="note">Flashing runs over USB, or download the pre-configured .bin image</span>
            <div class="flasher-progress-foot-actions">
              <button
                type="button"
                class="btn btn-sm btn-ghost"
                data-download-bin="1"
                ${this.busy || imageMissing ? "disabled" : ""}
                title="Download the pre-configured .bin image"
              >
                <span>Download .bin</span>
              </button>
            </div>
          </div>
        </div>

        ${
          !webSerialOk
            ? `<p class="note">${FLASHER_NEEDS_WEBSERIAL}</p>`
            : ""
        }

        <div class="flasher-wizard-nav">
          ${
            this.busy
              ? `<button
                  type="button"
                  class="btn btn-bad"
                  data-cancel-flash="1"
                >
                  ${icons.close(15)}
                  <span>Cancel</span>
                </button>`
              : `<button
                  type="button"
                  class="btn"
                  data-wizard-prev="1"
                >
                  ${icons.chevronLeft(15)}
                  <span>Back</span>
                </button>`
          }

          ${
            this.lastSuccessMsg && !this.busy
              ? `<button
                  type="button"
                  class="btn flasher-btn-flash"
                  data-finish-wizard="1"
                >
                  ${icons.check(15)}
                  <span>Finish</span>
                </button>`
              : `<button
                  type="button"
                  class="btn flasher-btn-flash"
                  data-flash-usb="1"
                  ${this.busy || !webSerialOk || imageMissing ? "disabled" : ""}
                >
                  <span class="flasher-zap-icon">${icons.zap(15)}</span>
                  <span>${this.busy ? `Flashing ${esc(cleanLabel)}… (${pct}%)` : `Flash ${esc(cleanLabel)} to USB`}</span>
                </button>`
          }
        </div>
      </div>`;
  }

  private render(): void {
    const webSerialOk = isWebSerialSupported();
    const animClass =
      this.slideDir === "next"
        ? "is-slide-next"
        : this.slideDir === "prev"
          ? "is-slide-prev"
          : "";

    let stepContent = "";
    switch (this.step) {
      case "device":
        stepContent = this.renderStepDevice();
        break;
      case "network":
        stepContent = this.renderStepNetwork();
        break;
      case "identity":
        stepContent = this.renderStepIdentity();
        break;
      case "flash":
        stepContent = this.renderStepFlash(webSerialOk);
        break;
    }

    const nextHtml = `
      <div class="flasher flasher-wizard">
        ${this.renderStepper()}

        <div class="flasher-wizard-viewport${this.wifiSsidMenuOpen ? " has-open-menu" : ""}">
          <div class="flasher-wizard-stage ${animClass}">
            ${stepContent}
          </div>
        </div>

        ${
          this.step !== "flash" && this.progress
            ? `
          <div class="flasher-progress">
            <div class="flasher-progress-top">
              <span>${esc(this.progress.detail)}</span>
              <span class="mono">${this.progress.percent}%</span>
            </div>
            <div class="meter flasher-meter">
              <span class="meter-fill tone-good" style="width:${this.progress.percent}%"></span>
            </div>
          </div>`
            : ""
        }

        ${
          this.step !== "flash" && (this.detectSuccessMsg || this.lastSuccessMsg) && !this.busy
            ? `<div class="flasher-banner is-ok">✓ ${esc(this.detectSuccessMsg ?? this.lastSuccessMsg ?? "")}</div>`
            : ""
        }

        ${
          this.errorMsg && !this.busy
            ? `<div class="flasher-banner is-err">${esc(this.errorMsg)}</div>`
            : ""
        }
      </div>`;
    if (nextHtml === this.lastHtml && this.slideDir === "none") return;
    this.lastHtml = nextHtml;
    this.el.innerHTML = nextHtml;
  }
}
