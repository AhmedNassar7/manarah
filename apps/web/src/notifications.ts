import {
  AZKAR_PROGRESS_STORAGE_KEY,
  notificationKey,
  runNotificationCheck,
  snoozeNotification,
  NOTIFICATION_STATE_KEY,
  SETTINGS_STORAGE_KEY,
  type DueNotification,
  type Language,
  type NotificationState,
  type UserSettings,
} from "@manarah/core";
import { AZKAR_CATEGORIES } from "@manarah/data";
import type { IndexedDbStore } from "@manarah/storage";
import { formatNotification, snoozeLabel } from "@manarah/ui/notifications";
import { playAdhan } from "./adhan-player.js";
import { loadOwnAdhans, ownAdhan } from "./own-adhan.js";

const CHECK_INTERVAL_MS = 60 * 1000;

/** Shared with public/notification-sw.js, which can't import from here. */
const SNOOZE_ACTION = "snooze";
const SNOOZE_MESSAGE = "manarah:snooze";
const SNOOZE_QUERY_PARAM = "snooze";
const OPEN_MESSAGE = "manarah:open";

/** TypeScript's DOM types leave out `actions`; browsers without support for them ignore it. */
type NotificationOptionsWithActions = NotificationOptions & { actions?: { action: string; title: string }[] };

/** The page a notification leads to when clicked, as a route of this app; undefined just brings the app forward. */
function routeFor(notification: DueNotification): string | undefined {
  return notification.type === "unfinished-azkar" ? `#/azkar?list=${encodeURIComponent(notification.category.id)}` : undefined;
}

/**
 * Fires a due notification through the service worker registration where
 * available — required on Android/Chrome, which throws on `new Notification()`
 * directly from a page — falling back to the plain constructor otherwise.
 */
async function notify(notification: DueNotification, language: Language): Promise<void> {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;

  const { title, body } = formatNotification(notification, language);
  const options: NotificationOptions = { body, lang: language, dir: language === "ar" ? "rtl" : "ltr" };
  const registration = await navigator.serviceWorker?.getRegistration();
  if (registration) {
    // The service worker handles the button (notification-sw.js); a plain `new Notification()` can't have any.
    const key = notificationKey(notification, new Date());
    const withSnooze: NotificationOptionsWithActions = key
      ? { ...options, data: { key, route: routeFor(notification) }, actions: [{ action: SNOOZE_ACTION, title: snoozeLabel(language) }] }
      : options;
    await registration.showNotification(title, withSnooze);
  } else {
    new Notification(title, options);
  }
}

/** The key in `?snooze=…`, which the service worker opens the app with when Snooze is pressed and no tab is open. Removed from the address once read. */
function takeSnoozeFromUrl(): string | null {
  const url = new URL(window.location.href);
  const key = url.searchParams.get(SNOOZE_QUERY_PARAM);
  if (key !== null) {
    url.searchParams.delete(SNOOZE_QUERY_PARAM);
    window.history.replaceState(window.history.state, "", url);
  }
  return key;
}

/**
 * Checks and snoozes both read, change and write the same saved state, so they run one after another — never
 * interleaved, in this tab or across several: two open tabs would otherwise both find a prayer due, and both
 * play the adhan.
 */
let queue: Promise<void> = Promise.resolve();
function enqueue(task: () => Promise<void>): void {
  const locked = async () => {
    if (navigator.locks) await navigator.locks.request("manarah-notifications", task);
    else await task();
  };
  queue = queue.then(locked).catch((error: unknown) => console.error("Notification check failed", error));
}

/**
 * Starts the recurring on-device check for due prayer/azkar notifications,
 * reusing the same `runNotificationCheck` decision logic the extension
 * drives from `chrome.alarms`. There's no push server (zero-cost constraint),
 * so this ticks on a plain interval instead — it only fires while this tab
 * is open, same caveat as the badge/countdown already have. Returns a
 * disposer that stops the interval.
 */
export function startNotificationLoop(store: IndexedDbStore): () => void {
  async function tick(): Promise<void> {
    await runNotificationCheck({
      getSettings: () => store.get<UserSettings>(SETTINGS_STORAGE_KEY),
      getNotificationState: () => store.get<NotificationState>(NOTIFICATION_STATE_KEY),
      setNotificationState: (state) => store.set(NOTIFICATION_STATE_KEY, state),
      notify: (notification, language) => void notify(notification, language),
      playAdhan: (prayer) => void playAdhan(prayer),
      hasFajrAdhan: async () => {
        await loadOwnAdhans();
        return ownAdhan("fajr") !== undefined;
      },
      azkarCategories: AZKAR_CATEGORIES,
      getAzkarProgress: () => store.get<unknown>(AZKAR_PROGRESS_STORAGE_KEY),
    });
  }

  async function snooze(key: string): Promise<void> {
    const state = await store.get<NotificationState>(NOTIFICATION_STATE_KEY);
    await store.set(NOTIFICATION_STATE_KEY, snoozeNotification(state, key, new Date()));
  }

  function handleMessage(event: MessageEvent) {
    const message = event.data as { type?: unknown; key?: unknown; route?: unknown } | null;
    if (message?.type === OPEN_MESSAGE && typeof message.route === "string" && message.route.startsWith("#/")) {
      window.location.hash = message.route;
      return;
    }
    const key = message?.type === SNOOZE_MESSAGE ? message.key : undefined;
    if (typeof key === "string") enqueue(() => snooze(key));
  }

  const snoozedFromUrl = takeSnoozeFromUrl();
  if (snoozedFromUrl) enqueue(() => snooze(snoozedFromUrl));
  navigator.serviceWorker?.addEventListener("message", handleMessage);

  enqueue(tick);
  const intervalId = setInterval(() => enqueue(tick), CHECK_INTERVAL_MS);
  return () => {
    clearInterval(intervalId);
    navigator.serviceWorker?.removeEventListener("message", handleMessage);
  };
}
