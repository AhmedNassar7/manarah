import { useSyncExternalStore } from "react";
import { adhanSlot, type AdhanSlot, type PrayerName } from "@manarah/core";
import { ADHAN_RECORDING } from "@manarah/data";
import { loadOwnAdhans, ownAdhan } from "./own-adhan.js";

/**
 * The adhan's audio: one element for the whole app, so it carries on as the
 * person moves between pages. While it sounds nothing else does — it pauses
 * whatever the app was playing, and gives way if the person then starts
 * something themselves.
 *
 * Browsers refuse sound from a page nobody has touched since it opened. Then
 * the state is "blocked", and the bar offers to play it with a tap.
 */
export interface AdhanState {
  status: "idle" | "playing" | "blocked";
  /** None when it is only being tried out. */
  prayer?: PrayerName;
  slot?: AdhanSlot;
  /** The person's own file, when it is that one. */
  ownName?: string;
}

/** An offer to play an adhan that was blocked is pointless long after the prayer came in. */
const BLOCKED_OFFER_MS = 5 * 60_000;

const builtInSrc = () => new URL(`adhan-audio/${ADHAN_RECORDING.file}`, document.baseURI).href;

let audio: HTMLAudioElement | null = null;
let snapshot: AdhanState = { status: "idle" };
let offerTimer: number | undefined;
const listeners = new Set<() => void>();
/** Everything the app has started playing, so the adhan can pause it. */
const others = new Set<WeakRef<HTMLMediaElement>>();
const known = new WeakSet<HTMLMediaElement>();

function set(next: AdhanState) {
  window.clearTimeout(offerTimer);
  snapshot = next;
  if (next.status === "blocked") offerTimer = window.setTimeout(() => set({ status: "idle" }), BLOCKED_OFFER_MS);
  listeners.forEach((listener) => listener());
}

if (typeof HTMLMediaElement !== "undefined") {
  const nativePlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
    if (this !== audio) {
      if (!known.has(this)) {
        known.add(this);
        others.add(new WeakRef(this));
      }
      if (snapshot.status === "playing") stopAdhan();
    }
    return nativePlay.call(this);
  };
}

function pauseOthers() {
  for (const ref of others) {
    const el = ref.deref();
    if (!el) others.delete(ref);
    else if (!el.paused) el.pause();
  }
  // Players with the browser's own controls start without going through play().
  document.querySelectorAll("audio").forEach((el) => {
    if (!el.paused) el.pause();
  });
}

function element(): HTMLAudioElement {
  if (audio) return audio;
  audio = new Audio();
  audio.addEventListener("ended", () => set({ status: "idle" }));
  // Paused by the system (a phone call, headphones unplugged): the moment has passed, so it is over.
  audio.addEventListener("pause", () => {
    if (snapshot.status === "playing") set({ status: "idle" });
  });
  return audio;
}

async function start(slot: AdhanSlot, prayer: PrayerName | undefined, useOwn: boolean): Promise<void> {
  const own = useOwn ? ownAdhan(slot) : undefined;
  if (!own && slot === "fajr") return; // our recording is not Fajr's adhan
  const playing: AdhanState = { status: "playing", prayer, slot, ownName: own?.name };
  const el = element();
  pauseOthers();
  el.src = own?.url ?? builtInSrc();
  set(playing);
  try {
    await el.play();
  } catch (error) {
    const reason = (error as DOMException)?.name;
    // Stopped, or something else was started, before it began: nothing went wrong.
    if (reason === "AbortError" || snapshot !== playing) return;
    // Not allowed yet: offer it. Anything else means the file couldn't be loaded; for the person's own
    // there is still ours, and failing that the notification has said it.
    if (reason === "NotAllowedError") set({ ...playing, status: "blocked" });
    else {
      set({ status: "idle" });
      if (own) await start(slot, prayer, false);
    }
  }
}

/** The adhan for a prayer that has come in. */
export async function playAdhan(prayer: PrayerName): Promise<void> {
  await loadOwnAdhans();
  await start(adhanSlot(prayer), prayer, true);
}

/** Plays what is set for these prayers, to try it. Starts at once — after waiting for anything, some browsers no longer count the tap. */
export function tryAdhan(slot: AdhanSlot): void {
  void start(slot, undefined, true);
}

/** The tap on an adhan the browser had blocked. */
export function playBlockedAdhan(): void {
  if (snapshot.status === "blocked" && snapshot.slot) void start(snapshot.slot, snapshot.prayer, true);
}

export function stopAdhan(): void {
  set({ status: "idle" });
  audio?.pause();
}

/** The service worker's cache for the recording (vite.config.ts). */
const CACHE = "adhan";

/**
 * Downloads our recording ahead of time — unless the person's own is used — so it plays without a connection. It
 * goes straight into the cache: on a first visit the service worker does not
 * handle this page's requests yet, so an ordinary fetch would not be kept.
 */
export function prepareAdhan(): void {
  void navigator.serviceWorker?.ready
    .then(async () => {
      await loadOwnAdhans();
      if (ownAdhan("others")) return;
      const cache = await caches.open(CACHE);
      if (!(await cache.match(builtInSrc()))) await cache.add(builtInSrc());
    })
    .catch(() => {});
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useAdhan(): AdhanState {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
}
