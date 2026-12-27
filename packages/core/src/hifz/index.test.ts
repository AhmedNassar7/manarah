import { describe, expect, it } from "vitest";
import type { VerseLocation } from "../quran-data/index.js";
import {
  addHifzParts,
  buildHifzParts,
  daysUntilDue,
  DEFAULT_HIFZ_PER_DAY,
  emptyHifz,
  gradeHifzPart,
  hifzIntervals,
  hifzStrength,
  hifzSummary,
  hifzToday,
  normalizeHifz,
  removeHifzPart,
  type HifzPart,
  type HifzState,
} from "./index.js";

const day = (n: number) => new Date(Date.UTC(2026, 0, 1 + n)).toISOString().slice(0, 10);
const TODAY = day(0);

/** `count` one-part pages, "2:1" on page 2, "2:2" on page 3, … */
const pages = (count: number): HifzPart[] =>
  Array.from({ length: count }, (_, i) => ({ id: `2:${i + 1}`, surah: 2, fromAyah: i + 1, toAyah: i + 1, page: i + 2, juz: 1 }));

const memorized = (parts: HifzPart[], perDay = 5): HifzState => ({ ...addHifzParts(emptyHifz(), parts.map((p) => p.id), TODAY), perDay });

/** The three short surahs of the last page. */
const LAST_PAGE: HifzPart[] = [112, 113, 114].map((surah) => ({ id: `${surah}:1`, surah, fromAyah: 1, toAyah: 4, page: 604, juz: 30 }));

describe("buildHifzParts", () => {
  it("divides at each new page, surah and juz'", () => {
    const at = (surah: number, ayah: number, page: number, juz: number) => ({ surah, ayah, page, juz }) as VerseLocation;
    const parts = buildHifzParts([at(1, 1, 1, 1), at(1, 2, 1, 1), at(2, 1, 2, 1), at(2, 2, 2, 1), at(2, 3, 3, 1), at(2, 4, 3, 2), at(3, 1, 3, 2)]);
    expect(parts.map((p) => [p.id, p.toAyah])).toEqual([
      ["1:1", 2],
      ["2:1", 2],
      ["2:3", 3],
      ["2:4", 4],
      ["3:1", 1],
    ]);
  });
});

describe("what is memorized", () => {
  it("adding again keeps the history; removing forgets it", () => {
    const parts = pages(2);
    let state = gradeHifzPart(memorized(parts), parts, "2:1", "smooth", TODAY);
    state = addHifzParts(state, ["2:1", "2:2"], day(3));
    expect(state.parts["2:1"]).toEqual({ added: TODAY, review: { on: TODAY, grade: "smooth", interval: 7 } });
    expect(removeHifzPart(state, "2:1").parts).toEqual({ "2:2": { added: TODAY } });
  });

  it("counts pages once however many surahs share them, and how long one round takes", () => {
    const parts = [...pages(10), ...LAST_PAGE];
    expect(hifzSummary(memorized(parts, 3), parts)).toEqual({ parts: 13, pages: 11, roundDays: 4 });
  });

  it("ignores saved ids that are not parts", () => {
    const parts = pages(1);
    const state = addHifzParts(memorized(parts), ["99:99"], TODAY);
    expect(hifzSummary(state, parts).parts).toBe(1);
    expect(hifzToday(state, parts, TODAY).queue).toHaveLength(1);
  });
});

describe("when a part comes back", () => {
  const parts = pages(1);
  const run = (steps: Array<[number, "weak" | "mistakes" | "smooth"]>) =>
    steps.reduce((state, [on, grade]) => gradeHifzPart(state, parts, "2:1", grade, day(on)), memorized(parts));
  const interval = (state: HifzState) => state.parts["2:1"].review?.interval;

  it("weak tomorrow, a few mistakes in three days, smooth in a week", () => {
    expect(hifzIntervals(memorized(parts), parts, "2:1", TODAY)).toEqual({ weak: 1, mistakes: 3, smooth: 7 });
  });

  it("rests twice as long each time it is smooth, up to a month", () => {
    expect(interval(run([[0, "smooth"], [7, "smooth"]]))).toBe(14);
    expect(interval(run([[0, "smooth"], [7, "smooth"], [21, "smooth"]]))).toBe(28);
    expect(interval(run([[0, "smooth"], [7, "smooth"], [21, "smooth"], [49, "smooth"]]))).toBe(30);
  });

  it("starts over when weak, and halves the rest after a few mistakes", () => {
    const firm: Array<[number, "smooth"]> = [[0, "smooth"], [7, "smooth"]];
    expect(interval(run([...firm, [21, "weak"]]))).toBe(1);
    expect(interval(run([...firm, [21, "mistakes"]]))).toBe(7);
    expect(interval(run([[0, "weak"], [1, "mistakes"]]))).toBe(2);
  });

  it("after a weak day, smooth always earns more rest than a few mistakes", () => {
    expect(hifzIntervals(run([[0, "weak"]]), parts, "2:1", day(1))).toEqual({ weak: 1, mistakes: 2, smooth: 3 });
  });

  it("gives a late review its full credit, and an early one none", () => {
    expect(interval(run([[0, "smooth"], [12, "smooth"]]))).toBe(24);
    expect(interval(run([[0, "smooth"], [1, "smooth"]]))).toBe(7);
    expect(interval(run([[0, "weak"], [0, "smooth"]]))).toBe(1);
  });

  it("lets parts rest longer than a month only when a month's worth of days can't hold them all", () => {
    const many = pages(200);
    let state = memorized(many, 2);
    state = { ...state, parts: { ...state.parts, "2:1": { added: TODAY, review: { on: TODAY, grade: "smooth", interval: 80 } } } };
    expect(hifzIntervals(state, many, "2:1", day(80)).smooth).toBe(100);
  });

  it("counts whole days across a clock change and the end of the year", () => {
    const record = { added: "2026-10-01", review: { on: "2026-10-20", grade: "smooth" as const, interval: 14 } };
    expect(daysUntilDue(record, "2026-10-31")).toBe(3);
    expect(daysUntilDue({ ...record, review: { ...record.review, on: "2026-12-30" } }, "2027-01-02")).toBe(11);
  });

  it("treats a review dated in the future (a wrong clock) as due", () => {
    expect(daysUntilDue({ added: TODAY, review: { on: day(400), grade: "smooth", interval: 30 } }, TODAY)).toBe(0);
  });

  it("names how firm a part is", () => {
    const strength = (grade: "weak" | "mistakes" | "smooth", interval: number) => hifzStrength({ added: TODAY, review: { on: TODAY, grade, interval } });
    expect(hifzStrength({ added: TODAY })).toBe("new");
    expect(strength("weak", 1)).toBe("weak");
    expect(strength("smooth", 7)).toBe("settling");
    expect(strength("mistakes", 14)).toBe("firm");
  });
});

describe("today's plan", () => {
  it("takes the day's amount in mushaf order at first, and says what waits", () => {
    const parts = pages(12);
    const plan = hifzToday(memorized(parts), parts, TODAY);
    expect(plan.queue.map((p) => p.page)).toEqual([2, 3, 4, 5, 6]);
    expect(plan).toMatchObject({ totalPages: 5, donePages: 0, waitingPages: 7 });
  });

  it("does not refill as pages are finished: done is done until tomorrow", () => {
    const parts = pages(12);
    let state = memorized(parts, 2);
    for (const id of ["2:1", "2:2"]) state = gradeHifzPart(state, parts, id, "weak", TODAY);
    expect(hifzToday(state, parts, TODAY)).toEqual({ queue: [], totalPages: 2, donePages: 2, waitingPages: 10 });
    expect(hifzToday(state, parts, TODAY, 1).queue.map((p) => p.id)).toEqual(["2:3"]);
    expect(hifzToday(state, parts, day(1)).queue.map((p) => p.id)).toEqual(["2:1", "2:2"]); // the weak ones first
  });

  it("keeps surahs that share a page together, as one page", () => {
    const parts = [...pages(1), ...LAST_PAGE];
    let state = memorized(parts, 2);
    expect(hifzToday(state, parts, TODAY)).toMatchObject({ totalPages: 2, waitingPages: 0 });
    state = gradeHifzPart(state, parts, "113:1", "smooth", TODAY);
    const plan = hifzToday({ ...state, perDay: 1 }, parts, TODAY);
    expect(plan.queue.map((p) => p.id)).toEqual(["112:1", "114:1"]);
    expect(plan).toMatchObject({ totalPages: 1, donePages: 0, waitingPages: 1 });
  });

  it("puts a weak page a day late before a firm one a day late", () => {
    const parts = pages(2);
    const state: HifzState = {
      perDay: 1,
      parts: {
        "2:1": { added: TODAY, review: { on: day(0), grade: "smooth", interval: 28 } },
        "2:2": { added: TODAY, review: { on: day(27), grade: "weak", interval: 1 } },
      },
    };
    expect(hifzToday(state, parts, day(29)).queue.map((p) => p.id)).toEqual(["2:2"]);
  });

  it.each([
    ["all smooth", () => "smooth" as const],
    ["one in ten weak, two in ten with mistakes", (n: number) => (n % 10 === 0 ? ("weak" as const) : n % 10 < 3 ? ("mistakes" as const) : ("smooth" as const))],
  ])("never leaves a page waiting for ever when there is far too much for the day (%s)", (_, gradeOf) => {
    const parts = pages(120);
    let state = memorized(parts, 1); // one round takes 120 days
    const lastSeen = new Map<string, number>();
    let n = 0;
    const DAYS = 900;
    for (let d = 0; d < DAYS; d++) {
      for (const part of hifzToday(state, parts, day(d)).queue) {
        state = gradeHifzPart(state, parts, part.id, gradeOf(n++), day(d));
        lastSeen.set(part.id, d);
      }
    }
    expect(lastSeen.size).toBe(120);
    expect(DAYS - Math.min(...lastSeen.values())).toBeLessThan(365);
  });
});

describe("normalizeHifz", () => {
  it("starts empty from anything that is not a plan", () => {
    for (const value of [undefined, null, 3, "x", []]) expect(normalizeHifz(value)).toEqual({ perDay: DEFAULT_HIFZ_PER_DAY, parts: {} });
  });

  it("keeps a real plan exactly, through JSON", () => {
    const parts = pages(3);
    const state = gradeHifzPart(memorized(parts, 10), parts, "2:2", "mistakes", TODAY);
    expect(normalizeHifz(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });

  it("drops what is malformed and keeps the rest", () => {
    const review = { on: TODAY, grade: "smooth", interval: 7 };
    expect(
      normalizeHifz({
        perDay: 4,
        parts: {
          "2:1": { added: TODAY, review },
          "2:2": { added: TODAY, review: { ...review, grade: "perfect" } },
          "2:3": { added: TODAY, review: { ...review, interval: -1 } },
          "2:4": { added: "2026-02-31" },
          constructor: { added: TODAY },
          "2:5": 7,
        },
      }),
    ).toEqual({ perDay: DEFAULT_HIFZ_PER_DAY, parts: { "2:1": { added: TODAY, review }, "2:2": { added: TODAY }, "2:3": { added: TODAY } } });
  });
});
