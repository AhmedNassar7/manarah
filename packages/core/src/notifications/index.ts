import {
  applyAzkarSchedules,
  getEffectiveCategoriesForTrigger,
  type AzkarCategory,
  type AzkarTrigger,
} from "../azkar-engine/index.js";
import { countsFor, listProgress, normalizeAzkarProgress, type AzkarProgressState } from "../azkar-progress/index.js";
import {
  daysInHijriMonth,
  hijriDateOfCivilDay,
  isFastingForbidden,
  observancesOn,
  RAMADAN,
  ramadanStatus,
  toCalendarDate,
  type HijriDate,
} from "../hijri/index.js";
import type { DailyPrayerTimes, Night } from "../prayer-times/index.js";
import { computePrayerTimes, currentNight } from "../prayer-times/index.js";
import { prayerReminderFor, RAMADAN_COUNTDOWN_REMINDER_ID, type PrayerReminders } from "../reminders/index.js";
import { withDefaultSettings, type Language, type UserSettings } from "../settings/index.js";

export type PrayerName = "fajr" | "dhuhr" | "asr" | "maghrib" | "isha";

const PRAYER_ORDER: PrayerName[] = ["fajr", "dhuhr", "asr", "maghrib", "isha"];

/** Storage key for persisted NotificationState — shared across every platform's store so the fired-today bookkeeping is consistent wherever `runNotificationCheck` is wired up. */
export const NOTIFICATION_STATE_KEY = "manarah:notification-state";

export interface NotificationState {
  /** Local date this state applies to, as YYYY-MM-DD; state resets when the date changes. */
  date: string;
  firedPrayers: string[];
  /** Prayers whose "N minutes before" reminder was already given today. */
  firedBeforePrayers: string[];
  firedPostSalahAzkar: string[];
  /** Azkar reminder slot ids (see AZKAR_REMINDER_SLOTS) already handled today. */
  firedAzkarSlots: string[];
  /** Category ids of custom-time azkar already fired today. */
  firedCustomAzkar: string[];
  /** Observance reminders already handled today, as "eve:<id>" / "day:<id>". */
  firedObservances: string[];
  /** Notifications the user asked to be shown again; unlike the rest, these survive midnight. */
  snoozed: SnoozedNotification[];
  /** Whether this Friday's reminder was already handled. */
  firedFriday: boolean;
  /** Whether this evening's "tomorrow is Monday/Thursday" was already handled. */
  firedWeeklyFast: boolean;
  /** Whether this morning's suhoor reminder was already given. */
  firedSuhoor: boolean;
  /** The last night whose night-prayer reminder was handled, as the date of the Fajr that ends it; survives midnight, as the night does. */
  handledNight: string;
  /** Category ids of unfinished lists already nudged about today. */
  nudgedAzkar: string[];
}

export interface SnoozedNotification {
  /** Which notification (see notificationKey) — not its content, which is looked up again when it's shown. */
  key: string;
  /** When to show it again, in epoch ms. */
  at: number;
}

/** State persisted by older builds: only morning azkar tracked before reminder slots existed, and later fields missing. */
type LegacyNotificationState = Omit<
  NotificationState,
  | "firedAzkarSlots"
  | "firedObservances"
  | "firedBeforePrayers"
  | "snoozed"
  | "firedFriday"
  | "firedWeeklyFast"
  | "firedSuhoor"
  | "handledNight"
  | "nudgedAzkar"
> & {
  firedWeeklyFast?: boolean;
  firedSuhoor?: boolean;
  handledNight?: string;
  nudgedAzkar?: string[];
  firedFriday?: boolean;
  firedBeforePrayers?: string[];
  snoozed?: SnoozedNotification[];
  firedAzkarSlots?: string[];
  firedObservances?: string[];
  firedMorningAzkar?: boolean;
};

export type AzkarReminderSlotId = "fajr" | "asr" | "night";

/**
 * Structured, language-neutral description of what's due — each platform
 * renders it into text in the user's language (see @manarah/ui's
 * formatNotification), so core stays free of UI strings.
 */
export type DueNotification =
  /** `iftar` is set for Maghrib in Ramadan: one notification for both, not two at the same moment. */
  | { type: "prayer"; prayer: PrayerName; iftar?: true }
  /** `minutes` is how long is really left, which is less than the chosen lead time if the check ran late. */
  | { type: "prayer-soon"; prayer: PrayerName; minutes: number }
  | { type: "post-salah-azkar"; prayer: PrayerName; categories: AzkarCategory[] }
  | { type: "azkar-reminder"; slot: AzkarReminderSlotId; categories: AzkarCategory[] }
  | { type: "custom-azkar"; category: AzkarCategory; time: string }
  | { type: "observance"; observance: string; when: ObservanceWhen }
  | { type: "ramadan-countdown"; daysAway: number }
  | { type: "friday" }
  /**
   * Suhoor ends in `minutes`, at Fajr. `confirm` on the first and last day by the calculated calendar, which may
   * not be Ramadan by the local announcement — the last may even be Eid.
   */
  | { type: "suhoor"; minutes: number; confirm: boolean }
  /** Tomorrow is a day the Prophet ﷺ used to fast. */
  | { type: "weekly-fast"; day: WeeklyFastDay }
  /** The last third of the night has begun. */
  | { type: "night-prayer" }
  /** A morning or evening list with `remaining` of its dhikr still to say. */
  | { type: "unfinished-azkar"; category: AzkarCategory; remaining: number };

export type WeeklyFastDay = "monday" | "thursday";

/** How many days before Ramadan to say so: a month out (time to prepare) and a week out. */
export const RAMADAN_COUNTDOWN_MILESTONES: readonly number[] = [30, 7];

/**
 * When an observance reminder fires relative to the observance's day:
 * "tomorrow" = the evening before, at Maghrib (the Islamic day has just
 * begun, and the fast or celebration falls on the coming civil day);
 * "today" = at Fajr on the day itself.
 */
export type ObservanceWhen = "tomorrow" | "today";

/**
 * Which reminders each observance gets. Fasting days (Tasu'a, Ashura, Arafah,
 * the White Days) are reminded the evening before only — that's when you need
 * to know, to intend the fast and eat suhoor. Dates worth a second nudge on
 * the day itself (new year, start of Ramadan, the two Eids) get both.
 */
export const OBSERVANCE_REMINDER_POLICY: Record<string, { eve: boolean; day: boolean }> = {
  "islamic-new-year": { eve: true, day: true },
  tasua: { eve: true, day: false },
  ashura: { eve: true, day: false },
  "ramadan-start": { eve: true, day: true },
  "eid-al-fitr": { eve: true, day: true },
  "day-of-arafah": { eve: true, day: false },
  "eid-al-adha": { eve: true, day: true },
  "white-days": { eve: true, day: false },
};

/**
 * The observances that are voluntary fasts. Their reminder is for planning
 * tomorrow, so it is worth giving all evening, not just for half an hour
 * after Maghrib.
 */
const FASTING_OBSERVANCES: readonly string[] = ["tasua", "ashura", "day-of-arafah", "white-days"];

/** Settings for observance reminders; leaving this out of computeDueNotifications turns them off. */
export interface ObservanceReminderOptions {
  /** The user's Hijri adjustment in days (see clampHijriAdjustment). */
  adjustment: number;
  /** Observances to leave out (see UserSettings.mutedObservances). */
  muted?: readonly string[];
}

/**
 * Observances that *begin* on this Hijri date. The White Days are a three-day
 * block, so only its first day counts (the 13th — or the 14th in Dhu al-Hijjah,
 * where the 13th is a day of Tashreeq) — one reminder per block, not three,
 * and none in Ramadan, when every day is already fasted.
 */
function observancesStartingOn(hijri: HijriDate): string[] {
  return observancesOn(hijri.month, hijri.day).filter((id) => {
    if (id !== "white-days") return true;
    if (hijri.month === RAMADAN) return false;
    return observancesOn(hijri.month, hijri.day - 1).includes("white-days") === false;
  });
}

const MS_PER_DAY = 86_400_000;

/**
 * Which of Monday and Thursday tomorrow is, if it is one to suggest fasting:
 * not in Ramadan, and not on or next to a day when fasting is forbidden. Next
 * to, because the calculated calendar can be a day off the announced one, and
 * missing a Monday matters far less than suggesting a fast on Eid.
 */
function weeklyFastTomorrow(now: Date, adjustment: number): WeeklyFastDay | undefined {
  const tomorrow = new Date(toCalendarDate(now).getTime() + MS_PER_DAY);
  const day = ({ 1: "monday", 4: "thursday" } as const)[tomorrow.getUTCDay()];
  if (!day || hijriDateOfCivilDay(tomorrow, adjustment).month === RAMADAN) return undefined;
  const nearForbidden = [-1, 0, 1].some((offset) =>
    isFastingForbidden(hijriDateOfCivilDay(new Date(tomorrow.getTime() + offset * MS_PER_DAY), adjustment))
  );
  return nearForbidden ? undefined : day;
}

/** The prayer's own notification; in Ramadan, Maghrib's is also the call to iftar. */
function prayerNotification(prayer: PrayerName, now: Date, habits: HabitReminderOptions | undefined): DueNotification {
  const iftar =
    prayer === "maghrib" &&
    habits !== undefined &&
    hijriDateOfCivilDay(toCalendarDate(now), habits.hijriAdjustment).month === RAMADAN;
  return iftar ? { type: "prayer", prayer, iftar } : { type: "prayer", prayer };
}

/** What to say about suhoor at `now`: nothing outside Ramadan, or once Fajr has come in. */
function suhoorNotification(now: Date, times: DailyPrayerTimes, hijriAdjustment: number): DueNotification | undefined {
  const { year, month, day } = hijriDateOfCivilDay(toCalendarDate(now), hijriAdjustment);
  if (month !== RAMADAN || !(now < times.fajr)) return undefined;
  return {
    type: "suhoor",
    minutes: Math.ceil((times.fajr.getTime() - now.getTime()) / 60_000),
    confirm: day === 1 || day === daysInHijriMonth(year, month),
  };
}

/** The reminders for fasting and the night prayer; leaving these out of computeDueNotifications turns them off. */
export interface HabitReminderOptions {
  /** How long before Fajr to say suhoor is ending, in Ramadan; 0 is off. */
  suhoorMinutes: number;
  weeklyFast: boolean;
  nightPrayer: boolean;
  /** The user's Hijri adjustment in days, for telling when it is Ramadan and which days not to suggest fasting. */
  hijriAdjustment: number;
  /** The night `now` is in (see currentNight). */
  night: Night;
}

function isLastThird(now: Date, night: Night): boolean {
  return now >= night.lastThird && now < night.fajr;
}

export interface CustomTimeAzkar {
  category: AzkarCategory;
  /** 24h "HH:mm" in the user's local time. */
  time: string;
}

/** Azkar categories for the time-of-day triggers, as currently assigned (after mute/remap). */
export interface ScheduledAzkar {
  byTrigger: Partial<Record<AzkarTrigger, AzkarCategory[]>>;
  customTime: CustomTimeAzkar[];
  /** Today's started-but-unfinished lists; leave out for no nudges. */
  unfinished?: UnfinishedAzkar[];
}

export interface UnfinishedAzkar {
  category: AzkarCategory;
  /** How many of its dhikr are still to be completed. */
  remaining: number;
  /** When the list was last tallied, in epoch ms. */
  touchedAt: number;
}

/** How long a started list has to be left alone before the nudge — long enough that nobody is interrupted while reciting. */
export const FINISH_NUDGE_IDLE_MS = 30 * 60_000;

/**
 * The morning and evening lists that were started today and not finished. One
 * that wasn't started isn't here: many people say their adhkar from memory or
 * a book, and the app has no business telling them they haven't.
 */
export function unfinishedAzkar(categories: AzkarCategory[], progress: AzkarProgressState, now: Date): UnfinishedAzkar[] {
  return categories.flatMap((category) => {
    if (category.trigger !== "morning" && category.trigger !== "evening") return [];
    const touchedAt = progress.touchedAt[category.id];
    const counts = countsFor(progress, category.id, now);
    if (touchedAt === undefined || Object.keys(counts).length === 0) return [];
    const { total, completed, allDone } = listProgress(category.items, counts);
    return allDone ? [] : [{ category, remaining: total - completed, touchedAt }];
  });
}

/** Whether to still suggest finishing a list: the morning one until Dhuhr, the evening one from Asr until Isha. */
function isTimeToFinish(category: AzkarCategory, now: Date, times: DailyPrayerTimes): boolean {
  return category.trigger === "morning" ? now >= times.fajr && now < times.dhuhr : now >= times.asr && now < times.isha;
}

/**
 * The prayers the app's own recording is played for. Not Fajr: its adhan has a
 * line of its own ("prayer is better than sleep"), and that recording is the
 * adhan of the other prayers. Fajr sounds only if the person gave it a file.
 */
export const ADHAN_PRAYERS: readonly PrayerName[] = ["dhuhr", "asr", "maghrib", "isha"];

/** The two adhans there are: Fajr's, and the one for every other prayer. */
export type AdhanSlot = "fajr" | "others";

export function adhanSlot(prayer: PrayerName): AdhanSlot {
  return prayer === "fajr" ? "fajr" : "others";
}

/**
 * How long after the prayer's time the adhan may still start. Far shorter than
 * for a notification: an adhan twenty minutes late, because the app was only
 * just opened, would announce the wrong thing. (Checks run once a minute, and
 * a background tab's may run a little late.)
 */
export const ADHAN_MAX_LATE_MS = 3 * 60_000;

/** Whether a notification due now should come with the adhan, given the prayers there is one for. A snoozed prayer reminder never does: it comes back too late for it. */
export function shouldPlayAdhan(
  notification: DueNotification,
  times: DailyPrayerTimes,
  now: Date,
  prayers: readonly PrayerName[] = ADHAN_PRAYERS
): boolean {
  if (notification.type !== "prayer" || !prayers.includes(notification.prayer)) return false;
  const late = now.getTime() - times[notification.prayer].getTime();
  return late >= 0 && late <= ADHAN_MAX_LATE_MS;
}

/** How long after a scheduled time a notification is still worth showing; later than this it's marked handled silently. */
export const NOTIFICATION_STALE_AFTER_MS = 30 * 60_000;

/** Before-sleep azkar remind this long after Isha — the app doesn't know anyone's bedtime; a category can be remapped to an exact custom time instead. */
const BEFORE_SLEEP_AFTER_ISHA_MS = 60 * 60_000;

interface AzkarReminderSlot {
  id: AzkarReminderSlotId;
  /** Triggers whose categories are reminded in this slot — several share one notification rather than stacking. */
  triggers: AzkarTrigger[];
  at: (times: DailyPrayerTimes) => Date;
}

/**
 * When each time-of-day azkar trigger is reminded, anchored to that day's
 * prayer times: waking + morning azkar at Fajr (one notification, not
 * two), evening azkar at Asr (the start of the evening-azkar window), and
 * before-sleep azkar an hour after Isha — clamped to 23:59 so it can't slip
 * past midnight into a day whose state has already reset. Hisn al-Muslim's
 * combined morning-and-evening chapter ("morning-evening") is reminded in
 * both the Fajr and Asr slots.
 */
export const AZKAR_REMINDER_SLOTS: AzkarReminderSlot[] = [
  { id: "fajr", triggers: ["waking", "morning", "morning-evening"], at: (times) => times.fajr },
  { id: "asr", triggers: ["evening", "morning-evening"], at: (times) => times.asr },
  {
    id: "night",
    triggers: ["before-sleep"],
    at: (times) => {
      const endOfDay = new Date(times.isha);
      endOfDay.setHours(23, 59, 0, 0);
      return new Date(Math.min(times.isha.getTime() + BEFORE_SLEEP_AFTER_ISHA_MS, endOfDay.getTime()));
    },
  },
];

export function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate()
  ).padStart(2, "0")}`;
}

export function initialNotificationState(dateKey: string): NotificationState {
  return {
    date: dateKey,
    firedPrayers: [],
    firedBeforePrayers: [],
    firedPostSalahAzkar: [],
    firedAzkarSlots: [],
    firedCustomAzkar: [],
    firedObservances: [],
    snoozed: [],
    firedFriday: false,
    firedWeeklyFast: false,
    firedSuhoor: false,
    handledNight: "",
    nudgedAzkar: [],
  };
}

/** Today's state as a fresh copy (never mutating the input), upgrading a legacy shape; of any other day's state only the snoozes and the night are kept. */
function stateForToday(previous: NotificationState | LegacyNotificationState, todayKey: string): NotificationState {
  const legacy = previous as LegacyNotificationState;
  const snoozed = [...(legacy.snoozed ?? [])];
  const handledNight = legacy.handledNight ?? "";
  if (previous.date !== todayKey) return { ...initialNotificationState(todayKey), snoozed, handledNight };
  return {
    date: previous.date,
    firedPrayers: [...previous.firedPrayers],
    firedBeforePrayers: [...(legacy.firedBeforePrayers ?? [])],
    firedPostSalahAzkar: [...previous.firedPostSalahAzkar],
    firedAzkarSlots: legacy.firedAzkarSlots ? [...legacy.firedAzkarSlots] : legacy.firedMorningAzkar ? ["fajr"] : [],
    firedCustomAzkar: [...previous.firedCustomAzkar],
    firedObservances: legacy.firedObservances ? [...legacy.firedObservances] : [],
    snoozed,
    firedFriday: legacy.firedFriday ?? false,
    firedWeeklyFast: legacy.firedWeeklyFast ?? false,
    firedSuhoor: legacy.firedSuhoor ?? false,
    handledNight,
    nudgedAzkar: [...(legacy.nudgedAzkar ?? [])],
  };
}

/** How long "Snooze" puts a notification off. */
export const SNOOZE_MINUTES = 10;

/**
 * A short id for a notification that can be snoozed, small enough to travel in
 * a notification's own data; undefined for one that can't be. An early
 * reminder can't: "in 10 minutes" is no longer true ten minutes later, and the
 * prayer's own notification is about to come anyway. `now` is when it's being
 * shown: what says "today" or "tomorrow" is only good for that day, even if it
 * is snoozed from the notification tray long after.
 */
export function notificationKey(notification: DueNotification, now: Date): string | undefined {
  switch (notification.type) {
    case "prayer":
      return `prayer:${notification.prayer}`;
    case "prayer-soon":
      return undefined;
    case "post-salah-azkar":
      return `post-salah:${notification.prayer}`;
    case "azkar-reminder":
      return `slot:${notification.slot}`;
    case "custom-azkar":
      return `custom:${notification.category.id}`;
    case "observance":
      return `observance:${localDateKey(now)}:${notification.when}:${notification.observance}`;
    case "ramadan-countdown":
      return `countdown:${localDateKey(now)}:${notification.daysAway}`;
    case "friday":
      return `friday:${localDateKey(now)}`;
    case "suhoor":
      return "suhoor";
    case "weekly-fast":
      return `weekly-fast:${localDateKey(now)}`;
    case "night-prayer":
      return "night-prayer";
    case "unfinished-azkar":
      return `unfinished:${notification.category.id}`;
  }
}

/** Friday between sunrise and Dhuhr — once Jumu'ah has come in, "go early" is too late to say. */
function isFridayMorning(now: Date, times: DailyPrayerTimes): boolean {
  return now.getDay() === 5 && now >= times.sunrise && now < times.dhuhr;
}

/** The prayer whose time it is: none between sunrise and Dhuhr, and still Isha after midnight until Fajr. */
function prayerInProgress(now: Date, times: DailyPrayerTimes): PrayerName | undefined {
  if (now < times.fajr) return "isha";
  if (now >= times.sunrise && now < times.dhuhr) return undefined;
  return [...PRAYER_ORDER].reverse().find((prayer) => now >= times[prayer]);
}

/**
 * The notification a snoozed key stands for, or undefined if showing it now
 * would be wrong: the prayer's time has gone, its "today"/"tomorrow" was said
 * on an earlier day, or its azkar have since been muted — or finished.
 */
function resolveSnoozed(
  key: string,
  now: Date,
  times: DailyPrayerTimes,
  azkar: ScheduledAzkar,
  habits: HabitReminderOptions | undefined
): DueNotification | undefined {
  const [kind, value, ...rest] = key.split(":");

  switch (kind) {
    case "prayer":
    case "post-salah": {
      const prayer = prayerInProgress(now, times);
      if (!prayer || prayer !== value) return undefined;
      if (kind === "prayer") return prayerNotification(prayer, now, habits);
      const categories = azkar.byTrigger["post-salah"] ?? [];
      return categories.length > 0 ? { type: "post-salah-azkar", prayer, categories } : undefined;
    }
    case "slot": {
      const slot = AZKAR_REMINDER_SLOTS.find((s) => s.id === value);
      const categories = slot?.triggers.flatMap((trigger) => azkar.byTrigger[trigger] ?? []) ?? [];
      return slot && categories.length > 0 ? { type: "azkar-reminder", slot: slot.id, categories } : undefined;
    }
    case "custom": {
      const custom = azkar.customTime.find((c) => c.category.id === value);
      return custom && { type: "custom-azkar", category: custom.category, time: custom.time };
    }
    case "observance": {
      const [when, observance] = rest;
      if (value !== localDateKey(now) || !Object.keys(OBSERVANCE_REMINDER_POLICY).includes(observance)) return undefined;
      return when === "today" || when === "tomorrow" ? { type: "observance", observance, when } : undefined;
    }
    case "countdown": {
      const daysAway = Number(rest[0]);
      if (value !== localDateKey(now) || !RAMADAN_COUNTDOWN_MILESTONES.includes(daysAway)) return undefined;
      return { type: "ramadan-countdown", daysAway };
    }
    case "friday":
      return value === localDateKey(now) && isFridayMorning(now, times) ? { type: "friday" } : undefined;
    case "suhoor":
      return habits && suhoorNotification(now, times, habits.hijriAdjustment);
    case "weekly-fast": {
      const day = habits && value === localDateKey(now) ? weeklyFastTomorrow(now, habits.hijriAdjustment) : undefined;
      return day && { type: "weekly-fast", day };
    }
    case "night-prayer":
      return habits && isLastThird(now, habits.night) ? { type: "night-prayer" } : undefined;
    case "unfinished": {
      const list = azkar.unfinished?.find((u) => u.category.id === value);
      // Touched during the snooze means they went back to it, and may be in the middle of it now.
      if (!list || !isTimeToFinish(list.category, now, times) || now.getTime() - list.touchedAt < SNOOZE_MINUTES * 60_000) {
        return undefined;
      }
      return { type: "unfinished-azkar", category: list.category, remaining: list.remaining };
    }
    default:
      return undefined;
  }
}

/** Puts a notification off by SNOOZE_MINUTES from `now`; snoozing the same one again just moves it. */
export function snoozeNotification(
  previous: NotificationState | undefined,
  key: string,
  now: Date
): NotificationState {
  const today = localDateKey(now);
  const state = stateForToday(previous ?? initialNotificationState(today), today);
  state.snoozed = [
    ...state.snoozed.filter((s) => s.key !== key),
    { key, at: now.getTime() + SNOOZE_MINUTES * 60_000 },
  ];
  return state;
}

/** Resolves a "HH:mm" time to a real Date on the same local day as `reference`. */
function resolveTimeToday(time: string, reference: Date): Date {
  const [hours, minutes] = time.split(":").map(Number);
  const resolved = new Date(reference);
  resolved.setHours(hours, minutes, 0, 0);
  return resolved;
}

/**
 * Pure decision function: given the current time, today's computed prayer
 * times, the azkar categories currently assigned to each trigger (including
 * user-remapped "custom-time" ones), and yesterday's-or-today's fire state,
 * returns what's newly due right now plus the updated state to persist.
 *
 * Each item fires at most once a day. Something whose time passed more than
 * NOTIFICATION_STALE_AFTER_MS ago (e.g. the web app was opened in the
 * evening) is marked handled without notifying, rather than delivering a
 * burst of the whole day's reminders at once.
 *
 * Some are exceptions to that window. An early "N minutes before" reminder is
 * worth showing right up to the prayer's time, and never after it; so is the
 * one that suhoor is ending. Others come
 * whenever the app is first running in the time they are useful: the Friday
 * reminder from sunrise until Dhuhr (sunrise, so it doesn't pile onto Fajr's
 * notifications), a voluntary fast from Maghrib the evening before until
 * midnight, the night prayer from the last third of the night until Fajr. What
 * a user has switched off is still marked handled, so switching it back on
 * doesn't bring up something that already passed.
 *
 * Contains no chrome.* calls so it can be unit-tested without a browser, and
 * reused by any platform's notification scheduler (extension, desktop, mobile).
 */
export function computeDueNotifications(
  now: Date,
  times: DailyPrayerTimes,
  azkar: ScheduledAzkar,
  previousState: NotificationState | LegacyNotificationState,
  observances?: ObservanceReminderOptions,
  prayerReminders?: PrayerReminders,
  fridayReminder = false,
  habits?: HabitReminderOptions
): { due: DueNotification[]; nextState: NotificationState } {
  const state = stateForToday(previousState, localDateKey(now));
  const due: DueNotification[] = [];
  const isFresh = (at: Date) => now.getTime() - at.getTime() <= NOTIFICATION_STALE_AFTER_MS;
  const postSalahAzkar = azkar.byTrigger["post-salah"] ?? [];

  for (const prayer of PRAYER_ORDER) {
    const prayerTime = times[prayer];
    const reminder = prayerReminderFor(prayerReminders, prayer);
    if (now < prayerTime) {
      const msLeft = prayerTime.getTime() - now.getTime();
      if (msLeft <= reminder.minutesBefore * 60_000 && !state.firedBeforePrayers.includes(prayer)) {
        due.push({ type: "prayer-soon", prayer, minutes: Math.ceil(msLeft / 60_000) });
        state.firedBeforePrayers.push(prayer);
      }
      continue;
    }
    const fresh = isFresh(prayerTime);

    if (!state.firedPrayers.includes(prayer)) {
      if (fresh && reminder.atTime) due.push(prayerNotification(prayer, now, habits));
      state.firedPrayers.push(prayer);
    }

    if (postSalahAzkar.length > 0 && !state.firedPostSalahAzkar.includes(prayer)) {
      if (fresh && reminder.azkarAfter) due.push({ type: "post-salah-azkar", prayer, categories: postSalahAzkar });
      state.firedPostSalahAzkar.push(prayer);
    }
  }

  for (const slot of AZKAR_REMINDER_SLOTS) {
    const at = slot.at(times);
    if (now < at || state.firedAzkarSlots.includes(slot.id)) continue;
    const categories = slot.triggers.flatMap((trigger) => azkar.byTrigger[trigger] ?? []);
    if (categories.length === 0) continue;

    if (isFresh(at)) due.push({ type: "azkar-reminder", slot: slot.id, categories });
    state.firedAzkarSlots.push(slot.id);
  }

  for (const { category, time } of azkar.customTime) {
    if (state.firedCustomAzkar.includes(category.id)) continue;
    const at = resolveTimeToday(time, now);
    if (now < at) continue;

    if (isFresh(at)) due.push({ type: "custom-azkar", category, time });
    state.firedCustomAzkar.push(category.id);
  }

  let fastAnnounced = false;
  if (observances) {
    const isMuted = (id: string) => observances.muted?.includes(id) ?? false;
    const civilToday = toCalendarDate(now);
    // At Maghrib the Islamic day starts, so what begins "tonight" falls on tomorrow's civil date.
    const tomorrowsHijri = hijriDateOfCivilDay(new Date(civilToday.getTime() + 86_400_000), observances.adjustment);
    const todaysHijri = hijriDateOfCivilDay(civilToday, observances.adjustment);

    const reminders: Array<{ when: ObservanceWhen; at: Date; ids: string[] }> = [
      { when: "tomorrow", at: times.maghrib, ids: observancesStartingOn(tomorrowsHijri) },
      { when: "today", at: times.fajr, ids: observancesStartingOn(todaysHijri) },
    ];
    for (const { when, at, ids } of reminders) {
      if (now < at) continue;
      for (const id of ids) {
        const policy = OBSERVANCE_REMINDER_POLICY[id];
        if (!policy || !(when === "tomorrow" ? policy.eve : policy.day)) continue;
        const key = `${when === "tomorrow" ? "eve" : "day"}:${id}`;
        if (state.firedObservances.includes(key)) continue;

        const allEvening = when === "tomorrow" && FASTING_OBSERVANCES.includes(id);
        if ((allEvening || isFresh(at)) && !isMuted(id)) {
          due.push({ type: "observance", observance: id, when });
          if (allEvening) fastAnnounced = true;
        }
        state.firedObservances.push(key);
      }
    }

    // "Ramadan in 30 days" / "in 7 days" — at Fajr, on the morning that many days remain.
    const ramadan = ramadanStatus(civilToday, observances.adjustment);
    if (ramadan.phase === "before" && RAMADAN_COUNTDOWN_MILESTONES.includes(ramadan.daysAway) && now >= times.fajr) {
      const key = `countdown:${ramadan.daysAway}`;
      if (!state.firedObservances.includes(key)) {
        if (isFresh(times.fajr) && !isMuted(RAMADAN_COUNTDOWN_REMINDER_ID)) {
          due.push({ type: "ramadan-countdown", daysAway: ramadan.daysAway });
        }
        state.firedObservances.push(key);
      }
    }
  }

  if (!state.firedFriday && isFridayMorning(now, times)) {
    if (fridayReminder) due.push({ type: "friday" });
    state.firedFriday = true;
  }

  if (habits && !state.firedSuhoor && times.fajr.getTime() - now.getTime() <= habits.suhoorMinutes * 60_000) {
    const suhoor = suhoorNotification(now, times, habits.hijriAdjustment);
    if (suhoor) {
      due.push(suhoor);
      state.firedSuhoor = true;
    }
  }

  if (habits && !state.firedWeeklyFast && now >= times.maghrib) {
    const day = weeklyFastTomorrow(now, habits.hijriAdjustment);
    // One notification about tomorrow's fast is enough: the rarer day is the one to name.
    if (day && habits.weeklyFast && !fastAnnounced) due.push({ type: "weekly-fast", day });
    state.firedWeeklyFast = true;
  }

  if (habits && isLastThird(now, habits.night)) {
    const night = localDateKey(habits.night.fajr);
    if (state.handledNight !== night) {
      if (habits.nightPrayer) due.push({ type: "night-prayer" });
      state.handledNight = night;
    }
  }

  for (const { category, remaining, touchedAt } of azkar.unfinished ?? []) {
    if (state.nudgedAzkar.includes(category.id) || !isTimeToFinish(category, now, times)) continue;
    if (now.getTime() - touchedAt < FINISH_NUDGE_IDLE_MS) continue;
    due.push({ type: "unfinished-azkar", category, remaining });
    state.nudgedAzkar.push(category.id);
  }

  const elapsed = state.snoozed.filter((s) => now.getTime() >= s.at);
  state.snoozed = state.snoozed.filter((s) => now.getTime() < s.at);
  for (const snoozed of elapsed) {
    if (!isFresh(new Date(snoozed.at))) continue;
    const notification = resolveSnoozed(snoozed.key, now, times, azkar, habits);
    if (notification) due.push(notification);
  }

  return { due, nextState: state };
}

export interface NotificationCheckDeps {
  getSettings: () => Promise<UserSettings | undefined>;
  getNotificationState: () => Promise<NotificationState | undefined>;
  setNotificationState: (state: NotificationState) => Promise<void>;
  /** Receives the user's UI language so the platform can render the text (see @manarah/ui's formatNotification). */
  notify: (notification: DueNotification, language: Language) => void;
  /** Plays the adhan for a prayer that has just come in, where the platform can play sound. Only called when the user has it on. */
  playAdhan?: (prayer: PrayerName) => void;
  /** Whether there is an adhan meant for Fajr — the person's own file. Without one Fajr is silent. */
  hasFajrAdhan?: () => Promise<boolean>;
  /** All default azkar categories; per-category overrides come from settings.azkarSchedules. */
  azkarCategories: AzkarCategory[];
  /** Today's azkar tallies as saved, where the platform has the lists (the extension doesn't) — for the "finish your azkar" nudge. */
  getAzkarProgress?: () => Promise<unknown>;
  /** Injectable for tests; defaults to the real current time. */
  now?: Date;
}

/**
 * Orchestrates one notification check: loads settings + prior state through
 * the injected deps, applies the user's azkar schedule overrides (mute/remap,
 * including remapping to a custom daily time), runs the pure
 * computeDueNotifications, fires `notify` for anything due, and persists the
 * updated state. Every dependency is injected (no direct chrome.* or
 * `new Date()` calls), so this — the part that actually decides what happens
 * on each alarm tick — is unit-testable with fakes, without a real browser or
 * waiting for real prayer times to pass. The extension's background script
 * should be a thin wrapper around this that supplies real
 * chrome.storage/chrome.notifications-backed deps.
 */
/** Every trigger that has a daily time — "situational" is on-demand only, and "custom-time" is handled per category. */
const SCHEDULED_TRIGGERS: AzkarTrigger[] = [
  "post-salah",
  ...new Set(AZKAR_REMINDER_SLOTS.flatMap((slot) => slot.triggers)),
];

export async function runNotificationCheck(deps: NotificationCheckDeps): Promise<DueNotification[]> {
  const settings = withDefaultSettings(await deps.getSettings());
  if (!settings.coordinates) return [];

  const now = deps.now ?? new Date();
  const times = computePrayerTimes(settings.coordinates, now, settings.prayerTimesSettings, settings.hijriAdjustment);
  const previousState = (await deps.getNotificationState()) ?? initialNotificationState(localDateKey(now));

  const assignments = applyAzkarSchedules(deps.azkarCategories, settings.azkarSchedules);
  const byTrigger: ScheduledAzkar["byTrigger"] = {};
  for (const trigger of SCHEDULED_TRIGGERS) {
    byTrigger[trigger] = getEffectiveCategoriesForTrigger(assignments, trigger);
  }
  const customTime: CustomTimeAzkar[] = assignments
    .filter((a): a is typeof a & { customTime: string } => a.trigger === "custom-time" && !!a.customTime)
    .map((a) => ({ category: a.category, time: a.customTime }));
  // From the assignments, so a list whose reminders are muted isn't nudged about either.
  const unfinished =
    settings.finishAzkarNudge && deps.getAzkarProgress
      ? unfinishedAzkar(
          assignments.map((a) => a.category),
          normalizeAzkarProgress(await deps.getAzkarProgress(), now),
          now
        )
      : undefined;

  const { due, nextState } = computeDueNotifications(
    now,
    times,
    { byTrigger, customTime, unfinished },
    previousState,
    settings.observanceReminders
      ? { adjustment: settings.hijriAdjustment, muted: settings.mutedObservances }
      : undefined,
    settings.prayerReminders,
    settings.fridayReminder,
    {
      suhoorMinutes: settings.suhoorReminderMinutes,
      weeklyFast: settings.weeklyFastReminder,
      nightPrayer: settings.nightPrayerReminder,
      hijriAdjustment: settings.hijriAdjustment,
      night: currentNight(settings.coordinates, now, settings.prayerTimesSettings),
    }
  );

  // Asked only when Fajr is due: on the web it means reading a file.
  const fajrIsDue = settings.adhanSound && due.some((n) => n.type === "prayer" && n.prayer === "fajr");
  const adhanPrayers: readonly PrayerName[] =
    fajrIsDue && (await deps.hasFajrAdhan?.()) ? ["fajr", ...ADHAN_PRAYERS] : ADHAN_PRAYERS;

  for (const notification of due) {
    deps.notify(notification, settings.language);
    if (settings.adhanSound && notification.type === "prayer" && shouldPlayAdhan(notification, times, now, adhanPrayers)) {
      deps.playAdhan?.(notification.prayer);
    }
  }
  await deps.setNotificationState(nextState);

  return due;
}
