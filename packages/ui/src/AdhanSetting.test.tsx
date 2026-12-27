import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AdhanSetting, type AdhanSettingProps, type ChooseAdhanResult } from "./AdhanSetting.js";

const FILE = new File(["sound"], "My adhan.mp3", { type: "audio/mpeg" });

function setup(props: Partial<AdhanSettingProps> = {}, result: ChooseAdhanResult = "saved") {
  const handlers = {
    onChange: vi.fn(),
    onListen: vi.fn(),
    onChoose: vi.fn(async () => result),
    onRemove: vi.fn(),
  };
  render(<AdhanSetting enabled reciter="Aaqib Azeez" own={{}} {...handlers} {...props} />);
  const fajr = within(screen.getByRole("group", { name: "Fajr" }));
  const others = within(screen.getByRole("group", { name: "Dhuhr, Asr, Maghrib and Isha" }));
  return { ...handlers, fajr, others, user: userEvent.setup() };
}

describe("AdhanSetting", () => {
  it("switches on, and plays the recording to try it without switching anything", async () => {
    const { others, onListen, onChange, user } = setup({ enabled: false });
    await user.click(others.getByRole("button", { name: "Listen" }));
    expect(onListen).toHaveBeenCalledWith("others");
    expect(onChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole("checkbox", { name: /Adhan at prayer time/ }));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("starts with the app's recording for four prayers and silence for Fajr", () => {
    const { fajr, others } = setup();
    expect(others.getByText("Aaqib Azeez")).toBeInTheDocument();
    expect(others.queryByRole("button", { name: "Use the app's own" })).not.toBeInTheDocument();
    expect(fajr.getByText("Silent")).toBeInTheDocument();
    expect(fajr.queryByRole("button", { name: "Listen" })).not.toBeInTheDocument();
    expect(fajr.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
  });

  it("takes a file for the prayers it was chosen for", async () => {
    const { fajr, onChoose, user } = setup();
    await user.upload(fajr.getByLabelText(/Choose a file/), FILE);
    expect(onChoose).toHaveBeenCalledWith("fajr", FILE);
    expect(await screen.findByText(/^Saved\. Listen/)).toBeInTheDocument();
  });

  it("says so when the adhan itself is still off", async () => {
    const { others, user } = setup({ enabled: false });
    await user.upload(others.getByLabelText(/Choose a file/), FILE);
    expect(await screen.findByText(/Switch the adhan on/)).toBeInTheDocument();
  });

  it.each([
    ["not-audio", /can't play that file/],
    ["too-big", /too big/],
    ["not-saved", /could not be saved/],
  ] as const)("explains a file that was not taken: %s", async (result, message) => {
    const { others, user } = setup({}, result);
    await user.upload(others.getByLabelText(/Choose a file/), FILE);
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it("names the person's own files, and can go back", async () => {
    const { fajr, others, onRemove, onListen, user } = setup({ own: { fajr: "Fajr voice", others: "My voice" } });
    expect(others.getByText("My voice")).toBeInTheDocument();
    expect(screen.queryByText("Aaqib Azeez")).not.toBeInTheDocument();
    await user.click(fajr.getByRole("button", { name: "Listen" }));
    expect(onListen).toHaveBeenCalledWith("fajr");
    await user.click(others.getByRole("button", { name: "Use the app's own" }));
    expect(onRemove).toHaveBeenLastCalledWith("others");
    await user.click(fajr.getByRole("button", { name: "Remove" }));
    expect(onRemove).toHaveBeenLastCalledWith("fajr");
    expect(screen.getByRole("status")).toHaveTextContent("Fajr is silent again");
  });
});
