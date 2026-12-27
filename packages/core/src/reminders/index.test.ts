import { describe, expect, it } from "vitest";
import { withDefaultSettings } from "../settings/index.js";
import {
  DEFAULT_PRAYER_REMINDER,
  prayerReminderFor,
  REMINDER_LEAD_MINUTES,
  setObservanceMuted,
  setPrayerReminder,
  type PrayerReminders,
} from "./index.js";

describe("prayerReminderFor", () => {
  it("defaults to the behaviour from before these settings existed", () => {
    expect(prayerReminderFor(undefined, "fajr")).toEqual({ atTime: true, azkarAfter: true, minutesBefore: 0 });
    expect(prayerReminderFor(withDefaultSettings({ language: "ar" }).prayerReminders, "isha")).toEqual(DEFAULT_PRAYER_REMINDER);
  });

  it("replaces invalid stored values with the defaults", () => {
    const bad = { asr: { atTime: "no", minutesBefore: 9999 }, dhuhr: null } as unknown as PrayerReminders;
    expect(prayerReminderFor(bad, "asr")).toEqual(DEFAULT_PRAYER_REMINDER);
    expect(prayerReminderFor(bad, "dhuhr")).toEqual(DEFAULT_PRAYER_REMINDER);
  });

  it("offers off as the first lead time, then only longer ones", () => {
    expect(REMINDER_LEAD_MINUTES[0]).toBe(0);
    expect([...REMINDER_LEAD_MINUTES].sort((a, b) => a - b)).toEqual(REMINDER_LEAD_MINUTES);
  });
});

describe("setPrayerReminder", () => {
  it("changes one prayer without touching the others or the input", () => {
    const before: PrayerReminders = { asr: { atTime: true, azkarAfter: true, minutesBefore: 10 } };
    const after = setPrayerReminder(before, "fajr", { atTime: false });
    expect(after).toEqual({ ...before, fajr: { atTime: false, azkarAfter: true, minutesBefore: 0 } });
    expect(before).not.toHaveProperty("fajr");
  });

  it("drops an entry that is back at the defaults", () => {
    const changed = setPrayerReminder({}, "fajr", { minutesBefore: 15 });
    expect(setPrayerReminder(changed, "fajr", { minutesBefore: 0 })).toEqual({});
  });
});

describe("setObservanceMuted", () => {
  it("adds once and removes", () => {
    expect(setObservanceMuted(["ashura"], "ashura", true)).toEqual(["ashura"]);
    expect(setObservanceMuted(["ashura"], "tasua", true)).toEqual(["ashura", "tasua"]);
    expect(setObservanceMuted(["ashura", "tasua"], "ashura", false)).toEqual(["tasua"]);
  });
});
