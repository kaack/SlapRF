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
  store.setRadioLink(snap);
  return snap;
}

export async function updateRadioLinkConfig(
  api: ApiClient,
  store: AppStore,
  patch: Partial<Pick<RadioLinkConfig, "enabled" | "holdAlertsWhenArmed" | "allowPilotSelfClaim">>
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

export async function logoutRadioHandset(
  api: ApiClient,
  store: AppStore,
  target: string
): Promise<RadioActionResponse> {
  const transport = getTransport(api);
  if (!transport) {
    return { queued: 0, snapshot: store.radioLink };
  }
  const resp = await transport.request<RawRadioActionReply>(
    "POST",
    `/v1/radio-link/sessions/${encodeURIComponent(target)}:logout`,
    {}
  );
  return applyActionReply(store, resp);
}
