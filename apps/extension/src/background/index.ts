import {
  computeBadgeState,
  computePrayerTimes,
  notificationKey,
  runNotificationCheck,
  snoozeNotification,
  withDefaultSettings,
  NOTIFICATION_STATE_KEY,
  SETTINGS_STORAGE_KEY,
  type NotificationState,
  type UserSettings,
} from "@manarah/core";
import { AZKAR_CATEGORIES } from "@manarah/data";
import { ChromeSyncStore } from "@manarah/storage";
import { formatNotification, snoozeLabel } from "@manarah/ui/notifications";

const PRAYER_CHECK_ALARM = "prayer-check";

const store = new ChromeSyncStore();

chrome.runtime.onInstalled.addListener(() => {
  // 1-minute period so the toolbar badge (minutes-to-next-prayer) stays
  // live. The notification check run alongside it is cheap local math (no
  // network calls), so there's no real cost to running it this often.
  chrome.alarms.create(PRAYER_CHECK_ALARM, { periodInMinutes: 1 });
  void tick();
});

chrome.runtime.onStartup.addListener(() => {
  void tick();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === PRAYER_CHECK_ALARM) {
    void tick();
  }
});

/** Separates the snooze key from the timestamp that keeps notification ids unique. */
const ID_SEPARATOR = "|";

chrome.notifications.onButtonClicked.addListener((notificationId) => {
  // "Snooze" is the only button there is.
  const [key] = notificationId.split(ID_SEPARATOR);
  void chrome.notifications.clear(notificationId);
  void enqueue(() => snooze(key));
});

/** Checks and snoozes both read, change and write the same saved state, so they run one after another — never interleaved. */
let queue: Promise<void> = Promise.resolve();
function enqueue(task: () => Promise<void>): Promise<void> {
  queue = queue.then(task).catch((error: unknown) => console.error("Notification check failed", error));
  return queue;
}

async function tick(): Promise<void> {
  await Promise.all([updateBadge(), enqueue(checkNotifications)]);
}

async function snooze(key: string): Promise<void> {
  const state = await store.get<NotificationState>(NOTIFICATION_STATE_KEY);
  await store.set(NOTIFICATION_STATE_KEY, snoozeNotification(state, key, new Date()));
}

async function updateBadge(): Promise<void> {
  const settings = withDefaultSettings(await store.get<UserSettings>(SETTINGS_STORAGE_KEY));
  if (!settings.coordinates) {
    await chrome.action.setBadgeText({ text: "" });
    return;
  }

  const times = computePrayerTimes(settings.coordinates, new Date(), settings.prayerTimesSettings, settings.hijriAdjustment);
  const badge = computeBadgeState(new Date(), times);
  await chrome.action.setBadgeText({ text: badge.text });
  await chrome.action.setBadgeBackgroundColor({ color: badge.color });
}

async function checkNotifications(): Promise<void> {
  await runNotificationCheck({
    getSettings: () => store.get<UserSettings>(SETTINGS_STORAGE_KEY),
    getNotificationState: () => store.get<NotificationState>(NOTIFICATION_STATE_KEY),
    setNotificationState: (state) => store.set(NOTIFICATION_STATE_KEY, state),
    notify: (notification, language) => {
      const { title, body } = formatNotification(notification, language);
      const key = notificationKey(notification, new Date());
      chrome.notifications.create(`${key ?? notification.type}${ID_SEPARATOR}${Date.now()}`, {
        type: "basic",
        iconUrl: chrome.runtime.getURL("icons/icon-128.png"),
        title,
        message: body,
        ...(key ? { buttons: [{ title: snoozeLabel(language) }] } : {}),
      });
    },
    azkarCategories: AZKAR_CATEGORIES,
  });
}
