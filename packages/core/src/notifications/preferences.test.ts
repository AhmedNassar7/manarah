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
  SNOOZE_MINUTES,
  snoozeNotification,
  type DueNotification,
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
  options: { reminders?: PrayerReminders; state?: NotificationState; azkar?: ScheduledAzkar; day?: string; muted?: string[]; friday?: boolean } = {}
) {
  const day = options.day ?? DAY;
  return computeDueNotifications(
    now,
    timesOn(day),
    options.azkar ?? noAzkar,
    options.state ?? initialNotificationState(day),
    options.muted ? { adjustment: 0, muted: options.muted } : undefined,
    options.reminders,
    options.friday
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
