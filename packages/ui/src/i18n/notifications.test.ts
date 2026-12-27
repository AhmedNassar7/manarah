import { describe, expect, it } from "vitest";
import type { AzkarCategory } from "@manarah/core";
import { formatNotification, snoozeLabel } from "./notifications.js";
import { formatMinutes } from "./translations.js";

const morningEvening: AzkarCategory = {
  id: "27",
  name: "Words of remembrance for morning and evening",
  nameArabic: "أذكار الصباح والمساء",
  trigger: "morning-evening",
  items: [],
};
const waking: AzkarCategory = {
  id: "1",
  name: "Supplications for when you wake up",
  nameArabic: "أذكار الاستيقاظ من النوم",
  trigger: "waking",
  items: [],
};
const noArabicTitle: AzkarCategory = { id: "96", name: "Invocation for traveling", trigger: "situational", items: [] };

describe("formatNotification", () => {
  it("formats a prayer notification in English and Arabic", () => {
    expect(formatNotification({ type: "prayer", prayer: "maghrib" }, "en")).toEqual({
      title: "Maghrib prayer time",
      body: "It's time for Maghrib.",
    });
    expect(formatNotification({ type: "prayer", prayer: "fajr" }, "ar")).toEqual({
      title: "حان وقت صلاة الفجر",
      body: "حان الآن وقت صلاة الفجر.",
    });
  });

  it("names the prayer in the post-prayer azkar title", () => {
    const n = { type: "post-salah-azkar" as const, prayer: "asr" as const, categories: [morningEvening] };
    expect(formatNotification(n, "ar").title).toBe("أذكار بعد صلاة العصر");
    expect(formatNotification(n, "en").title).toBe("Azkar after Asr");
  });

  it("titles each reminder slot and lists its categories in the UI language", () => {
    const n = { type: "azkar-reminder" as const, slot: "fajr" as const, categories: [waking, morningEvening] };
    expect(formatNotification(n, "en")).toEqual({
      title: "Morning azkar",
      body: "Supplications for when you wake up, Words of remembrance for morning and evening",
    });
    expect(formatNotification(n, "ar")).toEqual({
      title: "أذكار الصباح",
      body: "أذكار الاستيقاظ من النوم، أذكار الصباح والمساء",
    });
    expect(formatNotification({ type: "azkar-reminder", slot: "asr", categories: [] }, "en").title).toBe(
      "Evening azkar"
    );
    expect(formatNotification({ type: "azkar-reminder", slot: "night", categories: [] }, "ar").title).toBe(
      "أذكار النوم"
    );
  });

  it("uses the category's own title for a custom-time reminder, falling back to English", () => {
    expect(formatNotification({ type: "custom-azkar", category: noArabicTitle, time: "14:30" }, "ar")).toEqual({
      title: "Invocation for traveling",
      body: "أذكارك المجدولة في 14:30",
    });
  });
});

describe("formatNotification — observances", () => {
  it("says it is tomorrow, and by the calculated calendar, in English and Arabic", () => {
    expect(formatNotification({ type: "observance", observance: "ashura", when: "tomorrow" }, "en")).toEqual({
      title: "Ashura — recommended fast",
      body: "Tomorrow, by the calculated calendar. Confirm with your local announcement.",
    });
    const ar = formatNotification({ type: "observance", observance: "ashura", when: "tomorrow" }, "ar");
    expect(ar.title).toBe("عاشوراء — صيام مستحب");
    expect(ar.body).toContain("غدًا");
  });

  it("wishes Eid Mubarak on the day itself, but only for the two Eids", () => {
    expect(formatNotification({ type: "observance", observance: "eid-al-fitr", when: "today" }, "en")).toEqual({
      title: "Eid al-Fitr",
      body: "Eid Mubarak! Taqabbal Allahu minna wa minkum.",
    });
    expect(formatNotification({ type: "observance", observance: "eid-al-adha", when: "today" }, "ar").body).toContain("عيد مبارك");
    expect(formatNotification({ type: "observance", observance: "ramadan-start", when: "today" }, "en").body).toBe(
      "Today, by the calculated calendar."
    );
  });

  it("has a title for every observance the engine can raise", () => {
    for (const id of ["islamic-new-year", "tasua", "ashura", "ramadan-start", "eid-al-fitr", "day-of-arafah", "eid-al-adha", "white-days"]) {
      for (const language of ["en", "ar"] as const) {
        const { title } = formatNotification({ type: "observance", observance: id, when: "tomorrow" }, language);
        expect(title, `${id}/${language}`).not.toMatch(/^hijri\.event\./);
      }
    }
  });
});

describe("formatNotification — Ramadan countdown", () => {
  it("says how many days away Ramadan is, and that it is calculated, in English and Arabic", () => {
    expect(formatNotification({ type: "ramadan-countdown", daysAway: 30 }, "en")).toEqual({
      title: "Ramadan is 30 days away",
      body: "Expected, by the calculated calendar. Confirm with your local announcement.",
    });
    expect(formatNotification({ type: "ramadan-countdown", daysAway: 7 }, "ar").title).toBe("بقي 7 يومًا على رمضان");
  });
});

describe("formatNotification — Friday", () => {
  it("names the three things in both languages", () => {
    const en = formatNotification({ type: "friday" }, "en");
    expect(en.title).toBe("It's Friday");
    for (const part of ["al-Kahf", "salawat", "early"]) expect(en.body).toContain(part);
    const ar = formatNotification({ type: "friday" }, "ar");
    expect(ar.title).toBe("اليوم الجمعة");
    for (const part of ["سورة الكهف", "الصلاة على النبي", "بكّر"]) expect(ar.body).toContain(part);
  });
});

describe("formatNotification — fasting and night prayer", () => {
  it("names the day to fast, in both languages", () => {
    expect(formatNotification({ type: "weekly-fast", day: "monday" }, "en").title).toBe("Tomorrow is Monday");
    expect(formatNotification({ type: "weekly-fast", day: "thursday" }, "en").title).toBe("Tomorrow is Thursday");
    expect(formatNotification({ type: "weekly-fast", day: "monday" }, "ar").title).toBe("غدًا الاثنين");
    expect(formatNotification({ type: "weekly-fast", day: "thursday" }, "ar").title).toBe("غدًا الخميس");
  });

  it("says the White Days begin tomorrow, not that they are tomorrow", () => {
    const whiteDays = { type: "observance", observance: "white-days", when: "tomorrow" } as const;
    expect(formatNotification(whiteDays, "en").body).toMatch(/^They begin tomorrow/);
    expect(formatNotification(whiteDays, "ar").body).toMatch(/^تبدأ غدًا/);
  });

  it("names what the last third of the night is for", () => {
    const en = formatNotification({ type: "night-prayer" }, "en");
    expect(en.title).toBe("The last third of the night has begun");
    for (const part of ["night prayer", "du'a", "forgiveness"]) expect(en.body).toContain(part);
    const ar = formatNotification({ type: "night-prayer" }, "ar");
    for (const part of ["قيام الليل", "الدعاء", "الاستغفار"]) expect(ar.body).toContain(part);
  });
});

describe("formatNotification — Ramadan", () => {
  it("says how long is left for suhoor, and to check the announcement only where the date may be wrong", () => {
    expect(formatNotification({ type: "suhoor", minutes: 45, confirm: false }, "en")).toEqual({
      title: "Suhoor ends in 45 minutes",
      body: "The fast begins at Fajr.",
    });
    expect(formatNotification({ type: "suhoor", minutes: 45, confirm: true }, "en").body).toContain("local announcement");
    expect(formatNotification({ type: "suhoor", minutes: 10, confirm: false }, "ar").title).toBe("ينتهي السحور بعد 10 دقائق");
    expect(formatNotification({ type: "suhoor", minutes: 45, confirm: true }, "ar").body).toContain("الإعلان المحلي");
  });

  it("names iftar with Maghrib", () => {
    expect(formatNotification({ type: "prayer", prayer: "maghrib", iftar: true }, "en")).toEqual({
      title: "Maghrib prayer time",
      body: "It's time for Maghrib and for iftar.",
    });
    expect(formatNotification({ type: "prayer", prayer: "maghrib", iftar: true }, "ar").body).toContain("الإفطار");
    expect(formatNotification({ type: "prayer", prayer: "maghrib" }, "en").body).not.toContain("iftar");
  });
});

describe("formatNotification — unfinished azkar", () => {
  const item = (id: string) => ({ id, arabic: id, repeatCount: 1 });
  const list = (trigger: "morning" | "evening"): AzkarCategory => ({ id: "x", name: "x", trigger, items: [item("a"), item("b"), item("c")] });

  it("names the list and how much is left, in both languages", () => {
    expect(formatNotification({ type: "unfinished-azkar", category: list("morning"), remaining: 2 }, "en")).toEqual({
      title: "Finish your morning azkar?",
      body: "2 of 3 left. Pick up where you left off.",
    });
    expect(formatNotification({ type: "unfinished-azkar", category: list("evening"), remaining: 2 }, "ar")).toEqual({
      title: "هل تكمل أذكار المساء؟",
      body: "بقي 2 من 3. تابع من حيث توقفت.",
    });
  });
});

describe("formatNotification — early reminders and snooze", () => {
  it("says how long is left before the prayer", () => {
    expect(formatNotification({ type: "prayer-soon", prayer: "dhuhr", minutes: 10 }, "en")).toEqual({
      title: "Dhuhr in 10 minutes",
      body: "Time to get ready for the prayer.",
    });
    expect(formatNotification({ type: "prayer-soon", prayer: "dhuhr", minutes: 10 }, "ar").title).toBe("صلاة الظهر بعد 10 دقائق");
  });

  it("agrees the word for minutes with its number", () => {
    expect([1, 2, 3, 10, 11, 30].map((n) => formatMinutes("ar", n))).toEqual([
      "دقيقة واحدة",
      "دقيقتين",
      "3 دقائق",
      "10 دقائق",
      "11 دقيقة",
      "30 دقيقة",
    ]);
    expect([1, 2].map((n) => formatMinutes("en", n))).toEqual(["1 minute", "2 minutes"]);
  });

  it("labels the snooze button in both languages", () => {
    expect(snoozeLabel("en")).toBe("Snooze 10 minutes");
    expect(snoozeLabel("ar")).toBe("ذكّرني بعد 10 دقائق");
  });
});
