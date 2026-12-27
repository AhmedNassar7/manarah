import type { PrayerName } from "../notifications/index.js";

/** What the user wants to be told about one prayer. */
export interface PrayerReminder {
  /** Notify when the prayer's time comes in. */
  atTime: boolean;
  /** Notify with the after-prayer azkar. */
  azkarAfter: boolean;
  /** Also notify this many minutes before (one of REMINDER_LEAD_MINUTES); 0 = no early reminder. */
  minutesBefore: number;
}

/** Only the prayers the user has changed; the rest use DEFAULT_PRAYER_REMINDER. */
export type PrayerReminders = Partial<Record<PrayerName, PrayerReminder>>;

export const REMINDER_PRAYERS: readonly PrayerName[] = ["fajr", "dhuhr", "asr", "maghrib", "isha"];

/** The choices for "remind me before"; 0 is off. */
export const REMINDER_LEAD_MINUTES: readonly number[] = [0, 5, 10, 15, 20, 30];

export const DEFAULT_PRAYER_REMINDER: PrayerReminder = { atTime: true, azkarAfter: true, minutesBefore: 0 };

/** One prayer's settings, with anything missing or invalid (older build, hand-edited backup) replaced by its default. */
export function prayerReminderFor(reminders: PrayerReminders | undefined, prayer: PrayerName): PrayerReminder {
  const stored: Partial<PrayerReminder> = reminders?.[prayer] ?? {};
  return {
    atTime: typeof stored.atTime === "boolean" ? stored.atTime : DEFAULT_PRAYER_REMINDER.atTime,
    azkarAfter: typeof stored.azkarAfter === "boolean" ? stored.azkarAfter : DEFAULT_PRAYER_REMINDER.azkarAfter,
    minutesBefore: REMINDER_LEAD_MINUTES.includes(stored.minutesBefore as number)
      ? (stored.minutesBefore as number)
      : DEFAULT_PRAYER_REMINDER.minutesBefore,
  };
}

/** Changes one prayer's settings, dropping the entry altogether when it ends up back at the defaults. */
export function setPrayerReminder(
  reminders: PrayerReminders,
  prayer: PrayerName,
  patch: Partial<PrayerReminder>
): PrayerReminders {
  const { [prayer]: _previous, ...others } = reminders;
  const next = { ...prayerReminderFor(reminders, prayer), ...patch };
  const isDefault =
    next.atTime === DEFAULT_PRAYER_REMINDER.atTime &&
    next.azkarAfter === DEFAULT_PRAYER_REMINDER.azkarAfter &&
    next.minutesBefore === DEFAULT_PRAYER_REMINDER.minutesBefore;
  return isDefault ? others : { ...others, [prayer]: next };
}

/** The "Ramadan is N days away" notices, switched on and off alongside the observances. */
export const RAMADAN_COUNTDOWN_REMINDER_ID = "ramadan-countdown";

/** Turns one observance's reminder off or back on; `muted` lists the ones that are off. */
export function setObservanceMuted(muted: readonly string[], id: string, isMuted: boolean): string[] {
  const others = muted.filter((m) => m !== id);
  return isMuted ? [...others, id] : others;
}
