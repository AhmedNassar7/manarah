import { useEffect, useState } from "react";
import type { HifzPart } from "@manarah/core";
import { getHifzParts } from "@manarah/data";

/** The Quran's parts for memorization review — loaded only where they are needed, since they come from the full verse metadata. */
export function useHifzParts(needed: boolean): HifzPart[] | null {
  const [parts, setParts] = useState<HifzPart[] | null>(null);
  useEffect(() => {
    if (!needed) return;
    let cancelled = false;
    getHifzParts().then(
      (loaded) => !cancelled && setParts(loaded),
      (error: unknown) => console.error("The mushaf's page data could not be loaded", error),
    );
    return () => {
      cancelled = true;
    };
  }, [needed]);
  return parts;
}
