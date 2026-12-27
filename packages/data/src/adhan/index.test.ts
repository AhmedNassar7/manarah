import { describe, expect, it } from "vitest";
import { ADHAN_RECORDING } from "./index.js";

// Lists the files without loading them; see azkar/voices.test.ts for why not node:fs.
const files = Object.keys(
  import.meta.glob(["../../../../apps/web/public/adhan-audio/*.mp3"], { query: "?url", import: "default" })
).map((path) => path.split("/").pop());

describe("ADHAN_RECORDING", () => {
  it("exists in the app's adhan-audio folder, and nothing else does", () => {
    expect(files).toEqual([ADHAN_RECORDING.file]);
  });

  it("says where it came from and under which licence", () => {
    expect(ADHAN_RECORDING.sourceUrl).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    expect(ADHAN_RECORDING.licence).toBe("CC0");
  });
});
