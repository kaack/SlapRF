/**
 * 54-byte Binary Radio BFF Codec for SlapRF Fly (`/fly/` & `https://slaprf.fly`).
 *
 * Mirrors the exact wire layout of `internal/api/radio_bff_handlers.go` and `tools/edgetx/SlapRF/*.lua`
 * so phone pilots and physical EdgeTX radios share one single backend state machine (`/v1/radio:frame`).
 */

export const RADIO_FRAME_LEN = 54;
export const RADIO_MAGIC_0 = 0x53; // 'S'
export const RADIO_CMD_VERSION = 0x12;

export const RADIO_PAGE_PRAC_PILOT_MAIN = 0x15;
export const RADIO_PAGE_PRAC_PILOT_HIST = 0x16;
export const RADIO_PAGE_RACE_PILOT_MAIN = 0x17;
export const RADIO_PAGE_RACE_PILOT_BOARD = 0x18;
export const RADIO_PAGE_RACE_PILOT_STATS = 0x19;
export const RADIO_PAGE_PILOT_CLAIM_UID = 0x1a;
export const RADIO_PAGE_DIR_SESSIONS = 0x1c;
export const RADIO_PAGE_ERROR = 0x1e;
export const RADIO_PAGE_ADMIN_NOTICE = 0x20;
export const RADIO_PAGE_STANDINGS_NAMES = 0x21;
export const RADIO_HIST_TIMES_OFFSET = 0x9f;

export const RADIO_CMD_POLL = 0x01;
export const RADIO_CMD_PILOT_CLAIM_SLOT = 0x40;
export const RADIO_CMD_PILOT_SIGN_OUT = 0x41;
export const RADIO_CMD_PILOT_TOGGLE_READY = 0x42;
export const RADIO_CMD_PILOT_SYNC_MY_VTX = 0x43;
export const RADIO_CMD_PILOT_ZIPPYQ_QUICK_JOIN = 0x44;
export const RADIO_CMD_PILOT_ZIPPYQ_JOIN_CELL = 0x45;
export const RADIO_CMD_PILOT_ZIPPYQ_LEAVE = 0x46;
export const RADIO_CMD_PILOT_PRAC_CLAIM_CH = 0x47;
export const RADIO_CMD_PILOT_PRAC_TOGGLE_PIT = 0x48;
export const RADIO_CMD_PILOT_PRAC_SCRATCH_OWN_LAP = 0x49;
export const RADIO_CMD_PILOT_CREATE_AND_CLAIM = 0x4a;
export const RADIO_CMD_PILOT_SET_BINDING_PHRASE = 0x4b;
export const RADIO_CMD_PILOT_ARM_STATE = 0x4c;
export const RADIO_CMD_PILOT_CLAIM_FILTER = 0x4d;
export const RADIO_CMD_PILOT_JOIN_EVENT = 0x4e;
export const RADIO_CMD_PILOT_PRAC_DELETE_OWN_LAP = 0x4f;
export const RADIO_CMD_PILOT_HIST_SEEK = 0x50;
export const RADIO_CMD_PILOT_PRAC_CLEAR_OWN_LAPS = 0x51;
export const RADIO_CMD_ADMIN_ACK_NOTICE = 0x52;

export const RADIO_ALERT_NONE = 0;
export const RADIO_ALERT_ON_DECK = 1;
export const RADIO_ALERT_UP_NOW = 2;
export const RADIO_ALERT_VTX_PUSH = 3;
export const RADIO_ALERT_ESTOP = 4;

export const BAND_LETTERS: Record<number, string> = {
  1: "R",
  2: "F",
  3: "E",
  4: "A",
  5: "I",
  6: "B",
};

export const BAND_NAMES: Record<number, string> = {
  1: "Raceband",
  2: "Fatshark",
  3: "Boscam E",
  4: "Boscam A",
  5: "IMD6",
  6: "Boscam B",
};

const BAND_FREQS_MHZ: Record<number, readonly number[]> = {
  1: [5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917],
  2: [5740, 5760, 5780, 5800, 5820, 5840, 5860, 5880],
  3: [5705, 5685, 5665, 5645, 5885, 5905, 5925, 5945],
  4: [5865, 5845, 5825, 5805, 5785, 5765, 5745, 5725],
  5: [5658, 5695, 5760, 5800, 5880, 5917, 0, 0],
  6: [5733, 5752, 5771, 5790, 5809, 5828, 5847, 5866],
};

export function legalBandChannels(band: number): readonly number[] {
  if (band === 3) return [1, 2, 3, 5, 6, 7];
  if (band === 5) return [1, 2, 3, 4, 5, 6];
  return [1, 2, 3, 4, 5, 6, 7, 8];
}

export function formatBandCh(band: number, ch: number): string {
  if (!ch || ch <= 0) return "";
  const letter = BAND_LETTERS[band] || "R";
  return `${letter}${ch}`;
}

export function bandChFrequencyMhz(band: number, ch: number): number {
  const row = BAND_FREQS_MHZ[band] || BAND_FREQS_MHZ[1];
  if (!row || ch < 1 || ch > row.length) return 0;
  return row[ch - 1] || 0;
}

export function packBandChByte(band: number, ch: number): number {
  return (((band || 1) & 0x07) << 4) | ((ch || 0) & 0x0f);
}

export function unpackBandChByte(bc: number): { band: number; ch: number; bit7: boolean } {
  const ch = bc & 0x0f;
  let band = (bc >> 4) & 0x07;
  if (ch > 0 && (band < 1 || band > 6)) band = 1;
  return { band, ch, bit7: (bc & 0x80) !== 0 };
}

export function formatCentiseconds(cs: number): string {
  if (!cs || cs <= 0 || cs >= 65530) return "—";
  return `${(cs / 100).toFixed(2)}s`;
}

function readFixedAscii(pkt: Uint8Array, start: number, end: number): string {
  let out = "";
  const lim = Math.min(end, pkt.length);
  for (let i = start; i < lim; i++) {
    const b = pkt[i];
    if (b === 0) break;
    if (b >= 32 && b <= 126) {
      out += String.fromCharCode(b);
    }
  }
  return out.trim();
}

function readU16LE(pkt: Uint8Array, offset: number): number {
  if (offset + 1 >= pkt.length) return 0;
  return pkt[offset] | (pkt[offset + 1] << 8);
}

function readU32LE(pkt: Uint8Array, offset: number): number {
  if (offset + 3 >= pkt.length) return 0;
  return (
    (pkt[offset] |
      (pkt[offset + 1] << 8) |
      (pkt[offset + 2] << 16) |
      ((pkt[offset + 3] << 24) >>> 0)) >>>
    0
  );
}

function bytesToHex(pkt: Uint8Array, start: number, len: number): string {
  let s = "";
  for (let i = 0; i < len && start + i < pkt.length; i++) {
    s += pkt[start + i].toString(16).toUpperCase().padStart(2, "0");
  }
  return s;
}

function rgb332ToHex(c: number): string {
  if (!c) return "";
  const r = Math.round(((c >> 5) & 0x07) * (255 / 7));
  const g = Math.round(((c >> 2) & 0x07) * (255 / 7));
  const b = Math.round((c & 0x03) * (255 / 3));
  return (
    "#" +
    r.toString(16).padStart(2, "0") +
    g.toString(16).padStart(2, "0") +
    b.toString(16).padStart(2, "0")
  );
}

/** Encodes an uplink command frame (`['S', 0x12, seq, cmd, arg0, arg1, ...extra]`, max 54 bytes). */
export function encodeRadioCommandFrame(
  seq: number,
  cmd: number,
  arg0 = 0,
  arg1 = 0,
  extraAscii = ""
): Uint8Array {
  const extraBytes: number[] = [];
  if (extraAscii) {
    for (let i = 0; i < extraAscii.length && extraBytes.length < RADIO_FRAME_LEN - 6; i++) {
      const code = extraAscii.charCodeAt(i);
      extraBytes.push(code >= 32 && code <= 126 ? code : 0x3f);
    }
  }
  const out = new Uint8Array(6 + extraBytes.length);
  out[0] = RADIO_MAGIC_0;
  out[1] = RADIO_CMD_VERSION;
  out[2] = seq & 0xff;
  out[3] = cmd & 0xff;
  out[4] = arg0 & 0xff;
  out[5] = arg1 & 0xff;
  for (let i = 0; i < extraBytes.length; i++) {
    out[6 + i] = extraBytes[i];
  }
  return out;
}

export interface RadioErrorFrame {
  kind: "error";
  page: 0x1e;
  errSeq: number;
  severity: 1 | 2;
  httpStatus: number;
  ackSeq: number;
  title: string;
  detail: string;
}

export interface RadioAdminNoticeFrame {
  kind: "admin_notice";
  page: 0x20;
  noticeSeq: number;
  noticeKind: 1 | 2 | 3; // 1=buzz, 2=modal, 3=logout
  urgent: boolean;
  broadcast: boolean;
  ackSeq: number;
  title: string;
  message: string;
}

export interface UnifiedEventRow {
  idx1: number;
  isPractice: boolean;
  selected: boolean;
  active: boolean;
  paused: boolean;
  completed: boolean;
  generated: boolean;
  metricCount: number;
  pilotCount: number;
  name: string;
}

export interface RadioUnifiedStatusFrame {
  kind: "unified_status";
  page: 0x1c;
  ackSeq: number;
  isDirector: boolean;
  opMode: "race" | "practice";
  uidBound: boolean;
  hasElrs: boolean;
  hasActiveEvent: boolean;
  authEnabled: boolean;
  selfClaimLocked: boolean;
  mySlot: number;
  myBand: number;
  myCh: number;
  myCallsign: string;
  myColorHex: string;
  startRow: number;
  totalEvents: number;
  events: UnifiedEventRow[];
}

export interface ClaimPilotRow {
  slotIndex: number;
  band: number;
  ch: number;
  hasElrsUid: boolean;
  callsign: string;
}

export interface RadioClaimUidFrame {
  kind: "claim_uid";
  page: 0x1a;
  ackSeq: number;
  count: number;
  start: number;
  total: number;
  hasUid: boolean;
  isPracticeMode: boolean;
  authEnabled: boolean;
  selfClaimLocked: boolean;
  wideMode: boolean;
  practicePilotCount: number;
  rows: ClaimPilotRow[];
}

export interface PilotProfileFrame {
  kind: "pilot_profile";
  page: number;
  ackSeq: number;
  mySlot: number;
  myBand: number;
  myCh: number;
  callsign: string;
  hasGogglesUid: boolean;
  hasRadioUid: boolean;
  checkoutMarksDnc: boolean;
  authEnabled: boolean;
  selfClaimLocked: boolean;
  gogglesUidHex: string;
  radioUidHex: string;
}

export type PracticeCellState = "open" | "mine" | "taken" | "shared_mine" | "crowded";

export interface PracticeChannelCell {
  band: number;
  ch: number;
  state: PracticeCellState;
  meArmed: boolean;
  otherArmed: boolean;
  whoShort: string;
}

/**
 * Mirrors Go `buildPracticeBandCells` (`internal/api/radio_bff_handlers.go`) and EdgeTX Lua `pp_color.lua`:
 * preserves every active/occupied pilot channel across all bands in its stable slot (`ch - 1` if free,
 * else first free slot) and populates remaining open slots only with legal channels from `viewBand`
 * whose center frequency does not overlap (`< 19 MHz`) any active channel across any band.
 */
export function previewPracticeBandCells(
  existingCells: readonly PracticeChannelCell[],
  rawViewBand: number
): PracticeChannelCell[] {
  const viewBand = rawViewBand >= 1 && rawViewBand <= 6 ? rawViewBand : 1;
  const active: PracticeChannelCell[] = [];
  const activeFreqs: number[] = [];
  const seen = new Set<string>();

  for (const c of existingCells) {
    if (!c || c.ch < 1 || c.ch > 8 || c.state === "open") continue;
    const b = c.band >= 1 && c.band <= 6 ? c.band : 1;
    const key = `${b}:${c.ch}`;
    if (seen.has(key)) continue;
    seen.add(key);
    active.push({ ...c, band: b });
    const f = bandChFrequencyMhz(b, c.ch);
    if (f > 0) activeFreqs.push(f);
  }

  const minSepMHz = 19;
  if (active.length > 8) {
    active.sort((a, b) => a.ch - b.ch || a.band - b.band);
    active.length = 8;
  }

  const allCells: PracticeChannelCell[] = [...active];
  for (const ch of legalBandChannels(viewBand)) {
    if (allCells.length >= 8) break;
    const cf = bandChFrequencyMhz(viewBand, ch);
    if (!cf) continue;
    let overlaps = false;
    for (const af of activeFreqs) {
      if (Math.abs(cf - af) < minSepMHz) {
        overlaps = true;
        break;
      }
    }
    if (overlaps) continue;
    allCells.push({
      band: viewBand,
      ch,
      state: "open",
      meArmed: false,
      otherArmed: false,
      whoShort: "",
    });
  }

  allCells.sort((a, b) => a.ch - b.ch || a.band - b.band);
  const grid: PracticeChannelCell[] = Array.from({ length: 8 }, () => ({
    band: 0,
    ch: 0,
    state: "open",
    meArmed: false,
    otherArmed: false,
    whoShort: "",
  }));
  const overflow: PracticeChannelCell[] = [];
  for (const c of allCells) {
    const idx = c.ch - 1;
    if (idx >= 0 && idx < 8 && grid[idx].ch === 0) {
      grid[idx] = c;
    } else {
      overflow.push(c);
    }
  }
  let oi = 0;
  for (let i = 0; i < 8 && oi < overflow.length; i++) {
    if (grid[i].ch === 0) {
      grid[i] = overflow[oi++];
    }
  }
  return grid;
}

export interface PracPilotChannelsFrame {
  kind: "prac_channels";
  page: 0x15;
  ackSeq: number;
  mySlot: number;
  myBand: number;
  myCh: number;
  isAirborne: boolean;
  vtxSeq: number;
  packNum: number;
  myCallsign: string;
  lapsCompleted: number;
  lastLapCs: number;
  bestLapCs: number;
  best3ConsecCs: number;
  sessionLive: boolean;
  onTrack: boolean;
  isNewPb: boolean;
  joinedSession: boolean;
  hasElrs: boolean;
  isShared: boolean;
  activeOnRf: boolean;
  coPilotArmed: boolean;
  viewBand: number;
  cells: PracticeChannelCell[];
}

export interface PracPilotChNames12Frame {
  kind: "prac_ch_names12";
  page: 0x15;
  ackSeq: number;
  band: number;
  half: 0 | 1;
  names: string[];
}

export interface PracPilotMyLapsFrame {
  kind: "prac_my_laps";
  page: 0x15;
  ackSeq: number;
  mySlot: number;
  myBand: number;
  myCh: number;
  isAirborne: boolean;
  vtxSeq: number;
  packNum: number;
  myCallsign: string;
  fullCallsign: string;
  lapsCompleted: number;
  validLapCount: number;
  lastLapCs: number;
  bestLapCs: number;
  best3ConsecCs: number;
  avgLapCs: number;
  recentValidLaps: Array<{ lapNumber: number; lapCs: number }>;
  crossingCounter: number;
  sessionLive: boolean;
  onTrack: boolean;
  isNewPb: boolean;
  joinedSession: boolean;
  hasElrs: boolean;
  isShared: boolean;
  activeOnRf: boolean;
  coPilotArmed: boolean;
}

export interface PracPilotEventInfoFrame {
  kind: "prac_event_info";
  page: 0x15;
  ackSeq: number;
  hasSession: boolean;
  running: boolean;
  paused: boolean;
  uidBound: boolean;
  pilotCount: number;
  packNum: number;
  totalLaps: number;
  sessionName: string;
  myCallsign: string;
}

export interface PracHistLapRow {
  lapIdLo16: number;
  lapNumber: number;
  invalidated: boolean;
  isPb: boolean;
  lapCs: number;
}

export interface PracHistSectorSplit {
  cs: number;
  badge: 0 | 1 | 2 | 3; // 0=normal, 1=PB, 2=overall best, 3=off pace
}

export interface PracHistRowSplits {
  breakSec: number;
  sectors: PracHistSectorSplit[];
}

export interface PracPilotHistSplitsFrame {
  kind: "prac_hist_splits";
  page: 0x16;
  ackSeq: number;
  sectorCount: number;
  relStart: number;
  pbCs: number;
  pbLapIdx: number;
  rows: PracHistRowSplits[];
}

export interface PracPilotHistPagedFrame {
  kind: "prac_hist_paged";
  page: 0x16;
  ackSeq: number;
  totalLaps: number;
  relStart: number;
  laps: PracHistLapRow[];
}

export interface PracPilotHistTimesFrame {
  kind: "prac_hist_times";
  page: 0x16;
  ackSeq: number;
  relStart: number;
  completedEpochSec: number[];
}

export interface PracPilotHistSummaryFrame {
  kind: "prac_hist_summary";
  page: 0x16;
  ackSeq: number;
  myLeaderRow: number;
  recentLaps: PracHistLapRow[];
  leaders: Array<{ callsign: string; bestLapCs: number }>;
}

export interface RacePilotMainFrame {
  kind: "race_main";
  page: 0x17;
  ackSeq: number;
  mySlot: number;
  myBand: number;
  myCh: number;
  isArmed: boolean;
  myFreqMhz: number;
  myCallsign: string;
  alertSeq: number;
  alertType: number;
  vtxSeq: number;
  hasNextHeat: boolean;
  isReady: boolean;
  isOpenQual: boolean;
  heatLive: boolean;
  emergencyStopped: boolean;
  autoRequeue: boolean;
  isAway: boolean;
  holdsUpcomingSeat: boolean;
  heatsAway: number; // 255 = unseated
  heatLabel: string;
  rank: number;
  standingsCount: number;
  metricCs: number;
  bestLapCs: number;
  lastLapCs: number;
  lapsCompleted: number;
  targetLaps: number;
  cutline: number;
  crossingCounter: number;
  wonHoleshot: boolean;
  heatCountdown: boolean;
  heatInReview: boolean;
  heatConfirmed: boolean;
  pilotFinished: boolean;
  isQualifierHeat: boolean;
  isEliminated: boolean;
  heatPosition: number;
  heatPilotCount: number;
  clockRemainingSec: number;
}

export interface RacePilotEventInfoFrame {
  kind: "race_event_info";
  page: 0x17;
  ackSeq: number;
  hasRace: boolean;
  raceLive: boolean;
  racePaused: boolean;
  isOpenQual: boolean;
  uidBound: boolean;
  checkoutMarksDnc: boolean;
  pilotCount: number;
  totalHeats: number;
  completedHeats: number;
  eventName: string;
  stageTitle: string;
  myCallsign: string;
}

export interface RaceHeatDetailSeat {
  band: number;
  ch: number;
  isMe: boolean;
  state: "occupied" | "open" | "locked" | "tbd";
  label: string;
  colorIndex?: number;
}

export interface RacePilotHeatDetailFrame {
  kind: "race_heat_detail";
  page: number;
  ackSeq: number;
  relRow: number;
  seats: RaceHeatDetailSeat[];
}

export interface RaceQueueSeat {
  seatIndex1: number;
  band: number;
  ch: number;
  isMe: boolean;
  state: "occupied" | "open" | "locked" | "tbd";
  callsign3: string;
}

export interface RaceQueueHeatRow {
  relRow: number;
  label: string;
  stateCode: number; // 1 upcoming, 2 current, 3 live, 4 review, 5 done, 6 waiting, 7 aborted
  joinable: boolean;
  seats: RaceQueueSeat[];
}

export interface RacePilotQueueFrame {
  kind: "race_queue";
  page: 0x18;
  ackSeq: number;
  isOpenQual: boolean;
  canSelfJoin: boolean;
  autoRequeue: boolean;
  isAway: boolean;
  holdsUpcomingSeat: boolean;
  allHeats: boolean;
  totalRows: number;
  currentRelRow: number; // 255 = none
  myNextRelRow: number; // 255 = none
  revision: number;
  firstRow: number;
  rows: RaceQueueHeatRow[];
}

export interface RaceStandingsRow {
  rank: number;
  isMe: boolean;
  callsign: string;
  metricCs: number;
  bestLapCs: number;
  colorIndex: number;
}

export interface RacePilotStandingsFrame {
  kind: "race_standings";
  page: 0x19;
  ackSeq: number;
  cutline: number;
  isQualCutline: boolean;
  myRank: number;
  start: number;
  totalStandings: number;
  rows: RaceStandingsRow[];
}

export interface RaceStandingsNamesFrame {
  kind: "standings_names";
  page: 0x21;
  ackSeq: number;
  start: number;
  total: number;
  names: Array<{ rank: number; callsign: string }>;
}

export interface UnknownRadioFrame {
  kind: "unknown";
  page: number;
  raw: Uint8Array;
}

export type DecodedRadioFrame =
  | RadioErrorFrame
  | RadioAdminNoticeFrame
  | RadioUnifiedStatusFrame
  | RadioClaimUidFrame
  | PilotProfileFrame
  | PracPilotChannelsFrame
  | PracPilotChNames12Frame
  | PracPilotMyLapsFrame
  | PracPilotEventInfoFrame
  | PracPilotHistSplitsFrame
  | PracPilotHistPagedFrame
  | PracPilotHistTimesFrame
  | PracPilotHistSummaryFrame
  | RacePilotMainFrame
  | RacePilotEventInfoFrame
  | RacePilotHeatDetailFrame
  | RacePilotQueueFrame
  | RacePilotStandingsFrame
  | RaceStandingsNamesFrame
  | UnknownRadioFrame;

function decodeProfileSubPage(pkt: Uint8Array): PilotProfileFrame {
  const flags = pkt[2];
  const bc = unpackBandChByte(pkt[6]);
  const hasGogglesUid = (flags & (1 << 0)) !== 0;
  const hasRadioUid = (flags & (1 << 1)) !== 0;
  return {
    kind: "pilot_profile",
    page: pkt[1],
    ackSeq: pkt[4],
    mySlot: pkt[5],
    myBand: bc.band,
    myCh: bc.ch,
    callsign: readFixedAscii(pkt, 7, 23),
    hasGogglesUid,
    hasRadioUid,
    checkoutMarksDnc: (flags & (1 << 2)) !== 0,
    authEnabled: (flags & (1 << 3)) !== 0,
    selfClaimLocked: (flags & (1 << 4)) !== 0,
    gogglesUidHex: hasGogglesUid ? bytesToHex(pkt, 23, 6) : "",
    radioUidHex: hasRadioUid ? bytesToHex(pkt, 29, 6) : "",
  };
}

function decodeHeatDetailSubPage(pkt: Uint8Array): RacePilotHeatDetailFrame {
  const seats: RaceHeatDetailSeat[] = [];
  const cnt = Math.min(4, pkt[5] || 4);
  for (let si = 0; si < cnt; si++) {
    const base = 6 + si * 12;
    const bc = unpackBandChByte(pkt[base]);
    if (pkt[base + 1] === 0) {
      const code = pkt[base + 2];
      if (code === 1) {
        seats.push({ band: bc.band, ch: bc.ch, isMe: bc.bit7, state: "open", label: "" });
      } else if (code === 3) {
        seats.push({
          band: bc.band,
          ch: bc.ch,
          isMe: bc.bit7,
          state: "tbd",
          label: readFixedAscii(pkt, base + 3, base + 12),
        });
      } else {
        seats.push({ band: bc.band, ch: bc.ch, isMe: bc.bit7, state: "locked", label: "" });
      }
    } else {
      const colorByte = pkt[base + 11] || 0;
      seats.push({
        band: bc.band,
        ch: bc.ch,
        isMe: bc.bit7,
        state: "occupied",
        label: readFixedAscii(pkt, base + 1, base + 12),
        colorIndex: (colorByte & 0x80) !== 0 ? (colorByte & 0x1f) + 1 : undefined,
      });
    }
  }
  return {
    kind: "race_heat_detail",
    page: pkt[1],
    ackSeq: pkt[4],
    relRow: pkt[2],
    seats,
  };
}

function decodePracticeBaseHeader(pkt: Uint8Array) {
  const flags = pkt[2];
  const bc = unpackBandChByte(pkt[4]);
  return {
    mySlot: pkt[3],
    myBand: bc.band,
    myCh: bc.ch,
    isAirborne: bc.bit7,
    vtxSeq: pkt[5],
    ackSeq: pkt[6],
    packNum: pkt[7],
    myCallsign: readFixedAscii(pkt, 8, 15),
    lapsCompleted: pkt[15],
    lastLapCs: readU16LE(pkt, 16),
    bestLapCs: readU16LE(pkt, 18),
    best3ConsecCs: readU16LE(pkt, 20),
    sessionLive: (flags & (1 << 0)) !== 0,
    onTrack: (flags & (1 << 1)) !== 0,
    isNewPb: (flags & (1 << 2)) !== 0,
    joinedSession: (flags & (1 << 3)) !== 0,
    hasElrs: (flags & (1 << 4)) !== 0,
    isShared: (flags & (1 << 5)) !== 0,
    activeOnRf: (flags & (1 << 6)) !== 0,
    coPilotArmed: (flags & (1 << 7)) !== 0,
  };
}

function mapPracStCode(low3: number): PracticeCellState {
  switch (low3) {
    case 1:
      return "mine";
    case 2:
      return "taken";
    case 3:
      return "shared_mine";
    case 4:
      return "crowded";
    default:
      return "open";
  }
}

export function decodeRadioFrame(pkt: Uint8Array): DecodedRadioFrame {
  if (!pkt || pkt.length < RADIO_FRAME_LEN || pkt[0] !== RADIO_MAGIC_0) {
    return { kind: "unknown", page: pkt?.[1] ?? 0, raw: pkt ?? new Uint8Array(0) };
  }
  const page = pkt[1];

  switch (page) {
    case RADIO_PAGE_ERROR: {
      return {
        kind: "error",
        page: 0x1e,
        errSeq: pkt[2],
        severity: pkt[3] === 1 ? 1 : 2,
        httpStatus: readU16LE(pkt, 4),
        ackSeq: pkt[6],
        title: readFixedAscii(pkt, 7, 19),
        detail: readFixedAscii(pkt, 19, 54),
      };
    }

    case RADIO_PAGE_ADMIN_NOTICE: {
      const k = pkt[3];
      const noticeKind: 1 | 2 | 3 = k === 1 ? 1 : k === 3 ? 3 : 2;
      return {
        kind: "admin_notice",
        page: 0x20,
        noticeSeq: pkt[2],
        noticeKind,
        urgent: (pkt[4] & 0x01) !== 0,
        broadcast: (pkt[4] & 0x02) !== 0,
        ackSeq: pkt[5],
        title: readFixedAscii(pkt, 6, 18),
        message: readFixedAscii(pkt, 18, 54),
      };
    }

    case RADIO_PAGE_DIR_SESSIONS: {
      const flags = pkt[2];
      const bc = unpackBandChByte(pkt[4]);
      const uidBound = (flags & 0x04) !== 0;
      const events: UnifiedEventRow[] = [];
      const total = pkt[7];
      const startRow = pkt[5];
      for (let r = 0; r < 2 && startRow + r < total; r++) {
        const base = 16 + r * 19;
        const idx1 = pkt[base];
        if (idx1 === 0) continue;
        const rf = pkt[base + 1];
        events.push({
          idx1,
          selected: (rf & 0x01) !== 0,
          active: (rf & 0x02) !== 0,
          paused: (rf & 0x04) !== 0,
          completed: (rf & 0x08) !== 0,
          generated: (rf & 0x10) !== 0,
          isPractice: (rf & 0x20) !== 0,
          metricCount: readU16LE(pkt, base + 2),
          pilotCount: pkt[base + 4],
          name: readFixedAscii(pkt, base + 5, base + 19),
        });
      }
      return {
        kind: "unified_status",
        page: 0x1c,
        ackSeq: pkt[6],
        isDirector: (flags & 0x01) !== 0,
        opMode: (flags & 0x02) !== 0 ? "race" : "practice",
        uidBound,
        hasElrs: (flags & 0x08) !== 0,
        hasActiveEvent: (flags & 0x10) !== 0,
        authEnabled: (flags & 0x20) !== 0,
        selfClaimLocked: (flags & 0x40) !== 0,
        mySlot: pkt[3],
        myBand: bc.band,
        myCh: bc.ch,
        myCallsign: uidBound ? readFixedAscii(pkt, 8, 16) : "",
        myColorHex: uidBound ? rgb332ToHex(pkt[53]) : "",
        startRow,
        totalEvents: total,
        events,
      };
    }

    case RADIO_PAGE_PILOT_CLAIM_UID: {
      const count = pkt[2];
      const start = pkt[3];
      const total = pkt[4];
      const modeFlags = pkt[5];
      const wideMode = (modeFlags & 0x40) !== 0;
      const rows: ClaimPilotRow[] = [];
      const stride = wideMode ? 22 : 9;
      const maxRows = wideMode ? 2 : 5;
      for (let i = 0; i < count && i < maxRows; i++) {
        const base = 8 + i * stride;
        const slotIndex = pkt[base];
        if (!slotIndex) continue;
        const bc = unpackBandChByte(pkt[base + 1]);
        rows.push({
          slotIndex,
          band: bc.band,
          ch: bc.ch,
          hasElrsUid: bc.bit7,
          callsign: readFixedAscii(pkt, base + 2, base + stride),
        });
      }
      return {
        kind: "claim_uid",
        page: 0x1a,
        ackSeq: pkt[6],
        count,
        start,
        total,
        hasUid: (modeFlags & 0x01) !== 0,
        isPracticeMode: (modeFlags & 0x02) !== 0,
        authEnabled: (modeFlags & 0x08) !== 0,
        selfClaimLocked: (modeFlags & 0x10) !== 0,
        wideMode,
        practicePilotCount: pkt[7],
        rows,
      };
    }

    case RADIO_PAGE_PRAC_PILOT_MAIN: {
      if (pkt[3] === 0xfe) {
        return decodeProfileSubPage(pkt);
      }
      if (pkt[3] === 0xfd) {
        const flags = pkt[2];
        return {
          kind: "prac_event_info",
          page: 0x15,
          ackSeq: pkt[4],
          hasSession: (flags & (1 << 0)) !== 0,
          running: (flags & (1 << 1)) !== 0,
          paused: (flags & (1 << 2)) !== 0,
          uidBound: (flags & (1 << 4)) !== 0,
          pilotCount: pkt[5],
          packNum: pkt[6],
          totalLaps: readU16LE(pkt, 7),
          sessionName: readFixedAscii(pkt, 9, 33),
          myCallsign: readFixedAscii(pkt, 33, 49),
        };
      }
      if (pkt[3] === 0xfc) {
        const band = pkt[5] & 0x7f;
        const half: 0 | 1 = (pkt[5] & 0x80) !== 0 ? 1 : 0;
        const names: string[] = [];
        for (let i = 0; i < 4; i++) {
          names.push(readFixedAscii(pkt, 6 + i * 12, 6 + (i + 1) * 12));
        }
        return {
          kind: "prac_ch_names12",
          page: 0x15,
          ackSeq: pkt[4],
          band: band >= 1 && band <= 6 ? band : 1,
          half,
          names,
        };
      }

      const hdr = decodePracticeBaseHeader(pkt);
      if (pkt[22] === 0xfd) {
        const recentValidLaps: Array<{ lapNumber: number; lapCs: number }> = [];
        for (let i = 0; i < 3; i++) {
          const base = 25 + i * 4;
          const lapNumber = readU16LE(pkt, base);
          const lapCs = readU16LE(pkt, base + 2);
          if (lapCs > 0) {
            recentValidLaps.push({ lapNumber, lapCs });
          }
        }
        const valid16 = readU16LE(pkt, 37);
        const fullName = readFixedAscii(pkt, 39, 53) || hdr.myCallsign;
        return {
          kind: "prac_my_laps",
          page: 0x15,
          ...hdr,
          fullCallsign: fullName,
          validLapCount: valid16 || hdr.lapsCompleted,
          avgLapCs: readU16LE(pkt, 23),
          recentValidLaps,
          crossingCounter: pkt[53],
        };
      }

      // Matches EdgeTX Lua `pp_color.lua:901` (`respBand = (d[25] >> 3) & 0x07`):
      // `viewBandRaw` in 1..6 unambiguously marks multi-band cells (`[stCode, (band<<4)|ch, who0, who1]`),
      // including Boscam A (0x41..0x48), IMD6 (0x51..0x56), Boscam B (0x61..0x68), and Boscam E (0x31..0x38).
      const viewBandRaw = (pkt[22] >> 3) & 0x07;
      const isMultiBandLayout = viewBandRaw >= 1 && viewBandRaw <= 6;
      const viewBand = isMultiBandLayout ? viewBandRaw : 1;
      const cells: PracticeChannelCell[] = [];
      for (let i = 0; i < 8; i++) {
        const base = 22 + i * 4;
        const stByte = pkt[base];
        const state = mapPracStCode(stByte & 0x07);
        const meArmed = (stByte & 0x40) !== 0;
        const otherArmed = (stByte & 0x80) !== 0;
        if (isMultiBandLayout) {
          const bc = unpackBandChByte(pkt[base + 1]);
          cells.push({
            band: bc.ch > 0 ? bc.band : 0,
            ch: bc.ch,
            state: bc.ch > 0 ? state : "open",
            meArmed: bc.ch > 0 ? meArmed : false,
            otherArmed: bc.ch > 0 ? otherArmed : false,
            whoShort: bc.ch > 0 ? readFixedAscii(pkt, base + 2, base + 4) : "",
          });
        } else {
          cells.push({
            band: viewBand,
            ch: i + 1,
            state,
            meArmed,
            otherArmed,
            whoShort: readFixedAscii(pkt, base + 1, base + 4),
          });
        }
      }
      return {
        kind: "prac_channels",
        page: 0x15,
        ...hdr,
        viewBand,
        cells,
      };
    }

    case RADIO_PAGE_PRAC_PILOT_HIST: {
      if (pkt[2] === 0x7f) {
        const relStart = pkt[4];
        const count = Math.min(12, pkt[5]);
        const completedEpochSec: number[] = [];
        for (let i = 0; i < count; i++) {
          completedEpochSec.push(readU32LE(pkt, 6 + i * 4));
        }
        return {
          kind: "prac_hist_times",
          page: 0x16,
          ackSeq: pkt[3],
          relStart,
          completedEpochSec,
        };
      }
      if (pkt[2] === 0xfe) {
        const rawMeta = pkt[4];
        const sectorCount = Math.min(4, rawMeta & 0x07);
        const pbHi = (rawMeta >> 4) & 0x0f;
        const relStart = pkt[5];
        const rows: PracHistRowSplits[] = [];
        for (let row = 0; row < 5; row++) {
          const bCode = pkt[49 + row] || 0;
          let breakSec = 0;
          if (bCode > 0) {
            breakSec = bCode <= 240 ? bCode : 240 + (bCode - 240) * 60;
          }
          const sectors: PracHistSectorSplit[] = [];
          for (let si = 0; si < 4; si++) {
            const pos = 6 + row * 8 + si * 2;
            const val = readU16LE(pkt, pos);
            const badgeRaw = (val >> 14) & 0x03;
            sectors.push({
              cs: val & 0x3fff,
              badge: badgeRaw as 0 | 1 | 2 | 3,
            });
          }
          rows.push({ breakSec, sectors });
        }
        return {
          kind: "prac_hist_splits",
          page: 0x16,
          ackSeq: pkt[3],
          sectorCount,
          relStart,
          pbCs: readU16LE(pkt, 46),
          pbLapIdx: pkt[48] | (pbHi << 8),
          rows,
        };
      }
      if ((pkt[2] & 0x80) !== 0) {
        const count = pkt[2] & 0x0f;
        const totalHi = (pkt[2] >> 4) & 0x07;
        const totalLaps = pkt[4] | (totalHi << 8);
        const relStart = pkt[5];
        const laps: PracHistLapRow[] = [];
        for (let i = 0; i < count && i < 8; i++) {
          const base = 6 + i * 6;
          const lapIdLo16 = readU16LE(pkt, base);
          const lf = pkt[base + 3];
          const lapNumber = pkt[base + 2] | (((lf >> 2) & 0x3f) << 8);
          laps.push({
            lapIdLo16,
            lapNumber,
            invalidated: (lf & 0x01) !== 0,
            isPb: (lf & 0x02) !== 0,
            lapCs: readU16LE(pkt, base + 4),
          });
        }
        return {
          kind: "prac_hist_paged",
          page: 0x16,
          ackSeq: pkt[3],
          totalLaps,
          relStart,
          laps,
        };
      }

      const myCount = pkt[2] & 0x03;
      const lCount = (pkt[2] >> 2) & 0x07;
      const myLeaderRow = (pkt[2] >> 5) & 0x07;
      const recentLaps: PracHistLapRow[] = [];
      for (let i = 0; i < myCount && i < 3; i++) {
        const base = 4 + i * 6;
        const lf = pkt[base + 3];
        recentLaps.push({
          lapIdLo16: readU16LE(pkt, base),
          lapNumber: pkt[base + 2],
          invalidated: (lf & 0x01) !== 0,
          isPb: (lf & 0x02) !== 0,
          lapCs: readU16LE(pkt, base + 4),
        });
      }
      const leaders: Array<{ callsign: string; bestLapCs: number }> = [];
      for (let i = 0; i < lCount && i < 4; i++) {
        const base = 22 + i * 8;
        leaders.push({
          callsign: readFixedAscii(pkt, base, base + 6),
          bestLapCs: readU16LE(pkt, base + 6),
        });
      }
      return {
        kind: "prac_hist_summary",
        page: 0x16,
        ackSeq: pkt[3],
        myLeaderRow,
        recentLaps,
        leaders,
      };
    }

    case RADIO_PAGE_RACE_PILOT_MAIN: {
      if (pkt[3] === 0xfe) {
        return decodeProfileSubPage(pkt);
      }
      if (pkt[3] === 0xfc) {
        return decodeHeatDetailSubPage(pkt);
      }
      if (pkt[3] === 0xff) {
        const flags = pkt[2];
        return {
          kind: "race_event_info",
          page: 0x17,
          ackSeq: pkt[4],
          hasRace: (flags & (1 << 0)) !== 0,
          raceLive: (flags & (1 << 1)) !== 0,
          racePaused: (flags & (1 << 2)) !== 0,
          isOpenQual: (flags & (1 << 3)) !== 0,
          uidBound: (flags & (1 << 4)) !== 0,
          checkoutMarksDnc: (flags & (1 << 5)) !== 0,
          pilotCount: pkt[5],
          totalHeats: pkt[6],
          completedHeats: pkt[7],
          eventName: readFixedAscii(pkt, 8, 32),
          stageTitle: readFixedAscii(pkt, 32, 42),
          myCallsign: readFixedAscii(pkt, 42, 54),
        };
      }

      const flags = pkt[2];
      const bc = unpackBandChByte(pkt[4]);
      const extFlags = pkt[47];
      const cs10 = readFixedAscii(pkt, 36, 46) || readFixedAscii(pkt, 8, 13);
      return {
        kind: "race_main",
        page: 0x17,
        ackSeq: pkt[6],
        mySlot: pkt[3],
        myBand: bc.band,
        myCh: bc.ch,
        isArmed: bc.bit7,
        myFreqMhz: readU16LE(pkt, 30),
        myCallsign: cs10,
        alertSeq: pkt[5],
        alertType: pkt[7],
        vtxSeq: pkt[32],
        hasNextHeat: (flags & (1 << 0)) !== 0,
        isReady: (flags & (1 << 1)) !== 0,
        isOpenQual: (flags & (1 << 2)) !== 0,
        heatLive: (flags & (1 << 3)) !== 0,
        emergencyStopped: (flags & (1 << 4)) !== 0,
        autoRequeue: (flags & (1 << 5)) !== 0,
        isAway: (flags & (1 << 6)) !== 0,
        holdsUpcomingSeat: (flags & (1 << 7)) !== 0,
        heatsAway: pkt[13],
        heatLabel: readFixedAscii(pkt, 14, 22),
        rank: pkt[22],
        standingsCount: pkt[23],
        metricCs: readU16LE(pkt, 24),
        bestLapCs: readU16LE(pkt, 26),
        lastLapCs: readU16LE(pkt, 28),
        lapsCompleted: pkt[33],
        targetLaps: pkt[34],
        cutline: pkt[35],
        crossingCounter: pkt[46],
        wonHoleshot: (extFlags & 0x01) !== 0,
        heatInReview: (extFlags & 0x02) !== 0,
        heatConfirmed: (extFlags & 0x04) !== 0,
        pilotFinished: (extFlags & 0x08) !== 0,
        isQualifierHeat: (extFlags & 0x10) !== 0,
        isEliminated: (extFlags & 0x20) !== 0,
        heatCountdown: (extFlags & 0x40) !== 0,
        heatPosition: pkt[48],
        heatPilotCount: pkt[49],
        clockRemainingSec: readU16LE(pkt, 52),
      };
    }

    case RADIO_PAGE_RACE_PILOT_BOARD: {
      const flags = pkt[2];
      const totalRows = pkt[3];
      const firstRow = pkt[8];
      const nibbles = pkt[9];
      const rows: RaceQueueHeatRow[] = [];
      for (let r = 0; r < 2; r++) {
        const relRow = firstRow + r;
        if (relRow >= totalRows) break;
        const nib = (nibbles >> (4 * r)) & 0x0f;
        const stateCode = nib & 0x07;
        const joinable = (nib & 0x08) !== 0;
        const base = 10 + r * 22;
        const label = readFixedAscii(pkt, base, base + 6);
        const seats: RaceQueueSeat[] = [];
        for (let s = 0; s < 4; s++) {
          const cb = base + 6 + s * 4;
          const bc = unpackBandChByte(pkt[cb]);
          if (pkt[cb + 1] === 0) {
            const code = pkt[cb + 2];
            seats.push({
              seatIndex1: s + 1,
              band: bc.band,
              ch: bc.ch,
              isMe: bc.bit7,
              state: code === 1 ? "open" : code === 3 ? "tbd" : "locked",
              callsign3: "",
            });
          } else {
            seats.push({
              seatIndex1: s + 1,
              band: bc.band,
              ch: bc.ch,
              isMe: bc.bit7,
              state: "occupied",
              callsign3: readFixedAscii(pkt, cb + 1, cb + 4),
            });
          }
        }
        rows.push({ relRow, label, stateCode, joinable, seats });
      }
      return {
        kind: "race_queue",
        page: 0x18,
        ackSeq: pkt[6],
        isOpenQual: (flags & (1 << 0)) !== 0,
        canSelfJoin: (flags & (1 << 1)) !== 0,
        autoRequeue: (flags & (1 << 2)) !== 0,
        isAway: (flags & (1 << 3)) !== 0,
        holdsUpcomingSeat: (flags & (1 << 4)) !== 0,
        allHeats: (flags & (1 << 5)) !== 0,
        totalRows,
        currentRelRow: pkt[4],
        myNextRelRow: pkt[5],
        revision: pkt[7],
        firstRow,
        rows,
      };
    }

    case RADIO_PAGE_RACE_PILOT_STATS: {
      if (pkt[3] === 0xfc) {
        return decodeHeatDetailSubPage(pkt);
      }
      const rowCount = Math.min(4, pkt[2]);
      const cutByte = pkt[3];
      const rows: RaceStandingsRow[] = [];
      for (let r = 0; r < rowCount; r++) {
        const base = 8 + r * 11;
        const rf = pkt[base];
        const colByte = pkt[52 + Math.floor(r / 2)];
        const colorIndex = r % 2 === 0 ? colByte & 0x0f : (colByte >> 4) & 0x0f;
        rows.push({
          rank: rf & 0x7f,
          isMe: (rf & 0x80) !== 0,
          callsign: readFixedAscii(pkt, base + 1, base + 7),
          metricCs: readU16LE(pkt, base + 7),
          bestLapCs: readU16LE(pkt, base + 9),
          colorIndex,
        });
      }
      return {
        kind: "race_standings",
        page: 0x19,
        ackSeq: pkt[6],
        cutline: cutByte & 0x7f,
        isQualCutline: (cutByte & 0x80) !== 0,
        myRank: pkt[4],
        start: pkt[5],
        totalStandings: pkt[7],
        rows,
      };
    }

    case RADIO_PAGE_STANDINGS_NAMES: {
      const cnt = Math.min(4, pkt[3]);
      const names: Array<{ rank: number; callsign: string }> = [];
      for (let r = 0; r < cnt; r++) {
        const base = 6 + r * 12;
        names.push({
          rank: pkt[base] & 0x7f,
          callsign: readFixedAscii(pkt, base + 1, base + 12),
        });
      }
      return {
        kind: "standings_names",
        page: 0x21,
        ackSeq: pkt[5],
        start: pkt[2],
        total: pkt[4],
        names,
      };
    }

    default:
      return { kind: "unknown", page, raw: pkt };
  }
}
