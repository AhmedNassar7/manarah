import { hijriDateOfCivilDay, hijriMonthDays, RAMADAN } from "../hijri/index.js";
import {
  computePrayerTimes,
  type Coordinates,
  type DailyPrayerTimes,
  type PrayerTimesSettings,
} from "../prayer-times/index.js";

export interface RamadanDay {
  /** Day of Ramadan, 1-30. */
  day: number;
  /** The civil date it falls on, as UTC midnight — format with timeZone "UTC". */
  date: Date;
  /** The fast runs from `fajr` to `maghrib`. */
  times: DailyPrayerTimes;
}

export interface RamadanTimetable {
  /** Hijri year. */
  year: number;
  days: RamadanDay[];
}

/**
 * Every day of Ramadan with its prayer times: the one under way, or else the
 * next. `today` is a civil date from toCalendarDate. The dates follow the
 * calculated calendar plus the user's adjustment, which always gives Ramadan
 * 30 days; whether the 30th is fasted depends on the sighting.
 */
export function ramadanTimetable(
  coordinates: Coordinates,
  today: Date,
  settings: PrayerTimesSettings,
  hijriAdjustment = 0
): RamadanTimetable {
  const now = hijriDateOfCivilDay(today, hijriAdjustment);
  const year = now.month <= RAMADAN ? now.year : now.year + 1;
  return {
    year,
    days: hijriMonthDays(year, RAMADAN, hijriAdjustment).map(({ day, date }) => {
      // Prayer times are asked for by local date; noon keeps clear of any clock change at midnight.
      const local = new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 12);
      return { day, date, times: computePrayerTimes(coordinates, local, settings, hijriAdjustment) };
    }),
  };
}

/** The choices for how long before Fajr to be reminded that suhoor is ending; 0 is off. */
export const SUHOOR_LEAD_MINUTES: readonly number[] = [0, 15, 30, 45, 60, 90];
