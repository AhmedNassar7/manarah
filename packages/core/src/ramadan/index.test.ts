import { describe, expect, it } from "vitest";
import { hijriToGregorian } from "../hijri/index.js";
import { ramadanTimetable } from "./index.js";

const cairo = { latitude: 30.0444, longitude: 31.2357 };
const settings = { method: "Egyptian", asrSchool: "Standard" } as const;
const civil = (year: number, month: number, day: number) => hijriToGregorian({ year, month, day });
const timetable = (today: Date, adjustment = 0) => ramadanTimetable(cairo, today, settings, adjustment);

describe("ramadanTimetable", () => {
  it("lists 30 consecutive days from the first of Ramadan", () => {
    const { year, days } = timetable(civil(1448, 7, 17));
    expect(year).toBe(1448);
    expect(days.map((d) => d.day)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    expect(days[0].date).toEqual(civil(1448, 9, 1));
    for (let i = 1; i < days.length; i++) expect(days[i].date.getTime() - days[i - 1].date.getTime()).toBe(86_400_000);
  });

  it("gives each day its own times, on its own date", () => {
    for (const { date, times } of timetable(civil(1448, 9, 1)).days) {
      for (const at of [times.fajr, times.maghrib]) {
        expect([at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()]).toEqual([
          date.getUTCFullYear(),
          date.getUTCMonth(),
          date.getUTCDate(),
        ]);
      }
      expect(times.fajr < times.maghrib).toBe(true);
    }
  });

  it("shows this Ramadan until it ends, and the next from Eid on", () => {
    expect(timetable(civil(1448, 9, 1)).year).toBe(1448);
    expect(timetable(civil(1448, 9, 30)).year).toBe(1448);
    expect(timetable(civil(1448, 10, 1)).year).toBe(1449);
    expect(timetable(civil(1448, 12, 29)).year).toBe(1449);
    expect(timetable(civil(1449, 1, 1)).year).toBe(1449);
  });

  it("begins a day earlier for each day the Hijri date is moved on", () => {
    const first = (adjustment: number) => timetable(civil(1448, 7, 17), adjustment).days[0].date.getTime();
    expect(first(0) - first(1)).toBe(86_400_000);
    expect(first(-2) - first(0)).toBe(2 * 86_400_000);
  });
});
