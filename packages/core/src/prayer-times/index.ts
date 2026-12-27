import { CalculationMethod, Coordinates as AdhanCoordinates, Madhab, PrayerTimes } from "adhan";
import { hijriDateOfCivilDay, RAMADAN, toCalendarDate } from "../hijri/index.js";

export type CalculationMethodId =
  | "MuslimWorldLeague"
  | "Egyptian"
  | "Karachi"
  | "UmmAlQura"
  | "Dubai"
  | "MoonsightingCommittee"
  | "NorthAmerica"
  | "Kuwait"
  | "Qatar"
  | "Singapore"
  | "Tehran"
  | "Turkey";

export type AsrSchool = "Standard" | "Hanafi";

export interface PrayerTimesSettings {
  method: CalculationMethodId;
  asrSchool: AsrSchool;
}

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface DailyPrayerTimes {
  fajr: Date;
  sunrise: Date;
  dhuhr: Date;
  asr: Date;
  maghrib: Date;
  isha: Date;
}

export interface UpcomingPrayer {
  name: string;
  at: Date;
}

const DISPLAY_ORDER: Array<[label: string, key: keyof DailyPrayerTimes]> = [
  ["Fajr", "fajr"],
  ["Sunrise", "sunrise"],
  ["Dhuhr", "dhuhr"],
  ["Asr", "asr"],
  ["Maghrib", "maghrib"],
  ["Isha", "isha"],
];

/**
 * The next upcoming waypoint in today's schedule, including sunrise (not a
 * prayer, but still a meaningful thing to display/count down to) — the
 * shared logic behind the countdown widget and the extension's toolbar
 * badge, so both surfaces agree on what "next" means. Not to be confused
 * with the 5-salah-only list used internally by the notification-scheduling
 * logic, which deliberately excludes sunrise.
 */
export function nextPrayer(times: DailyPrayerTimes, now: Date): UpcomingPrayer | null {
  const upcoming = DISPLAY_ORDER.find(([, key]) => times[key].getTime() > now.getTime());
  return upcoming ? { name: upcoming[0], at: times[upcoming[1]] } : null;
}

export interface PrayerProgress {
  /** The period we're in — the most recent waypoint that has begun ("Fajr", "Sunrise", "Dhuhr", "Asr", "Maghrib" or "Isha"). */
  current: string;
  /** The waypoint the period ends at. */
  next: UpcomingPrayer;
  /** When the current period began. */
  startedAt: Date;
  /** How far through the current period we are, 0 to 1. */
  fraction: number;
}

const DAY_MS = 86_400_000;

/**
 * Where we are in the day's schedule: which period (Fajr…Isha) is current, when
 * it started, and how far through it we are — what the home screen's progress
 * ring and time-of-day colouring are driven by. Before Fajr the current period
 * is last night's Isha (started about a day before today's Isha); after Isha
 * it runs to `tomorrowsFajr`, and with no tomorrow's Fajr there is nothing to
 * measure towards, so it returns null.
 */
export function prayerProgress(times: DailyPrayerTimes, tomorrowsFajr: Date | undefined, now: Date): PrayerProgress | null {
  const waypoints = DISPLAY_ORDER.map(([name, key]) => ({ name, at: times[key] }));
  const t = now.getTime();

  const nextIndex = waypoints.findIndex((w) => w.at.getTime() > t);
  let current: string;
  let startedAt: Date;
  let next: UpcomingPrayer;

  if (nextIndex === -1) {
    if (!tomorrowsFajr) return null;
    current = waypoints[waypoints.length - 1].name;
    startedAt = waypoints[waypoints.length - 1].at;
    next = { name: "Fajr", at: tomorrowsFajr };
  } else if (nextIndex === 0) {
    current = waypoints[waypoints.length - 1].name; // last night's Isha
    startedAt = new Date(waypoints[waypoints.length - 1].at.getTime() - DAY_MS);
    next = waypoints[0];
  } else {
    current = waypoints[nextIndex - 1].name;
    startedAt = waypoints[nextIndex - 1].at;
    next = waypoints[nextIndex];
  }

  const span = next.at.getTime() - startedAt.getTime();
  const fraction = span > 0 ? Math.min(1, Math.max(0, (t - startedAt.getTime()) / span)) : 0;
  return { current, next, startedAt, fraction };
}

export interface Night {
  /** When the last third of the night begins. */
  lastThird: Date;
  /** The Fajr that ends the night. */
  fajr: Date;
}

/**
 * The night `now` is in — or, during the day, the one coming. The night is
 * counted from Maghrib to Fajr, so before Fajr it is the one that began
 * yesterday, and its last third can begin on either side of midnight.
 */
export function currentNight(coordinates: Coordinates, now: Date, settings: PrayerTimesSettings): Night {
  const timesOn = (dayOffset: number) => {
    const day = new Date(now);
    day.setDate(day.getDate() + dayOffset);
    return computePrayerTimes(coordinates, day, settings);
  };
  const today = timesOn(0);
  const [maghrib, fajr] =
    now < today.fajr ? [timesOn(-1).maghrib, today.fajr] : [today.maghrib, timesOn(1).fajr];
  return { lastThird: new Date(fajr.getTime() - (fajr.getTime() - maghrib.getTime()) / 3), fajr };
}

/** Umm al-Qura's Isha is 90 minutes after Maghrib, and 120 in Ramadan. The adhan library knows only the 90 and leaves Ramadan to its users. */
const UMM_AL_QURA_RAMADAN_ISHA_MINUTES = 120;

/** `hijriAdjustment` is the user's (see clampHijriAdjustment): it decides which days are Ramadan, which changes Isha for Umm al-Qura. */
export function computePrayerTimes(
  coordinates: Coordinates,
  date: Date,
  settings: PrayerTimesSettings,
  hijriAdjustment = 0
): DailyPrayerTimes {
  const params = CalculationMethod[settings.method]();
  if (settings.method === "UmmAlQura" && hijriDateOfCivilDay(toCalendarDate(date), hijriAdjustment).month === RAMADAN) {
    params.ishaInterval = UMM_AL_QURA_RAMADAN_ISHA_MINUTES;
  }
  params.madhab = settings.asrSchool === "Hanafi" ? Madhab.Hanafi : Madhab.Shafi;

  const times = new PrayerTimes(
    new AdhanCoordinates(coordinates.latitude, coordinates.longitude),
    date,
    params
  );

  return {
    fajr: times.fajr,
    sunrise: times.sunrise,
    dhuhr: times.dhuhr,
    asr: times.asr,
    maghrib: times.maghrib,
    isha: times.isha,
  };
}
