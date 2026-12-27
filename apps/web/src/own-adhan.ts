import { useSyncExternalStore } from "react";
import type { AdhanSlot } from "@manarah/core";
import { IndexedDbStore } from "@manarah/storage";
import type { ChooseAdhanResult } from "@manarah/ui";

/**
 * Adhan files the person picked from their own device: one for Fajr, one for
 * the other prayers. They are copied into the browser's storage and go nowhere
 * else.
 *
 * In a database of their own, not the app's: the backup is a JSON file of
 * everything in that one, and audio can't be written as JSON.
 */
const files = new IndexedDbStore("manarah-adhan");

interface StoredAdhan {
  name: string;
  blob: Blob;
}

export interface OwnAdhan {
  /** The file's name, without its extension. */
  name: string;
  /** An address the audio element can play. */
  url: string;
}
export type OwnAdhans = Partial<Record<AdhanSlot, OwnAdhan>>;

const SLOTS: readonly AdhanSlot[] = ["fajr", "others"];

/** Far more than an adhan needs, even uncompressed; it keeps out an hour-long recording picked by mistake. */
const MAX_BYTES = 40 * 1024 * 1024;
const CHECK_TIMEOUT_MS = 10_000;

let snapshot: OwnAdhans = {};
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

/** Another tab may be the one that plays the next adhan, so it must hear of a change. */
const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("manarah-adhan");
channel?.addEventListener("message", () => {
  loading = null;
  void loadOwnAdhans();
});

function put(slot: AdhanSlot, adhan: OwnAdhan | undefined) {
  const previous = snapshot[slot];
  if (previous) URL.revokeObjectURL(previous.url);
  const next = { ...snapshot };
  if (adhan) next[slot] = adhan;
  else delete next[slot];
  snapshot = next;
  listeners.forEach((listener) => listener());
}

/** Reads the saved files, once. Never rejects: without them the app simply uses its own recording. */
export function loadOwnAdhans(): Promise<void> {
  loading ??= (async () => {
    for (const slot of SLOTS) {
      try {
        const stored = await files.get<StoredAdhan>(slot);
        put(slot, stored?.blob instanceof Blob ? { name: stored.name, url: URL.createObjectURL(stored.blob) } : undefined);
      } catch (error) {
        console.error("A saved adhan file could not be read", error);
      }
    }
  })();
  return loading;
}

/** The person's own file for these prayers, if there is one. Call after `loadOwnAdhans`. */
export function ownAdhan(slot: AdhanSlot): OwnAdhan | undefined {
  return snapshot[slot];
}

/** Whether this browser can really play it — a file's name and type say little about that. */
function isPlayable(blob: Blob): Promise<boolean> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const probe = new Audio();
    const finish = (playable: boolean) => {
      window.clearTimeout(timer);
      probe.removeAttribute("src");
      URL.revokeObjectURL(url);
      resolve(playable);
    };
    const timer = window.setTimeout(() => finish(false), CHECK_TIMEOUT_MS);
    probe.addEventListener("loadedmetadata", () => finish(probe.duration > 0), { once: true });
    probe.addEventListener("error", () => finish(false), { once: true });
    probe.preload = "metadata";
    probe.src = url;
  });
}

/** Checks a picked file and keeps a copy of it. Whatever was used before stays unless this succeeds. */
export async function saveOwnAdhan(slot: AdhanSlot, file: File): Promise<ChooseAdhanResult> {
  if (file.size > MAX_BYTES) return "too-big";
  try {
    // A copy: the original may be moved, or sit on a card that is taken out.
    const blob = new Blob([await file.arrayBuffer()], { type: file.type });
    if (!(await isPlayable(blob))) return "not-audio";
    const name = file.name.replace(/\.[^.]+$/, "") || file.name;
    await loadOwnAdhans();
    await files.set<StoredAdhan>(slot, { name, blob });
    put(slot, { name, url: URL.createObjectURL(blob) });
    channel?.postMessage("changed");
    return "saved";
  } catch (error) {
    console.error("The adhan file could not be saved", error);
    return "not-saved";
  }
}

export async function removeOwnAdhan(slot: AdhanSlot): Promise<void> {
  await loadOwnAdhans();
  await files.remove(slot);
  put(slot, undefined);
  channel?.postMessage("changed");
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useOwnAdhans(): OwnAdhans {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
}
