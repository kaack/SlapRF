import { ApiClient } from "./api_client";
import { AppStore } from "../state/store";
import {
  normalizeRadioLinkSnapshot,
  RadioLinkConfig,
  RadioLinkSnapshot,
} from "../types/radio_link";

interface TransportBearingClient {
  transport?: {
    request<T>(method: string, path: string, body?: unknown): Promise<T>;
  };
}

function getTransport(api: ApiClient): TransportBearingClient["transport"] {
  return (api as unknown as TransportBearingClient).transport;
}

function radioLinkSnapshotKey(s: RadioLinkSnapshot): string {
  return JSON.stringify({
    c: s.config,
    o: s.onlineCount,
    a: s.armedCount,
    d: s.directorCount,
    s: s.sessions.map((x) => [
      x.uid,
      x.pilotSlotIndex,
      x.callsign,
      x.color,
      x.channelCode,
      x.online,
      x.loggedIn,
      x.armed,
      x.isDirector,
      x.remoteIp,
      x.deviceKind,
    ]),
  });
}

export async function fetchRadioLinkSnapshot(
  api: ApiClient,
  store: AppStore
): Promise<RadioLinkSnapshot> {
  const transport = getTransport(api);
  if (!transport) {
    return store.radioLink;
  }
  const resp = await transport.request<Partial<RadioLinkSnapshot>>("GET", "/v1/radio-link");
  if (!resp || !resp.config) {
    return store.radioLink;
  }
  const snap = normalizeRadioLinkSnapshot(resp);
  if (radioLinkSnapshotKey(snap) !== radioLinkSnapshotKey(store.radioLink)) {
    store.setRadioLink(snap);
  }
  return snap;
}

export async function updateRadioLinkConfig(
  api: ApiClient,
  store: AppStore,
  patch: Partial<
    Pick<
      RadioLinkConfig,
      "enabled" | "mobileEnabled" | "holdAlertsWhenArmed" | "allowPilotSelfClaim"
    >
  >
): Promise<RadioLinkSnapshot> {
  const transport = getTransport(api);
  if (!transport) {
    const next = normalizeRadioLinkSnapshot({
      ...store.radioLink,
      config: { ...store.radioLink.config, ...patch },
    });
    store.setRadioLink(next);
    return next;
  }
  const resp = await transport.request<Partial<RadioLinkSnapshot>>(
    "PATCH",
    "/v1/radio-link/config",
    patch
  );
  const snap = normalizeRadioLinkSnapshot(
    resp && resp.config
      ? resp
      : { ...store.radioLink, config: { ...store.radioLink.config, ...patch } }
  );
  store.setRadioLink(snap);
  return snap;
}

export async function updateRadioLinkRoles(
  api: ApiClient,
  store: AppStore,
  payload: {
    globalDirectorSlots: number[];
    eventDirectors: Record<string, number[]>;
  }
): Promise<RadioLinkSnapshot> {
  const transport = getTransport(api);
  if (!transport) {
    const next = normalizeRadioLinkSnapshot({
      ...store.radioLink,
      config: {
        ...store.radioLink.config,
        globalDirectorSlots: payload.globalDirectorSlots,
        eventDirectors: payload.eventDirectors,
      },
    });
    store.setRadioLink(next);
    return next;
  }
  const resp = await transport.request<Partial<RadioLinkSnapshot>>(
    "PUT",
    "/v1/radio-link/roles",
    payload
  );
  const snap = normalizeRadioLinkSnapshot(
    resp && resp.config
      ? resp
      : {
          ...store.radioLink,
          config: {
            ...store.radioLink.config,
            globalDirectorSlots: payload.globalDirectorSlots,
            eventDirectors: payload.eventDirectors,
          },
        }
  );
  store.setRadioLink(snap);
  return snap;
}

export interface RadioActionResponse {
  queued: number;
  snapshot: RadioLinkSnapshot;
}

interface RawRadioActionReply {
  ok?: boolean;
  queued?: number;
  affected?: number;
  radioLink?: Partial<RadioLinkSnapshot>;
  snapshot?: Partial<RadioLinkSnapshot>;
}

function applyActionReply(store: AppStore, resp?: RawRadioActionReply | null): RadioActionResponse {
  const rawSnap = resp?.radioLink ?? resp?.snapshot;
  const snap = rawSnap ? normalizeRadioLinkSnapshot(rawSnap) : store.radioLink;
  if (rawSnap) {
    store.setRadioLink(snap);
  }
  return {
    queued: resp?.queued ?? resp?.affected ?? 0,
    snapshot: snap,
  };
}

export async function buzzRadioHandset(
  api: ApiClient,
  store: AppStore,
  target: string,
  message?: string
): Promise<RadioActionResponse> {
  const transport = getTransport(api);
  if (!transport) {
    return { queued: 0, snapshot: store.radioLink };
  }
  const resp = await transport.request<RawRadioActionReply>(
    "POST",
    `/v1/radio-link/sessions/${encodeURIComponent(target)}:buzz`,
    message ? { message } : {}
  );
  return applyActionReply(store, resp);
}

export async function messageRadioHandset(
  api: ApiClient,
  store: AppStore,
  target: string,
  message: string,
  title?: string
): Promise<RadioActionResponse> {
  const transport = getTransport(api);
  if (!transport) {
    return { queued: 0, snapshot: store.radioLink };
  }
  const resp = await transport.request<RawRadioActionReply>(
    "POST",
    `/v1/radio-link/sessions/${encodeURIComponent(target)}:message`,
    { title, message }
  );
  return applyActionReply(store, resp);
}

export async function unpairRadioHandset(
  api: ApiClient,
  store: AppStore,
  target: string
): Promise<RadioActionResponse> {
  const cleanTarget = target.replace(/[^0-9a-fA-F]/g, "").toUpperCase();
  const slotMatch = /^slot:(\d+)$/i.exec(target.trim());
  const targetSlot = slotMatch ? Number(slotMatch[1]) : 0;

  const clearLocalPilotRadioUid = () => {
    let changed = false;
    const nextPilots = store.pilots.map((p) => {
      const rUid = (p.elrsRadioUid ?? "").replace(/[^0-9a-fA-F]/g, "").toUpperCase();
      const gUid = (p.elrsGogglesUid ?? "").replace(/[^0-9a-fA-F]/g, "").toUpperCase();
      const matchesUid = cleanTarget.length === 12 && (rUid === cleanTarget || gUid === cleanTarget);
      if ((targetSlot > 0 && p.slotIndex === targetSlot) || matchesUid) {
        if (p.elrsRadioUid || p.elrsGogglesUid) {
          changed = true;
          return { ...p, elrsRadioUid: "", elrsGogglesUid: "" };
        }
      }
      return p;
    });
    if (changed) {
      store.applyConfig(nextPilots, store.nodes, store.detectedTimers);
    }
    const nextSessions = store.radioLink.sessions.filter((s) => {
      const sUid = (s.uid ?? "").replace(/[^0-9a-fA-F]/g, "").toUpperCase();
      if (targetSlot > 0 && s.pilotSlotIndex === targetSlot) return false;
      if (cleanTarget.length === 12 && sUid === cleanTarget) return false;
      return true;
    });
    if (nextSessions.length !== store.radioLink.sessions.length) {
      store.setRadioLink({
        ...store.radioLink,
        sessions: nextSessions,
        onlineCount: nextSessions.filter((s) => s.online).length,
        armedCount: nextSessions.filter((s) => s.online && s.armed).length,
      });
    }
  };

  const transport = getTransport(api);
  if (!transport) {
    clearLocalPilotRadioUid();
    return { queued: 0, snapshot: store.radioLink };
  }
  const resp = await transport.request<RawRadioActionReply>(
    "POST",
    `/v1/radio-link/sessions/${encodeURIComponent(target)}:unpair`,
    {}
  );
  clearLocalPilotRadioUid();
  return applyActionReply(store, resp);
}

export const logoutRadioHandset = unpairRadioHandset;
