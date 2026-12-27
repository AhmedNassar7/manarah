import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { hijriToGregorian, ramadanTimetable } from "@manarah/core";
import { LanguageProvider } from "./i18n/index.js";
import { RamadanTimetable, type RamadanTimetableProps } from "./RamadanTimetable.js";

const cairo = { latitude: 30.0444, longitude: 31.2357 };
const civil = (month: number, day: number) => hijriToGregorian({ year: 1448, month, day });

function props(today: Date, overrides: Partial<RamadanTimetableProps> = {}): RamadanTimetableProps {
  return {
    timetable: ramadanTimetable(cairo, today, { method: "Egyptian", asrSchool: "Standard" }),
    todayCivil: today,
    adjustment: 0,
    onAdjustmentChange: vi.fn(),
    ...overrides,
  };
}
const headers = () => screen.getAllByRole("columnheader").map((h) => h.textContent);

describe("RamadanTimetable", () => {
  it("shows every day's end of suhoor and iftar", () => {
    const p = props(civil(7, 17));
    render(<RamadanTimetable {...p} />);
    expect(screen.getByRole("heading", { name: "Ramadan 1448" })).toBeInTheDocument();
    expect(headers()).toEqual(["Day", "FajrSuhoor ends", "MaghribIftar"]);
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(30);
    const times = within(rows[4]).getAllByRole("cell").map((c) => c.querySelector("time")!.dateTime);
    expect(times).toEqual([p.timetable.days[4].times.fajr, p.timetable.days[4].times.maghrib].map((d) => d.toISOString()));
  });

  it("adds the other prayers on request", async () => {
    const user = userEvent.setup();
    render(<RamadanTimetable {...props(civil(7, 17))} />);
    await user.click(screen.getByRole("checkbox", { name: "Show all prayers" }));
    expect(headers()).toEqual(["Day", "FajrSuhoor ends", "Sunrise", "Dhuhr", "Asr", "MaghribIftar", "Isha"]);
  });

  it("marks today, and leads with its times", () => {
    const p = props(civil(9, 10));
    render(<RamadanTimetable {...p} />);
    const current = screen.getAllByRole("row").filter((r) => r.getAttribute("aria-current") === "date");
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveTextContent(/^10/);
    expect(screen.getByText(/^Day 10, today:/)).toBeInTheDocument();
    const lead = screen.getByText("Iftar", { selector: "dt" }).nextElementSibling!.querySelector("time")!;
    expect(lead.dateTime).toBe(p.timetable.days[9].times.maghrib.toISOString());
  });

  it("before Ramadan leads with its first day, as expected and not certain", () => {
    render(<RamadanTimetable {...props(civil(8, 20))} />);
    expect(screen.getByText(/^Day 1, expected:/)).toBeInTheDocument();
    expect(document.querySelector("[aria-current]")).toBeNull();
    expect(screen.getByText(/These dates are calculated/)).toBeInTheDocument();
  });

  it("moves the start: earlier means a later Hijri date, within two days either way", async () => {
    const user = userEvent.setup();
    const onAdjustmentChange = vi.fn();
    const p = props(civil(7, 17), { onAdjustmentChange });
    const { rerender } = render(<RamadanTimetable {...p} />);
    const earlier = () => screen.getByRole("button", { name: "Begin a day earlier" });
    const later = () => screen.getByRole("button", { name: "Begin a day later" });
    await user.click(earlier());
    await user.click(later());
    expect(onAdjustmentChange.mock.calls).toEqual([[1], [-1]]);
    rerender(<RamadanTimetable {...p} adjustment={2} />);
    expect(earlier()).toBeDisabled();
    rerender(<RamadanTimetable {...p} adjustment={-2} />);
    expect(later()).toBeDisabled();
  });

  it("works in Arabic, right-to-left, with Western digits", () => {
    render(
      <LanguageProvider language="ar" onLanguageChange={() => {}}>
        <RamadanTimetable {...props(civil(9, 10))} />
      </LanguageProvider>
    );
    const section = document.querySelector(".ramadan-timetable")!;
    expect(section).toHaveAttribute("dir", "rtl");
    expect(headers()).toEqual(["اليوم", "الفجرنهاية السحور", "المغربالإفطار"]);
    expect(section.textContent).not.toMatch(/[٠-٩]/);
  });
});
