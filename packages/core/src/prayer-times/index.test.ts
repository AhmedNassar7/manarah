import { describe, expect, it } from "vitest";
import { hijriToGregorian } from "../hijri/index.js";
import { computePrayerTimes, currentNight, nextPrayer, prayerProgress, type CalculationMethodId, type DailyPrayerTimes } from "./index.js";

const cairo = { latitude: 30.0444, longitude: 31.2357 };
const date = new Date("2026-06-15T00:00:00");

function timesOn(dateStr: string): DailyPrayerTimes {
  return {
    fajr: new Date(`${dateStr}T05:00:00`),
    sunrise: new Date(`${dateStr}T06:20:00`),
    dhuhr: new Date(`${dateStr}T12:00:00`),
    asr: new Date(`${dateStr}T15:30:00`),
    maghrib: new Date(`${dateStr}T18:00:00`),
    isha: new Date(`${dateStr}T19:30:00`),
  };
}

describe("Umm al-Qura's Isha in Ramadan", () => {
  const isha = (hijri: { month: number; day: number }, method: CalculationMethodId = "UmmAlQura", adjustment = 0) => {
    const civil = hijriToGregorian({ year: 1448, ...hijri });
    const day = new Date(civil.getUTCFullYear(), civil.getUTCMonth(), civil.getUTCDate(), 12);
    const times = computePrayerTimes(cairo, day, { method, asrSchool: "Standard" }, adjustment);
    return Math.round((times.isha.getTime() - times.maghrib.getTime()) / 60_000);
  };

  it("is two hours after Maghrib for the whole month, and an hour and a half on every other day", () => {
    expect([1, 15, 30].map((day) => isha({ month: 9, day }))).toEqual([120, 120, 120]);
    expect(isha({ month: 8, day: 29 })).toBe(90);
    expect(isha({ month: 10, day: 1 })).toBe(90);
  });

  it("follows the Hijri adjustment", () => {
    expect(isha({ month: 8, day: 29 }, "UmmAlQura", 1)).toBe(120);
    expect(isha({ month: 9, day: 1 }, "UmmAlQura", -1)).toBe(90);
  });

  it("changes nothing for the other methods", () => {
    for (const method of ["Egyptian", "Qatar", "MuslimWorldLeague"] as const) {
      const [before, first] = [isha({ month: 8, day: 29 }, method), isha({ month: 9, day: 1 }, method)];
      expect(Math.abs(first - before), method).toBeLessThanOrEqual(1);
    }
  });
});

describe("currentNight", () => {
  const settings = { method: "UmmAlQura", asrSchool: "Standard" } as const;
  const on = (day: number) => computePrayerTimes(cairo, new Date(2026, 5, day, 12), settings);

  it("begins the last third two thirds of the way from Maghrib to the next Fajr", () => {
    const { lastThird, fajr } = currentNight(cairo, new Date(on(15).maghrib.getTime() + 60_000), settings);
    expect(fajr).toEqual(on(16).fajr);
    const night = fajr.getTime() - on(15).maghrib.getTime();
    expect((lastThird.getTime() - on(15).maghrib.getTime()) / night).toBeCloseTo(2 / 3, 5);
  });

  it("is one and the same night from Maghrib, through midnight, until Fajr", () => {
    const atMaghrib = currentNight(cairo, on(15).maghrib, settings);
    const beforeFajr = currentNight(cairo, new Date(on(16).fajr.getTime() - 1), settings);
    expect(beforeFajr).toEqual(atMaghrib);
    expect(currentNight(cairo, on(16).fajr, settings).fajr).toEqual(on(17).fajr);
  });
});

describe("computePrayerTimes", () => {
  it("returns the five daily prayers plus sunrise in chronological order", () => {
    const times = computePrayerTimes(cairo, date, { method: "UmmAlQura", asrSchool: "Standard" });
    const order = [times.fajr, times.sunrise, times.dhuhr, times.asr, times.maghrib, times.isha];
    for (let i = 1; i < order.length; i++) {
      expect(order[i].getTime()).toBeGreaterThan(order[i - 1].getTime());
    }
  });

  it("gives a later Asr for the Hanafi school than the Standard (Shafi) school, same day/location", () => {
    const standard = computePrayerTimes(cairo, date, { method: "UmmAlQura", asrSchool: "Standard" });
    const hanafi = computePrayerTimes(cairo, date, { method: "UmmAlQura", asrSchool: "Hanafi" });
    expect(hanafi.asr.getTime()).toBeGreaterThan(standard.asr.getTime());
  });

  it("produces different Fajr times for different locations on the same day", () => {
    const jakarta = { latitude: -6.2088, longitude: 106.8456 };
    const cairoTimes = computePrayerTimes(cairo, date, { method: "MuslimWorldLeague", asrSchool: "Standard" });
    const jakartaTimes = computePrayerTimes(jakarta, date, { method: "MuslimWorldLeague", asrSchool: "Standard" });
    expect(cairoTimes.fajr.getTime()).not.toBe(jakartaTimes.fajr.getTime());
  });

  it("accepts every documented calculation method without throwing", () => {
    const methods: CalculationMethodId[] = [
      "MuslimWorldLeague",
      "Egyptian",
      "Karachi",
      "UmmAlQura",
      "Dubai",
      "MoonsightingCommittee",
      "NorthAmerica",
      "Kuwait",
      "Qatar",
      "Singapore",
      "Tehran",
      "Turkey",
    ];
    for (const method of methods) {
      expect(() => computePrayerTimes(cairo, date, { method, asrSchool: "Standard" })).not.toThrow();
    }
  });
});

describe("nextPrayer", () => {
  it("finds the next upcoming waypoint, including sunrise", () => {
    const times = timesOn("2026-09-15");
    expect(nextPrayer(times, new Date("2026-09-15T05:30:00"))).toEqual({ name: "Sunrise", at: times.sunrise });
    expect(nextPrayer(times, new Date("2026-09-15T04:00:00"))).toEqual({ name: "Fajr", at: times.fajr });
  });

  it("returns null once every waypoint for the day has passed", () => {
    const times = timesOn("2026-09-15");
    expect(nextPrayer(times, new Date("2026-09-15T23:00:00"))).toBeNull();
  });

  it("returns the very next waypoint exactly at a boundary instant", () => {
    const times = timesOn("2026-09-15");
    expect(nextPrayer(times, times.dhuhr)).toEqual({ name: "Asr", at: times.asr });
  });
});

describe("prayerProgress", () => {
  const times = timesOn("2026-11-05");
  const tomorrowsFajr = new Date("2026-11-06T05:01:00");

  it("is inside a period, with its start, end and how far through it we are", () => {
    // Dhuhr 12:00 -> Asr 15:30 is 210 minutes; 13:45 is 105 minutes in = half way.
    const progress = prayerProgress(times, tomorrowsFajr, new Date("2026-11-05T13:45:00"))!;
    expect(progress.current).toBe("Dhuhr");
    expect(progress.next).toEqual({ name: "Asr", at: times.asr });
    expect(progress.startedAt).toEqual(times.dhuhr);
    expect(progress.fraction).toBeCloseTo(0.5, 5);
  });

  it("treats sunrise as a waypoint: Fajr ends at sunrise", () => {
    const progress = prayerProgress(times, tomorrowsFajr, new Date("2026-11-05T05:30:00"))!;
    expect(progress.current).toBe("Fajr");
    expect(progress.next.name).toBe("Sunrise");
  });

  it("is 0 at the instant a period begins", () => {
    expect(prayerProgress(times, tomorrowsFajr, times.asr)!.fraction).toBe(0);
    expect(prayerProgress(times, tomorrowsFajr, times.asr)!.current).toBe("Asr");
  });

  it("runs from Isha to tomorrow's Fajr once Isha has begun", () => {
    const progress = prayerProgress(times, tomorrowsFajr, new Date("2026-11-05T23:00:00"))!;
    expect(progress.current).toBe("Isha");
    expect(progress.next).toEqual({ name: "Fajr", at: tomorrowsFajr });
    expect(progress.fraction).toBeGreaterThan(0.2);
    expect(progress.fraction).toBeLessThan(0.5);
  });

  it("is still last night's Isha before today's Fajr, started about a day before today's Isha", () => {
    const progress = prayerProgress(times, tomorrowsFajr, new Date("2026-11-05T03:00:00"))!;
    expect(progress.current).toBe("Isha");
    expect(progress.next.name).toBe("Fajr");
    expect(progress.startedAt.getTime()).toBe(times.isha.getTime() - 86_400_000);
    expect(progress.fraction).toBeGreaterThan(0.5);
    expect(progress.fraction).toBeLessThan(1);
  });

  it("has nothing to measure towards after Isha when tomorrow's Fajr isn't known", () => {
    expect(prayerProgress(times, undefined, new Date("2026-11-05T23:00:00"))).toBeNull();
  });

  it("always stays within 0 to 1", () => {
    for (let h = 0; h < 24; h++) {
      const p = prayerProgress(times, tomorrowsFajr, new Date(`2026-11-05T${String(h).padStart(2, "0")}:15:00`))!;
      expect(p.fraction).toBeGreaterThanOrEqual(0);
      expect(p.fraction).toBeLessThanOrEqual(1);
    }
  });
});

