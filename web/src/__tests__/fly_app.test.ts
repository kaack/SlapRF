import { FlyApp } from "../fly/FlyApp";
import { SimVirtualKeyboard } from "../fly/sim_keyboard";
import { isWakeLockEnabled } from "../core/wake_lock";
import {
  FlyPocketAudio,
  formatLapTimeForLuaSpeech,
  isAndroidVibrationPlatform,
  resolveSimMobilePlatform,
} from "../fly/fly_audio";
import { FlyBffClient, FlyRuntimeMode } from "../fly/fly_transport";
import { setPhononStreamSynthesizerForTest } from "../services/phonon_tts";
import {
  DecodedRadioFrame,
  packBandChByte,
  previewPracticeBandCells,
  RADIO_CMD_ADMIN_ACK_NOTICE,
  RADIO_CMD_PILOT_ARM_STATE,
  RADIO_CMD_PILOT_CLAIM_SLOT,
  RADIO_CMD_PILOT_HIST_SEEK,
  RADIO_CMD_PILOT_JOIN_EVENT,
  RADIO_CMD_PILOT_PRAC_CLAIM_CH,
  RADIO_CMD_PILOT_PRAC_DELETE_OWN_LAP,
  RADIO_CMD_PILOT_PRAC_SCRATCH_OWN_LAP,
  RADIO_CMD_PILOT_PRAC_TOGGLE_PIT,
  RADIO_CMD_PILOT_SIGN_OUT,
  RADIO_CMD_PILOT_TOGGLE_READY,
  RADIO_CMD_PILOT_ZIPPYQ_JOIN_CELL,
  RADIO_PAGE_DIR_SESSIONS,
  RADIO_PAGE_PILOT_CLAIM_UID,
  RADIO_PAGE_PRAC_PILOT_HIST,
  RADIO_PAGE_PRAC_PILOT_MAIN,
  RADIO_PAGE_RACE_PILOT_BOARD,
  RADIO_PAGE_RACE_PILOT_MAIN,
  RADIO_PAGE_RACE_PILOT_STATS,
  RADIO_PAGE_STANDINGS_NAMES,
  RADIO_HIST_TIMES_OFFSET,
  decodeRadioFrame,
} from "../fly/radio_bff_codec";
import { describe, expect, flushMicrotasks, getTestRoot, it } from "./harness";

class FakeFlyClient extends FlyBffClient {
  public fakeMode: FlyRuntimeMode = "native_server";
  public fakeBackend: "native" | "wasm" = "native";
  public fakeSimMode = false;
  public fakeServerArmed: boolean | null = null;
  public fakeAuthEnabled = false;
  public fakeSelfClaimAllowed = true;
  public myCallsign = "OneEye";
  public isDirector = false;
  public unifiedEvents: Array<{
    idx1: number;
    selected: boolean;
    active: boolean;
    paused: boolean;
    completed: boolean;
    generated: boolean;
    isPractice: boolean;
    metricCount: number;
    pilotCount: number;
    name: string;
  }> = [];
  public opMode: "practice" | "race" = "practice";
  public hasActiveEvent = true;
  public pracRunning = true;
  public pracPaused = false;
  public uidBound = false;
  public ready = false;
  public band = 1;
  public ch = 8;
  public pendingNotice = false;
  public pendingNoticeKind: 1 | 2 | 3 = 2;
  public pendingNoticeSeq = 9;
  public pendingNoticeTitle = "Race Control";
  public pendingNoticeMessage = "Report to start line";
  public pracHistSeekBase = 0;
  public pracHistLaps = [
    { lapIdLo16: 0x1020, lapNumber: 5, invalidated: false, isPb: true, lapCs: 1345 },
    { lapIdLo16: 0x1019, lapNumber: 4, invalidated: false, isPb: false, lapCs: 1390 },
  ];
  public sentCommands: Array<{
    page: number;
    offset: number;
    uidHex: string;
    cmd: number;
    arg0: number;
    arg1: number;
    extraAscii: string;
  }> = [];

  constructor() {
    super({ forceMode: "native" });
  }

  public override getMode(): FlyRuntimeMode {
    return this.fakeMode;
  }

  public override isDemoMode(): boolean {
    return this.fakeMode === "self_wasm" || this.fakeMode === "synced_app_tab";
  }

  public override isSimMode(): boolean {
    return this.fakeSimMode;
  }

  public override getServerArmed(): boolean | null {
    return this.fakeServerArmed;
  }

  public override isAuthEnabled(): boolean {
    return this.fakeAuthEnabled;
  }

  public override isSelfClaimAllowed(): boolean {
    return !this.fakeAuthEnabled && this.fakeSelfClaimAllowed;
  }

  public override async detectBackend(): Promise<"native" | "wasm"> {
    return this.fakeBackend;
  }

  public override async pollPage(
    page: number,
    offset: number,
    _uidHex: string
  ): Promise<DecodedRadioFrame> {
    if (this.pendingNotice) {
      return {
        kind: "admin_notice",
        page: 0x20,
        noticeSeq: this.pendingNoticeSeq,
        noticeKind: this.pendingNoticeKind,
        urgent: true,
        broadcast: false,
        ackSeq: 1,
        title: this.pendingNoticeTitle,
        message: this.pendingNoticeMessage,
      };
    }

    if (page === RADIO_PAGE_DIR_SESSIONS) {
      return {
        kind: "unified_status",
        page: 0x1c,
        ackSeq: 1,
        isDirector: this.isDirector,
        opMode: this.opMode,
        uidBound: this.uidBound,
        hasElrs: true,
        hasActiveEvent: this.hasActiveEvent,
        authEnabled: this.fakeAuthEnabled,
        selfClaimLocked: this.fakeAuthEnabled || !this.fakeSelfClaimAllowed,
        mySlot: this.uidBound ? 1 : 0,
        myBand: this.band,
        myCh: this.ch,
        myCallsign: this.uidBound ? this.myCallsign : "",
        myColorHex: "",
        startRow: 0,
        totalEvents: this.unifiedEvents.length || 1,
        events: this.unifiedEvents,
      };
    }

    if (page === RADIO_PAGE_PILOT_CLAIM_UID) {
      return {
        kind: "claim_uid",
        page: 0x1a,
        ackSeq: 1,
        count: 2,
        start: 0,
        total: 2,
        hasUid: true,
        isPracticeMode: this.opMode === "practice",
        authEnabled: this.fakeAuthEnabled,
        selfClaimLocked: this.fakeAuthEnabled || !this.fakeSelfClaimAllowed,
        wideMode: true,
        practicePilotCount: 2,
        rows: [
          { slotIndex: 1, band: 1, ch: 8, hasElrsUid: false, callsign: "OneEyeFPV" },
          { slotIndex: 2, band: 1, ch: 4, hasElrsUid: true, callsign: "FAERRY" },
        ],
      };
    }

    if (page === RADIO_PAGE_PRAC_PILOT_MAIN) {
      if (offset === 2) {
        return {
          kind: "pilot_profile",
          page: 0x15,
          ackSeq: 1,
          mySlot: 1,
          myBand: this.band,
          myCh: this.ch,
          callsign: "OneEyeFPV",
          hasGogglesUid: true,
          hasRadioUid: true,
          checkoutMarksDnc: false,
          authEnabled: this.fakeAuthEnabled,
          selfClaimLocked: this.fakeAuthEnabled || !this.fakeSelfClaimAllowed,
          gogglesUidHex: "44F381E29B0D",
          radioUidHex: "44F381E29B0D",
        };
      }
      if (offset === 3) {
        return {
          kind: "prac_event_info",
          page: 0x15,
          ackSeq: 1,
          hasSession: true,
          running: this.pracRunning,
          paused: this.pracPaused,
          uidBound: true,
          pilotCount: 2,
          packNum: 1,
          totalLaps: 12,
          sessionName: "Open Practice",
          myCallsign: this.myCallsign === "OneEye" ? "OneEyeFPV" : this.myCallsign,
        };
      }
      if ((offset & 0xf0) === 0x80) {
        const b = (offset >> 1) & 0x07;
        const activeSeeds = [
          {
            band: 1,
            ch: 4,
            state: "taken" as const,
            meArmed: false,
            otherArmed: false,
            whoShort: "FA",
          },
          {
            band: 1,
            ch: 8,
            state: "taken" as const,
            meArmed: false,
            otherArmed: false,
            whoShort: "BI",
          },
        ];
        if (this.ch > 0) {
          activeSeeds.push({
            band: this.band,
            ch: this.ch,
            state: "mine" as const,
            meArmed: false,
            otherArmed: false,
            whoShort: "",
          });
        }
        return {
          kind: "prac_channels",
          page: 0x15,
          ackSeq: 1,
          mySlot: 1,
          myBand: this.band,
          myCh: this.ch,
          isAirborne: false,
          vtxSeq: 1,
          packNum: 1,
          myCallsign: "OneEye",
          lapsCompleted: 5,
          lastLapCs: 1390,
          bestLapCs: 1345,
          best3ConsecCs: 4120,
          sessionLive: true,
          onTrack: this.ch > 0,
          isNewPb: false,
          joinedSession: true,
          hasElrs: true,
          isShared: false,
          activeOnRf: true,
          coPilotArmed: false,
          viewBand: b,
          cells: previewPracticeBandCells(activeSeeds, b),
        };
      }
      if ((offset & 0xf0) === 0x90) {
        const b = (offset >> 1) & 0x07;
        const half = (offset & 1) as 0 | 1;
        const activeSeeds = [
          {
            band: 1,
            ch: 4,
            state: "taken" as const,
            meArmed: false,
            otherArmed: false,
            whoShort: "FA",
          },
          {
            band: 1,
            ch: 8,
            state: "taken" as const,
            meArmed: false,
            otherArmed: false,
            whoShort: "BI",
          },
        ];
        if (this.ch > 0) {
          activeSeeds.push({
            band: this.band,
            ch: this.ch,
            state: "mine" as const,
            meArmed: false,
            otherArmed: false,
            whoShort: "",
          });
        }
        const cells = previewPracticeBandCells(activeSeeds, b);
        const names = [0, 1, 2, 3].map((i) => {
          const c = cells[half * 4 + i];
          if (!c || c.ch <= 0) return "";
          if (c.band === 1 && c.ch === 4) return "FAERRY";
          if (c.band === 1 && c.ch === 8) return "BigRamon";
          return "";
        });
        return {
          kind: "prac_ch_names12",
          page: 0x15,
          ackSeq: 1,
          band: b,
          half,
          names,
        };
      }
      return {
        kind: "prac_my_laps",
        page: 0x15,
        ackSeq: 1,
        mySlot: 1,
        myBand: this.band,
        myCh: this.ch,
        isAirborne: false,
        vtxSeq: 1,
        packNum: 1,
        myCallsign: "OneEye",
        fullCallsign: "OneEyeFPV",
        lapsCompleted: 5,
        validLapCount: 5,
        lastLapCs: 1390,
        bestLapCs: 1345,
        best3ConsecCs: 4120,
        avgLapCs: 1410,
        recentValidLaps: [{ lapNumber: 5, lapCs: 1390 }],
        crossingCounter: 5,
        sessionLive: true,
        onTrack: this.ch > 0,
        isNewPb: true,
        joinedSession: true,
        hasElrs: true,
        isShared: false,
        activeOnRf: true,
        coPilotArmed: false,
      };
    }

    if (page === RADIO_PAGE_PRAC_PILOT_HIST) {
      if (offset === RADIO_HIST_TIMES_OFFSET) {
        return {
          kind: "prac_hist_times",
          page: 0x16,
          ackSeq: 1,
          relStart: 0,
          completedEpochSec: this.pracHistLaps.map((_, idx) => 1798538414 - idx * 14),
        };
      }
      if (offset === 0) {
        return {
          kind: "prac_hist_summary",
          page: 0x16,
          ackSeq: 1,
          myLeaderRow: 1,
          recentLaps: [],
          leaders: [
            { callsign: "OneEyeFPV", bestLapCs: 1345 },
            { callsign: "FAERRY", bestLapCs: 1360 },
          ],
        };
      }
      if ((offset & 0x80) === 0 && offset >= 1) {
        const pbIdx = this.pracHistLaps.findIndex((l) => l.isPb && !l.invalidated);
        return {
          kind: "prac_hist_splits",
          page: 0x16,
          ackSeq: 1,
          sectorCount: 2,
          relStart: offset - 1,
          pbCs: 1345,
          pbLapIdx: pbIdx >= 0 ? pbIdx : 0,
          rows: [
            {
              breakSec: 75,
              sectors: [
                { cs: 615, badge: 1 },
                { cs: 730, badge: 0 },
              ],
            },
            {
              breakSec: 0,
              sectors: [
                { cs: 640, badge: 0 },
                { cs: 750, badge: 0 },
              ],
            },
          ],
        };
      }
      const pageSlice = this.pracHistLaps
        .slice(this.pracHistSeekBase, this.pracHistSeekBase + 8)
        .map((l) => ({ ...l }));
      return {
        kind: "prac_hist_paged",
        page: 0x16,
        ackSeq: 1,
        totalLaps: this.pracHistLaps.length,
        relStart: 0,
        laps: pageSlice,
      };
    }

    if (page === RADIO_PAGE_RACE_PILOT_MAIN) {
      if (offset === 2) {
        return {
          kind: "pilot_profile",
          page: 0x17,
          ackSeq: 1,
          mySlot: 1,
          myBand: 1,
          myCh: 1,
          callsign: "OneEyeFPV",
          hasGogglesUid: true,
          hasRadioUid: true,
          checkoutMarksDnc: false,
          authEnabled: this.fakeAuthEnabled,
          selfClaimLocked: this.fakeAuthEnabled || !this.fakeSelfClaimAllowed,
          gogglesUidHex: "44F381E29B0D",
          radioUidHex: "44F381E29B0D",
        };
      }
      if (offset === 1) {
        return {
          kind: "race_event_info",
          page: 0x17,
          ackSeq: 1,
          hasRace: true,
          raceLive: true,
          racePaused: false,
          isOpenQual: true,
          uidBound: true,
          checkoutMarksDnc: false,
          pilotCount: 8,
          totalHeats: 4,
          completedHeats: 1,
          eventName: "Friday Night OQ",
          stageTitle: "Qualifying",
          myCallsign: "OneEyeFPV",
        };
      }
      if ((offset & 0x80) !== 0) {
        return {
          kind: "race_heat_detail",
          page: 0x17,
          ackSeq: 1,
          relRow: offset & 0x1f,
          seats: [
            { band: 1, ch: 1, isMe: true, state: "occupied", label: "OneEyeFPV", colorIndex: 1 },
            { band: 1, ch: 3, isMe: false, state: "open", label: "" },
            { band: 1, ch: 6, isMe: false, state: "occupied", label: "FAERRY", colorIndex: 4 },
            { band: 1, ch: 8, isMe: false, state: "open", label: "" },
          ],
        };
      }
      return {
        kind: "race_main",
        page: 0x17,
        ackSeq: 1,
        mySlot: 1,
        myBand: 1,
        myCh: 1,
        isArmed: false,
        myFreqMhz: 5658,
        myCallsign: "OneEyeFPV",
        alertSeq: 0,
        alertType: 0,
        vtxSeq: 1,
        hasNextHeat: true,
        isReady: this.ready,
        isOpenQual: true,
        heatLive: false,
        emergencyStopped: false,
        autoRequeue: false,
        isAway: false,
        holdsUpcomingSeat: true,
        heatsAway: 0,
        heatLabel: "OQ-H2",
        rank: 1,
        standingsCount: 8,
        metricCs: 4050,
        bestLapCs: 1320,
        lastLapCs: 1340,
        lapsCompleted: 3,
        targetLaps: 3,
        cutline: 1,
        crossingCounter: 3,
        wonHoleshot: true,
        heatCountdown: false,
        heatInReview: false,
        heatConfirmed: false,
        pilotFinished: false,
        isQualifierHeat: true,
        isEliminated: false,
        heatPosition: 1,
        heatPilotCount: 4,
        clockRemainingSec: 90,
      };
    }

    if (page === RADIO_PAGE_RACE_PILOT_BOARD) {
      const allHeats = (offset & 0x80) === 0;
      return {
        kind: "race_queue",
        page: 0x18,
        ackSeq: 1,
        isOpenQual: true,
        canSelfJoin: !allHeats,
        autoRequeue: false,
        isAway: false,
        holdsUpcomingSeat: true,
        allHeats,
        totalRows: 1,
        currentRelRow: 0,
        myNextRelRow: 0,
        revision: 1,
        firstRow: 0,
        rows: [
          {
            relRow: 0,
            label: "OQ-H2",
            stateCode: 1,
            joinable: !allHeats,
            seats: [
              { seatIndex1: 1, band: 1, ch: 1, isMe: true, state: "occupied", callsign3: "ONE" },
              { seatIndex1: 2, band: 1, ch: 3, isMe: false, state: "open", callsign3: "" },
              { seatIndex1: 3, band: 1, ch: 6, isMe: false, state: "occupied", callsign3: "FAE" },
              { seatIndex1: 4, band: 1, ch: 8, isMe: false, state: "open", callsign3: "" },
            ],
          },
        ],
      };
    }

    if (page === RADIO_PAGE_RACE_PILOT_STATS) {
      if ((offset & 0x80) === 0 && offset >= 1) {
        return {
          kind: "race_heat_detail",
          page: 0x19,
          ackSeq: 1,
          relRow: offset - 1,
          seats: [
            { band: 1, ch: 1, isMe: true, state: "occupied", label: "OneEyeFPV", colorIndex: 1 },
            { band: 1, ch: 3, isMe: false, state: "open", label: "" },
            { band: 1, ch: 6, isMe: false, state: "occupied", label: "FAERRY", colorIndex: 4 },
            { band: 1, ch: 8, isMe: false, state: "open", label: "" },
          ],
        };
      }
      return {
        kind: "race_standings",
        page: 0x19,
        ackSeq: 1,
        cutline: 1,
        isQualCutline: true,
        myRank: 1,
        start: 0,
        totalStandings: 2,
        rows: [
          {
            rank: 1,
            isMe: true,
            callsign: "OneEye",
            metricCs: 4050,
            bestLapCs: 1320,
            colorIndex: 1,
          },
          {
            rank: 2,
            isMe: false,
            callsign: "FAERRY",
            metricCs: 4210,
            bestLapCs: 1380,
            colorIndex: 2,
          },
        ],
      };
    }

    if (page === RADIO_PAGE_STANDINGS_NAMES) {
      return {
        kind: "standings_names",
        page: 0x21,
        ackSeq: 1,
        start: 0,
        total: 2,
        names: [
          { rank: 1, callsign: "OneEyeFPV" },
          { rank: 2, callsign: "FAERRY" },
        ],
      };
    }

    throw new Error(`Unexpected page ${page}`);
  }

  public override async sendCommand(
    page: number,
    offset: number,
    uidHex: string,
    cmd: number,
    arg0 = 0,
    arg1 = 0,
    extraAscii = ""
  ): Promise<DecodedRadioFrame> {
    this.sentCommands.push({ page, offset, uidHex, cmd, arg0, arg1, extraAscii });
    if (cmd === RADIO_CMD_PILOT_CLAIM_SLOT) {
      this.uidBound = true;
    } else if (cmd === 0x4a) {
      this.uidBound = true;
      if (extraAscii.trim()) {
        this.myCallsign = extraAscii.trim();
      }
    } else if (cmd === RADIO_CMD_PILOT_PRAC_CLAIM_CH) {
      this.band = (arg0 >> 4) & 0x07;
      this.ch = arg0 & 0x0f;
    } else if (cmd === RADIO_CMD_PILOT_PRAC_TOGGLE_PIT) {
      if (arg0 === 1) {
        this.ch = 0;
      } else if (this.ch > 0) {
        this.ch = 0;
      } else {
        this.ch = 1;
      }
    } else if (cmd === RADIO_CMD_PILOT_HIST_SEEK) {
      this.pracHistSeekBase = (arg0 & 0xff) | ((arg1 & 0x07) << 8);
    } else if (cmd === RADIO_CMD_PILOT_PRAC_SCRATCH_OWN_LAP) {
      const id16 = (arg0 & 0xff) | ((arg1 & 0xff) << 8);
      const target = this.pracHistLaps.find((l) => l.lapIdLo16 === id16);
      if (target) target.invalidated = !target.invalidated;
    } else if (cmd === RADIO_CMD_PILOT_PRAC_DELETE_OWN_LAP) {
      const id16 = (arg0 & 0xff) | ((arg1 & 0xff) << 8);
      this.pracHistLaps = this.pracHistLaps.filter((l) => l.lapIdLo16 !== id16);
    } else if (cmd === RADIO_CMD_PILOT_TOGGLE_READY) {
      this.ready = arg0 === 1;
    } else if (cmd === RADIO_CMD_ADMIN_ACK_NOTICE) {
      this.pendingNotice = false;
    }
    return this.pollPage(RADIO_PAGE_DIR_SESSIONS, 0x80, uidHex);
  }
}

describe("FlyApp Pilot Companion (Lua-matched ribbon & pages)", () => {
  it("matches EdgeTX Lua Practice onboarding wizard, keeps bottom ribbon hidden until event join, and avoids password-form heuristics", async () => {
    const root = getTestRoot();
    const client = new FakeFlyClient();
    const app = new FlyApp(root, { client });
    try {
      await app.start();
      expect(root.querySelector("[data-testid='fly-signin-card']")).toBeTruthy();
      // Bottom ribbon must NEVER appear before loading into the main app!
      expect(root.querySelector("[data-testid='fly-bottom-ribbon']")).toBeNull();

      // Verify ELRS input never uses type="password" or a <form> wrapper (zero browser "Save password?" prompt!)
      const input = root.querySelector<HTMLInputElement>("[data-testid='fly-phrase-input']")!;
      expect(input.type).toBe("text");
      expect(input.classList.contains("is-masked-key")).toBe(true);
      expect(input.closest("form")).toBeNull();

      input.value = "oneeyefpv";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      expect(root.querySelector("[data-fly-uid-preview]")?.textContent).toBe("••••••••••••");

      root.querySelector<HTMLButtonElement>("[data-testid='fly-signin-submit']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();

      // Raw phrase & derived 6-byte UID are saved in localStorage for future Resume
      expect(localStorage.getItem("slaprf.fly.phrase.v1")).toBe("oneeyefpv");
      expect(localStorage.getItem("slaprf.fly.uid.v1")?.length).toBe(12);

      // Step 2b: Unpaired UID lands directly on the unified Option A Search-or-Create screen (zero extra interstitial page!)
      expect(root.querySelector("[data-testid='fly-unpaired-card']")).toBeNull();
      expect(root.querySelector("[data-testid='fly-claim-roster-card']")).toBeTruthy();
      expect(root.querySelector("[data-testid='fly-bottom-ribbon']")).toBeNull();
      expect(root.querySelectorAll("[title]").length).toBe(0);

      // Tap existing pilot row -> stages slot 1 locally and opens Step 2a confirmation (`Sign in as OneEye` | `Not me`)
      // without mutating server pairing yet!
      expect(root.textContent).toContain("OneEyeFPV");
      expect(root.querySelector("[data-testid='fly-claim-btn-1']")).toBeNull();
      root.querySelector<HTMLButtonElement>("[data-testid='fly-claim-row-1']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();

      expect(
        client.sentCommands.some((c) => c.cmd === RADIO_CMD_PILOT_CLAIM_SLOT && c.arg0 === 1)
      ).toBe(false);
      // Must NOT have joined the event yet — pilot must confirm on Step 2a and Step 3 first!
      expect(client.sentCommands.some((c) => c.cmd === RADIO_CMD_PILOT_JOIN_EVENT)).toBe(false);
      expect(root.querySelector("[data-testid='fly-profile-confirm-card']")).toBeTruthy();
      expect(root.querySelector("[data-testid='fly-continue-as-btn']")?.textContent).toContain(
        "Sign in as OneEye"
      );
      expect(root.querySelector("[data-testid='fly-not-me-btn']")).toBeTruthy();
      expect(root.querySelector("[data-testid='fly-bottom-ribbon']")).toBeNull();

      // Tapping "Not me" clears staged pilot and opens roster picker; picking slot 1 again re-stages it cleanly
      root.querySelector<HTMLButtonElement>("[data-testid='fly-not-me-btn']")!.click();
      await flushMicrotasks();
      expect(root.querySelector("[data-testid='fly-claim-roster-card']")).toBeTruthy();
      root.querySelector<HTMLButtonElement>("[data-testid='fly-claim-row-1']")!.click();
      await flushMicrotasks();
      expect(root.querySelector("[data-testid='fly-profile-confirm-card']")).toBeTruthy();

      // Tapping "Sign in as OneEye" commits PILOT_CLAIM_SLOT (`0x40`, pairOnly) on the server and advances to Step 3 (`Join practice`)!
      root.querySelector<HTMLButtonElement>("[data-testid='fly-continue-as-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(
        client.sentCommands.some((c) => c.cmd === RADIO_CMD_PILOT_CLAIM_SLOT && c.arg0 === 1)
      ).toBe(true);
      expect(root.querySelector("[data-testid='fly-join-event-card']")).toBeTruthy();
      expect(root.querySelector("[data-testid='fly-not-me-btn']")).toBeNull();
      expect(root.querySelector("[data-testid='fly-bottom-ribbon']")).toBeNull();

      // Tapping "Join practice" dispatches CMD_PILOT_JOIN_EVENT, writes last_target="pp", and reveals the bottom ribbon!
      root.querySelector<HTMLButtonElement>("[data-testid='fly-join-event-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      await flushMicrotasks();

      expect(
        client.sentCommands.some((c) => c.cmd === RADIO_CMD_PILOT_JOIN_EVENT && c.arg0 === 0)
      ).toBe(true);
      expect(localStorage.getItem("slaprf.fly.last_target.v1")).toBe("pp");
      expect(root.querySelector("[data-testid='fly-prac-main-card']")).toBeTruthy();
      expect(root.querySelector("[data-testid='fly-prac-last-lap']")?.textContent).toBe("13.90s");
      expect(root.querySelector("[data-testid='fly-bottom-ribbon']")).toBeTruthy();

      // My Practice renders the headless recent-laps table directly below the action bar (no "Recent laps" header or "All laps" button)
      expect(root.querySelector(".fly-inline-recent")).toBeNull();
      const recentCard = root.querySelector<HTMLElement>("[data-testid='fly-prac-recent-card']")!;
      expect(recentCard).toBeTruthy();
      expect(recentCard.querySelector(".rc-panel-header")).toBeNull();
      expect(recentCard.querySelector("[data-testid='fly-open-all-laps-btn']")).toBeNull();
      expect(recentCard.querySelector("[data-testid='fly-recent-lap-5']")).toBeTruthy();
      expect(recentCard.querySelector("[data-testid='fly-recent-lap-4']")).toBeTruthy();

      // Verify "Idle" topbar pill uses dark surface-2 token (never bright browser ButtonFace),
      // uses sans-serif (no .mono), and keeps the same DOM button across background polls so :hover never flashes!
      client.ch = 0;
      await app.pollNow(true);
      const idlePill = root.querySelector<HTMLButtonElement>("[data-testid='fly-ch-pill-btn']")!;
      expect(idlePill).toBeTruthy();
      expect(idlePill.textContent?.trim()).toBe("Idle");
      expect(idlePill.querySelector(".mono")).toBeNull();
      const pillBg = window.getComputedStyle(idlePill).backgroundColor;
      // Must be dark --surface-2 (e.g. rgb(22, 26, 33)), never bright gray ButtonFace (rgb(239, 239, 239) / > 100)!
      const rgbNums = (pillBg.match(/\d+/g) || []).map(Number);
      expect(rgbNums.length).toBeGreaterThanOrEqual(3);
      expect(rgbNums[0]).toBeLessThan(60);
      await app.pollNow(false);
      await app.pollNow(false);
      expect(root.querySelector("[data-testid='fly-ch-pill-btn']")).toBe(idlePill);

      // Verify exact Lua Practice menu order on the floating bottom ribbon
      const pracNavIds = Array.from(
        root.querySelectorAll<HTMLButtonElement>("[data-fly-nav-tab]")
      ).map((b) => b.dataset.flyNavTab);
      expect(pracNavIds).toEqual(["practice", "channels", "laps", "profile", "settings"]);

      // Open Channels tab and pick open card R3
      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-channels']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(root.querySelector("[data-testid='fly-prac-channels-card']")).toBeTruthy();
      root.querySelector<HTMLButtonElement>("[data-testid='fly-pick-ch-R3']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();

      // Verify channel card top row places status LED top-left and frequency MHz top-right,
      // and R8 displays full 12-char callsign "BigRamon" (never truncated to 2-char "BI")!
      const claimedR3Card = root.querySelector<HTMLButtonElement>("[data-testid='fly-pick-ch-R3']")!;
      const cardTopChildren = Array.from(
        claimedR3Card.querySelector(".fly-ch-card-top")?.children ?? []
      ) as HTMLElement[];
      expect(cardTopChildren.length).toBe(2);
      expect(cardTopChildren[0].classList.contains("fly-ch-card-led")).toBe(true);
      expect(cardTopChildren[0].querySelector(".dot.is-live")).toBeTruthy();
      expect(cardTopChildren[1].classList.contains("fly-ch-card-mhz")).toBe(true);
      expect(cardTopChildren[1].textContent?.trim()).toBe("5732");

      const r8Card = root.querySelector<HTMLButtonElement>("[data-testid='fly-pick-ch-R8']")!;
      expect(r8Card).toBeTruthy();
      expect(r8Card.querySelector(".fly-ch-card-sub")?.textContent?.trim()).toBe("BigRamon");

      // Switching band to Fatshark (band 2) keeps active pilots pinned on R3, R4 (FAERRY), and R8 (BigRamon),
      // excludes overlapping Fatshark channels (F1=5740 overlaps R3=5732, F2=5760 & F3=5780 overlap R4=5769),
      // and offers non-overlapping Fatshark channels like F5 (5820 MHz)!
      root.querySelector<HTMLButtonElement>("[data-fly-picker-band='2']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(root.querySelector("[data-testid='fly-pick-ch-R3']")).toBeTruthy();
      expect(
        root.querySelector("[data-testid='fly-pick-ch-R4'] .fly-ch-card-sub")?.textContent?.trim()
      ).toBe("FAERRY");
      expect(
        root.querySelector("[data-testid='fly-pick-ch-R8'] .fly-ch-card-sub")?.textContent?.trim()
      ).toBe("BigRamon");
      expect(root.querySelector("[data-testid='fly-pick-ch-F1']")).toBeNull();
      expect(root.querySelector("[data-testid='fly-pick-ch-F2']")).toBeNull();
      expect(root.querySelector("[data-testid='fly-pick-ch-F3']")).toBeNull();
      expect(root.querySelector("[data-testid='fly-pick-ch-F5']")).toBeTruthy();

      // Verify binary codec decodes multi-band Page 0x15 for Boscam A (0x41..0x48) & IMD6 (0x51..0x56)
      // where (band<<4)|ch >= 0x41!
      const mbPkt = new Uint8Array(54);
      mbPkt[0] = 0x53;
      mbPkt[1] = 0x15;
      mbPkt[22] = (4 << 3) | 2; // viewBand=4 (Boscam A), slot 0 taken
      mbPkt[23] = 0x11; // R1
      mbPkt[24] = "F".charCodeAt(0);
      mbPkt[25] = "A".charCodeAt(0);
      mbPkt[26] = 0; // slot 1 open
      mbPkt[27] = 0x42; // A2 (0x42 === 'B' >= 0x41!)
      const decMb = decodeRadioFrame(mbPkt);
      expect(decMb.kind).toBe("prac_channels");
      if (decMb.kind === "prac_channels") {
        expect(decMb.viewBand).toBe(4);
        expect(decMb.cells[0].band).toBe(1);
        expect(decMb.cells[0].ch).toBe(1);
        expect(decMb.cells[0].whoShort).toBe("FA");
        expect(decMb.cells[1].band).toBe(4);
        expect(decMb.cells[1].ch).toBe(2);
        expect(decMb.cells[2].ch).toBe(0);
      }

      expect(
        client.sentCommands.some(
          (c) => c.cmd === RADIO_CMD_PILOT_PRAC_CLAIM_CH && c.arg0 === packBandChByte(1, 3)
        )
      ).toBe(true);

      // Open Laps tab and verify sector splits + wall-clock completion timestamp + zigzag pack break divider (and ONLY own laps!)
      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-laps']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(root.querySelector("[data-testid='fly-prac-hist-card']")).toBeTruthy();
      expect(root.textContent).toContain("S1");
      expect(root.textContent).toContain("Break 1m 15s");
      expect(root.textContent).not.toContain("Session fastest");
      expect(root.textContent).not.toContain("FAERRY");
      expect(
        root.querySelector(".fly-laps-table")?.getAttribute("data-sec-cols")
      ).toBe("2");
      expect(root.querySelectorAll(".fly-laps-col-clock").length).toBeGreaterThanOrEqual(2);
      expect(isWakeLockEnabled()).toBe(true);

      // Verify binary codec round-trips 0x16 wall-clock timestamps sub-page (0x7F)
      const timesPkt = new Uint8Array(54);
      timesPkt[0] = 0x53;
      timesPkt[1] = 0x16;
      timesPkt[2] = 0x7f;
      timesPkt[3] = 9;
      timesPkt[4] = 0;
      timesPkt[5] = 2;
      new DataView(timesPkt.buffer).setUint32(6, 1798538414, true);
      new DataView(timesPkt.buffer).setUint32(10, 1798538400, true);
      const decTimes = decodeRadioFrame(timesPkt);
      expect(decTimes.kind).toBe("prac_hist_times");
      if (decTimes.kind === "prac_hist_times") {
        expect(decTimes.completedEpochSec).toEqual([1798538414, 1798538400]);
      }

      // Unscratched rows must NOT render a Scratch button or trash delete button!
      expect(root.textContent).not.toContain("Scratch");
      expect(root.querySelector("[data-fly-delete-lap]")).toBeNull();

      // Tap lap #4 row to scratch it -> entire row strikes through (lap number, splits/delta, time) and reveals trash button ONLY on lap #4!
      root.querySelector<HTMLElement>("[data-testid='fly-hist-lap-4']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      const scratchCmds = client.sentCommands.filter(
        (c) => c.cmd === RADIO_CMD_PILOT_PRAC_SCRATCH_OWN_LAP
      );
      expect(scratchCmds.length).toBe(1);
      const scratchedRow4 = root.querySelector<HTMLElement>("[data-testid='fly-hist-lap-4']")!;
      expect(scratchedRow4?.classList.contains("is-scratched")).toBe(true);
      expect(
        window.getComputedStyle(scratchedRow4.querySelector<HTMLElement>(".fly-laps-col-num span")!)
          .textDecorationLine
      ).toContain("line-through");
      expect(
        window.getComputedStyle(scratchedRow4.querySelector<HTMLElement>(".fly-laps-col-time")!)
          .textDecorationLine
      ).toContain("line-through");
      for (const cell of Array.from(
        scratchedRow4.querySelectorAll<HTMLElement>(
          ".fly-laps-col-sec, .fly-laps-col-delta, .fly-laps-col-clock"
        )
      )) {
        expect(window.getComputedStyle(cell).textDecorationLine).toContain("line-through");
      }
      expect(
        window.getComputedStyle(scratchedRow4.querySelector<HTMLElement>("[data-testid='fly-delete-lap-4']")!)
          .textDecorationLine
      ).not.toContain("line-through");
      expect(root.querySelector("[data-testid='fly-delete-lap-4']")).toBeTruthy();
      expect(root.querySelector("[data-testid='fly-delete-lap-5']")).toBeNull();

      // Tapping trash button on scratched lap #4 opens confirm modal without re-toggling scratch!
      root.querySelector<HTMLButtonElement>("[data-testid='fly-delete-lap-4']")!.click();
      await flushMicrotasks();
      expect(
        client.sentCommands.filter((c) => c.cmd === RADIO_CMD_PILOT_PRAC_SCRATCH_OWN_LAP).length
      ).toBe(1);
      const confirmDeleteBtn = document.querySelector<HTMLButtonElement>(
        ".slaprf-modal [data-modal-confirm]"
      )!;
      expect(confirmDeleteBtn).toBeTruthy();
      confirmDeleteBtn.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(
        client.sentCommands.some((c) => c.cmd === RADIO_CMD_PILOT_PRAC_DELETE_OWN_LAP)
      ).toBe(true);
      expect(root.querySelector("[data-testid='fly-hist-lap-4']")).toBeNull();

      // Open Settings tab and switch Lap Audio to Beep mode via dropdown
      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-settings']")!.click();
      await flushMicrotasks();
      const audioModeSel = root.querySelector<HTMLSelectElement>("[data-testid='fly-audio-mode-select']")!;
      expect(audioModeSel).toBeTruthy();
      audioModeSel.value = "beep";
      audioModeSel.dispatchEvent(new Event("change", { bubbles: true }));
      await flushMicrotasks();
      expect(localStorage.getItem("slaprf.fly.audio.v1")).toBe("beep");

      // Verify back-stack navigation walks backward through visited tabs: Settings -> Laps -> Channels -> My Practice
      app.navigateBack();
      await flushMicrotasks();
      expect(root.querySelector("[data-testid='fly-prac-hist-card']")).toBeTruthy();
      app.navigateBack();
      await flushMicrotasks();
      expect(root.querySelector("[data-testid='fly-prac-channels-card']")).toBeTruthy();
      app.navigateBack();
      await flushMicrotasks();
      expect(root.querySelector("[data-testid='fly-prac-main-card']")).toBeTruthy();
    } finally {
      app.destroy();
    }
  });

  it("boots into Resuming session when reopened, supports Race tabs, and returns to Continue as / Not me on Sign out", async () => {
    const root = getTestRoot();
    const client = new FakeFlyClient();
    client.opMode = "race";
    client.uidBound = true;
    localStorage.setItem("slaprf.fly.uid.v1", "44F381E29B0D");
    localStorage.setItem("slaprf.fly.phrase.v1", "oneeyefpv");
    localStorage.setItem("slaprf.fly.last_target.v1", "rp");

    const app = new FlyApp(root, { client });
    try {
      await app.start();
      // Reopening with saved UID + last_target shows Lua's "Resuming session" page with no bottom ribbon!
      expect(root.querySelector("[data-testid='fly-resume-card']")).toBeTruthy();
      expect(root.querySelector("[data-testid='fly-bottom-ribbon']")).toBeNull();
      expect(root.textContent).toContain("OneEyeFPV");
      expect(root.textContent).toContain("Friday Night OQ");

      // Tap Resume -> joins event and loads into My Race
      root.querySelector<HTMLButtonElement>("[data-testid='fly-resume-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      await flushMicrotasks();

      expect(root.querySelector("[data-testid='fly-race-main-card']")).toBeTruthy();
      expect(root.textContent).toContain("Friday Night OQ");

      // Verify exact Lua Open Qualifier Race menu order on the floating bottom ribbon
      const raceNavIds = Array.from(
        root.querySelectorAll<HTMLButtonElement>("[data-fly-nav-tab]")
      ).map((b) => b.dataset.flyNavTab);
      expect(raceNavIds).toEqual([
        "race",
        "queue",
        "schedule",
        "standings",
        "profile",
        "settings",
      ]);

      // Ready up on staged heat
      root.querySelector<HTMLButtonElement>("[data-testid='fly-race-ready-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(
        client.sentCommands.some(
          (c) => c.cmd === RADIO_CMD_PILOT_TOGGLE_READY && c.arg0 === 1 && c.arg1 === 1
        )
      ).toBe(true);

      // Switch to Queue tab and tap open seat 2 (`+ Join`) in the 4-seat matrix
      root.querySelector<HTMLButtonElement>("[data-testid='fly-race-tab-queue']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(root.textContent).toContain("FAERRY");
      const seat2 = root.querySelector<HTMLButtonElement>("[data-testid='fly-seat-OQ-H2-2']")!;
      seat2.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(
        client.sentCommands.some(
          (c) =>
            c.cmd === RADIO_CMD_PILOT_ZIPPYQ_JOIN_CELL &&
            c.arg0 === 255 &&
            (c.arg1 & 0x0f) === 2 &&
            c.extraAscii === "OQ-H2"
        )
      ).toBe(true);

      // Switch to Schedule tab (`0x18 o=0x00`)
      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-schedule']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(root.textContent).toContain("Jump to my heat");

      // Switch to Standings tab and verify 11-char callsign hydrated from 0x21 + zigzag Below cutoff
      root.querySelector<HTMLButtonElement>("[data-testid='fly-race-tab-standings']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(root.textContent).toContain("OneEyeFPV");
      expect(root.textContent).toContain("Below cutoff");

      // 1) Deliver Remote Buzz (0x20 kind=1): auto-acks (0x52) immediately and shows non-blocking toast instead of modal
      document.querySelectorAll(".toast").forEach((el) => el.remove());
      client.pendingNotice = true;
      client.pendingNoticeKind = 1;
      client.pendingNoticeSeq = 8;
      client.pendingNoticeTitle = "BUZZ";
      client.pendingNoticeMessage = "Race Director buzzed your radio";
      await app.pollNow(true);
      await flushMicrotasks();
      expect(root.querySelector("[data-testid='fly-admin-notice-modal']")).toBeNull();
      expect(
        client.sentCommands.some((c) => c.cmd === RADIO_CMD_ADMIN_ACK_NOTICE && c.arg0 === 8)
      ).toBe(true);
      expect(document.body.textContent).toContain("Race Director buzzed you.");

      // 2) Deliver Priority Message (0x20 kind=2): auto-acks (0x52) so telemetry resumes while modal stays visible until Acknowledge
      client.pendingNotice = true;
      client.pendingNoticeKind = 2;
      client.pendingNoticeSeq = 9;
      client.pendingNoticeTitle = "Race Control";
      client.pendingNoticeMessage = "Report to start line";
      await app.pollNow(true);
      await flushMicrotasks();
      expect(root.querySelector("[data-testid='fly-admin-notice-modal']")).toBeTruthy();
      expect(
        client.sentCommands.some((c) => c.cmd === RADIO_CMD_ADMIN_ACK_NOTICE && c.arg0 === 9)
      ).toBe(true);
      root.querySelector<HTMLButtonElement>("[data-testid='fly-ack-notice-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(root.querySelector("[data-testid='fly-admin-notice-modal']")).toBeNull();

      // Open Profile tab -> ELRS UID is shown directly unmasked (no eye toggle needed on pilot's own phone!),
      // and Switch (`0x41 arg1=0x02` when Authentication is OFF) returns to Choose pilot profile (`Continue as OneEye` | `Not me`)!
      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-profile']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(root.querySelector("[data-testid='fly-profile-uid']")?.textContent).toBe(
        "44:F3:81:E2:9B:0D"
      );
      expect(root.querySelector("[data-testid='fly-profile-uid-hex-tag']")?.textContent).toBe(
        "(Hex)"
      );
      expect(root.querySelector("[data-testid='fly-profile-uid-dec-tag']")?.textContent).toBe(
        "(Dec.)"
      );
      expect(root.querySelector("[data-testid='fly-toggle-profile-uid']")).toBeNull();
      const signOutBtn = root.querySelector<HTMLButtonElement>("[data-testid='fly-checkout-btn']")!;
      expect(signOutBtn.textContent?.trim()).toBe("Sign out");
      expect(root.querySelector("[data-testid='fly-unpair-btn']")).toBeNull();
      signOutBtn.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(
        client.sentCommands.some(
          (c) => c.cmd === RADIO_CMD_PILOT_SIGN_OUT && c.arg0 === 3 && c.arg1 === 0x02
        )
      ).toBe(true);
      expect(localStorage.getItem("slaprf.fly.last_target.v1")).toBeNull();
      expect(root.querySelector("[data-testid='fly-profile-confirm-card']")).toBeTruthy();
      expect(root.querySelector("[data-testid='fly-continue-as-btn']")?.textContent).toContain(
        "Sign in as OneEye"
      );
      expect(root.querySelector("[data-testid='fly-not-me-btn']")).toBeTruthy();
      expect(root.querySelector("[data-testid='fly-bottom-ribbon']")).toBeNull();
    } finally {
      app.destroy();
    }
  });

  it("preserves user ribbon scroll position across 160ms BFF poll ticks and keeps edge fades non-blocking", async () => {
    const root = getTestRoot();
    localStorage.setItem("slaprf.fly.uid.v1", "44F381E29B0D");
    localStorage.setItem("slaprf.fly.last_target.v1", "rp");

    const client = new FakeFlyClient();
    client.opMode = "race";
    client.uidBound = true;
    const app = new FlyApp(root, { client });
    try {
      await app.start();
      root.querySelector<HTMLButtonElement>("[data-testid='fly-resume-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      await flushMicrotasks();

      const dock = root.querySelector<HTMLElement>("[data-testid='fly-bottom-ribbon']")!;
      const track = root.querySelector<HTMLElement>("[data-fly-dock-scroll-track]")!;
      expect(dock).toBeTruthy();
      expect(track).toBeTruthy();

      // With fly.css loaded and 6 Open Qualifier tabs, the expanded 432px max-width ribbon still overflows smoothly!
      expect(track.scrollWidth).toBeGreaterThan(track.clientWidth + 16);

      // Simulate pilot swiping the ribbon to scrollLeft = 18 while staying on My Race (index 0).
      track.scrollLeft = 18;
      track.dispatchEvent(new Event("scroll"));
      expect(Math.round(track.scrollLeft)).toBe(18);

      // Repeated background 160 ms BFF polls must NOT yank scrollLeft back to 0!
      await app.pollNow(false);
      await app.pollNow(true);
      expect(Math.round(track.scrollLeft)).toBe(18);

      // Edge cue spans must have pointer-events: none so thumb drags starting near the edge are never blocked.
      const edges = dock.querySelectorAll<HTMLElement>(".fly-dock-edge");
      expect(edges.length).toBe(2);
      edges.forEach((edge) => {
        expect(edge.tagName).toBe("SPAN");
        expect(edge.getAttribute("aria-hidden")).toBe("true");
        expect(window.getComputedStyle(edge).pointerEvents).toBe("none");
      });

      // Tapping Settings auto-reveals the rightmost tab, and tapping My Race snaps back to 0.
      const maxScroll = track.scrollWidth - track.clientWidth;
      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-settings']")!.click();
      await flushMicrotasks();
      expect(Math.round(track.scrollLeft)).toBeGreaterThanOrEqual(Math.floor(maxScroll) - 1);
      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-race']")!.click();
      await flushMicrotasks();
      expect(Math.round(track.scrollLeft)).toBe(0);

      // Compact item spacing check: zero dedicated "More" tab in the track — vertical 3-dots trigger sits along the right edge of the dock.
      expect(track.querySelector("[data-testid='fly-tab-more']")).toBeNull();
      const moreEdgeBtn = dock.querySelector<HTMLButtonElement>("[data-testid='fly-tab-more']")!;
      expect(moreEdgeBtn).toBeTruthy();
      expect(moreEdgeBtn.textContent?.trim()).toBe("");
      track.querySelectorAll<HTMLElement>(".fly-dock-item").forEach((btn) => {
        expect(btn.offsetWidth).toBeGreaterThanOrEqual(54);
        expect(btn.offsetWidth).toBeLessThanOrEqual(96);
      });
    } finally {
      app.destroy();
    }
  });

  it("keeps the Settings language switcher popover open across background BFF polls and DOM mutations", async () => {
    const root = getTestRoot();
    localStorage.setItem("slaprf.fly.uid.v1", "44F381E29B0D");
    localStorage.setItem("slaprf.fly.last_target.v1", "pp");

    const client = new FakeFlyClient();
    client.opMode = "practice";
    client.uidBound = true;
    const app = new FlyApp(root, { client });
    try {
      await app.start();
      root.querySelector<HTMLButtonElement>("[data-testid='fly-resume-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();

      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-settings']")!.click();
      await flushMicrotasks();

      const langPill = root.querySelector<HTMLButtonElement>("[data-open-locale-pill]")!;
      expect(langPill).toBeTruthy();
      langPill.click();
      await flushMicrotasks();

      expect(document.querySelector(".custom-select-popover")).toBeTruthy();

      // Background BFF poll ticks must NOT close the open language popover!
      await app.pollNow(false);
      await app.pollNow(true);
      expect(document.querySelector(".custom-select-popover")).toBeTruthy();

      // Even if a re-render forces DOM replacement on Settings (e.g. connection status or audio toggle),
      // custom_select reconciliation must re-anchor to the replacement sidebar-lang-select instead of closing!
      client.myCallsign = "OneEyeX";
      await app.pollNow(false);
      const popAfterMutation = document.querySelector<HTMLElement>(".custom-select-popover");
      expect(popAfterMutation).toBeTruthy();

      // Clicking the pill again toggles it closed cleanly.
      const livePill = root.querySelector<HTMLButtonElement>("[data-open-locale-pill]")!;
      livePill.click();
      await flushMicrotasks();
      expect(document.querySelector(".custom-select-popover")).toBeNull();
    } finally {
      app.destroy();
    }
  });

  it("toggles Sim mode arm via the SlapRF logo, shows neutral inline announcer on/off chip without toast, and supports Phonon voices", async () => {
    const root = getTestRoot();
    localStorage.setItem("slaprf.fly.uid.v1", "44F381E29B0D");
    localStorage.setItem("slaprf.fly.last_target.v1", "pp");

    let phononCalls: Array<{ text: string; voice?: string }> = [];
    setPhononStreamSynthesizerForTest(async (text, opts) => {
      phononCalls.push({ text, voice: opts.voice });
      return {
        sampleRate: 24000,
        cancel: () => undefined,
        async *[Symbol.asyncIterator]() {
          yield new Float32Array(240);
        },
      };
    });

    const client = new FakeFlyClient();
    client.opMode = "practice";
    client.uidBound = true;
    client.fakeSimMode = false;
    const app = new FlyApp(root, { client });
    try {
      await app.start();
      root.querySelector<HTMLButtonElement>("[data-testid='fly-resume-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();

      // 1. In Real mode (fakeSimMode = false — even if mode is synced_app_tab in browser WebSerial/BLE mode!),
      //    the brand mark is a non-interactive <span>, never an arm button.
      client.fakeMode = "synced_app_tab";
      await app.pollNow(false);
      expect(root.querySelector("[data-testid='fly-sim-arm-btn']")).toBeNull();
      client.fakeMode = "native_server";
      await app.pollNow(false);
      expect(root.querySelector("[data-testid='fly-sim-arm-btn']")).toBeNull();

      // Enable Sim mode -> brand mark becomes the interactive Sim arm/disarm button without locking the UI!
      client.fakeSimMode = true;
      await app.pollNow(false);
      const armBtn = root.querySelector<HTMLButtonElement>("[data-testid='fly-sim-arm-btn']")!;
      expect(armBtn).toBeTruthy();
      expect(armBtn.getAttribute("aria-pressed")).toBe("false");

      armBtn.click();
      await flushMicrotasks();
      expect(
        client.sentCommands.some((c) => c.cmd === RADIO_CMD_PILOT_ARM_STATE && c.arg0 === 1)
      ).toBe(true);
      expect(
        root.querySelector<HTMLButtonElement>("[data-testid='fly-sim-arm-btn']")?.classList.contains("is-sim-armed")
      ).toBe(true);

      // UI remains completely unlocked while armed (pilot can still navigate tabs freely).
      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-channels']")!.click();
      await flushMicrotasks();
      expect(root.querySelector("[data-testid='fly-prac-channels-card']")).toBeTruthy();

      // Tapping the logo again disarms (`arg0 = 0`).
      root.querySelector<HTMLButtonElement>("[data-testid='fly-sim-arm-btn']")!.click();
      await flushMicrotasks();
      expect(
        client.sentCommands.some((c) => c.cmd === RADIO_CMD_PILOT_ARM_STATE && c.arg0 === 0)
      ).toBe(true);
      expect(
        root.querySelector<HTMLButtonElement>("[data-testid='fly-sim-arm-btn']")?.getAttribute("aria-pressed")
      ).toBe("false");

      // Switching backend from Sim back to Real immediately removes the arm button from the logo.
      client.fakeSimMode = false;
      await app.pollNow(false);
      expect(root.querySelector("[data-testid='fly-sim-arm-btn']")).toBeNull();
      client.fakeSimMode = true;
      await app.pollNow(false);

      // 2. Return to My Practice and tap the top-bar announcer button:
      //    Matches the main web app 1-to-1: stays an icon-only button (`btn-armed` when ON, `btn-ghost` when OFF,
      //    zero spelled-out text inside the button, zero toast), and voices "Announcer off" / "Announcer on"!
      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-practice']")!.click();
      await flushMicrotasks();
      document.querySelectorAll(".toast").forEach((el) => el.remove());

      const audioToggle = root.querySelector<HTMLButtonElement>("[data-testid='fly-audio-toggle']")!;
      expect(audioToggle.classList.contains("btn-icon")).toBe(true);
      expect(audioToggle.classList.contains("btn-armed")).toBe(true);
      expect(audioToggle.textContent?.trim()).toBe("");

      audioToggle.click();
      await flushMicrotasks();
      expect(document.querySelectorAll(".toast").length).toBe(0);
      const afterMuteBtn = root.querySelector<HTMLButtonElement>("[data-testid='fly-audio-toggle']")!;
      expect(afterMuteBtn.classList.contains("btn-ghost")).toBe(true);
      expect(afterMuteBtn.classList.contains("btn-armed")).toBe(false);
      expect(afterMuteBtn.textContent?.trim()).toBe("");

      afterMuteBtn.click();
      await flushMicrotasks();
      expect(document.querySelectorAll(".toast").length).toBe(0);
      const afterEnableBtn = root.querySelector<HTMLButtonElement>("[data-testid='fly-audio-toggle']")!;
      expect(afterEnableBtn.classList.contains("btn-armed")).toBe(true);
      expect(afterEnableBtn.textContent?.trim()).toBe("");

      // 3. Open Settings -> verify Phonon voices are hidden in UI while Studio voices (`Orus` & `Fola`) are exposed and auto-preview
      const appAudio = (app as unknown as { audio: FlyPocketAudio }).audio;
      const piperSpoken: Array<{ text: string; uri: string }> = [];
      appAudio.piper.isVoiceLoaded = () => true;
      appAudio.piper.speak = async (text: string, uri: string) => {
        piperSpoken.push({ text, uri });
      };

      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-settings']")!.click();
      await flushMicrotasks();

      expect(root.querySelector("[data-testid='fly-preview-voice']")).toBeNull();
      expect(root.querySelector(".fly-pref-sub")).toBeNull();

      const voiceSel = root.querySelector<HTMLSelectElement>("#fly-voice-select")!;
      expect(voiceSel).toBeTruthy();
      const optionValues = Array.from(voiceSel.options).map((o) => o.value);
      expect(optionValues).toContain("piper:en_US-slaprf_orus-medium");
      expect(optionValues).toContain("piper:en_US-slaprf_fola-medium");
      expect(optionValues.some((v) => v.startsWith("phonon:"))).toBe(false);
      expect(optionValues).toContain("system");

      voiceSel.value = "piper:en_US-slaprf_fola-medium";
      voiceSel.dispatchEvent(new Event("change", { bubbles: true }));
      await flushMicrotasks();
      await flushMicrotasks();
      expect(localStorage.getItem("slaprf.fly.voice.v1")).toBe("piper:en_US-slaprf_fola-medium");
      expect(piperSpoken.length).toBeGreaterThanOrEqual(1);
      expect(piperSpoken[0].uri).toBe("piper:en_US-slaprf_fola-medium");
      expect(piperSpoken[0].text).toBe("fourteen, twenty eight");

      // Tapping the announcer toggle while a Studio voice is selected voices "Announcer off" / "Announcer on" aloud!
      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-practice']")!.click();
      await flushMicrotasks();
      piperSpoken.length = 0;
      root.querySelector<HTMLButtonElement>("[data-testid='fly-audio-toggle']")!.click();
      await flushMicrotasks();
      expect(piperSpoken.map((c) => c.text)).toEqual(["Announcer off"]);
      root.querySelector<HTMLButtonElement>("[data-testid='fly-audio-toggle']")!.click();
      await flushMicrotasks();
      expect(piperSpoken.map((c) => c.text)).toEqual(["Announcer off", "Announcer on"]);

      // 3b. Open the right-edge vertical 3-dots (`⋮`) More drawer -> verify zero dedicated "More" tab in the track,
      //     switch Theme, verify Language pill, open About page, and verify the last navigation slot morphs to About!
      const dockTrack = root.querySelector<HTMLElement>("[data-fly-dock-scroll-track]")!;
      expect(dockTrack.querySelector("[data-testid='fly-tab-more']")).toBeNull();
      expect(
        Array.from(dockTrack.querySelectorAll<HTMLElement>(".fly-dock-item")).map((el) =>
          el.textContent?.trim()
        )
      ).toEqual(["My Practice", "Channels", "Laps", "Profile", "Settings"]);

      const moreBtn = root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-more']")!;
      expect(moreBtn).toBeTruthy();
      expect(moreBtn.textContent?.trim()).toBe("");
      const moreDrawer = root.querySelector<HTMLElement>("[data-testid='fly-more-drawer']")!;
      expect(moreDrawer.hidden).toBe(true);
      moreBtn.click();
      await flushMicrotasks();
      expect(moreDrawer.hidden).toBe(false);
      expect(moreDrawer.querySelector("[data-testid='fly-more-settings']")).toBeTruthy();
      expect(moreDrawer.querySelector("[data-testid='fly-more-theme-light']")).toBeTruthy();
      expect(moreDrawer.querySelector("[data-open-locale-pill]")).toBeTruthy();

      moreDrawer.querySelector<HTMLButtonElement>("[data-testid='fly-more-about']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(moreDrawer.hidden).toBe(true);
      expect(root.querySelector("[data-testid='fly-about-page']")).toBeTruthy();

      // Last slot in the bottom navigation morphs from "Settings" to "About" when About is selected!
      const morphedTrack = root.querySelector<HTMLElement>("[data-fly-dock-scroll-track]")!;
      expect(
        Array.from(morphedTrack.querySelectorAll<HTMLElement>(".fly-dock-item")).map((el) =>
          el.textContent?.trim()
        )
      ).toEqual(["My Practice", "Channels", "Laps", "Profile", "About"]);
      const aboutLastSlot = morphedTrack.querySelector<HTMLButtonElement>(
        "[data-testid='fly-tab-about']"
      )!;
      expect(aboutLastSlot.classList.contains("is-active")).toBe(true);
      expect(aboutLastSlot.classList.contains("has-secondary-route")).toBe(true);

      expect(
        root.querySelector("[data-testid='fly-about-frontend-version']")?.textContent?.trim()
      ).toBeTruthy();
      expect(
        root.querySelector("[data-testid='fly-about-license-title']")?.textContent?.trim()
      ).toBe("GNU General Public License, version 3");
      const licSel = root.querySelector<HTMLSelectElement>(
        "[data-testid='fly-about-license-select']"
      )!;
      licSel.value = "fair-source";
      licSel.dispatchEvent(new Event("change", { bubbles: true }));
      await flushMicrotasks();
      expect(
        root.querySelector("[data-testid='fly-about-license-title']")?.textContent?.trim()
      ).toBe("Fair Source License, version 0.9");

      // Selecting a primary tab restores "Settings" as the last slot in the bottom navigation!
      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-practice']")!.click();
      await flushMicrotasks();
      expect(
        Array.from(
          root
            .querySelector<HTMLElement>("[data-fly-dock-scroll-track]")!
            .querySelectorAll<HTMLElement>(".fly-dock-item")
        ).map((el) => el.textContent?.trim())
      ).toEqual(["My Practice", "Channels", "Laps", "Profile", "Settings"]);

      // 4. Verify Lua-matched spoken lap time formatting (whole number then fractional number, no "point"/"dot",
      //    and no hyphen before `one..nine` so Phonon SentencePiece never splits `-eight` into `- | e | ight`)
      expect(formatLapTimeForLuaSpeech(1428, "en-US")).toBe("fourteen, twenty eight");
      expect(formatLapTimeForLuaSpeech(1448, "en-US")).toBe("fourteen, forty eight");
      expect(formatLapTimeForLuaSpeech(1243, "en-US")).toBe("twelve, forty three");
      expect(formatLapTimeForLuaSpeech(895, "en-US")).toBe("eight, ninety five");
      expect(formatLapTimeForLuaSpeech(1420, "en-GB")).toBe("fourteen, twenty");
      expect(formatLapTimeForLuaSpeech(1405, "en-US")).toBe("fourteen zero five");
      expect(formatLapTimeForLuaSpeech(1400, "en-US")).toBe("fourteen");
      expect(formatLapTimeForLuaSpeech(1243, "es-ES")).toBe("12, 43");
      expect(formatLapTimeForLuaSpeech(1405, "es-ES")).toBe("14, 0, 5");
      expect(formatLapTimeForLuaSpeech(1400, "de-DE")).toBe("14");

      // 5. Verify live practice crossings only speak completed laps (never re-speaking stale lastLapCs on a pack-break start crossing!)
      //    and NEVER trigger phone vibration/buzz sound on regular or PB lap crossings (beep + announcement only)!
      phononCalls = [];
      const pocketAudio = new FlyPocketAudio(true);
      let lapBuzzCount = 0;
      pocketAudio.setOnBuzz(() => {
        lapBuzzCount++;
      });
      pocketAudio.setVoiceURI("phonon:Sterling");
      await pocketAudio.previewVoice();
      expect(phononCalls.map((c) => c.text)).toEqual(["fourteen", "twenty eight"]);
      phononCalls = [];

      const basePracFrame = {
        kind: "prac_my_laps" as const,
        page: 0x15,
        ackSeq: 1,
        mySlot: 1,
        myBand: 1,
        myCh: 4,
        isAirborne: true,
        myFreqMhz: 5769,
        packNum: 1,
        myCallsign: "OneEye",
        fullCallsign: "OneEyeFPV",
        lapsCompleted: 1,
        validLapCount: 1,
        lastLapCs: 1450,
        bestLapCs: 1450,
        best3ConsecCs: 0,
        avgLapCs: 1450,
        recentValidLaps: [{ lapNumber: 1, lapCs: 1450 }],
        crossingCounter: 2,
        sessionLive: true,
        onTrack: true,
        isNewPb: true,
        joinedSession: true,
        hasElrs: true,
        isShared: false,
        activeOnRf: true,
        coPilotArmed: false,
      };
      // Initial baseline sync does not speak
      pocketAudio.onPracticeFrame(basePracFrame);
      await flushMicrotasks();
      expect(phononCalls.length).toBe(0);

      // Pack-break start gate pass (crossingCounter increments 2 -> 3, lapsCompleted stays 1): beep only, no stale speech!
      pocketAudio.onPracticeFrame({ ...basePracFrame, crossingCounter: 3 });
      await flushMicrotasks();
      expect(phononCalls.length).toBe(0);

      // Completed lap #2 (12.43s PB): speaks two atomic Lua-style clips ("twelve" then "forty three", no "point" and no verbose prefix!)
      pocketAudio.onPracticeFrame({
        ...basePracFrame,
        lapsCompleted: 2,
        validLapCount: 2,
        lastLapCs: 1243,
        bestLapCs: 1243,
        recentValidLaps: [
          { lapNumber: 2, lapCs: 1243 },
          { lapNumber: 1, lapCs: 1450 },
        ],
        crossingCounter: 4,
        isNewPb: true,
      });
      const speakDeadline = Date.now() + 800;
      while (phononCalls.length < 2 && Date.now() < speakDeadline) {
        await new Promise((r) => setTimeout(r, 15));
      }
      await flushMicrotasks();
      expect(phononCalls.map((c) => c.text)).toEqual(["twelve", "forty three"]);
      expect(lapBuzzCount).toBe(0);

      // Scratching lap #2 (`lapsCompleted: 2 -> 1`, `crossingCounter` stays 4) AND restoring lap #2 (`1 -> 2`, `crossingCounter` stays 4)
      // must NEVER re-speak any lap time!
      phononCalls = [];
      pocketAudio.onPracticeFrame({
        ...basePracFrame,
        lapsCompleted: 1,
        validLapCount: 1,
        lastLapCs: 1450,
        bestLapCs: 1450,
        recentValidLaps: [{ lapNumber: 1, lapCs: 1450 }],
        crossingCounter: 4,
        isNewPb: true,
      });
      await flushMicrotasks();
      expect(phononCalls.length).toBe(0);

      pocketAudio.onPracticeFrame({
        ...basePracFrame,
        lapsCompleted: 2,
        validLapCount: 2,
        lastLapCs: 1243,
        bestLapCs: 1243,
        recentValidLaps: [
          { lapNumber: 2, lapCs: 1243 },
          { lapNumber: 1, lapCs: 1450 },
        ],
        crossingCounter: 4,
        isNewPb: true,
      });
      await flushMicrotasks();
      expect(phononCalls.length).toBe(0);

      // 6. Verify Android vs non-Android (iOS/macOS) haptics & phone-vibration audio fallback
      expect(
        isAndroidVibrationPlatform(
          "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36"
        )
      ).toBe(true);
      expect(
        isAndroidVibrationPlatform(
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1"
        )
      ).toBe(false);
      // Even when Lap audio is Off, Race Director Buzz (`ignoreMute = true`) synthesizes the phone-vibration sound on non-Android!
      pocketAudio.setMode("off");
      expect(pocketAudio.triggerBuzzFeedback([260, 90, 260], true)).toBe("sound");
    } finally {
      setPhononStreamSynthesizerForTest(undefined);
      app.destroy();
    }
  });

  it("locks pilot sign-in to pre-assigned ELRS bind phrase, hides Not me and Unpair, and clears stored phrase on Sign out when Authentication is enabled", async () => {
    const root = getTestRoot();
    const client = new FakeFlyClient();
    client.fakeAuthEnabled = true;
    client.opMode = "practice";
    client.uidBound = false;

    const app = new FlyApp(root, { client });
    try {
      await app.start();

      // 1. Initial boot poll detects `authEnabled = true` and renders concise "Sign in with ExpressLRS" / "Enter your ExpressLRS binding phrase."
      const signInText = root.querySelector("[data-testid='fly-signin-card']")?.textContent || "";
      expect(signInText).toContain("Sign in with ExpressLRS");
      expect(signInText).toContain("Enter your ExpressLRS binding phrase.");
      expect(signInText).not.toContain("Race Director");
      expect(
        root.querySelector<HTMLButtonElement>("[data-testid='fly-signin-submit']")?.textContent?.trim()
      ).toBe("Sign in");

      // 2. Entering a binding phrase whose UID is not in SlapRF yet tells the pilot their profile does not exist yet and admin needs to add it
      const phraseInp = root.querySelector<HTMLInputElement>("[data-testid='fly-phrase-input']")!;
      phraseInp.value = "oneeyefpv";
      phraseInp.dispatchEvent(new Event("input", { bubbles: true }));
      root.querySelector<HTMLButtonElement>("[data-testid='fly-signin-submit']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();

      const lockedCard = root.querySelector<HTMLElement>("[data-testid='fly-auth-locked-card']")!;
      expect(lockedCard).toBeTruthy();
      expect(lockedCard.textContent).toContain("Pilot profile not in SlapRF yet");
      expect(lockedCard.textContent).toContain(
        "Your pilot profile does not exist in SlapRF yet. Ask the admin to add your profile with your ExpressLRS binding phrase."
      );
      expect(root.querySelector("[data-testid='fly-open-create-btn']")).toBeNull();
      expect(root.querySelector("[data-testid='fly-open-pick-btn']")).toBeNull();
      expect(root.querySelector("[data-testid='fly-retry-signin-btn']")).toBeTruthy();
      expect(root.querySelector("[data-testid='fly-change-phrase-btn']")).toBeTruthy();

      // 3. Once the admin adds the pilot profile in SlapRF with their binding phrase (`client.uidBound = true`),
      //    tapping "Sign in" (or the automatic 1.2s poll) immediately unlocks their profile ("Sign in as OneEye" | "Not me"),
      //    where tapping "Not me" clears the stored phrase and returns to the login screen (`uid_entry`) instead of the pilot picker!
      client.uidBound = true;
      root.querySelector<HTMLButtonElement>("[data-testid='fly-retry-signin-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();

      expect(root.querySelector("[data-testid='fly-profile-confirm-card']")).toBeTruthy();
      expect(root.querySelector("[data-testid='fly-continue-as-btn']")?.textContent).toContain(
        "Sign in as OneEye"
      );
      const authNotMeBtn = root.querySelector<HTMLButtonElement>("[data-testid='fly-not-me-btn']")!;
      expect(authNotMeBtn).toBeTruthy();
      authNotMeBtn.click();
      await flushMicrotasks();
      expect(localStorage.getItem("slaprf.fly.uid.v1")).toBeNull();
      expect(localStorage.getItem("slaprf.fly.phrase.v1")).toBeNull();
      expect(root.querySelector("[data-testid='fly-signin-card']")).toBeTruthy();
      expect(root.querySelector("[data-testid='fly-claim-roster-card']")).toBeNull();

      // Re-enter the binding phrase to return to Step 2 and continue into the event
      const phraseInpAgain = root.querySelector<HTMLInputElement>(
        "[data-testid='fly-phrase-input']"
      )!;
      phraseInpAgain.value = "oneeyefpv";
      phraseInpAgain.dispatchEvent(new Event("input", { bubbles: true }));
      root.querySelector<HTMLButtonElement>("[data-testid='fly-signin-submit']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(root.querySelector("[data-testid='fly-continue-as-btn']")?.textContent).toContain(
        "Sign in as OneEye"
      );

      // 4. Confirm profile -> Join practice -> open Profile tab: shows "Sign out" with ZERO "Unpair" button!
      root.querySelector<HTMLButtonElement>("[data-testid='fly-continue-as-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      root.querySelector<HTMLButtonElement>("[data-testid='fly-join-event-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      await flushMicrotasks();

      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-profile']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();

      const signOutBtn = root.querySelector<HTMLButtonElement>("[data-testid='fly-checkout-btn']")!;
      expect(signOutBtn.textContent?.trim()).toBe("Sign out");
      expect(root.querySelector("[data-testid='fly-unpair-btn']")).toBeNull();

      // 5. Tap "Sign out" -> leaves session keeping server UID (`0x41 arg1=0x02`), clears local phrase & UID, and returns to Step 1!
      signOutBtn.click();
      await flushMicrotasks();
      await flushMicrotasks();
      await flushMicrotasks();

      expect(
        client.sentCommands.some(
          (c) => c.cmd === RADIO_CMD_PILOT_SIGN_OUT && c.arg0 === 2 && c.arg1 === 0x02
        )
      ).toBe(true);
      expect(localStorage.getItem("slaprf.fly.uid.v1")).toBeNull();
      expect(localStorage.getItem("slaprf.fly.phrase.v1")).toBeNull();
      expect(localStorage.getItem("slaprf.fly.last_target.v1")).toBeNull();
      expect(root.querySelector("[data-testid='fly-signin-card']")).toBeTruthy();
      expect(root.querySelector("[data-testid='fly-bottom-ribbon']")).toBeNull();
    } finally {
      app.destroy();
    }
  });

  it("shows No active event on Step 3 when all sessions are paused or stopped, and enables Join once an event starts", async () => {
    const root = getTestRoot();
    localStorage.setItem("slaprf.fly.uid.v1", "44F381E29B0D");

    const client = new FakeFlyClient();
    client.opMode = "practice";
    client.uidBound = true;
    client.hasActiveEvent = false;
    client.pracRunning = false;
    client.pracPaused = true;

    const app = new FlyApp(root, { client });
    try {
      await app.start();
      // Step 2: Confirm pilot profile
      root.querySelector<HTMLButtonElement>("[data-testid='fly-continue-as-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();

      // Step 3: Paused practice must NOT offer Join practice or show Paused — it must wait on "No active event"!
      const joinCard = root.querySelector<HTMLElement>("[data-testid='fly-join-event-card']")!;
      expect(joinCard).toBeTruthy();
      expect(joinCard.textContent).toContain("No active event");
      expect(joinCard.textContent).toContain("Wait for the Director to start a race or practice.");
      expect(root.querySelector("[data-testid='fly-join-event-btn']")).toBeNull();
      expect(root.querySelector("[data-testid='fly-refresh-event-btn']")).toBeTruthy();
      expect(root.querySelector("[data-testid='fly-status-pill']")?.textContent?.trim()).toBe(
        "No event"
      );

      // Director resumes/starts Practice -> Refresh reveals "Join practice" immediately!
      client.hasActiveEvent = true;
      client.pracRunning = true;
      client.pracPaused = false;
      root.querySelector<HTMLButtonElement>("[data-testid='fly-refresh-event-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();

      expect(root.querySelector("[data-testid='fly-join-event-card']")?.textContent).toContain(
        "Open Practice"
      );
      expect(
        root.querySelector<HTMLButtonElement>("[data-testid='fly-join-event-btn']")?.textContent?.trim()
      ).toBe("Join practice");
    } finally {
      app.destroy();
    }
  });

  it("shows Join practice (not No active event) when a Director pilot signs in on Mobile Link", async () => {
    const root = getTestRoot();
    localStorage.setItem("slaprf.fly.uid.v1", "44F381E29B0D");

    const client = new FakeFlyClient();
    client.isDirector = true;
    client.opMode = "practice";
    client.uidBound = true;
    // Simulate older servers that omitted 0x10 (hasActiveEvent) in Director 0x1C frames while still
    // returning the live Practice row in `events[0]`.
    client.hasActiveEvent = false;
    client.pracRunning = true;
    client.pracPaused = false;
    client.unifiedEvents = [
      {
        idx1: 1,
        selected: true,
        active: true,
        paused: false,
        completed: false,
        generated: true,
        isPractice: true,
        metricCount: 4,
        pilotCount: 4,
        name: "Open Practice",
      },
    ];

    const app = new FlyApp(root, { client });
    try {
      await app.start();
      root.querySelector<HTMLButtonElement>("[data-testid='fly-continue-as-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();

      const joinCard = root.querySelector<HTMLElement>("[data-testid='fly-join-event-card']")!;
      expect(joinCard).toBeTruthy();
      expect(joinCard.textContent).toContain("Open Practice");
      expect(joinCard.textContent).not.toContain("No active event");
      expect(
        root.querySelector<HTMLButtonElement>("[data-testid='fly-join-event-btn']")?.textContent?.trim()
      ).toBe("Join practice");
    } finally {
      app.destroy();
    }
  });

  it("Differentiates simulated Android vs iOS haptic/buzz paths and namespaces per-slot sim clientIds", async () => {
    expect(resolveSimMobilePlatform("?simSlot=A&simPlatform=android")).toBe("android");
    expect(resolveSimMobilePlatform("?simSlot=B&simPlatform=ios")).toBe("ios");
    expect(resolveSimMobilePlatform("?simSlot=A&simPlatform=ipad")).toBe("ios");
    expect(resolveSimMobilePlatform("")).toBe("");

    // Android simPlatform overrides desktop/iOS UA to true; iOS simPlatform overrides Android UA to false!
    expect(
      isAndroidVibrationPlatform({
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)",
        simPlatform: "android",
      })
    ).toBe(true);
    expect(
      isAndroidVibrationPlatform({
        userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9)",
        simPlatform: "ios",
      })
    ).toBe(false);

    // Per-slot FlyBffClient clientId namespacing (`fly-sim-A`, `fly-sim-B`) and offline fault toggle
    const simClientA = new FlyBffClient({ forceMode: "native", simSlot: "A" });
    const simClientB = new FlyBffClient({ forceMode: "native", simSlot: "b" });
    try {
      expect(simClientA.clientId).toBe("fly-sim-A");
      expect(simClientB.clientId).toBe("fly-sim-B");
      expect(simClientA.isSimLinkOffline()).toBe(false);
      simClientA.setSimLinkOffline(true);
      expect(simClientA.isSimLinkOffline()).toBe(true);
      let threwOffline = false;
      try {
        await simClientA.pollPage(RADIO_PAGE_DIR_SESSIONS, 0x80, "");
      } catch {
        threwOffline = true;
      }
      expect(threwOffline).toBe(true);
    } finally {
      simClientA.destroy();
      simClientB.destroy();
    }
  });

  it("Emulates Android Gboard and iOS virtual keyboards on input focus without stealing focus", async () => {
    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="fly-shell">
        <input id="fly-phrase-input" type="text" maxlength="12" value="" />
      </div>
      <div class="fly-sim-vk" data-fly-sim-vk hidden></div>
    `;
    document.body.appendChild(wrap);
    const inp = wrap.querySelector<HTMLInputElement>("#fly-phrase-input")!;
    const vkHost = wrap.querySelector<HTMLElement>("[data-fly-sim-vk]")!;
    let enterPressed = false;
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") enterPressed = true;
    });

    const vk = new SimVirtualKeyboard(wrap, vkHost, {
      platform: "android",
      form: "phone",
      orientation: "portrait",
      isAuthEnabled: () => false,
    });
    try {
      expect(vk.isOpen()).toBe(false);
      inp.focus();
      inp.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      expect(vk.isOpen()).toBe(true);
      expect(vkHost.hidden).toBe(false);
      expect(document.documentElement.dataset.simKbOpen).toBe("1");
      expect(
        vkHost.querySelector("[data-testid='fly-vk-chassis']")?.getAttribute("data-vk-platform")
      ).toBe("android");

      // Tap Shift + 'r', 'e', 'd', '5', Backspace, '6', and Enter on virtual Gboard!
      vkHost.querySelector<HTMLElement>("[data-testid='fly-vk-shift']")!.click();
      vkHost.querySelector<HTMLElement>("[data-testid='fly-vk-key-r']")!.click();
      vkHost.querySelector<HTMLElement>("[data-testid='fly-vk-key-e']")!.click();
      vkHost.querySelector<HTMLElement>("[data-testid='fly-vk-key-d']")!.click();
      vkHost.querySelector<HTMLElement>("[data-testid='fly-vk-key-5']")!.click();
      expect(inp.value).toBe("Red5");
      vkHost.querySelector<HTMLElement>("[data-testid='fly-vk-backspace']")!.click();
      vkHost.querySelector<HTMLElement>("[data-testid='fly-vk-key-6']")!.click();
      expect(inp.value).toBe("Red6");

      // Switch live to iOS landscape and verify keyboard morphs without losing focus or typed text
      // and uses a clean return icon key (never a fake "Continue" / "Sign in" text label!)
      vk.updateEnv({ platform: "ios", orientation: "landscape" });
      expect(
        vkHost.querySelector("[data-testid='fly-vk-chassis']")?.getAttribute("data-vk-platform")
      ).toBe("ios");
      const iosEnterBtn = vkHost.querySelector<HTMLElement>("[data-testid='fly-vk-enter']")!;
      expect(iosEnterBtn.textContent?.trim()).toBe("");
      expect(iosEnterBtn.querySelector("svg")).toBeTruthy();
      iosEnterBtn.click();
      expect(enterPressed).toBe(true);

      // Dismiss virtual keyboard via iOS Done button
      vkHost.querySelector<HTMLElement>("[data-testid='fly-vk-dismiss']")!.click();
      expect(vk.isOpen()).toBe(false);
      expect(vkHost.hidden).toBe(true);
      expect(document.documentElement.dataset.simKbOpen).toBeUndefined();
    } finally {
      vk.destroy();
      wrap.remove();
    }
  });

  it("supports Option A unified search-or-create: creating a new callsign jumps straight to Join practice, while matching an existing callsign requires confirmation, and emits zero HTML title tooltips", async () => {
    const root = getTestRoot();
    localStorage.setItem("slaprf.fly.uid.v1", "112233445566");
    const client = new FakeFlyClient();
    client.opMode = "practice";
    client.uidBound = false;
    const app = new FlyApp(root, { client });
    try {
      await app.start();
      await flushMicrotasks();

      const rosterCard = root.querySelector<HTMLElement>("[data-testid='fly-claim-roster-card']")!;
      expect(rosterCard).toBeTruthy();
      expect(root.querySelector("[data-testid='fly-unpaired-card']")).toBeNull();
      expect(rosterCard.querySelector("#fly-create-band")).toBeNull();
      expect(rosterCard.querySelector("#fly-create-ch")).toBeNull();
      expect(root.querySelectorAll("[title]").length).toBe(0);

      const inp = rosterCard.querySelector<HTMLInputElement>("#fly-claim-search")!;
      expect(inp).toBeTruthy();
      expect(rosterCard.querySelector("[data-testid='fly-create-submit']")).toBeNull();

      // 1. Typing an exact existing callsign ("FAERRY") filters the list and hides the Create button
      //    so duplicates aren't offered, and pressing Enter routes to "Sign in as FAERRY" confirmation!
      inp.focus();
      inp.value = "FAERRY";
      inp.dispatchEvent(new Event("input", { bubbles: true }));
      expect(rosterCard.querySelector("[data-testid='fly-create-submit']")).toBeNull();
      expect(rosterCard.querySelectorAll("[data-fly-stage-slot]").length).toBe(1);

      inp.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      await flushMicrotasks();
      expect(root.querySelector("[data-testid='fly-profile-confirm-card']")).toBeTruthy();
      expect(root.querySelector("[data-testid='fly-continue-as-btn']")?.textContent).toContain(
        "Sign in as FAERRY"
      );

      // Tapping "Not me" returns cleanly to the unified search-or-create card
      root.querySelector<HTMLButtonElement>("[data-testid='fly-not-me-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      const rosterCardAgain = root.querySelector<HTMLElement>("[data-testid='fly-claim-roster-card']")!;
      expect(rosterCardAgain).toBeTruthy();

      // 2. Typing a brand-new callsign ("NOVA") surfaces `Create new profile "NOVA"` in place without replacing the input,
      //    sends PILOT_CREATE_AND_CLAIM (`arg0=0, arg1=0x10`), and jumps straight to `Join practice` (`fly-join-event-card`)!
      const inpAgain = rosterCardAgain.querySelector<HTMLInputElement>("#fly-claim-search")!;
      inpAgain.focus();
      inpAgain.value = "NOVA";
      inpAgain.dispatchEvent(new Event("input", { bubbles: true }));
      expect(document.activeElement).toBe(inpAgain);

      const submitBtn = rosterCardAgain.querySelector<HTMLButtonElement>(
        "[data-testid='fly-create-submit']"
      )!;
      expect(submitBtn).toBeTruthy();
      expect(submitBtn.textContent).toContain('Create new profile "NOVA"');
      submitBtn.click();
      await flushMicrotasks();
      await flushMicrotasks();
      await flushMicrotasks();

      const createCmd = client.sentCommands.find((c) => c.cmd === 0x4a);
      expect(createCmd).toBeTruthy();
      expect(createCmd?.arg0).toBe(0);
      expect(createCmd?.arg1).toBe(0x10);
      expect(createCmd?.extraAscii).toBe("NOVA");
      expect(root.querySelector("[data-testid='fly-join-event-card']")).toBeTruthy();
      expect(root.textContent).toContain("Signed in as NOVA");
      expect(root.querySelectorAll("[title]").length).toBe(0);
    } finally {
      app.destroy();
    }
  });

  it("keeps Laps in one continuous single-column Lua scroll stream across phone and tablet landscape and shifts cache on live lap completions", async () => {
    const root = getTestRoot();
    const origW = window.innerWidth;
    const origH = window.innerHeight;
    const setViewport = (w: number, h: number, orient: "portrait" | "landscape") => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: w });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: h });
      document.documentElement.dataset.simOrientation = orient;
      window.dispatchEvent(new Event("resize"));
    };

    const client = new FakeFlyClient();
    client.uidBound = true;
    client.pracHistLaps = Array.from({ length: 12 }, (_, idx) => ({
      lapIdLo16: 0x1010 + idx,
      lapNumber: 12 - idx,
      invalidated: false,
      isPb: idx === 10,
      lapCs: idx === 10 ? 1295 : 1320 + idx * 5,
    }));
    localStorage.setItem("slaprf.fly.uid.v1", "44F381E29B0D");
    localStorage.setItem("slaprf.fly.phrase.v1", "oneeyefpv");
    localStorage.setItem("slaprf.fly.last_target.v1", "pp");

    setViewport(852, 393, "landscape");
    const app = new FlyApp(root, { client });
    try {
      await app.start();
      await flushMicrotasks();
      root.querySelector<HTMLButtonElement>("[data-testid='fly-resume-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-laps']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();

      // 12 laps in 852x393 phone landscape stay in 1 continuous column with no 2-column split and no pager
      expect(root.querySelector("[data-testid='fly-laps-split-2col']")).toBeNull();
      expect(root.querySelector(".fly-pager")).toBeNull();
      expect(root.querySelectorAll(".fly-laps-row").length).toBe(12);

      // Live +2 new laps arrive -> delta shift preserves older hydrated laps 1..12 while inserting 14 & 13 on top
      client.pracHistLaps = [
        { lapIdLo16: 0x1099, lapNumber: 14, invalidated: false, isPb: false, lapCs: 1332 },
        { lapIdLo16: 0x1098, lapNumber: 13, invalidated: false, isPb: false, lapCs: 1328 },
        ...client.pracHistLaps,
      ];
      await app.pollNow(true);
      await flushMicrotasks();
      const rows = root.querySelectorAll<HTMLElement>(".fly-laps-row");
      expect(rows.length).toBe(14);
      expect(rows[0].dataset.testid).toBe("fly-hist-lap-14");
      expect(rows[13].dataset.testid).toBe("fly-hist-lap-1");

      // Rotating across Portrait (393x852) and Tablet Landscape (1180x820) preserves the single continuous column
      setViewport(393, 852, "portrait");
      expect(root.querySelectorAll(".fly-laps-row").length).toBe(14);
      setViewport(1180, 820, "landscape");
      expect(root.querySelectorAll(".fly-laps-row").length).toBe(14);
    } finally {
      app.destroy();
      Object.defineProperty(window, "innerWidth", { configurable: true, value: origW });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: origH });
      delete document.documentElement.dataset.simOrientation;
    }
  });

  it("renders leading SVG icons on all big action buttons (.fly-lua-btn and .fly-lua-btn-sec) matching EdgeTX Color Lua", async () => {
    const assertAllBigButtonsHaveIcons = (container: HTMLElement, context: string) => {
      const btns = container.querySelectorAll<HTMLButtonElement>(".fly-lua-btn, .fly-lua-btn-sec");
      expect(btns.length).toBeGreaterThan(0);
      for (const btn of Array.from(btns)) {
        if (!btn.querySelector("svg")) {
          throw new Error(`Missing leading SVG icon on big action button in ${context}: ${btn.textContent?.trim()}`);
        }
      }
    };

    const root = getTestRoot();
    const client = new FakeFlyClient();
    client.uidBound = true;
    localStorage.setItem("slaprf.fly.uid.v1", "44F381E29B0D");
    localStorage.setItem("slaprf.fly.phrase.v1", "oneeyefpv");
    localStorage.setItem("slaprf.fly.last_target.v1", "pp");

    const app = new FlyApp(root, { client });
    try {
      await app.start();
      await flushMicrotasks();
      assertAllBigButtonsHaveIcons(root, "Resume screen (Resume + Full setup)");

      // Full setup -> Profile confirm (`Continue as OneEye` + `Not me`)
      root.querySelector<HTMLButtonElement>("[data-testid='fly-resume-wizard-btn']")!.click();
      await flushMicrotasks();
      assertAllBigButtonsHaveIcons(root, "Profile confirm (Continue as + Not me)");

      // Unpaired unified search-or-create (`Create new profile "<callsign>"` when typing)
      client.uidBound = false;
      await app.pollNow(true);
      await flushMicrotasks();
      const claimInp = root.querySelector<HTMLInputElement>("#fly-claim-search")!;
      claimInp.value = "NOVA";
      claimInp.dispatchEvent(new Event("input", { bubbles: true }));
      assertAllBigButtonsHaveIcons(root, "Unpaired unified search-or-create (Create new profile)");

      // Pair back and enter My Practice (`Sync VTX` + `Release`) and Profile (`Switch` + `Unpair`)
      client.uidBound = true;
      await app.pollNow(true);
      await flushMicrotasks();
      root.querySelector<HTMLButtonElement>("[data-testid='fly-continue-as-btn']")!.click();
      await flushMicrotasks();
      assertAllBigButtonsHaveIcons(root, "Event join confirm");
      root.querySelector<HTMLButtonElement>("[data-testid='fly-join-event-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      assertAllBigButtonsHaveIcons(root, "My Practice (Sync VTX + Release)");

      // Release channel -> disabled `Sync VTX` + `Pick channel`
      client.ch = 0;
      await app.pollNow(true);
      await flushMicrotasks();
      assertAllBigButtonsHaveIcons(root, "My Practice without channel (Sync VTX disabled + Pick channel)");

      // Tap in-page `Pick channel` button -> navigates to Channels with top-left `<` back chevron!
      expect(root.querySelector("[data-testid='fly-back-btn']")).toBeNull();
      root.querySelector<HTMLButtonElement>("[data-testid='fly-pick-vtx-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(root.querySelector("[data-testid='fly-prac-channels-card']")).toBeTruthy();
      expect(root.querySelector("[data-testid='fly-back-btn']")).toBeTruthy();

      // Clicking the `<` back chevron returns right back to My Practice (and hides `<` back chevron)
      root.querySelector<HTMLButtonElement>("[data-testid='fly-back-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(root.querySelector("[data-testid='fly-prac-main-card']")).toBeTruthy();
      expect(root.querySelector("[data-testid='fly-back-btn']")).toBeNull();

      // By contrast, tapping `Channels` directly on the bottom navigation bar does NOT show `<` back chevron
      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-channels']")!.click();
      await flushMicrotasks();
      expect(root.querySelector("[data-testid='fly-prac-channels-card']")).toBeTruthy();
      expect(root.querySelector("[data-testid='fly-back-btn']")).toBeNull();

      // Settings page keeps only Lap audio + Announcer voice (no duplicate Theme or Language controls)
      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-settings']")!.click();
      await flushMicrotasks();
      const settingsCard = root.querySelector<HTMLElement>("[data-testid='fly-settings-card']")!;
      expect(settingsCard).toBeTruthy();
      expect(settingsCard.querySelectorAll(".fly-settings-row").length).toBe(2);
      expect(settingsCard.querySelector("[data-testid='fly-theme-light']")).toBeNull();
      expect(settingsCard.querySelector("[data-open-locale-pill]")).toBeNull();

      // Profile tab (`Switch` + `Unpair`) + both MAC colon-hex and comma-separated decimal UID formats
      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-profile']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      assertAllBigButtonsHaveIcons(root, "Profile tab (Switch + Unpair)");
      expect(root.querySelector("[data-testid='fly-profile-uid']")?.textContent).toBe(
        "44:F3:81:E2:9B:0D"
      );
      expect(root.querySelector("[data-testid='fly-profile-uid-hex-tag']")?.textContent).toBe(
        "(Hex)"
      );
      expect(root.querySelector("[data-testid='fly-profile-uid-dec-tag']")?.textContent).toBe(
        "(Dec.)"
      );
      expect(root.querySelector("[data-testid='fly-profile-uid-dec']")?.textContent).toBe(
        "68,243,129,226,155,13"
      );
    } finally {
      app.destroy();
    }
  });

  it("hydrates pure Lua continuous single-column scrolling lists with Best jump and Top auto-swap (no pager)", async () => {
    const root = getTestRoot();
    const client = new FakeFlyClient();
    client.uidBound = true;
    client.pracHistLaps = Array.from({ length: 24 }, (_, idx) => ({
      lapIdLo16: 0x2000 + idx,
      lapNumber: 24 - idx,
      invalidated: false,
      isPb: idx === 18, // Lap 6 deep down the continuous list
      lapCs: idx === 18 ? 1312 : 1340 + (idx % 15),
    }));
    localStorage.setItem("slaprf.fly.uid.v1", "44F381E29B0D");
    localStorage.setItem("slaprf.fly.phrase.v1", "oneeyefpv");
    localStorage.setItem("slaprf.fly.last_target.v1", "pp");

    const app = new FlyApp(root, { client });
    try {
      await app.start();
      await flushMicrotasks();
      root.querySelector<HTMLButtonElement>("[data-testid='fly-resume-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();

      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-laps']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      await flushMicrotasks();

      const histCard = root.querySelector<HTMLElement>("[data-testid='fly-prac-hist-card']")!;
      expect(histCard).toBeTruthy();
      // Pure Lua continuous scroll: zero pagination footer, zero 2-column split, all 24 laps hydrated in 1 stream
      expect(histCard.querySelector(".fly-pager")).toBeNull();
      expect(histCard.querySelector("[data-testid='fly-laps-split-2col']")).toBeNull();
      const rows = histCard.querySelectorAll<HTMLElement>(".fly-laps-row");
      expect(rows.length).toBe(24);
      expect(rows[0].dataset.testid).toBe("fly-hist-lap-24");
      expect(rows[23].dataset.testid).toBe("fly-hist-lap-1");

      // At scrollTop === 0, header shows `Clear all` (not `Top`)
      expect(histCard.querySelector("[data-fly-clear-own-laps]")).toBeTruthy();
      expect(histCard.querySelector("[data-fly-hist-top]")).toBeNull();

      // Scrolling down swaps `Clear all` to `Top` in-place without re-rendering the scroll body
      const scrollBox = histCard.querySelector<HTMLElement>("[data-fly-scroll='fly-hist-lap']")!;
      Object.defineProperty(scrollBox, "scrollTop", { value: 180, writable: true, configurable: true });
      scrollBox.dispatchEvent(new Event("scroll"));
      expect(histCard.querySelector("[data-fly-hist-top]")).toBeTruthy();
      expect(histCard.querySelector("[data-fly-clear-own-laps]")).toBeNull();

      // Background 500 ms telemetry poll must NOT recreate the scroll element after in-place Top/Clear swap
      await app.pollNow(false);
      await flushMicrotasks();
      expect(histCard.querySelector("[data-fly-scroll='fly-hist-lap']")).toBe(scrollBox);

      // Tapping `Top` scrolls back to 0 immediately, keeps the same scroll container across polls, and restores `Clear all`
      histCard.querySelector<HTMLButtonElement>("[data-fly-hist-top]")!.click();
      expect(scrollBox.scrollTop).toBe(0);
      await app.pollNow(false);
      await flushMicrotasks();
      expect(scrollBox.scrollTop).toBe(0);
      expect(histCard.querySelector("[data-fly-scroll='fly-hist-lap']")).toBe(scrollBox);
      expect(histCard.querySelector("[data-fly-clear-own-laps]")).toBeTruthy();

      // Tapping `Best` scrolls to the PB row (Lap 6 at index 18) and highlights it with `.is-jump-flash`
      histCard.querySelector<HTMLButtonElement>("[data-fly-hist-best]")!.click();
      await flushMicrotasks();
      const pbRow = histCard.querySelector<HTMLElement>("[data-testid='fly-hist-lap-6']")!;
      expect(pbRow.classList.contains("is-jump-flash")).toBe(true);
    } finally {
      app.destroy();
    }
  });

  it("renders Lua pilot-color light bars on Schedule, Queue, and Heat lineup cells and colors YOU cell with own pilot color", async () => {
    // 1) Verify 0xFC binary sub-page decodes seat colorIndex (pkt[base+11] = 0x80 | slot0) without corrupting 10-char callsigns
    const pkt = new Uint8Array(54);
    pkt[0] = 0x53;
    pkt[1] = 0x19;
    pkt[2] = 0;
    pkt[3] = 0xfc;
    pkt[4] = 1;
    pkt[5] = 4;
    // Seat 0: BigRamonFP (10 chars) + slot 4 (0x80 | 3) + isMe
    pkt[6] = 0x80 | (1 << 4) | 8;
    const cs0 = "BigRamonFP";
    for (let i = 0; i < cs0.length; i++) pkt[7 + i] = cs0.charCodeAt(i);
    pkt[17] = 0x80 | 3;
    // Seat 1: FAERRY + slot 2 (0x80 | 1)
    pkt[18] = (1 << 4) | 1;
    const cs1 = "FAERRY";
    for (let i = 0; i < cs1.length; i++) pkt[19 + i] = cs1.charCodeAt(i);
    pkt[29] = 0x80 | 1;

    const decoded = decodeRadioFrame(pkt);
    expect(decoded.kind).toBe("race_heat_detail");
    if (decoded.kind === "race_heat_detail") {
      expect(decoded.seats[0].label).toBe("BigRamonFP");
      expect(decoded.seats[0].isMe).toBe(true);
      expect(decoded.seats[0].colorIndex).toBe(4);
      expect(decoded.seats[1].label).toBe("FAERRY");
      expect(decoded.seats[1].isMe).toBe(false);
      expect(decoded.seats[1].colorIndex).toBe(2);
    }

    // 2) Verify DOM & computed styles across My Race (Heat lineup), Queue ("You" cell), and Schedule
    const root = getTestRoot();
    localStorage.setItem("slaprf.fly.uid.v1", "44F381E29B0D");
    localStorage.setItem("slaprf.fly.phrase.v1", "oneeyefpv");
    localStorage.setItem("slaprf.fly.last_target.v1", "rp");
    const client = new FakeFlyClient();
    client.opMode = "race";
    client.uidBound = true;
    const app = new FlyApp(root, { client });
    try {
      await app.start();
      await flushMicrotasks();
      root.querySelector<HTMLButtonElement>("[data-testid='fly-resume-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      await flushMicrotasks();

      // My Race -> Heat lineup uses pilot-color bars (#ef4444 for slot 1, #f59e0b for slot 4) and no curved box-shadow
      const lineupCard = root.querySelector<HTMLElement>("[data-testid='fly-race-lineup-card']")!;
      expect(lineupCard).toBeTruthy();
      const meLineupRow = lineupCard.querySelector<HTMLElement>(".fly-list-row.is-me-row")!;
      expect(meLineupRow.getAttribute("style")).toContain("--my-c:#ef4444");
      expect(window.getComputedStyle(meLineupRow).boxShadow).toBe("none");
      const lineupBars = lineupCard.querySelectorAll<HTMLElement>(
        ".fly-inline-pilot-bar:not(.is-empty)"
      );
      expect(lineupBars.length).toBe(2);
      expect(lineupBars[0].getAttribute("style")).toContain("--bar-c:#ef4444");
      expect(lineupBars[1].getAttribute("style")).toContain("--bar-c:#f59e0b");

      // Queue (Open Qualifier) -> "You" cell tinted in pilot's own color (#ef4444) + straight pilot-color bar on every occupied pilot
      root.querySelector<HTMLButtonElement>("[data-testid='fly-race-tab-queue']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      const queueMatrix = root.querySelector<HTMLElement>(".fly-matrix")!;
      expect(queueMatrix.getAttribute("style")).toContain("--my-c:#ef4444");
      const youQueueCell = root.querySelector<HTMLElement>("[data-testid='fly-seat-OQ-H2-1']")!;
      expect(youQueueCell.textContent?.trim()).toBe("You");
      expect(youQueueCell.classList.contains("is-me")).toBe(true);
      expect(youQueueCell.classList.contains("has-pilot-bar")).toBe(true);
      expect(window.getComputedStyle(youQueueCell).boxShadow).toBe("none");
      expect(
        youQueueCell.querySelector<HTMLElement>(".fly-pilot-bar")?.getAttribute("style")
      ).toContain("--bar-c:#ef4444");

      const openQueueCell = root.querySelector<HTMLElement>("[data-testid='fly-seat-OQ-H2-2']")!;
      expect(openQueueCell.querySelector(".fly-pilot-bar")).toBeNull();

      const oppQueueCell = root.querySelector<HTMLElement>("[data-testid='fly-seat-OQ-H2-3']")!;
      expect(oppQueueCell.classList.contains("has-pilot-bar")).toBe(true);
      expect(
        oppQueueCell.querySelector<HTMLElement>(".fly-pilot-bar")?.getAttribute("style")
      ).toContain("--bar-c:#f59e0b");

      // Schedule -> pilot callsign cell ("OneEyeFPV") & opponent ("FAERRY") both render straight pilot-color light bars
      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-schedule']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      const mySchedCell = root.querySelector<HTMLElement>("[data-testid='fly-seat-OQ-H2-1']")!;
      expect(mySchedCell.textContent?.trim()).toBe("OneEyeFPV");
      expect(mySchedCell.classList.contains("is-me")).toBe(true);
      expect(window.getComputedStyle(mySchedCell).boxShadow).toBe("none");
      expect(
        mySchedCell.querySelector<HTMLElement>(".fly-pilot-bar")?.getAttribute("style")
      ).toContain("--bar-c:#ef4444");
      const oppSchedCell = root.querySelector<HTMLElement>("[data-testid='fly-seat-OQ-H2-3']")!;
      expect(
        oppSchedCell.querySelector<HTMLElement>(".fly-pilot-bar")?.getAttribute("style")
      ).toContain("--bar-c:#f59e0b");
    } finally {
      app.destroy();
    }
  });

  it("keeps notification modal backdrop stable across live background updates without title-bar icon or TTS, plays phone vibration sound on all platforms, and speaks Announcer on/off on Settings transitions", async () => {
    const phononCalls: Array<{ text: string; voice: string }> = [];
    setPhononStreamSynthesizerForTest(async (text, opts) => {
      phononCalls.push({ text, voice: opts.voice ?? "" });
      const pcm = new Float32Array(240);
      return {
        sampleRate: 24000,
        cancel: () => undefined,
        async *[Symbol.asyncIterator]() {
          yield pcm;
        },
      };
    });

    const root = getTestRoot();
    localStorage.setItem("slaprf.fly.uid.v1", "44F381E29B0D");
    localStorage.setItem("slaprf.fly.phrase.v1", "oneeyefpv");
    localStorage.setItem("slaprf.fly.last_target.v1", "pp");
    localStorage.setItem("slaprf.fly.voice.v1", "piper:en_US-slaprf_orus-medium");
    localStorage.setItem("slaprf.fly.audio.v1", "voice");

    const client = new FakeFlyClient();
    client.opMode = "practice";
    client.uidBound = true;
    const app = new FlyApp(root, { client });
    const pocketAudio = (app as unknown as { audio: FlyPocketAudio }).audio;
    const spokenCalls: Array<{ text: string; voiceUri: string }> = [];
    pocketAudio.piper.isVoiceLoaded = () => true;
    pocketAudio.piper.speak = async (text: string, voiceUri: string) => {
      spokenCalls.push({ text, voiceUri });
    };
    let buzzEvents: Array<{ mode: "vibrate" | "sound" }> = [];
    pocketAudio.setOnBuzz((_pattern, mode) => {
      buzzEvents.push({ mode });
    });

    try {
      await app.start();
      await flushMicrotasks();
      root.querySelector<HTMLButtonElement>("[data-testid='fly-resume-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();

      // 1) Open Settings and verify Lap audio mode transitions:
      //    Voice -> Beep ("Announcer off"), Beep -> Off (no TTS), Off -> Voice ("Announcer on"), Voice -> Off ("Announcer off"), Off -> Beep -> Voice ("Announcer on")
      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-settings']")!.click();
      await flushMicrotasks();
      const pickAudioMode = async (val: string) => {
        const sel = root.querySelector<HTMLSelectElement>("#fly-audio-mode-select")!;
        sel.value = val;
        sel.dispatchEvent(new Event("change", { bubbles: true }));
        await flushMicrotasks();
        await flushMicrotasks();
      };
      spokenCalls.length = 0;

      await pickAudioMode("beep");
      expect(spokenCalls.map((c) => c.text)).toEqual(["Announcer off"]);

      await pickAudioMode("off");
      expect(spokenCalls.map((c) => c.text)).toEqual(["Announcer off"]);

      await pickAudioMode("voice");
      expect(spokenCalls.map((c) => c.text)).toEqual(["Announcer off", "Announcer on"]);

      await pickAudioMode("off");
      expect(spokenCalls.map((c) => c.text)).toEqual([
        "Announcer off",
        "Announcer on",
        "Announcer off",
      ]);

      await pickAudioMode("beep");
      await pickAudioMode("voice");
      expect(spokenCalls.map((c) => c.text)).toEqual([
        "Announcer off",
        "Announcer on",
        "Announcer off",
        "Announcer on",
      ]);

      // 2) Switching voices across Studio voices in Settings speaks with each newly chosen voice, and hidden Phonon engine stays intact programmatically
      spokenCalls.length = 0;
      for (const pick of ["piper:en_US-slaprf_fola-medium", "piper:en_US-slaprf_orus-medium"]) {
        const voiceSel = root.querySelector<HTMLSelectElement>("#fly-voice-select")!;
        voiceSel.value = pick;
        voiceSel.dispatchEvent(new Event("change", { bubbles: true }));
        await flushMicrotasks();
        await flushMicrotasks();
      }
      expect(spokenCalls.map((c) => c.voiceUri)).toEqual([
        "piper:en_US-slaprf_fola-medium",
        "piper:en_US-slaprf_orus-medium",
      ]);

      phononCalls.length = 0;
      for (const pick of ["phonon:Russell", "phonon:Marlowe"]) {
        pocketAudio.setVoiceURI(pick);
        await pocketAudio.previewVoice("OneEye");
      }
      expect(phononCalls.map((c) => c.voice)).toEqual([
        "Russell",
        "Russell",
        "Marlowe",
        "Marlowe",
      ]);
      pocketAudio.setVoiceURI("piper:en_US-slaprf_orus-medium");
      await flushMicrotasks();

      // 3) Priority Notification Modal:
      //    - No SVG icon in `.fly-notice-modal-head`
      //    - Does NOT speak TTS (`spokenCalls` unchanged)
      //    - Plays realistic synthesized phone vibration sound (`mode: "sound"`) even on simulated Android
      //    - Modal DOM node stays identical (`===`) across live background telemetry updates so backdrop blur never flashes
      document.documentElement.dataset.simPlatform = "android";
      spokenCalls.length = 0;
      phononCalls.length = 0;
      buzzEvents = [];
      client.pendingNotice = true;
      client.pendingNoticeKind = 2;
      client.pendingNoticeSeq = 42;
      client.pendingNoticeTitle = "Pit Lane Notice";
      client.pendingNoticeMessage = "Please check your VTX power output.";
      await app.pollNow(true);
      await flushMicrotasks();

      const modalEl = root.querySelector<HTMLElement>("[data-testid='fly-admin-notice-modal']")!;
      expect(modalEl).toBeTruthy();
      expect(modalEl.parentElement?.hasAttribute("data-fly-overlays")).toBe(true);
      expect(modalEl.closest(".fly-shell")).toBeNull();
      const headEl = modalEl.querySelector<HTMLElement>(".fly-notice-modal-head")!;
      expect(headEl.querySelector("svg")).toBeNull();
      expect(headEl.textContent?.trim()).toBe("Pit Lane Notice");
      expect(spokenCalls.length).toBe(0);
      expect(phononCalls.length).toBe(0);
      expect(buzzEvents.map((b) => b.mode)).toEqual(["sound"]);

      // Clear pendingNotice and simulate live telemetry changing in the background behind the open modal
      client.pendingNotice = false;
      client.pracHistLaps = [
        { lapIdLo16: 0x2001, lapNumber: 6, invalidated: false, isPb: true, lapCs: 1298 },
        ...client.pracHistLaps,
      ];
      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-practice']")!.click();
      await flushMicrotasks();
      await app.pollNow(true);
      await flushMicrotasks();
      const modalAfterBgUpdate = root.querySelector<HTMLElement>(
        "[data-testid='fly-admin-notice-modal']"
      )!;
      expect(modalAfterBgUpdate).toBe(modalEl);
    } finally {
      delete document.documentElement.dataset.simPlatform;
      setPhononStreamSynthesizerForTest(undefined);
      app.destroy();
    }
  });

  it("renders a pilot-color recent-laps sparkline next to Last lap on My Practice and hides it when fewer than 2 valid laps remain", async () => {
    const root = getTestRoot();
    localStorage.setItem("slaprf.fly.uid.v1", "44F381E29B0D");
    localStorage.setItem("slaprf.fly.phrase.v1", "oneeyefpv");
    localStorage.setItem("slaprf.fly.last_target.v1", "pp");

    const client = new FakeFlyClient();
    client.opMode = "practice";
    client.uidBound = true;
    // Newest-first: Lap 6 = 12.80s (fastest), Lap 5 = 13.45s, Lap 4 = 14.10s (slowest)
    client.pracHistLaps = [
      { lapIdLo16: 0x3003, lapNumber: 6, invalidated: false, isPb: true, lapCs: 1280 },
      { lapIdLo16: 0x3002, lapNumber: 5, invalidated: false, isPb: false, lapCs: 1345 },
      { lapIdLo16: 0x3001, lapNumber: 4, invalidated: false, isPb: false, lapCs: 1410 },
    ];

    const app = new FlyApp(root, { client });
    try {
      await app.start();
      await flushMicrotasks();
      root.querySelector<HTMLButtonElement>("[data-testid='fly-resume-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      await flushMicrotasks();

      const lastLapEl = root.querySelector<HTMLElement>("[data-testid='fly-prac-last-lap']")!;
      const sparkWrap = root.querySelector<HTMLElement>("[data-testid='fly-prac-sparkline']")!;
      expect(lastLapEl).toBeTruthy();
      expect(sparkWrap).toBeTruthy();
      expect(lastLapEl.parentElement).toBe(sparkWrap.parentElement);
      expect(sparkWrap.parentElement?.classList.contains("fly-hero-time-row")).toBe(true);

      // Colored with the pilot's own color (#ef4444 for slot 1 in dark theme)
      expect(sparkWrap.getAttribute("style")).toContain("color:#ef4444");
      const pathEl = sparkWrap.querySelector<SVGPathElement>("svg.spark path")!;
      const dotEl = sparkWrap.querySelector<SVGCircleElement>("svg.spark circle")!;
      expect(pathEl).toBeTruthy();
      expect(dotEl).toBeTruthy();
      // Chronological left-to-right (14.10s -> 13.45s -> 12.80s): improving pace rises, so rightmost dot sits near top (y=3.0)
      expect(Number(dotEl.getAttribute("cx"))).toBeGreaterThan(80);
      expect(Number(dotEl.getAttribute("cy"))).toBeLessThan(6);

      // Scratching 2 of the 3 laps leaves only 1 valid lap -> sparkline hides cleanly
      root.querySelector<HTMLElement>("[data-testid='fly-recent-lap-5']")!.click();
      root.querySelector<HTMLElement>("[data-testid='fly-recent-lap-4']")!.click();
      expect(root.querySelector("[data-testid='fly-prac-sparkline']")).toBeNull();

      // Unscratching Lap 5 restores >= 2 valid laps -> sparkline reappears immediately
      root.querySelector<HTMLElement>("[data-testid='fly-recent-lap-5']")!.click();
      expect(root.querySelector("[data-testid='fly-prac-sparkline']")).toBeTruthy();
    } finally {
      app.destroy();
    }
  });

  it("recovers from radio_link_disabled (403) to native_server (200) when Mobile Link is enabled on the server", async () => {
    const origFetch = window.fetch;
    let mobileEnabled = false;
    window.fetch = (async () => {
      return new Response(JSON.stringify({ ok: mobileEnabled }), {
        status: mobileEnabled ? 200 : 403,
        headers: { "content-type": "application/json" },
      });
    }) as typeof window.fetch;

    const realClient = new FlyBffClient();
    try {
      await realClient.detectBackend();
      expect(realClient.getMode()).toBe("radio_link_disabled");

      mobileEnabled = true;
      await realClient.detectBackend();
      expect(realClient.getMode()).toBe("native_server");
    } finally {
      realClient.destroy();
      window.fetch = origFetch;
    }
  });

  it("sets Content-Type application/octet-stream on POST /v1/radio:frame in WASM demo mode (prevents WASM 400)", async () => {
    const origFetch = window.fetch;
    window.fetch = (async () => {
      throw new TypeError("static host");
    }) as typeof window.fetch;

    let seenMethod = "";
    let seenUrl = "";
    let seenContentType = "";
    const okFrame = new Uint8Array(54);
    okFrame[0] = 0x53;
    okFrame[1] = 0x01;
    okFrame[2] = 0x1c;
    const mockWasm = {
      request: () => ({ status: 200, headers: {}, body: "{}" }),
      requestBytes: (
        method: string,
        url: string,
        _body: Uint8Array | null,
        headers?: Record<string, string>
      ) => {
        seenMethod = method;
        seenUrl = url;
        seenContentType = headers?.["Content-Type"] ?? headers?.["content-type"] ?? "";
        if (method === "POST" && seenContentType !== "application/octet-stream") {
          return { status: 400, headers: {}, bodyBytes: new Uint8Array(0) };
        }
        return {
          status: 200,
          headers: { "x-slaprf-sim": "1" },
          bodyBytes: okFrame,
        };
      },
      setRunning: () => undefined,
      isRunning: () => true,
    };

    const wasmClient = new FlyBffClient();
    (wasmClient as unknown as { localWasm: unknown; isLocalHostActive: boolean }).localWasm =
      mockWasm;
    (wasmClient as unknown as { isLocalHostActive: boolean }).isLocalHostActive = true;
    try {
      const backend = await wasmClient.detectBackend();
      expect(backend).toBe("wasm");
      await wasmClient.sendCommand(0x15, 0, "44F381E29B0D", 0x20, 4, 0);
      expect(seenMethod).toBe("POST");
      expect(seenUrl).toContain("/v1/radio:frame");
      expect(seenContentType).toBe("application/octet-stream");
    } finally {
      wasmClient.destroy();
      window.fetch = origFetch;
    }
  });

  it("navigates to the Sign in login screen when switching pilots via Link Sim select-pilot on mobile", async () => {
    const root = getTestRoot();
    const origUrl = window.location.href;
    window.history.replaceState(null, "", "?simSlot=A&simPlatform=android&simDevice=pixel_9");
    localStorage.setItem("slaprf.fly.uid.v1.sim_A", "44F381E29B0D");
    localStorage.setItem("slaprf.fly.last_target.v1.sim_A", "pp");
    const client = new FakeFlyClient();
    client.opMode = "practice";
    client.uidBound = true;
    client.myCallsign = "OneEyeFPV";

    const app = new FlyApp(root, { client });
    try {
      await app.start();
      await flushMicrotasks();
      if (root.querySelector("[data-testid='fly-resume-btn']")) {
        root.querySelector<HTMLButtonElement>("[data-testid='fly-resume-btn']")!.click();
        await flushMicrotasks();
        await flushMicrotasks();
      }
      expect(root.querySelector("[data-testid='fly-prac-main-card']")).toBeTruthy();

      // Switch pilot from Link Sim toolbar -> must leave My Practice and land on Sign in as Din!
      client.myCallsign = "Din";
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: window.location.origin,
          data: {
            type: "slaprf-fly-sim-cmd",
            slot: "A",
            cmd: "select-pilot",
            phrase: "dinfpv",
            uidHex: "9A12C0475E31",
          },
        })
      );
      await flushMicrotasks();
      await flushMicrotasks();

      expect(root.querySelector("[data-testid='fly-prac-main-card']")).toBeNull();
      const confirmCard = root.querySelector<HTMLElement>("[data-testid='fly-profile-confirm-card']");
      expect(confirmCard).toBeTruthy();
      expect(confirmCard?.textContent).toContain("Din");
      expect(localStorage.getItem("slaprf.fly.last_target.v1.sim_A")).toBeNull();
    } finally {
      app.destroy();
      localStorage.removeItem("slaprf.fly.uid.v1.sim_A");
      localStorage.removeItem("slaprf.fly.phrase.v1.sim_A");
      localStorage.removeItem("slaprf.fly.last_target.v1.sim_A");
      window.history.replaceState(null, "", origUrl);
    }
  });

  it("starts on Sign in as OneEyeFPV -> Join Practice on first-time slaprf.link WASM boot instead of jumping straight into the app", async () => {
    const root = getTestRoot();
    const origUrl = window.location.href;
    sessionStorage.clear();
    window.history.replaceState(
      null,
      "",
      "?simSlot=A&simDemo=1&simPlatform=android&simDevice=pixel_9&simPhrase=oneeyefpv"
    );
    const client = new FakeFlyClient();
    client.opMode = "practice";
    client.uidBound = true;
    client.myCallsign = "OneEyeFPV";
    client.detectBackend = async () => "wasm";

    const app = new FlyApp(root, { client });
    try {
      await app.start();
      await flushMicrotasks();
      await flushMicrotasks();

      // Must NOT jump straight into My Practice — must land on Sign in as OneEyeFPV first!
      expect(root.querySelector("[data-testid='fly-prac-main-card']")).toBeNull();
      const confirmCard = root.querySelector<HTMLElement>("[data-testid='fly-profile-confirm-card']");
      expect(confirmCard).toBeTruthy();
      expect(confirmCard?.textContent).toContain("OneEyeFPV");

      // Step 2 -> Step 3 (Event / session selector: Join Practice)
      root.querySelector<HTMLButtonElement>("[data-testid='fly-continue-as-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(root.querySelector("[data-testid='fly-prac-main-card']")).toBeNull();
      const joinBtn = root.querySelector<HTMLButtonElement>("[data-testid='fly-join-event-btn']");
      expect(joinBtn).toBeTruthy();

      // Step 3 -> App (My Practice)
      joinBtn!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(root.querySelector("[data-testid='fly-prac-main-card']")).toBeTruthy();
    } finally {
      app.destroy();
      sessionStorage.clear();
      window.history.replaceState(null, "", origUrl);
    }
  });

  it("sends explicit idempotent release (0x48 arg0=1) from My Practice and Channels and clears Profile channel pill", async () => {
    const root = getTestRoot();
    const client = new FakeFlyClient();
    client.opMode = "practice";
    client.uidBound = true;
    client.band = 1;
    client.ch = 3;
    localStorage.setItem("slaprf.fly.uid.v1", "112233445566");
    localStorage.setItem("slaprf.fly.last_target.v1", "pp");

    const app = new FlyApp(root, { client });
    try {
      await app.start();
      await flushMicrotasks();
      root.querySelector<HTMLButtonElement>("[data-testid='fly-resume-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      await flushMicrotasks();

      const releaseBtn = root.querySelector<HTMLButtonElement>("[data-testid='fly-toggle-pit']");
      expect(releaseBtn).toBeTruthy();
      expect(releaseBtn?.textContent).toContain("Release R3");

      releaseBtn!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      await flushMicrotasks();

      expect(
        client.sentCommands.some(
          (c) => c.cmd === RADIO_CMD_PILOT_PRAC_TOGGLE_PIT && c.arg0 === 1
        )
      ).toBe(true);
      expect(root.querySelector("[data-testid='fly-toggle-pit']")).toBeNull();
      expect(root.querySelector("[data-testid='fly-pick-vtx-btn']")).toBeTruthy();

      // Also test releasing directly from the Channels grid card (`data-ch-action="release"`)
      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-channels']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      root.querySelector<HTMLButtonElement>("[data-testid='fly-pick-ch-R3']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(client.ch).toBe(3);

      client.sentCommands.length = 0;
      root.querySelector<HTMLButtonElement>("[data-testid='fly-pick-ch-R3']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(
        client.sentCommands.some(
          (c) => c.cmd === RADIO_CMD_PILOT_PRAC_TOGGLE_PIT && c.arg0 === 1
        )
      ).toBe(true);
      expect(client.ch).toBe(0);

      // Profile tab must display '--' rather than a stale directory channel when off-track in Practice
      root.querySelector<HTMLButtonElement>("[data-testid='fly-tab-profile']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      const profCard = root.querySelector<HTMLElement>("[data-testid='fly-profile-card']");
      expect(profCard?.textContent).toContain("--");
      expect(profCard?.textContent).not.toContain("R3");
    } finally {
      app.destroy();
    }
  });
});
