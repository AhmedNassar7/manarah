import type { VerseLocation } from "../quran-data/index.js";

/**
 * Memorization (hifz) review: which parts of the Quran the person knows by
 * heart, and which of them to go over today. After reciting a part they say
 * how it went, and that decides when it comes back: soon if it was weak, later
 * and later while it stays smooth.
 *
 * The app does not listen and does not judge: every grade is the person's own.
 * Pure — the current day is passed in, as a "YYYY-MM-DD" key.
 */

export const HIFZ_STORAGE_KEY = "manarah:hifz";

/**
 * The smallest thing that is reviewed: one page of the Madani mushaf, divided
 * where a surah or a juz' changes on it. So someone who knows only al-Ikhlas is
 * not taken to know the whole last page, and adding a surah or a juz' adds
 * exactly that.
 */
export interface HifzPart {
  /** "surah:firstAyah". */
  id: string;
  surah: number;
  fromAyah: number;
  toAyah: number;
  page: number;
  juz: number;
}

/** How the person says a review went, weakest first. */
export type HifzGrade = "weak" | "mistakes" | "smooth";
export const HIFZ_GRADES: readonly HifzGrade[] = ["weak", "mistakes", "smooth"];

export interface HifzRecord {
  /** The day it was marked as memorized. */
  added: string;
  /** The latest review; none until the first. */
  review?: { on: string; grade: HifzGrade; /** Days until it is due again. */ interval: number };
}

export interface HifzState {
  /** Pages to go over in a day. */
  perDay: number;
  /** Memorized parts by id. */
  parts: Record<string, HifzRecord>;
}

export const HIFZ_PER_DAY_OPTIONS: readonly number[] = [1, 2, 3, 5, 10, 20, 40];
export const DEFAULT_HIFZ_PER_DAY = 5;

/** Even a part that is always smooth comes back at least this often, unless there is too much to fit (see `longestInterval`). */
const USUAL_LONGEST_INTERVAL = 30;
/** A part marked as memorized but never reviewed here counts as due again after this long, when ordering what is waiting. */
const FIRST_REVIEW_WEIGHT = 30;
const FIRST_INTERVAL: Record<HifzGrade, number> = { weak: 1, mistakes: 3, smooth: 7 };

export function emptyHifz(): HifzState {
  return { perDay: DEFAULT_HIFZ_PER_DAY, parts: {} };
}

/** Divides the mushaf into parts. `locations` are all verses in order. */
export function buildHifzParts(locations: readonly VerseLocation[]): HifzPart[] {
  const parts: HifzPart[] = [];
  for (const { surah, ayah, page, juz } of locations) {
    const last = parts[parts.length - 1];
    if (last && last.surah === surah && last.page === page && last.juz === juz) last.toAyah = ayah;
    else parts.push({ id: `${surah}:${ayah}`, surah, fromAyah: ayah, toAyah: ayah, page, juz });
  }
  return parts;
}

/* ---------- Days ---------- */

const DAY_MS = 86_400_000;

/** Counts days in UTC, so that differences are whole days whatever the clocks do. */
function dayNumber(key: string): number {
  return Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10))) / DAY_MS;
}

/** Whether a saved value is a real calendar day ("2026-02-31" is not). */
function isDay(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    new Date(dayNumber(value) * DAY_MS).toISOString().slice(0, 10) === value
  );
}

function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

/** Validates a saved plan: malformed entries are dropped, the rest kept. */
export function normalizeHifz(value: unknown): HifzState {
  const state = emptyHifz();
  if (typeof value !== "object" || value === null) return state;
  const raw = value as Record<string, unknown>;
  if (HIFZ_PER_DAY_OPTIONS.includes(raw.perDay as number)) state.perDay = raw.perDay as number;
  if (typeof raw.parts !== "object" || raw.parts === null) return state;
  for (const [id, entry] of Object.entries(raw.parts as Record<string, unknown>)) {
    if (!/^\d{1,3}:\d{1,3}$/.test(id) || typeof entry !== "object" || entry === null) continue;
    const { added, review } = entry as Record<string, unknown>;
    if (!isDay(added)) continue;
    const record: HifzRecord = { added };
    if (typeof review === "object" && review !== null) {
      const { on, grade, interval } = review as Record<string, unknown>;
      if (
        isDay(on) &&
        HIFZ_GRADES.includes(grade as HifzGrade) &&
        typeof interval === "number" &&
        Number.isInteger(interval) &&
        interval >= 1 &&
        interval <= 1000
      ) {
        record.review = { on, grade: grade as HifzGrade, interval };
      }
    }
    state.parts[id] = record;
  }
  return state;
}

/* ---------- What is memorized ---------- */

/** Marks parts as memorized. Ones already marked keep their history. */
export function addHifzParts(state: HifzState, ids: readonly string[], today: string): HifzState {
  const parts = { ...state.parts };
  for (const id of ids) parts[id] ??= { added: today };
  return { ...state, parts };
}

export function removeHifzPart(state: HifzState, id: string): HifzState {
  const parts = { ...state.parts };
  delete parts[id];
  return { ...state, parts };
}

function pagesOf(state: HifzState, parts: readonly HifzPart[]): number {
  return new Set(parts.filter((p) => p.id in state.parts).map((p) => p.page)).size;
}

export interface HifzSummary {
  parts: number;
  /** Pages with something memorized on them. */
  pages: number;
  /** Days one round through all of it takes at the chosen amount. */
  roundDays: number;
}

export function hifzSummary(state: HifzState, parts: readonly HifzPart[]): HifzSummary {
  const pages = pagesOf(state, parts);
  return { parts: parts.filter((p) => p.id in state.parts).length, pages, roundDays: Math.ceil(pages / state.perDay) };
}

/** How firm a part is, from its latest review. */
export type HifzStrength = "new" | "weak" | "settling" | "firm";

export function hifzStrength(record: HifzRecord): HifzStrength {
  if (!record.review) return "new";
  if (record.review.grade === "weak") return "weak";
  return record.review.interval >= 14 ? "firm" : "settling";
}

/* ---------- When it comes back ---------- */

/** Days until the part is due; 0 or less when it is due now. */
export function daysUntilDue(record: HifzRecord, today: string): number {
  if (!record.review) return 0;
  const elapsed = daysBetween(record.review.on, today);
  // Reviewed "tomorrow": the device's clock was wrong then. Better too early than never.
  return elapsed < 0 ? 0 : record.review.interval - elapsed;
}

/**
 * The longest a part may rest. Normally a month — but if one round takes longer
 * than that at the chosen amount, a month cannot be kept, and holding to it
 * would let the same pages fill every day while others never got a turn.
 */
function longestInterval(pages: number, perDay: number): number {
  return Math.max(USUAL_LONGEST_INTERVAL, Math.ceil(pages / perDay));
}

/** Days until a part should return after being graded `grade` today. */
export function nextHifzInterval(record: HifzRecord, grade: HifzGrade, today: string, longest = USUAL_LONGEST_INTERVAL): number {
  const previous = record.review;
  if (!previous || grade === "weak") return FIRST_INTERVAL[grade];
  if (grade === "mistakes") return Math.min(longest, Math.max(2, Math.floor(previous.interval / 2)));
  // Smooth: twice as long as it has just lasted. Counting real days means a late review that was
  // still smooth earns its full credit, and one done early does not stretch the gap for free.
  const elapsed = Math.max(0, daysBetween(previous.on, today));
  // The day after a weak review, twice one day would be no more than "a few mistakes" gives.
  const recovered = elapsed > 0 ? FIRST_INTERVAL.mistakes : 0;
  return Math.min(longest, Math.max(previous.interval, elapsed * 2, recovered));
}

/** Days until each grade given today would bring the part back. */
export function hifzIntervals(state: HifzState, parts: readonly HifzPart[], id: string, today: string): Record<HifzGrade, number> {
  const record = state.parts[id] ?? { added: today };
  const longest = longestInterval(pagesOf(state, parts), state.perDay);
  const after = (grade: HifzGrade) => nextHifzInterval(record, grade, today, longest);
  return { weak: after("weak"), mistakes: after("mistakes"), smooth: after("smooth") };
}

/** Records how today's review of a part went. */
export function gradeHifzPart(state: HifzState, parts: readonly HifzPart[], id: string, grade: HifzGrade, today: string): HifzState {
  const record = state.parts[id];
  if (!record) return state;
  const interval = hifzIntervals(state, parts, id, today)[grade];
  return { ...state, parts: { ...state.parts, [id]: { ...record, review: { on: today, grade, interval } } } };
}

/* ---------- Today ---------- */

export interface HifzToday {
  /** What is left to review today, in order. */
  queue: HifzPart[];
  /** Pages in today's plan, finished ones included. */
  totalPages: number;
  donePages: number;
  /** Pages that are due but don't fit in today's amount. */
  waitingPages: number;
}

/**
 * How long a due part has waited, measured against how long it was meant to
 * rest: a weak page a day late goes before a firm one a day late. It keeps
 * growing while a part waits, so nothing is put off for ever.
 */
function urgency(record: HifzRecord, today: string): number {
  const waited = record.review ? -daysUntilDue(record, today) : Math.max(0, daysBetween(record.added, today));
  return (waited + 1) / (record.review ? record.review.interval : FIRST_REVIEW_WEIGHT);
}

/** Today's plan: the most urgent pages that are due, up to the day's amount (plus any `extraPages` asked for). */
export function hifzToday(state: HifzState, parts: readonly HifzPart[], today: string, extraPages = 0): HifzToday {
  const reviewedToday = parts.filter((p) => state.parts[p.id]?.review?.on === today);
  const due = parts
    .filter((p) => p.id in state.parts && state.parts[p.id].review?.on !== today && daysUntilDue(state.parts[p.id], today) <= 0)
    .map((part) => ({ part, urgency: urgency(state.parts[part.id], today) }))
    .sort((a, b) => b.urgency - a.urgency); // stable: equals stay in mushaf order

  const planned = new Set(reviewedToday.map((p) => p.page));
  const waiting = new Set<number>();
  const byPage = new Map<number, HifzPart[]>();
  for (const { part } of due) {
    if (!planned.has(part.page)) {
      if (planned.size >= state.perDay + extraPages) {
        waiting.add(part.page);
        continue;
      }
      planned.add(part.page);
    }
    byPage.set(part.page, [...(byPage.get(part.page) ?? []), part]);
  }

  // Surahs that share a page are recited together, in the page's own order.
  const queue = [...byPage.values()].flatMap((page) => page.sort((a, b) => parts.indexOf(a) - parts.indexOf(b)));
  return { queue, totalPages: planned.size, donePages: planned.size - byPage.size, waitingPages: waiting.size };
}
