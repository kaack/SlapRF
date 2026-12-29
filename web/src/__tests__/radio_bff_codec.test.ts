import {
  decodeRadioFrame,
  encodeRadioCommandFrame,
  formatBandCh,
  formatCentiseconds,
  packBandChByte,
  RADIO_CMD_PILOT_CLAIM_SLOT,
  RADIO_CMD_PILOT_CREATE_AND_CLAIM,
  RADIO_FRAME_LEN,
  RADIO_MAGIC_0,
  RADIO_PAGE_ADMIN_NOTICE,
  RADIO_PAGE_DIR_SESSIONS,
  RADIO_PAGE_ERROR,
  RADIO_PAGE_PILOT_CLAIM_UID,
  RADIO_PAGE_PRAC_PILOT_HIST,
  RADIO_PAGE_PRAC_PILOT_MAIN,
  RADIO_PAGE_RACE_PILOT_BOARD,
  RADIO_PAGE_RACE_PILOT_MAIN,
  RADIO_PAGE_RACE_PILOT_STATS,
  RADIO_PAGE_STANDINGS_NAMES,
} from "../fly/radio_bff_codec";
import { describe, expect, it } from "./harness";

function writeAscii(buf: Uint8Array, start: number, end: number, text: string): void {
  for (let i = 0; i < text.length && start + i < end; i++) {
    buf[start + i] = text.charCodeAt(i);
  }
}

function writeU16LE(buf: Uint8Array, offset: number, val: number): void {
  buf[offset] = val & 0xff;
  buf[offset + 1] = (val >> 8) & 0xff;
}

describe("radio_bff_codec", () => {
  it("encodes 54-byte command frames cleanly", () => {
    const claim = encodeRadioCommandFrame(12, RADIO_CMD_PILOT_CLAIM_SLOT, 3, 2, "myphrase");
    expect(claim.length).toBe(6 + 8);
    expect(claim[0]).toBe(RADIO_MAGIC_0);
    expect(claim[1]).toBe(0x12);
    expect(claim[2]).toBe(12);
    expect(claim[3]).toBe(RADIO_CMD_PILOT_CLAIM_SLOT);
    expect(claim[4]).toBe(3);
    expect(claim[5]).toBe(2);
    expect(new TextDecoder().decode(claim.subarray(6))).toBe("myphrase");

    // Extra ASCII beyond 48 bytes truncates strictly at 54 total frame bytes
    const long = encodeRadioCommandFrame(
      1,
      RADIO_CMD_PILOT_CREATE_AND_CLAIM,
      0x11,
      1,
      "A".repeat(80)
    );
    expect(long.length).toBe(RADIO_FRAME_LEN);
  });

  it("decodes Unified Status (0x1C), Claim UID wide mode (0x1A), Error (0x1E), and Notice (0x20)", () => {
    // 1. Unified Status (0x1C, o=0x80)
    const u = new Uint8Array(RADIO_FRAME_LEN);
    u[0] = RADIO_MAGIC_0;
    u[1] = RADIO_PAGE_DIR_SESSIONS;
    u[2] = 0x80 | 0x02 | 0x04 | 0x08 | 0x10; // opModeRace + uidBound + hasElrs + hasActiveEvent
    u[3] = 2; // slot 2
    u[4] = packBandChByte(1, 5); // R5
    u[6] = 9;
    u[7] = 1;
    writeAscii(u, 8, 16, "OneEye");
    u[53] = 0xe0; // red RGB332
    u[16] = 1;
    u[17] = 0x01 | 0x02 | 0x10; // selected + active + generated race
    writeU16LE(u, 18, 6);
    u[20] = 12;
    writeAscii(u, 21, 35, "Club Night OQ");

    const decU = decodeRadioFrame(u);
    expect(decU.kind).toBe("unified_status");
    if (decU.kind === "unified_status") {
      expect(decU.opMode).toBe("race");
      expect(decU.uidBound).toBe(true);
      expect(decU.mySlot).toBe(2);
      expect(formatBandCh(decU.myBand, decU.myCh)).toBe("R5");
      expect(decU.myCallsign).toBe("OneEye");
      expect(decU.events.length).toBe(1);
      expect(decU.events[0].name).toBe("Club Night OQ");
      expect(decU.events[0].metricCount).toBe(6);
      expect(decU.events[0].pilotCount).toBe(12);
    }

    // 2. Claim UID Wide Mode (0x1A, o=0x80)
    const c = new Uint8Array(RADIO_FRAME_LEN);
    c[0] = RADIO_MAGIC_0;
    c[1] = RADIO_PAGE_PILOT_CLAIM_UID;
    c[2] = 2;
    c[3] = 0;
    c[4] = 5;
    c[5] = 0x40 | 0x01 | 0x02; // wideMode + hasUid + practice
    c[6] = 4;
    c[7] = 3;
    c[8] = 1;
    c[9] = 0x80 | packBandChByte(1, 1);
    writeAscii(c, 10, 30, "LongCallsignPilot");
    c[30] = 4;
    c[31] = packBandChByte(2, 7);
    writeAscii(c, 32, 52, "FreePilotTwo");

    const decC = decodeRadioFrame(c);
    expect(decC.kind).toBe("claim_uid");
    if (decC.kind === "claim_uid") {
      expect(decC.wideMode).toBe(true);
      expect(decC.isPracticeMode).toBe(true);
      expect(decC.rows.length).toBe(2);
      expect(decC.rows[0].callsign).toBe("LongCallsignPilot");
      expect(decC.rows[0].hasElrsUid).toBe(true);
      expect(formatBandCh(decC.rows[1].band, decC.rows[1].ch)).toBe("F7");
    }

    // 3. Error (0x1E) & Admin Notice (0x20)
    const errPkt = new Uint8Array(RADIO_FRAME_LEN);
    errPkt[0] = RADIO_MAGIC_0;
    errPkt[1] = RADIO_PAGE_ERROR;
    errPkt[2] = 7;
    errPkt[3] = 1;
    writeU16LE(errPkt, 4, 409);
    errPkt[6] = 15;
    writeAscii(errPkt, 7, 19, "NOT ALLOWED");
    writeAscii(errPkt, 19, 54, "Channel is locked during heat");
    const decErr = decodeRadioFrame(errPkt);
    expect(decErr.kind).toBe("error");
    if (decErr.kind === "error") {
      expect(decErr.httpStatus).toBe(409);
      expect(decErr.title).toBe("NOT ALLOWED");
      expect(decErr.detail).toBe("Channel is locked during heat");
    }

    const noticePkt = new Uint8Array(RADIO_FRAME_LEN);
    noticePkt[0] = RADIO_MAGIC_0;
    noticePkt[1] = RADIO_PAGE_ADMIN_NOTICE;
    noticePkt[2] = 3;
    noticePkt[3] = 1; // Buzz
    noticePkt[4] = 0x01;
    noticePkt[5] = 16;
    writeAscii(noticePkt, 6, 18, "BUZZ");
    writeAscii(noticePkt, 18, 54, "Report to start line");
    const decN = decodeRadioFrame(noticePkt);
    expect(decN.kind).toBe("admin_notice");
    if (decN.kind === "admin_notice") {
      expect(decN.noticeKind).toBe(1);
      expect(decN.noticeSeq).toBe(3);
      expect(decN.message).toBe("Report to start line");
    }
  });

  it("decodes Practice My Laps (0x15 o=4), History (0x16), Race Main (0x17), Queue (0x18), and Standings (0x19 + 0x21)", () => {
    // Practice My Laps (0x15, pkt[22]=0xFD)
    const pm = new Uint8Array(RADIO_FRAME_LEN);
    pm[0] = RADIO_MAGIC_0;
    pm[1] = RADIO_PAGE_PRAC_PILOT_MAIN;
    pm[2] = (1 << 0) | (1 << 1) | (1 << 2) | (1 << 3); // live + onTrack + PB + joined
    pm[3] = 1;
    pm[4] = packBandChByte(1, 8);
    writeAscii(pm, 8, 15, "OneEye");
    pm[15] = 21;
    writeU16LE(pm, 16, 1390);
    writeU16LE(pm, 18, 1390);
    writeU16LE(pm, 20, 4179);
    pm[22] = 0xfd;
    writeU16LE(pm, 23, 1425);
    writeU16LE(pm, 25, 21);
    writeU16LE(pm, 27, 1390);
    writeU16LE(pm, 37, 21);
    writeAscii(pm, 39, 53, "OneEyeFPV");
    pm[53] = 22;

    const decPm = decodeRadioFrame(pm);
    expect(decPm.kind).toBe("prac_my_laps");
    if (decPm.kind === "prac_my_laps") {
      expect(decPm.fullCallsign).toBe("OneEyeFPV");
      expect(formatCentiseconds(decPm.lastLapCs)).toBe("13.90s");
      expect(formatCentiseconds(decPm.best3ConsecCs)).toBe("41.79s");
      expect(decPm.validLapCount).toBe(21);
      expect(decPm.isNewPb).toBe(true);
      expect(decPm.recentValidLaps.length).toBe(1);
    }

    // Practice History Paged (0x16, o=0x80)
    const ph = new Uint8Array(RADIO_FRAME_LEN);
    ph[0] = RADIO_MAGIC_0;
    ph[1] = RADIO_PAGE_PRAC_PILOT_HIST;
    ph[2] = 0x80 | 2; // 2 laps
    ph[3] = 8;
    ph[4] = 21;
    ph[5] = 0;
    writeU16LE(ph, 6, 0x1234);
    ph[8] = 21;
    ph[9] = 0x02; // PB
    writeU16LE(ph, 10, 1390);
    writeU16LE(ph, 12, 0x1233);
    ph[14] = 20;
    ph[15] = 0x01; // scratched
    writeU16LE(ph, 16, 1510);

    const decPh = decodeRadioFrame(ph);
    expect(decPh.kind).toBe("prac_hist_paged");
    if (decPh.kind === "prac_hist_paged") {
      expect(decPh.totalLaps).toBe(21);
      expect(decPh.laps.length).toBe(2);
      expect(decPh.laps[0].isPb).toBe(true);
      expect(decPh.laps[1].invalidated).toBe(true);
    }

    // Race Main (0x17), Queue (0x18), and Standings + Names (0x19 + 0x21)
    const rm = new Uint8Array(RADIO_FRAME_LEN);
    rm[0] = RADIO_MAGIC_0;
    rm[1] = RADIO_PAGE_RACE_PILOT_MAIN;
    rm[2] = (1 << 0) | (1 << 1) | (1 << 2); // nextHeat + ready + openQual
    rm[3] = 1;
    rm[4] = packBandChByte(1, 3);
    rm[5] = 2;
    rm[7] = 2; // UP NOW
    rm[13] = 0;
    writeAscii(rm, 14, 22, "OQ-H2");
    rm[22] = 2;
    rm[23] = 10;
    writeU16LE(rm, 24, 4050);
    writeU16LE(rm, 26, 1320);
    writeU16LE(rm, 28, 1350);
    writeU16LE(rm, 30, 5732);
    rm[33] = 3;
    rm[34] = 3;
    rm[35] = 8;
    writeAscii(rm, 36, 46, "OneEyeFPV");
    rm[47] = 0x01 | 0x10; // wonHoleshot + qualifier
    rm[48] = 1;
    rm[49] = 4;
    writeU16LE(rm, 52, 95);

    const decRm = decodeRadioFrame(rm);
    expect(decRm.kind).toBe("race_main");
    if (decRm.kind === "race_main") {
      expect(decRm.heatLabel).toBe("OQ-H2");
      expect(decRm.isReady).toBe(true);
      expect(decRm.wonHoleshot).toBe(true);
      expect(decRm.clockRemainingSec).toBe(95);
      expect(decRm.myFreqMhz).toBe(5732);
    }

    const rq = new Uint8Array(RADIO_FRAME_LEN);
    rq[0] = RADIO_MAGIC_0;
    rq[1] = RADIO_PAGE_RACE_PILOT_BOARD;
    rq[2] = 0x80 | 0x01 | 0x02 | 0x10;
    rq[3] = 3;
    rq[4] = 0;
    rq[5] = 1;
    rq[8] = 0;
    rq[9] = (0x01 | 0x08) | ((0x01 | 0x08) << 4);
    writeAscii(rq, 10, 16, "OQ-H1");
    rq[16] = 0x80 | packBandChByte(1, 1);
    writeAscii(rq, 17, 20, "ONE");
    rq[20] = packBandChByte(1, 3);
    rq[21] = 0;
    rq[22] = 1; // OPEN
    const decRq = decodeRadioFrame(rq);
    expect(decRq.kind).toBe("race_queue");
    if (decRq.kind === "race_queue") {
      expect(decRq.rows.length).toBe(2);
      expect(decRq.rows[0].seats[0].isMe).toBe(true);
      expect(decRq.rows[0].seats[1].state).toBe("open");
    }

    const rs = new Uint8Array(RADIO_FRAME_LEN);
    rs[0] = RADIO_MAGIC_0;
    rs[1] = RADIO_PAGE_RACE_PILOT_STATS;
    rs[2] = 1;
    rs[3] = 0x80 | 8;
    rs[4] = 1;
    rs[7] = 1;
    rs[8] = 0x80 | 1;
    writeAscii(rs, 9, 15, "OneEye");
    writeU16LE(rs, 15, 4010);
    writeU16LE(rs, 17, 1310);
    const decRs = decodeRadioFrame(rs);
    expect(decRs.kind).toBe("race_standings");

    const sn = new Uint8Array(RADIO_FRAME_LEN);
    sn[0] = RADIO_MAGIC_0;
    sn[1] = RADIO_PAGE_STANDINGS_NAMES;
    sn[3] = 1;
    sn[4] = 1;
    sn[6] = 1;
    writeAscii(sn, 7, 18, "OneEyeFPV");
    const decSn = decodeRadioFrame(sn);
    expect(decSn.kind).toBe("standings_names");
    if (decSn.kind === "standings_names") {
      expect(decSn.names[0].callsign).toBe("OneEyeFPV");
    }
  });
});
