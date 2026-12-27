import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { OBSERVANCE_REMINDER_POLICY, RAMADAN_COUNTDOWN_REMINDER_ID } from "@manarah/core";
import { LanguageProvider } from "./i18n/index.js";
import {
  FinishAzkarSetting,
  FridayReminderSetting,
  NightPrayerSetting,
  ObservanceReminderSettings,
  PrayerReminderSettings,
  SuhoorReminderSetting,
  WeeklyFastSetting,
} from "./ReminderSettings.js";

describe("PrayerReminderSettings", () => {
  it("shows the saved choice for each prayer, and the defaults for the rest", () => {
    render(
      <PrayerReminderSettings reminders={{ fajr: { atTime: false, azkarAfter: true, minutesBefore: 15 } }} onChange={vi.fn()} />
    );
    expect(screen.getByRole("checkbox", { name: "Notify me when Fajr comes in" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Notify me with the azkar after Fajr" })).toBeChecked();
    expect(screen.getByRole("combobox", { name: "Early reminder for Fajr" })).toHaveValue("15");
    expect(screen.getByRole("checkbox", { name: "Notify me when Isha comes in" })).toBeChecked();
    expect(screen.getByRole("combobox", { name: "Early reminder for Isha" })).toHaveValue("0");
  });

  it("reports each change for that prayer only", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<PrayerReminderSettings reminders={{}} onChange={onChange} />);

    await user.click(screen.getByRole("checkbox", { name: "Notify me when Asr comes in" }));
    expect(onChange).toHaveBeenLastCalledWith({ asr: { atTime: false, azkarAfter: true, minutesBefore: 0 } });
    await user.click(screen.getByRole("checkbox", { name: "Notify me with the azkar after Asr" }));
    expect(onChange).toHaveBeenLastCalledWith({ asr: { atTime: true, azkarAfter: false, minutesBefore: 0 } });
    await user.selectOptions(screen.getByRole("combobox", { name: "Early reminder for Asr" }), "10 min");
    expect(onChange).toHaveBeenLastCalledWith({ asr: { atTime: true, azkarAfter: true, minutesBefore: 10 } });
  });

  it("counts minutes correctly in Arabic", () => {
    render(
      <LanguageProvider language="ar" onLanguageChange={vi.fn()}>
        <PrayerReminderSettings reminders={{}} onChange={vi.fn()} />
      </LanguageProvider>
    );
    expect(screen.getAllByRole("option", { name: "10 دقائق" })).toHaveLength(5);
    expect(screen.getAllByRole("option", { name: "15 دقيقة" })).toHaveLength(5);
  });
});

describe("FridayReminderSetting", () => {
  it("shows the saved choice and reports the change", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<FridayReminderSetting enabled onChange={onChange} />);
    const toggle = screen.getByRole("checkbox", { name: /Friday reminder/ });
    expect(toggle).toBeChecked();
    await user.click(toggle);
    expect(onChange).toHaveBeenCalledWith(false);
  });
});

describe("WeeklyFastSetting and NightPrayerSetting", () => {
  it("show the saved choice and report the change", async () => {
    const user = userEvent.setup();
    const onFast = vi.fn();
    const onNight = vi.fn();
    render(
      <>
        <WeeklyFastSetting enabled={false} onChange={onFast} />
        <NightPrayerSetting enabled onChange={onNight} />
      </>
    );
    const fast = screen.getByRole("checkbox", { name: /Monday and Thursday fasts/ });
    const night = screen.getByRole("checkbox", { name: /Night prayer/ });
    expect(fast).not.toBeChecked();
    expect(night).toBeChecked();
    await user.click(fast);
    await user.click(night);
    expect(onFast).toHaveBeenCalledWith(true);
    expect(onNight).toHaveBeenCalledWith(false);
  });
});

describe("SuhoorReminderSetting", () => {
  it("shows the saved choice and reports the change in minutes", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<SuhoorReminderSetting minutes={0} onChange={onChange} />);
    const select = screen.getByRole("combobox", { name: /Suhoor reminder/ });
    expect(select).toHaveDisplayValue("Off");
    await user.selectOptions(select, "45 minutes");
    expect(onChange).toHaveBeenCalledWith(45);
  });
});

describe("FinishAzkarSetting", () => {
  it("shows the saved choice and reports the change", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<FinishAzkarSetting enabled={false} onChange={onChange} />);
    const toggle = screen.getByRole("checkbox", { name: /Finish your azkar/ });
    expect(toggle).not.toBeChecked();
    await user.click(toggle);
    expect(onChange).toHaveBeenCalledWith(true);
  });
});

describe("ObservanceReminderSettings", () => {
  it("has a named switch for every observance and the Ramadan countdown", () => {
    render(<ObservanceReminderSettings muted={[]} onChange={vi.fn()} />);
    const switches = screen.getAllByRole("checkbox");
    expect(switches).toHaveLength(Object.keys(OBSERVANCE_REMINDER_POLICY).length + 1);
    for (const s of switches) {
      expect(s).toBeChecked();
      expect(s).not.toHaveAccessibleName(/^(hijri|reminders)\./);
    }
  });

  it("mutes and unmutes one at a time", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ObservanceReminderSettings muted={[RAMADAN_COUNTDOWN_REMINDER_ID]} onChange={onChange} />);
    await user.click(screen.getByRole("checkbox", { name: /Ashura/ }));
    expect(onChange).toHaveBeenLastCalledWith([RAMADAN_COUNTDOWN_REMINDER_ID, "ashura"]);
    await user.click(screen.getByRole("checkbox", { name: /Ramadan is coming/ }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });
});
