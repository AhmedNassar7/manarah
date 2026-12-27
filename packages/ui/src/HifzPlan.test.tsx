import { useState } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { addHifzParts, emptyHifz, type HifzPart, type HifzState, type Language, type Surah, type Verse } from "@manarah/core";
import { HifzPlan } from "./HifzPlan.js";
import { LanguageProvider } from "./i18n/index.js";

const SURAHS: Surah[] = [
  { number: 1, nameArabic: "الفاتحة", nameTransliterated: "Al-Fatiha", revelationType: "Meccan", verseCount: 3 },
  { number: 2, nameArabic: "البقرة", nameTransliterated: "Al-Baqara", revelationType: "Medinan", verseCount: 4 },
];
const PARTS: HifzPart[] = [
  { id: "1:1", surah: 1, fromAyah: 1, toAyah: 3, page: 1, juz: 1 },
  { id: "2:1", surah: 2, fromAyah: 1, toAyah: 2, page: 2, juz: 1 },
  { id: "2:3", surah: 2, fromAyah: 3, toAyah: 4, page: 3, juz: 2 },
];
/** Placeholder text: these tests are about covering and uncovering, not about scripture. */
const loadVerses = async (surah: number): Promise<Verse[]> => [1, 2, 3, 4].map((ayah) => ({ surah, ayah, uthmaniText: `text ${surah}:${ayah}` }));
const TODAY = "2026-12-27";

function setup({ ids = [] as string[], perDay = 5, language = "en" as Language, load = loadVerses, today = TODAY } = {}) {
  const onReview = vi.fn();
  const onOpen = vi.fn();
  const seen: { state: HifzState } = { state: { ...addHifzParts(emptyHifz(), ids, TODAY), perDay } };
  function Host() {
    const [state, setState] = useState(seen.state);
    seen.state = state;
    return (
      <LanguageProvider language={language} onLanguageChange={() => {}}>
        <HifzPlan surahs={SURAHS} parts={PARTS} state={state} today={today} onChange={setState} onReview={onReview} loadVerses={load} onOpen={onOpen} />
      </LanguageProvider>
    );
  }
  render(<Host />);
  return { seen, onReview, onOpen, user: userEvent.setup() };
}

const checkAll = () => screen.findByRole("button", { name: "Show all and check" });

describe("HifzPlan", () => {
  it("starts by explaining itself, and adds a whole surah", async () => {
    const { seen, user } = setup();
    expect(screen.getByText(/Start by adding/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add this surah" })).toBeDisabled();
    await user.selectOptions(screen.getByLabelText("Add a surah"), "2");
    await user.click(screen.getByRole("button", { name: "Add this surah" }));
    expect(Object.keys(seen.state.parts)).toEqual(["2:1", "2:3"]);
    expect(screen.getByRole("status")).toHaveTextContent("Added: Al-Baqara.");
    expect(screen.getByRole("option", { name: "2. Al-Baqara" })).toBeDisabled();
  });

  it("covers the text and offers no grade until all of it has been uncovered", async () => {
    const { user } = setup({ ids: ["1:1"] });
    await checkAll();
    expect(screen.queryByText(/text 1:/)).not.toBeInTheDocument();
    for (const ayah of [1, 2, 3]) {
      expect(screen.queryByRole("button", { name: /Smooth/ })).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Show the next verse" }));
      expect(screen.getByText(new RegExp(`text 1:${ayah}`))).toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: /Smooth/ })).toHaveTextContent("in 7 days");
    expect(screen.queryByText(/text 1:4/)).not.toBeInTheDocument();
  });

  it("gives the verse before as a cue when the part starts inside a surah", async () => {
    setup({ ids: ["2:3"] });
    expect(await screen.findByText(/text 2:2/)).toBeInTheDocument();
    expect(screen.queryByText(/text 2:3/)).not.toBeInTheDocument();
  });

  it("grades a part, says when it returns, moves to the next, and can undo it", async () => {
    const { seen, onReview, user } = setup({ ids: ["1:1", "2:1"] });
    await user.click(await checkAll());
    await user.click(screen.getByRole("button", { name: /Needs work/ }));
    expect(seen.state.parts["1:1"].review).toEqual({ on: TODAY, grade: "weak", interval: 1 });
    expect(onReview).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole("status")).toHaveTextContent("Al-Fatiha, Verses 1–3: comes back tomorrow.");
    expect(screen.getByRole("heading", { name: /Al-Baqara/ })).toHaveFocus();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");

    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(seen.state.parts["1:1"]).toEqual({ added: TODAY });
    expect(onReview).toHaveBeenLastCalledWith(false);
    expect(screen.getByRole("heading", { name: /Al-Fatiha/ })).toHaveFocus();
  });

  it("finishes at the day's amount, says what waits, and offers one more page", async () => {
    const { user } = setup({ ids: ["1:1", "2:1"], perDay: 1 });
    await user.click(await checkAll());
    await user.click(screen.getByRole("button", { name: /Smooth/ }));
    expect(screen.getByText("Today's review is done.")).toBeInTheDocument();
    expect(screen.getByText("Pages waiting for the coming days: 1")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Review one more page" }));
    await user.click(await checkAll());
    await user.click(screen.getByRole("button", { name: /A few mistakes/ }));
    expect(screen.getByText("The next page comes back in 3 days.")).toBeInTheDocument();
  });

  it("can still be graded when the text will not load", async () => {
    setup({ ids: ["1:1"], load: () => Promise.reject(new Error("offline")) });
    expect(await screen.findByText(/could not be loaded/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Smooth/ })).toBeInTheDocument();
  });

  it("ticks single parts in an opened juz', with how firm they are; unticking can be undone", async () => {
    const { seen, onReview, user } = setup({ ids: ["1:1"] });
    await checkAll();
    await user.click(screen.getByText("Juz' 1", { selector: "summary span" }));
    const list = await screen.findByRole("list");
    expect(within(list).getByText("Not reviewed yet")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Al-Baqara, Verses 1–2" }));
    expect(Object.keys(seen.state.parts)).toEqual(["1:1", "2:1"]);
    await user.click(screen.getByRole("checkbox", { name: "Al-Fatiha, Verses 1–3" }));
    expect(Object.keys(seen.state.parts)).toEqual(["2:1"]);
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(Object.keys(seen.state.parts)).toEqual(["1:1", "2:1"]);
    expect(onReview).not.toHaveBeenCalled(); // adding and removing are not reviews
  });

  it("changes the day's amount, and opens a part in the reader", async () => {
    const { seen, onOpen, user } = setup({ ids: ["2:3"] });
    await user.selectOptions(screen.getByLabelText(/Pages a day/), "10");
    expect(seen.state.perDay).toBe(10);
    await user.click(await screen.findByRole("button", { name: "Open in the Quran" }));
    expect(onOpen).toHaveBeenCalledWith({ surah: 2, ayah: 3 });
  });

  it("speaks Arabic, right to left", async () => {
    const { user } = setup({ ids: ["1:1"], language: "ar" });
    await waitFor(() => expect(screen.getByRole("heading", { name: /الفاتحة/ })).toBeInTheDocument());
    await user.click(await screen.findByRole("button", { name: "أظهر الكل وتحقّق" }));
    await user.click(screen.getByRole("button", { name: /متقنة/ }));
    expect(screen.getByRole("status")).toHaveTextContent("الفاتحة، الآيات 1–3: تعود بعد 7 أيام.");
  });
});
