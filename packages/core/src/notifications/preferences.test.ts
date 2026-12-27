import { describe, expect, it } from "vitest";
import type { AzkarCategory } from "../azkar-engine/index.js";
import { emptyAzkarProgress, setCounts, type AzkarProgressState } from "../azkar-progress/index.js";
import { hijriToGregorian } from "../hijri/index.js";
import { computePrayerTimes } from "../prayer-times/index.js";
import type { DailyPrayerTimes } from "../prayer-times/index.js";
import { RAMADAN_COUNTDOWN_REMINDER_ID, type PrayerReminders } from "../reminders/index.js";
import { DEFAULT_SETTINGS } from "../settings/index.js";
import {
  ADHAN_PRAYERS,
  computeDueNotifications,
  initialNotificationState,
  notificationKey,
  runNotificationCheck,
  shouldPlayAdhan,
  SNOOZE_MINUTES,
  snoozeNotification,
  type DueNotification,
  type HabitReminderOptions,
  type NotificationState,
  unfinishedAzkar,
  type ScheduledAzkar,
} from "./index.js";

const DAY = "2026-09-15";
const at = (time: string, day = DAY) => new Date(`${day}T${time}:00`);
const timesOn = (day: string): DailyPrayerTimes => ({
  fajr: at("05:00", day),
  sunrise: at("06:20", day),
  dhuhr: at("12:00", day),
  asr: at("15:30", day),
  maghrib: at("18:00", day),
  isha: at("19:30", day),
});
const category = (id: string): AzkarCategory => ({ id, name: `Category ${id}`, trigger: "situational", items: [] });
const noAzkar: ScheduledAzkar = { byTrigger: {}, customTime: [] };
const azkar: ScheduledAzkar = {
  byTrigger: { "post-salah": [category("25")], "before-sleep": [category("28")] },
  customTime: [{ category: category("96"), time: "14:30" }],
};

function check(
  now: Date,
  options: { reminders?: PrayerReminders; state?: NotificationState; azkar?: ScheduledAzkar; day?: string; muted?: string[]; friday?: boolean; habits?: HabitReminderOptions } = {}
) {
  const day = options.day ?? DAY;
  return computeDueNotifications(
    now,
    timesOn(day),
    options.azkar ?? noAzkar,
    options.state ?? initialNotificationState(day),
    options.muted ? { adjustment: 0, muted: options.muted } : undefined,
    options.reminders,
    options.friday,
    options.habits
  );
}

describe("per-prayer on/off", () => {
  it("silences only the chosen prayer, and only the chosen part of it", () => {
    const reminders: PrayerReminders = { fajr: { atTime: false, azkarAfter: true, minutesBefore: 0 } };
    expect(check(at("05:00"), { reminders, azkar }).due.map((d) => d.type)).toEqual(["post-salah-azkar"]);
    expect(check(at("12:00"), { reminders, azkar }).due.map((d) => d.type)).toEqual(["prayer", "post-salah-azkar"]);

    const noAzkarAfter: PrayerReminders = { fajr: { atTime: true, azkarAfter: false, minutesBefore: 0 } };
    expect(check(at("05:00"), { reminders: noAzkarAfter, azkar }).due.map((d) => d.type)).toEqual(["prayer"]);
  });

  it("doesn't bring up a passed prayer when it is switched back on", () => {
    const off = check(at("05:00"), { reminders: { fajr: { atTime: false, azkarAfter: false, minutesBefore: 0 } }, azkar });
    expect(off.due).toEqual([]);
    expect(check(at("05:05"), { state: off.nextState, azkar }).due).toEqual([]);
  });
});

describe("early reminder", () => {
  const reminders: PrayerReminders = { dhuhr: { atTime: true, azkarAfter: true, minutesBefore: 15 } };

  it("fires once at the chosen lead time, then the prayer itself still fires", () => {
    expect(check(at("11:44"), { reminders }).due).toEqual([]);
    const early = check(at("11:45"), { reminders });
    expect(early.due).toEqual([{ type: "prayer-soon", prayer: "dhuhr", minutes: 15 }]);
    expect(check(at("11:46"), { reminders, state: early.nextState }).due).toEqual([]);
    expect(check(at("12:00"), { reminders, state: early.nextState }).due).toEqual([{ type: "prayer", prayer: "dhuhr" }]);
  });

  it("says how long is really left when the check runs late", () => {
    expect(check(at("11:56"), { reminders }).due).toEqual([{ type: "prayer-soon", prayer: "dhuhr", minutes: 4 }]);
    const secondsLeft = new Date(at("12:00").getTime() - 20_000);
    expect(check(secondsLeft, { reminders }).due).toEqual([{ type: "prayer-soon", prayer: "dhuhr", minutes: 1 }]);
  });

  it("never comes after the prayer's time", () => {
    expect(check(at("12:00"), { reminders }).due.map((d) => d.type)).toEqual(["prayer"]);
  });

  it("works on its own with the on-time notification off", () => {
    const only: PrayerReminders = { dhuhr: { atTime: false, azkarAfter: false, minutesBefore: 5 } };
    const early = check(at("11:55"), { reminders: only });
    expect(early.due).toHaveLength(1);
    expect(check(at("12:00"), { reminders: only, state: early.nextState }).due).toEqual([]);
  });
});

describe("per-observance on/off", () => {
  const dayBefore = (hijri: { year: number; month: number; day: number }, days: number) =>
    new Date(hijriToGregorian(hijri).getTime() - days * 86_400_000).toISOString().slice(0, 10);

  it("silences the muted observance and no other", () => {
    const eve = dayBefore({ year: 1448, month: 1, day: 10 }, 1);
    const types = (muted: string[]) =>
      check(at("18:01", eve), { day: eve, muted }).due.filter((d) => d.type === "observance").length;
    expect(types(["ashura"])).toBe(0);
    expect(types(["tasua"])).toBe(1);
  });

  it("silences the Ramadan countdown separately from the first day of Ramadan", () => {
    const month = dayBefore({ year: 1448, month: 9, day: 1 }, 30);
    const count = (muted: string[]) =>
      check(at("05:01", month), { day: month, muted }).due.filter((d) => d.type === "ramadan-countdown").length;
    expect(count([RAMADAN_COUNTDOWN_REMINDER_ID])).toBe(0);
    expect(count(["ramadan-start"])).toBe(1);
  });
});

describe("Friday reminder", () => {
  const FRIDAY = "2026-09-18";
  const fridays = (now: Date, options: { day?: string; state?: NotificationState; friday?: boolean } = {}) => {
    const result = check(now, { day: FRIDAY, friday: true, ...options });
    return { ...result, count: result.due.filter((d) => d.type === "friday").length };
  };

  it("comes once on Friday, from sunrise", () => {
    expect(fridays(at("06:19", FRIDAY)).count).toBe(0);
    const first = fridays(at("06:20", FRIDAY));
    expect(first.due).toEqual([{ type: "friday" }]);
    expect(fridays(at("06:21", FRIDAY), { state: first.nextState }).count).toBe(0);
  });

  it("still comes when the app is first opened later that morning, but not from Dhuhr on", () => {
    expect(fridays(at("10:00", FRIDAY)).count).toBe(1);
    expect(fridays(at("11:59", FRIDAY)).count).toBe(1);
    expect(fridays(at("12:00", FRIDAY)).count).toBe(0);
  });

  it("comes on no other day of the week, and again the next Friday", () => {
    const counts = [18, 19, 20, 21, 22, 23, 24, 25].map((d) => fridays(at("08:00", `2026-09-${d}`), { day: `2026-09-${d}` }).count);
    expect(counts).toEqual([1, 0, 0, 0, 0, 0, 0, 1]);
    const thisWeek = fridays(at("08:00", FRIDAY)).nextState;
    expect(fridays(at("08:00", "2026-09-25"), { day: "2026-09-25", state: thisWeek }).count).toBe(1);
  });

  it("stays quiet when off, and isn't brought up by switching it on later that morning", () => {
    const off = fridays(at("08:00", FRIDAY), { friday: false });
    expect(off.count).toBe(0);
    expect(fridays(at("08:05", FRIDAY), { state: off.nextState }).count).toBe(0);
  });

  it("can be snoozed, but not past Dhuhr or into another day", () => {
    const key = notificationKey({ type: "friday" }, at("08:00", FRIDAY))!;
    const snoozedAt = (time: string, day = FRIDAY) => {
      const pressed = at(time, day);
      const state = snoozeNotification(fridays(pressed, { day }).nextState, key, pressed);
      return fridays(new Date(pressed.getTime() + SNOOZE_MINUTES * 60_000), { day, state }).count;
    };
    expect(snoozedAt("08:00")).toBe(1);
    expect(snoozedAt("11:55")).toBe(0);
    expect(snoozedAt("08:00", "2026-09-19")).toBe(0);
    expect(snoozedAt("08:00", "2026-09-25")).toBe(0);
  });

  it("reads state saved before it existed", () => {
    const { firedFriday: _omitted, ...older } = initialNotificationState(FRIDAY);
    expect(fridays(at("08:00", FRIDAY), { state: older as NotificationState }).count).toBe(1);
  });

  it("follows the saved setting, and is on by default", async () => {
    const run = async (settings: Partial<typeof DEFAULT_SETTINGS>) =>
      (
        await runNotificationCheck({
          getSettings: async () => ({ ...DEFAULT_SETTINGS, coordinates: { latitude: 30.1317, longitude: 31.3382 }, ...settings }),
          getNotificationState: async () => undefined,
          setNotificationState: async () => {},
          notify: () => {},
          azkarCategories: [],
          // Halfway between sunrise and noon in Cairo, whatever time zone the tests run in.
          now: new Date("2026-09-18T07:00:00Z"),
        })
      ).filter((d) => d.type === "friday").length;
    expect(await run({})).toBe(1);
    expect(await run({ fridayReminder: false })).toBe(0);
  });
});

/** The habit reminders, both off, on the night that ends at 05:00 on `fajrDay`; its last third begins at 01:20. */
const habits = (fajrDay: string, on: Partial<HabitReminderOptions> = {}): HabitReminderOptions => ({
  suhoorMinutes: 0,
  weeklyFast: false,
  nightPrayer: false,
  hijriAdjustment: 0,
  night: { lastThird: at("01:20", fajrDay), fajr: at("05:00", fajrDay) },
  ...on,
});
const civil = (year: number, month: number, day: number, offset = 0) =>
  new Date(hijriToGregorian({ year, month, day }).getTime() + offset * 86_400_000).toISOString().slice(0, 10);

describe("Monday and Thursday fasts", () => {
  const SUNDAY = "2026-09-13";
  const fasts = (
    now: Date,
    day: string,
    options: { state?: NotificationState; muted?: string[]; on?: boolean; adjustment?: number } = {}
  ) => {
    const { state, muted, on = true, adjustment = 0 } = options;
    const result = check(now, { day, state, muted, habits: habits(day, { weeklyFast: on, hijriAdjustment: adjustment }) });
    return { ...result, due: result.due.filter((d) => d.type === "weekly-fast") };
  };

  it("comes on Sunday and Wednesday evenings, and on no other", () => {
    const days = [13, 14, 15, 16, 17, 18, 19].map((d) => fasts(at("18:00", `2026-09-${d}`), `2026-09-${d}`).due);
    const monday = [{ type: "weekly-fast", day: "monday" }];
    const thursday = [{ type: "weekly-fast", day: "thursday" }];
    expect(days).toEqual([monday, [], [], thursday, [], [], []]);
  });

  it("comes once, from Maghrib until midnight, whenever the app is first running", () => {
    expect(fasts(at("17:59", SUNDAY), SUNDAY).due).toEqual([]);
    const first = fasts(at("18:00", SUNDAY), SUNDAY);
    expect(first.due).toHaveLength(1);
    expect(fasts(at("18:01", SUNDAY), SUNDAY, { state: first.nextState }).due).toEqual([]);
    expect(fasts(at("23:59", SUNDAY), SUNDAY).due).toHaveLength(1);
    expect(fasts(at("00:01", "2026-09-14"), "2026-09-14").due).toEqual([]);
  });

  it("stays quiet when off, and isn't brought up by switching it on later that evening", () => {
    const off = fasts(at("18:00", SUNDAY), SUNDAY, { on: false });
    expect(off.due).toEqual([]);
    expect(fasts(at("20:00", SUNDAY), SUNDAY, { state: off.nextState }).due).toEqual([]);
  });

  it("never suggests a fast in Ramadan, or on or next to an Eid or a day of Tashreeq, over thirty years", () => {
    const suggested = new Set<string>();
    for (let year = 1440; year < 1470; year++) {
      for (const [month, from, to] of [[9, 1, 29], [10, 1, 2], [12, 9, 14]]) {
        for (let day = from; day <= to; day++) {
          const eve = civil(year, month, day, -1);
          if (fasts(at("18:00", eve), eve).due.length > 0) suggested.add(`${month}/${day}`);
        }
      }
    }
    expect([...suggested]).toEqual([]);
  });

  it("suggests them again right after, and before Ramadan, for those who have the habit", () => {
    const seen = new Set<string>();
    for (let year = 1440; year < 1470; year++) {
      for (const [month, day] of [[8, 29], [10, 3], [12, 8], [12, 15]]) {
        const eve = civil(year, month, day, -1);
        if (fasts(at("18:00", eve), eve).due.length > 0) seen.add(`${month}/${day}`);
      }
    }
    expect([...seen].sort()).toEqual(["10/3", "12/15", "12/8", "8/29"]);
  });

  it("follows the Hijri adjustment for the days it keeps away from", () => {
    // A Monday or Thursday that is 3 Shawwal as calculated, so 1 Shawwal with the calendar set two days back.
    const year = Array.from({ length: 30 }, (_, i) => 1440 + i).find((y) => {
      const eve = civil(y, 10, 3, -1);
      return fasts(at("18:00", eve), eve).due.length > 0;
    })!;
    const eve = civil(year, 10, 3, -1);
    expect(fasts(at("18:00", eve), eve, { adjustment: -2 }).due).toEqual([]);
  });

  it("gives way to another fast's reminder on the same evening, unless that one is off", () => {
    const month = Array.from({ length: 12 }, (_, i) => i + 1).find(
      (m) => m !== 9 && m !== 12 && [1, 4].includes(new Date(`${civil(1448, m, 13)}T12:00:00Z`).getUTCDay())
    )!;
    const eve = civil(1448, month, 13, -1);
    const all = (muted: string[]) =>
      check(at("21:00", eve), { day: eve, muted, habits: habits(eve, { weeklyFast: true }) }).due.map((d) => d.type).filter((t) => t !== "prayer");
    expect(all([])).toEqual(["observance"]);
    expect(all(["white-days"])).toEqual(["weekly-fast"]);
  });

  it("can be snoozed, but not into the day itself", () => {
    const snoozedAt = (time: string) => {
      const pressed = at(time, SUNDAY);
      const shown = fasts(pressed, SUNDAY);
      const state = snoozeNotification(shown.nextState, notificationKey(shown.due[0], pressed)!, pressed);
      const later = new Date(pressed.getTime() + SNOOZE_MINUTES * 60_000);
      return fasts(later, later.getDate() === 13 ? SUNDAY : "2026-09-14", { state }).due;
    };
    expect(snoozedAt("18:05")).toEqual([{ type: "weekly-fast", day: "monday" }]);
    expect(snoozedAt("23:55")).toEqual([]);
  });

  it("reads state saved before it existed", () => {
    const { firedWeeklyFast: _fast, handledNight: _night, ...older } = initialNotificationState(SUNDAY);
    expect(fasts(at("18:00", SUNDAY), SUNDAY, { state: older as NotificationState }).due).toHaveLength(1);
  });
});

describe("Ramadan: suhoor and iftar", () => {
  const FIRST = civil(1448, 9, 1);
  const TENTH = civil(1448, 9, 10);
  const LAST = civil(1448, 9, 30);
  const suhoor = (now: Date, day: string, options: { state?: NotificationState; minutes?: number; adjustment?: number } = {}) => {
    const { state, minutes = 45, adjustment = 0 } = options;
    const result = check(now, { day, state, habits: habits(day, { suhoorMinutes: minutes, hijriAdjustment: adjustment }) });
    return { ...result, due: result.due.filter((d) => d.type === "suhoor") };
  };

  it("reminds once before Fajr, the chosen time ahead, saying how long is really left", () => {
    expect(suhoor(at("04:14", TENTH), TENTH).due).toEqual([]);
    const first = suhoor(at("04:15", TENTH), TENTH);
    expect(first.due).toEqual([{ type: "suhoor", minutes: 45, confirm: false }]);
    expect(suhoor(at("04:16", TENTH), TENTH, { state: first.nextState }).due).toEqual([]);
    expect(suhoor(at("04:52", TENTH), TENTH).due).toEqual([{ type: "suhoor", minutes: 8, confirm: false }]);
  });

  it("never comes once Fajr is in, when off, or outside Ramadan", () => {
    expect(suhoor(at("05:00", TENTH), TENTH).due).toEqual([]);
    expect(suhoor(at("04:30", TENTH), TENTH, { minutes: 0 }).due).toEqual([]);
    for (const day of [civil(1448, 8, 29), civil(1448, 10, 1)]) expect(suhoor(at("04:30", day), day).due).toEqual([]);
  });

  it("asks to confirm on the first and last day, which the calculated calendar may have wrong", () => {
    const confirm = (day: string) => suhoor(at("04:30", day), day).due[0];
    expect(confirm(FIRST)).toMatchObject({ confirm: true });
    expect(confirm(civil(1448, 9, 2))).toMatchObject({ confirm: false });
    expect(confirm(civil(1448, 9, 29))).toMatchObject({ confirm: false });
    expect(confirm(LAST)).toMatchObject({ confirm: true });
  });

  it("follows the Hijri adjustment", () => {
    const eve = civil(1448, 9, 1, -1);
    expect(suhoor(at("04:30", eve), eve, { adjustment: 1 }).due).toHaveLength(1);
    expect(suhoor(at("04:30", FIRST), FIRST, { adjustment: -1 }).due).toEqual([]);
  });

  it("can be snoozed, with the time left counted again, but not past Fajr", () => {
    const snoozedAt = (time: string) => {
      const pressed = at(time, TENTH);
      const shown = suhoor(pressed, TENTH);
      const state = snoozeNotification(shown.nextState, notificationKey(shown.due[0], pressed)!, pressed);
      return suhoor(new Date(pressed.getTime() + SNOOZE_MINUTES * 60_000), TENTH, { state }).due;
    };
    expect(snoozedAt("04:15")).toEqual([{ type: "suhoor", minutes: 35, confirm: false }]);
    expect(snoozedAt("04:55")).toEqual([]);
  });

  it("makes Maghrib's own notification the one for iftar, also after a snooze, and no other prayer's", () => {
    const due = (time: string, day: string, state?: NotificationState) =>
      check(at(time, day), { day, state, habits: habits(day) }).due;
    const iftar = { type: "prayer", prayer: "maghrib", iftar: true };
    expect(due("18:00", TENTH)).toEqual([iftar]);
    expect(due("19:30", TENTH)).toEqual([{ type: "prayer", prayer: "isha" }]);
    const outside = civil(1448, 6, 4);
    expect(due("18:00", outside)).toEqual([{ type: "prayer", prayer: "maghrib" }]);

    const pressed = at("18:01", TENTH);
    const shown = check(pressed, { day: TENTH, habits: habits(TENTH) });
    const state = snoozeNotification(shown.nextState, notificationKey(shown.due[0], pressed)!, pressed);
    expect(due("18:11", TENTH, state)).toEqual([iftar]);
  });

  it("still plays the adhan with iftar", () => {
    const [iftar] = check(at("18:00", TENTH), { day: TENTH, habits: habits(TENTH) }).due;
    expect(shouldPlayAdhan(iftar, timesOn(TENTH), at("18:00", TENTH))).toBe(true);
  });

  it("follows the saved setting", async () => {
    const coordinates = { latitude: 30.1317, longitude: 31.3382 };
    const { fajr } = computePrayerTimes(coordinates, at("12:00", TENTH), DEFAULT_SETTINGS.prayerTimesSettings);
    const run = async (settings: Partial<typeof DEFAULT_SETTINGS>) =>
      (
        await runNotificationCheck({
          getSettings: async () => ({ ...DEFAULT_SETTINGS, coordinates, ...settings }),
          getNotificationState: async () => undefined,
          setNotificationState: async () => {},
          notify: () => {},
          azkarCategories: [],
          now: new Date(fajr.getTime() - 20 * 60_000),
        })
      ).filter((d) => d.type === "suhoor");
    expect(await run({})).toEqual([]);
    expect(await run({ suhoorReminderMinutes: 30 })).toEqual([{ type: "suhoor", minutes: 20, confirm: false }]);
  });
});

describe("night prayer reminder", () => {
  const nights = (now: Date, options: { state?: NotificationState; on?: boolean; night?: HabitReminderOptions["night"] } = {}) => {
    const { state, on = true, night } = options;
    const result = check(now, { state, habits: habits(DAY, { nightPrayer: on, ...(night && { night }) }) });
    return { ...result, count: result.due.filter((d) => d.type === "night-prayer").length };
  };

  it("comes once, when the last third of the night begins", () => {
    expect(nights(at("01:19")).count).toBe(0);
    const first = nights(at("01:20"));
    expect(first.count).toBe(1);
    expect(nights(at("01:21"), { state: first.nextState }).count).toBe(0);
  });

  it("still comes when the app is first opened later in the night, but not from Fajr on", () => {
    expect(nights(at("04:59")).count).toBe(1);
    expect(nights(at("05:00")).count).toBe(0);
  });

  it("comes once for a night whose last third begins before midnight, and again the next night", () => {
    const early = { lastThird: at("23:40", "2026-09-14"), fajr: at("03:00") };
    const before = nights(at("23:40", "2026-09-14"), { night: early });
    expect(before.count).toBe(1);
    const after = nights(at("00:01"), { night: early, state: before.nextState });
    expect(after.count).toBe(0);
    const next = { lastThird: at("23:40"), fajr: at("03:00", "2026-09-16") };
    expect(nights(at("23:40"), { night: next, state: after.nextState }).count).toBe(1);
  });

  it("stays quiet when off, and isn't brought up by switching it on later that night", () => {
    const off = nights(at("01:20"), { on: false });
    expect(off.count).toBe(0);
    expect(nights(at("03:00"), { state: off.nextState }).count).toBe(0);
  });

  it("can be snoozed, but not past Fajr", () => {
    const snoozedAt = (time: string) => {
      const pressed = at(time);
      const state = snoozeNotification(nights(pressed).nextState, notificationKey({ type: "night-prayer" }, pressed)!, pressed);
      return nights(new Date(pressed.getTime() + SNOOZE_MINUTES * 60_000), { state }).count;
    };
    expect(snoozedAt("01:25")).toBe(1);
    expect(snoozedAt("04:55")).toBe(0);
  });
});

describe("the habit reminders' settings", () => {
  const coordinates = { latitude: 30.1317, longitude: 31.3382 };
  const times = (day: string) => computePrayerTimes(coordinates, at("12:00", day), DEFAULT_SETTINGS.prayerTimesSettings);
  const run = async (now: Date, settings: Partial<typeof DEFAULT_SETTINGS>) =>
    (
      await runNotificationCheck({
        getSettings: async () => ({ ...DEFAULT_SETTINGS, coordinates, ...settings }),
        getNotificationState: async () => undefined,
        setNotificationState: async () => {},
        notify: () => {},
        azkarCategories: [],
        now,
      })
    )
      .map((d) => d.type)
      .filter((type) => type === "weekly-fast" || type === "night-prayer");

  it("are both off by default, and followed when on", async () => {
    const evening = new Date(times("2026-09-13").maghrib.getTime() + 60 * 60_000);
    expect(await run(evening, {})).toEqual([]);
    expect(await run(evening, { weeklyFastReminder: true })).toEqual(["weekly-fast"]);
    const beforeFajr = new Date(times(DAY).fajr.getTime() - 60 * 60_000);
    expect(await run(beforeFajr, {})).toEqual([]);
    expect(await run(beforeFajr, { nightPrayerReminder: true })).toEqual(["night-prayer"]);
  });
});

describe("finish-your-azkar nudge", () => {
  const items = ["a", "b", "c"].map((id) => ({ id, arabic: id, repeatCount: id === "c" ? 3 : 1 }));
  const morning: AzkarCategory = { id: "27", name: "Morning azkar", trigger: "morning", items };
  const evening: AzkarCategory = { id: "27e", name: "Evening azkar", trigger: "evening", items };
  const sleep: AzkarCategory = { id: "28", name: "Sleep", trigger: "before-sleep", items };
  const lists = [morning, evening, sleep];
  const tallied = (id: string, counts: Record<string, number>, when: Date) => setCounts(emptyAzkarProgress(when), id, counts, when);
  const nudges = (now: Date, progress: AzkarProgressState, state?: NotificationState) => {
    const result = check(now, { azkar: { ...noAzkar, unfinished: unfinishedAzkar(lists, progress, now) }, state });
    return { ...result, due: result.due.filter((d) => d.type === "unfinished-azkar") };
  };

  it("comes once, half an hour after a started list was last touched", () => {
    const progress = tallied("27", { a: 1 }, at("08:00"));
    expect(nudges(at("08:29"), progress).due).toEqual([]);
    const first = nudges(at("08:30"), progress);
    expect(first.due).toEqual([{ type: "unfinished-azkar", category: morning, remaining: 2 }]);
    expect(nudges(at("08:31"), progress, first.nextState).due).toEqual([]);
    // Going back to it and leaving it again doesn't earn a second one.
    expect(nudges(at("10:30"), tallied("27", { a: 1, b: 1 }, at("09:00")), first.nextState).due).toEqual([]);
  });

  it("counts a dhikr that is only part-way through as still to say", () => {
    expect(nudges(at("08:30"), tallied("27", { c: 2 }, at("08:00"))).due).toMatchObject([{ remaining: 3 }]);
  });

  it("says nothing about a list that is finished, was never started, or isn't a morning or evening one", () => {
    expect(nudges(at("09:00"), tallied("27", { a: 1, b: 1, c: 3 }, at("08:00"))).due).toEqual([]);
    expect(nudges(at("09:00"), emptyAzkarProgress(at("09:00"))).due).toEqual([]);
    expect(nudges(at("16:30"), tallied("28", { a: 1 }, at("08:00"))).due).toEqual([]);
  });

  it("keeps the morning list to before Dhuhr and the evening one to between Asr and Isha", () => {
    expect(nudges(at("11:59"), tallied("27", { a: 1 }, at("08:00"))).due).toHaveLength(1);
    expect(nudges(at("12:00"), tallied("27", { a: 1 }, at("08:00"))).due).toEqual([]);
    const eveningStarted = tallied("27e", { a: 1 }, at("14:00"));
    expect(nudges(at("15:29"), eveningStarted).due).toEqual([]);
    expect(nudges(at("15:30"), eveningStarted).due).toMatchObject([{ category: { id: "27e" } }]);
    expect(nudges(at("19:30"), eveningStarted).due).toEqual([]);
  });

  it("can be snoozed, but not once the list is finished or being said again", () => {
    const pressed = at("08:32");
    const progress = tallied("27", { a: 1 }, at("08:00"));
    const shown = nudges(pressed, progress);
    const state = snoozeNotification(shown.nextState, notificationKey(shown.due[0], pressed)!, pressed);
    expect(nudges(at("08:42"), progress, state).due).toHaveLength(1);
    expect(nudges(at("08:42"), tallied("27", { a: 1, b: 1, c: 3 }, at("08:35")), state).due).toEqual([]);
    expect(nudges(at("08:42"), tallied("27", { a: 1, b: 1 }, at("08:40")), state).due).toEqual([]);
  });

  it("reads state saved before it existed", () => {
    const { nudgedAzkar: _omitted, ...older } = initialNotificationState(DAY);
    expect(nudges(at("08:30"), tallied("27", { a: 1 }, at("08:00")), older as NotificationState).due).toHaveLength(1);
  });

  it("follows the saved settings and the saved tallies", async () => {
    const coordinates = { latitude: 30.1317, longitude: 31.3382 };
    // An hour before the real Dhuhr, on a list left alone for 40 minutes.
    const dhuhr = computePrayerTimes(coordinates, at("12:00"), DEFAULT_SETTINGS.prayerTimesSettings).dhuhr;
    const now = new Date(dhuhr.getTime() - 60 * 60_000);
    const saved = tallied("27", { a: 1 }, new Date(now.getTime() - 40 * 60_000));
    const run = async (settings: Partial<typeof DEFAULT_SETTINGS>, getAzkarProgress?: () => Promise<unknown>) =>
      (
        await runNotificationCheck({
          getSettings: async () => ({ ...DEFAULT_SETTINGS, coordinates, ...settings }),
          getNotificationState: async () => undefined,
          setNotificationState: async () => {},
          notify: () => {},
          azkarCategories: lists,
          getAzkarProgress,
          now,
        })
      ).filter((d) => d.type === "unfinished-azkar").length;

    expect(await run({}, async () => saved)).toBe(1);
    expect(await run({ finishAzkarNudge: false }, async () => saved)).toBe(0);
    expect(await run({ azkarSchedules: [{ categoryId: "27", trigger: "morning", muted: true }] }, async () => saved)).toBe(0);
    expect(await run({}, async () => undefined)).toBe(0);
    expect(await run({})).toBe(0);
  });
});

describe("adhan sound", () => {
  const coordinates = { latitude: 30.1317, longitude: 31.3382 };
  const times = computePrayerTimes(coordinates, at("12:00"), DEFAULT_SETTINGS.prayerTimesSettings);
  /** Which prayers' adhan one check plays, `minutesLate` after a prayer's real time. */
  async function played(
    prayer: "fajr" | "dhuhr" | "asr" | "maghrib" | "isha",
    minutesLate = 0,
    settings: Partial<typeof DEFAULT_SETTINGS> = { adhanSound: true },
    state?: NotificationState,
    hasFajrAdhan?: () => Promise<boolean>
  ) {
    const heard: string[] = [];
    let saved = state;
    const now = new Date(times[prayer].getTime() + minutesLate * 60_000);
    await runNotificationCheck({
      getSettings: async () => ({ ...DEFAULT_SETTINGS, coordinates, ...settings }),
      getNotificationState: async () => saved,
      setNotificationState: async (next) => {
        saved = next;
      },
      notify: () => {},
      playAdhan: (p) => heard.push(p),
      hasFajrAdhan,
      azkarCategories: [],
      now,
    });
    return { heard, state: saved!, now };
  }

  it("plays for the four prayers, once each, and not for Fajr, which our recording is not for", async () => {
    for (const prayer of ADHAN_PRAYERS) {
      const first = await played(prayer);
      expect(first.heard).toEqual([prayer]);
      expect((await played(prayer, 1, { adhanSound: true }, first.state)).heard).toEqual([]);
    }
    expect(ADHAN_PRAYERS).not.toContain("fajr");
    expect((await played("fajr")).heard).toEqual([]);
  });

  it("plays for Fajr when there is an adhan meant for it, under the same rules", async () => {
    const on = { adhanSound: true };
    const has = async () => true;
    expect((await played("fajr", 0, on, undefined, has)).heard).toEqual(["fajr"]);
    expect((await played("fajr", 4, on, undefined, has)).heard).toEqual([]);
    expect((await played("fajr", 0, {}, undefined, has)).heard).toEqual([]);
    expect((await played("fajr", 0, on, undefined, async () => false)).heard).toEqual([]);
    expect((await played("asr", 0, on, undefined, has)).heard).toEqual(["asr"]);
  });

  it("is off by default, and off for a prayer whose on-time notification is off", async () => {
    expect((await played("asr", 0, {})).heard).toEqual([]);
    const reminders: PrayerReminders = { asr: { atTime: false, azkarAfter: true, minutesBefore: 0 } };
    expect((await played("asr", 0, { adhanSound: true, prayerReminders: reminders })).heard).toEqual([]);
  });

  it("stays silent when the app is opened late, though the notification still comes", async () => {
    expect((await played("asr", 3)).heard).toEqual(["asr"]);
    expect((await played("asr", 4)).heard).toEqual([]);
  });

  it("doesn't play again when the prayer's reminder was snoozed", async () => {
    const first = await played("asr");
    const snoozed = snoozeNotification(first.state, "prayer:asr", first.now);
    expect((await played("asr", SNOOZE_MINUTES, { adhanSound: true }, snoozed)).heard).toEqual([]);
  });
});

describe("snooze", () => {
  /** State in which everything up to `now` was already handled, so only a snooze can be due. */
  const handled = (now: Date, day = DAY) => check(now, { azkar, day }).nextState;
  const later = (date: Date, minutes = SNOOZE_MINUTES) => new Date(date.getTime() + minutes * 60_000);

  function snoozeAndCheck(notification: DueNotification, pressed: Date, options: { shown?: Date; schedule?: ScheduledAzkar } = {}) {
    const key = notificationKey(notification, options.shown ?? pressed)!;
    const state = snoozeNotification(handled(pressed), key, pressed);
    return check(later(pressed), { azkar: options.schedule ?? azkar, state }).due;
  }

  it("shows the same notification again after the snooze, once", () => {
    const pressed = at("12:02");
    const state = snoozeNotification(handled(pressed), notificationKey({ type: "prayer", prayer: "dhuhr" }, pressed)!, pressed);
    expect(check(later(pressed, SNOOZE_MINUTES - 1), { azkar, state }).due).toEqual([]);
    const again = check(later(pressed), { azkar, state });
    expect(again.due).toEqual([{ type: "prayer", prayer: "dhuhr" }]);
    expect(check(later(pressed, SNOOZE_MINUTES + 1), { azkar, state: again.nextState }).due).toEqual([]);
  });

  it("brings back azkar with their categories, looked up afresh", () => {
    expect(snoozeAndCheck({ type: "post-salah-azkar", prayer: "asr", categories: [] }, at("15:35"))).toEqual([
      { type: "post-salah-azkar", prayer: "asr", categories: azkar.byTrigger["post-salah"] },
    ]);
    expect(snoozeAndCheck({ type: "azkar-reminder", slot: "night", categories: [] }, at("20:35"))).toEqual([
      { type: "azkar-reminder", slot: "night", categories: azkar.byTrigger["before-sleep"] },
    ]);
    const custom: DueNotification = { type: "custom-azkar", category: category("96"), time: "14:30" };
    expect(snoozeAndCheck(custom, at("14:31"))).toEqual([custom]);
  });

  it("stays quiet about azkar muted since", () => {
    expect(snoozeAndCheck({ type: "azkar-reminder", slot: "night", categories: [] }, at("20:35"), { schedule: noAzkar })).toEqual([]);
  });

  it("doesn't announce a prayer whose time has gone", () => {
    expect(snoozeAndCheck({ type: "prayer", prayer: "dhuhr" }, at("16:30"))).toEqual([]);
    expect(snoozeAndCheck({ type: "prayer", prayer: "fajr" }, at("06:15"))).toEqual([]);
  });

  it("survives midnight, when the rest of the day's state is reset", () => {
    const pressed = at("23:55");
    const nextDay = "2026-09-16";
    let state = snoozeNotification(handled(pressed), "slot:night", pressed);
    state = snoozeNotification(state, "prayer:isha", pressed);
    const { due, nextState } = check(at("00:05", nextDay), { azkar, state, day: nextDay });
    expect(due.map((d) => d.type)).toEqual(["azkar-reminder", "prayer"]);
    expect(nextState).toEqual(initialNotificationState(nextDay));
  });

  it("repeats 'tomorrow' and 'in 30 days' only on the day they were said", () => {
    const eve: DueNotification = { type: "observance", observance: "ashura", when: "tomorrow" };
    const countdown: DueNotification = { type: "ramadan-countdown", daysAway: 30 };
    expect(snoozeAndCheck(eve, at("18:10"))).toEqual([eve]);
    expect(snoozeAndCheck(countdown, at("05:10"))).toEqual([countdown]);
    // Left in the tray since yesterday, snoozed today.
    expect(snoozeAndCheck(eve, at("09:00"), { shown: at("18:00", "2026-09-14") })).toEqual([]);
    expect(snoozeAndCheck(countdown, at("09:00"), { shown: at("05:00", "2026-09-14") })).toEqual([]);
  });

  it("moves rather than doubles when snoozed twice, and leaves the given state alone", () => {
    const first = snoozeNotification(undefined, "prayer:dhuhr", at("12:01"));
    const second = snoozeNotification(first, "prayer:dhuhr", at("12:05"));
    expect(first.snoozed).toHaveLength(1);
    expect(second.snoozed).toEqual([{ key: "prayer:dhuhr", at: at("12:15").getTime() }]);
    expect(first.snoozed[0].at).toBe(at("12:11").getTime());
  });

  it("drops a snooze missed by more than half an hour", () => {
    const state = snoozeNotification(handled(at("12:02")), "prayer:dhuhr", at("12:02"));
    const { due, nextState } = check(at("13:00"), { azkar, state });
    expect(due).toEqual([]);
    expect(nextState.snoozed).toEqual([]);
  });

  it("ignores a key it doesn't know — it can arrive in the page's address", () => {
    for (const key of ["", "nonsense", "prayer:", "slot:noon", "custom:none", `observance:${DAY}:tomorrow:toString`, `countdown:${DAY}:x`]) {
      const state = snoozeNotification(handled(at("12:02")), key, at("12:02"));
      expect(check(at("12:12"), { azkar, state }).due, key).toEqual([]);
    }
  });

  it("isn't offered on an early reminder", () => {
    expect(notificationKey({ type: "prayer-soon", prayer: "asr", minutes: 10 }, at("15:20"))).toBeUndefined();
  });
});

describe("runNotificationCheck", () => {
  it("applies the saved per-prayer settings", async () => {
    // Every minute of one day in Cairo: with only an early Dhuhr reminder on, that is all that's shown.
    const off = { atTime: false, azkarAfter: false, minutesBefore: 0 };
    let state: NotificationState | undefined;
    const shown: DueNotification[] = [];
    for (let minute = 0; minute < 24 * 60; minute++) {
      await runNotificationCheck({
        getSettings: async () => ({
          ...DEFAULT_SETTINGS,
          coordinates: { latitude: 30.1317, longitude: 31.3382 },
          observanceReminders: false,
          prayerReminders: { fajr: off, dhuhr: { ...off, minutesBefore: 10 }, asr: off, maghrib: off, isha: off },
        }),
        getNotificationState: async () => state,
        setNotificationState: async (next) => {
          state = next;
        },
        notify: (n) => shown.push(n),
        azkarCategories: [],
        now: new Date(at("00:00").getTime() + minute * 60_000),
      });
    }
    expect(shown).toEqual([{ type: "prayer-soon", prayer: "dhuhr", minutes: 10 }]);
  });
});
