const BAND_LETTERS: Record<number, string> = {
  1: "R",
  2: "F",
  3: "E",
  4: "A",
  5: "I",
  6: "B",
};

export function formatBandChannelCode(band?: number, channel?: number): string {
  if (!channel || channel <= 0) return "";
  return `${BAND_LETTERS[band ?? 1] ?? "R"}${channel}`;
}

/** Lucide-style stroke SVG of an FPV RC radio transmitter handset (24x24 viewBox). */
export function handsetIcon(size = 20): string {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" shape-rendering="geometricPrecision" aria-hidden="true" data-icon="handset"><path d="M12 2v4"/><rect x="3" y="6" width="18" height="15" rx="3"/><circle cx="8.25" cy="14" r="2.25"/><circle cx="15.75" cy="14" r="2.25"/><path d="M9.5 9h5"/></svg>`;
}

export interface PilotLinkScope {
  title: "SlapRF Link";
  showGoggles: boolean;
  showRadio: boolean;
  showMobile: boolean;
}

export function resolvePilotLinkScope(
  gogglesEnabled: boolean,
  radioEnabled: boolean,
  mobileEnabled = false
): PilotLinkScope {
  return {
    title: "SlapRF Link",
    showGoggles: gogglesEnabled,
    showRadio: radioEnabled,
    showMobile: mobileEnabled,
  };
}

export function isPilotEventDirector(
  eventDirectors: Record<string, number[]> | undefined,
  kind: "race" | "practice",
  eventId: string | undefined,
  slotIndex: number,
  legacySlotIndex?: number,
  legacyRadioUid?: string,
  pilotUid?: string
): boolean {
  if (slotIndex <= 0) return false;
  if (eventId && eventDirectors) {
    const slots = eventDirectors[`${kind}:${eventId}`];
    if (Array.isArray(slots) && slots.includes(slotIndex)) {
      return true;
    }
  }
  if (legacySlotIndex && legacySlotIndex === slotIndex) {
    return true;
  }
  const dirHex = (legacyRadioUid ?? "").replace(/[^0-9a-fA-F]/g, "").toUpperCase();
  const pilHex = (pilotUid ?? "").replace(/[^0-9a-fA-F]/g, "").toUpperCase();
  return Boolean(dirHex && pilHex && dirHex === pilHex);
}

export interface RadioLinkConfig {
  enabled: boolean;
  mobileEnabled: boolean;
  holdAlertsWhenArmed: boolean;
  allowPilotSelfClaim: boolean;
  globalDirectorSlots: number[];
  eventDirectors: Record<string, number[]>;
}

export type RadioNoticeKind = "buzz" | "modal" | "logout";

export interface RadioAdminNotice {
  seq: number;
  kind: RadioNoticeKind;
  title?: string;
  message?: string;
  heldArmed?: boolean;
}

export interface RadioHandsetSession {
  uid: string;
  pilotSlotIndex: number;
  callsign: string;
  color?: string;
  band?: number;
  channel?: number;
  frequencyMhz?: number;
  channelCode?: string;
  online: boolean;
  loggedIn: boolean;
  armed: boolean;
  isDirector: boolean;
  screen: string;
  page: number;
  remoteIp?: string;
  mdnsHost?: string;
  pollIntervalMs?: number;
  lastSeenAgoMs: number;
  lastSeenAt?: string;
  deviceKind?: "radio" | "fly" | "both";
  pendingNotice?: RadioAdminNotice;
}

export interface RadioLinkEventRoleSummary {
  key: string;
  kind: "race" | "practice";
  id: string;
  name: string;
  active: boolean;
  directorSlots: number[];
}

export interface RadioLinkSnapshot {
  config: RadioLinkConfig;
  sessions: RadioHandsetSession[];
  events: RadioLinkEventRoleSummary[];
  onlineCount: number;
  armedCount: number;
  directorCount: number;
}

export const DEFAULT_RADIO_LINK_CONFIG: RadioLinkConfig = {
  enabled: false,
  mobileEnabled: false,
  holdAlertsWhenArmed: true,
  allowPilotSelfClaim: true,
  globalDirectorSlots: [],
  eventDirectors: {},
};

export const DEFAULT_RADIO_LINK_SNAPSHOT: RadioLinkSnapshot = {
  config: { ...DEFAULT_RADIO_LINK_CONFIG },
  sessions: [],
  events: [],
  onlineCount: 0,
  armedCount: 0,
  directorCount: 0,
};

function formatUidWithColons(raw: string): string {
  const clean = (raw || "").replace(/[^0-9a-fA-F]/g, "").toUpperCase();
  if (clean.length === 12) {
    return clean.match(/.{1,2}/g)!.join(":");
  }
  return (raw || "").trim().toUpperCase();
}

function normalizeNoticeKind(raw: unknown): RadioNoticeKind {
  if (raw === 1 || raw === "buzz") return "buzz";
  if (raw === 3 || raw === "logout") return "logout";
  return "modal";
}

export function normalizeRadioLinkSnapshot(
  raw?: Partial<RadioLinkSnapshot> | null
): RadioLinkSnapshot {
  if (!raw) {
    return {
      ...DEFAULT_RADIO_LINK_SNAPSHOT,
      config: {
        ...DEFAULT_RADIO_LINK_CONFIG,
        globalDirectorSlots: [],
        eventDirectors: {},
      },
      sessions: [],
      events: [],
    };
  }
  const cfg: Partial<RadioLinkConfig> = raw.config ?? {};
  const globalSlots = Array.isArray(cfg.globalDirectorSlots)
    ? cfg.globalDirectorSlots.filter((n) => typeof n === "number" && n > 0)
    : [];
  const evDirs: Record<string, number[]> = {};
  if (cfg.eventDirectors && typeof cfg.eventDirectors === "object") {
    for (const [k, v] of Object.entries(cfg.eventDirectors)) {
      if (Array.isArray(v)) {
        const clean = v.filter((n) => typeof n === "number" && n > 0);
        if (clean.length > 0) {
          evDirs[k] = clean;
        }
      }
    }
  }
  const sessions: RadioHandsetSession[] = Array.isArray(raw.sessions)
    ? raw.sessions.map((s) => {
        const anyS = s as unknown as Record<string, unknown>;
        const rawUid = String(s.uid ?? anyS.uidHex ?? anyS.key ?? "").trim();
        const slot =
          typeof s.pilotSlotIndex === "number"
            ? s.pilotSlotIndex
            : typeof anyS.slotIndex === "number"
              ? (anyS.slotIndex as number)
              : 0;
        const band = typeof s.band === "number" ? s.band : undefined;
        const channel = typeof s.channel === "number" ? s.channel : undefined;
        const chCode =
          s.channelCode ||
          (band && channel && channel > 0 ? formatBandChannelCode(band, channel) : undefined);
        const rawPn = s.pendingNotice as unknown as Record<string, unknown> | undefined;
        const pendingNotice: RadioAdminNotice | undefined = rawPn
          ? {
              seq: Number(rawPn.seq) || 0,
              kind: normalizeNoticeKind(rawPn.kind),
              title: typeof rawPn.title === "string" ? rawPn.title : undefined,
              message: typeof rawPn.message === "string" ? rawPn.message : undefined,
              heldArmed: Boolean(rawPn.heldArmed),
            }
          : undefined;
        return {
          uid: formatUidWithColons(rawUid),
          pilotSlotIndex: slot,
          callsign: typeof s.callsign === "string" ? s.callsign : "",
          color: typeof s.color === "string" ? s.color : undefined,
          band,
          channel,
          frequencyMhz: typeof s.frequencyMhz === "number" ? s.frequencyMhz : undefined,
          channelCode: chCode,
          online: Boolean(s.online),
          loggedIn: typeof s.loggedIn === "boolean" ? s.loggedIn : slot > 0,
          armed: Boolean(s.armed),
          isDirector: Boolean(s.isDirector),
          screen: String(s.screen ?? anyS.pageLabel ?? ""),
          page: typeof s.page === "number" ? s.page : Number(anyS.pageId) || 0,
          remoteIp: String(s.remoteIp ?? anyS.remoteAddr ?? ""),
          mdnsHost:
            typeof s.mdnsHost === "string" && s.mdnsHost.trim()
              ? s.mdnsHost.trim().toLowerCase()
              : undefined,
          pollIntervalMs:
            typeof s.pollIntervalMs === "number"
              ? s.pollIntervalMs
              : anyS.fastCadence
                ? 100
                : undefined,
          lastSeenAgoMs: typeof s.lastSeenAgoMs === "number" ? s.lastSeenAgoMs : 0,
          lastSeenAt: typeof s.lastSeenAt === "string" ? s.lastSeenAt : undefined,
          deviceKind:
            s.deviceKind === "fly" || s.deviceKind === "both" || s.deviceKind === "radio"
              ? s.deviceKind
              : undefined,
          pendingNotice,
        };
      })
    : [];

  const events: RadioLinkEventRoleSummary[] = Array.isArray(raw.events)
    ? raw.events.map((ev) => {
        const anyEv = ev as unknown as Record<string, unknown>;
        return {
          key: String(ev.key || ""),
          kind: ev.kind === "practice" ? "practice" : "race",
          id: String(ev.id || ""),
          name: String(ev.name || ""),
          active: Boolean(ev.active ?? anyEv.live),
          directorSlots: Array.isArray(ev.directorSlots) ? [...ev.directorSlots] : [],
        };
      })
    : [];

  const onlineCount =
    typeof raw.onlineCount === "number"
      ? raw.onlineCount
      : sessions.filter((s) => s.online).length;
  const armedCount =
    typeof raw.armedCount === "number"
      ? raw.armedCount
      : sessions.filter((s) => s.online && s.armed).length;
  const dirSet = new Set<number>(globalSlots);
  for (const arr of Object.values(evDirs)) {
    for (const sl of arr) dirSet.add(sl);
  }
  const directorCount =
    typeof raw.directorCount === "number" ? raw.directorCount : dirSet.size;

  return {
    config: {
      enabled: Boolean(cfg.enabled),
      mobileEnabled: Boolean(cfg.mobileEnabled),
      holdAlertsWhenArmed:
        typeof cfg.holdAlertsWhenArmed === "boolean" ? cfg.holdAlertsWhenArmed : true,
      allowPilotSelfClaim:
        typeof cfg.allowPilotSelfClaim === "boolean" ? cfg.allowPilotSelfClaim : true,
      globalDirectorSlots: globalSlots,
      eventDirectors: evDirs,
    },
    sessions,
    events,
    onlineCount,
    armedCount,
    directorCount,
  };
}
