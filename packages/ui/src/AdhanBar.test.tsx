import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AdhanBar } from "./AdhanBar.js";

function setup(props: Partial<Parameters<typeof AdhanBar>[0]> = {}) {
  const onPlay = vi.fn();
  const onStop = vi.fn();
  render(<AdhanBar prayer="asr" status="playing" reciter="Aaqib Azeez" onPlay={onPlay} onStop={onStop} {...props} />);
  return { onPlay, onStop, user: userEvent.setup() };
}

describe("AdhanBar", () => {
  it("names the prayer and the reciter while it plays, and can be stopped", async () => {
    const { onStop, user } = setup();
    expect(screen.getByRole("status")).toHaveTextContent("Adhan for Asr");
    expect(screen.getByRole("status")).toHaveTextContent("Aaqib Azeez");
    expect(screen.queryByRole("button", { name: "Play adhan" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Stop adhan" }));
    expect(onStop).toHaveBeenCalledOnce();
  });

  it("offers to play it when the browser blocked the sound", async () => {
    const { onPlay, onStop, user } = setup({ status: "blocked" });
    await user.click(screen.getByRole("button", { name: "Play adhan" }));
    expect(onPlay).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onStop).toHaveBeenCalledOnce();
  });

  it("names no prayer when it is only being tried out", () => {
    setup({ prayer: undefined });
    expect(screen.getByRole("status")).toHaveTextContent(/^AdhanAaqib Azeez$/);
  });
});
