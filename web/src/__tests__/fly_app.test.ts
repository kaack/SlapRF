import { FlyApp } from "../fly/FlyApp";
import { FlyBffClient, FlyRuntimeMode } from "../fly/fly_transport";
import {
  DecodedRadioFrame,
  packBandChByte,
  RADIO_CMD_ADMIN_ACK_NOTICE,
  RADIO_CMD_PILOT_CLAIM_SLOT,
  RADIO_CMD_PILOT_PRAC_CLAIM_CH,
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
} from "../fly/radio_bff_codec";
import { describe, expect, flushMicrotasks, getTestRoot, it } from "./harness";

class FakeFlyClient extends FlyBffClient {
  public fakeMode: FlyRuntimeMode = "native_server";
  public fakeBackend: "native" | "wasm" = "native";
  public opMode: "practice" | "race" = "practice";
  public uidBound = false;
  public ready = false;
  public band = 1;
  public ch = 8;
  public pendingNotice = false;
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
        noticeSeq: 9,
        noticeKind: 1,
        urgent: true,
        broadcast: false,
        ackSeq: 1,
        title: "Race Control",
        message: "Report to start line",
      };
    }

    if (page === RADIO_PAGE_DIR_SESSIONS) {
      return {
        kind: "unified_status",
        page: 0x1c,
        ackSeq: 1,
        isDirector: false,
        opMode: this.opMode,
        uidBound: this.uidBound,
        hasElrs: true,
        hasActiveEvent: true,
        mySlot: this.uidBound ? 1 : 0,
        myBand: this.band,
        myCh: this.ch,
        myCallsign: this.uidBound ? "OneEye" : "",
        myColorHex: "#d4ff3a",
        startRow: 0,
        totalEvents: 1,
        events: [],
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
        wideMode: true,
        practicePilotCount: 2,
        rows: [
          { slotIndex: 1, band: 1, ch: 8, hasElrsUid: false, callsign: "OneEyeFPV" },
          { slotIndex: 2, band: 1, ch: 4, hasElrsUid: true, callsign: "FAERRY" },
        ],
      };
    }

    if (page === RADIO_PAGE_PRAC_PILOT_MAIN) {
      if (offset === 1) {
        return {
          kind: "prac_event_info",
          page: 0x15,
          ackSeq: 1,
          hasSession: true,
          running: true,
          paused: false,
          uidBound: true,
          pilotCount: 2,
          packNum: 1,
          totalLaps: 12,
          sessionName: "Open Practice",
          myCallsign: "OneEyeFPV",
        };
      }
      if ((offset & 0xf0) === 0x80) {
        const b = (offset >> 1) & 0x07;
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
          onTrack: false,
          isNewPb: false,
          joinedSession: true,
          hasElrs: true,
          isShared: false,
          activeOnRf: true,
          coPilotArmed: false,
          viewBand: b,
          cells: Array.from({ length: 8 }, (_, idx) => ({
            band: b,
            ch: idx + 1,
            state: idx + 1 === this.ch && b === this.band ? "mine" : "open",
            meArmed: false,
            otherArmed: false,
            whoShort: "",
          })),
        };
      }
      if ((offset & 0xf0) === 0x90) {
        return {
          kind: "prac_ch_names12",
          page: 0x15,
          ackSeq: 1,
          band: (offset >> 1) & 0x07,
          half: (offset & 1) as 0 | 1,
          names: ["", "", "", ""],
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
        onTrack: false,
        isNewPb: true,
        joinedSession: true,
        hasElrs: true,
        isShared: false,
        activeOnRf: true,
        coPilotArmed: false,
      };
    }

    if (page === RADIO_PAGE_PRAC_PILOT_HIST) {
      if (offset === 0) {
        return {
          kind: "prac_hist_summary",
          page: 0x16,
          ackSeq: 1,
          myLeaderRow: 1,
          recentLaps: [],
          leaders: [{ callsign: "OneEyeFPV", bestLapCs: 1345 }],
        };
      }
      return {
        kind: "prac_hist_paged",
        page: 0x16,
        ackSeq: 1,
        totalLaps: 1,
        relStart: 0,
        laps: [{ lapIdLo16: 0x1020, lapNumber: 5, invalidated: false, isPb: true, lapCs: 1345 }],
      };
    }

    if (page === RADIO_PAGE_RACE_PILOT_MAIN) {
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
      if (offset === 0x80) {
        return {
          kind: "race_heat_detail",
          page: 0x17,
          ackSeq: 1,
          relRow: 0,
          seats: [
            { band: 1, ch: 1, isMe: true, state: "occupied", label: "OneEyeFPV" },
            { band: 1, ch: 3, isMe: false, state: "open", label: "" },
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
        cutline: 4,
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
      return {
        kind: "race_queue",
        page: 0x18,
        ackSeq: 1,
        isOpenQual: true,
        canSelfJoin: true,
        autoRequeue: false,
        isAway: false,
        holdsUpcomingSeat: true,
        allHeats: false,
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
            joinable: true,
            seats: [
              { seatIndex1: 1, band: 1, ch: 1, isMe: true, state: "occupied", callsign3: "ONE" },
              { seatIndex1: 2, band: 1, ch: 3, isMe: false, state: "open", callsign3: "" },
            ],
          },
        ],
      };
    }

    if (page === RADIO_PAGE_RACE_PILOT_STATS) {
      return {
        kind: "race_standings",
        page: 0x19,
        ackSeq: 1,
        cutline: 4,
        isQualCutline: true,
        myRank: 1,
        start: 0,
        totalStandings: 1,
        rows: [
          {
            rank: 1,
            isMe: true,
            callsign: "OneEye",
            metricCs: 4050,
            bestLapCs: 1320,
            colorIndex: 1,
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
        total: 1,
        names: [{ rank: 1, callsign: "OneEyeFPV" }],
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
    } else if (cmd === RADIO_CMD_PILOT_PRAC_CLAIM_CH) {
      this.band = (arg0 >> 4) & 0x07;
      this.ch = arg0 & 0x0f;
    } else if (cmd === RADIO_CMD_PILOT_TOGGLE_READY) {
      this.ready = arg0 === 1;
    } else if (cmd === RADIO_CMD_ADMIN_ACK_NOTICE) {
      this.pendingNotice = false;
    }
    return this.pollPage(RADIO_PAGE_DIR_SESSIONS, 0x80, uidHex);
  }
}

describe("FlyApp Pilot Companion", () => {
  it("signs in with an ELRS binding phrase, claims a pilot slot, and picks a practice VTX channel", async () => {
    const root = getTestRoot();
    const client = new FakeFlyClient();
    const app = new FlyApp(root, { client });
    try {
      await app.start();
      expect(root.querySelector("[data-testid='fly-signin-card']")).toBeTruthy();

      const input = root.querySelector<HTMLInputElement>("[data-testid='fly-phrase-input']")!;
      input.value = "oneeyefpv";
      input.dispatchEvent(new Event("input", { bubbles: true }));

      // Masked preview uses dots when hidden
      expect(root.querySelector("[data-fly-uid-preview]")?.textContent).toBe("••••••••••••");

      const form = root.querySelector<HTMLFormElement>("#fly-signin-form")!;
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await flushMicrotasks();
      await flushMicrotasks();

      // Roster appears with 20-char callsign
      expect(root.textContent).toContain("OneEyeFPV");
      const claimBtn = root.querySelector<HTMLButtonElement>("[data-testid='fly-claim-btn-1']")!;
      claimBtn.click();
      await flushMicrotasks();
      await flushMicrotasks();

      expect(client.sentCommands.some((c) => c.cmd === RADIO_CMD_PILOT_CLAIM_SLOT && c.arg0 === 1)).toBe(true);
      expect(root.querySelector("[data-testid='fly-prac-main-card']")).toBeTruthy();
      expect(root.querySelector("[data-testid='fly-prac-last-lap']")?.textContent).toBe("13.90s");

      // Open VTX channel picker and pick R3
      root.querySelector<HTMLButtonElement>("[data-testid='fly-ch-pill-btn']")!.click();
      await flushMicrotasks();
      const pickR3 = root.querySelector<HTMLButtonElement>("[data-testid='fly-pick-ch-R3']")!;
      pickR3.click();
      await flushMicrotasks();
      await flushMicrotasks();

      expect(
        client.sentCommands.some(
          (c) => c.cmd === RADIO_CMD_PILOT_PRAC_CLAIM_CH && c.arg0 === packBandChByte(1, 3)
        )
      ).toBe(true);
    } finally {
      app.destroy();
    }
  });

  it("renders Race Ready, ZippyQ Queue self-slotting, Standings name hydration, and Director Notice ack", async () => {
    const root = getTestRoot();
    const client = new FakeFlyClient();
    client.opMode = "race";
    client.uidBound = true;
    localStorage.setItem("slaprf.fly.uid.v1", "44F381E29B0D");

    const app = new FlyApp(root, { client });
    try {
      await app.start();
      expect(root.querySelector("[data-testid='fly-race-main-card']")).toBeTruthy();
      expect(root.textContent).toContain("Friday Night OQ");

      // Mark Ready
      root.querySelector<HTMLButtonElement>("[data-testid='fly-race-ready-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(
        client.sentCommands.some(
          (c) => c.cmd === RADIO_CMD_PILOT_TOGGLE_READY && c.arg0 === 1 && c.arg1 === 1
        )
      ).toBe(true);

      // Switch to Queue tab and tap open seat 2
      root.querySelector<HTMLButtonElement>("[data-testid='fly-race-tab-queue']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      const seat2 = root.querySelector<HTMLButtonElement>("[data-testid='fly-seat-OQ-H2-2']")!;
      seat2.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(
        client.sentCommands.some(
          (c) =>
            c.cmd === RADIO_CMD_PILOT_ZIPPYQ_JOIN_CELL &&
            (c.arg1 & 0x0f) === 2 &&
            c.extraAscii === "OQ-H2"
        )
      ).toBe(true);

      // Switch to Standings tab and verify 11-char callsign hydrated from 0x21
      root.querySelector<HTMLButtonElement>("[data-testid='fly-race-tab-standings']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(root.textContent).toContain("OneEyeFPV");

      // Deliver Admin Notice (0x20) and acknowledge (0x52)
      client.pendingNotice = true;
      await app.pollNow(true);
      expect(root.querySelector("[data-testid='fly-admin-notice-modal']")).toBeTruthy();
      root.querySelector<HTMLButtonElement>("[data-testid='fly-ack-notice-btn']")!.click();
      await flushMicrotasks();
      await flushMicrotasks();
      expect(
        client.sentCommands.some((c) => c.cmd === RADIO_CMD_ADMIN_ACK_NOTICE && c.arg0 === 9)
      ).toBe(true);
    } finally {
      app.destroy();
    }
  });
});
