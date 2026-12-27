/**
 * The adhan played when a prayer comes in. The file is served by the app itself
 * from `apps/web/public/adhan-audio/` — a test checks it is there — exactly as
 * published, not re-encoded.
 *
 * Provenance (checked 2026-12-27): Wikimedia Commons, uploaded as his own work
 * by Atcovi, a contributor since 2013 with many recitations by the same reciter
 * there, and released under CC0 (no conditions; we credit it all the same).
 * It is the adhan of the four other prayers, without Fajr's extra line, so it
 * is not used for Fajr (see core's ADHAN_PRAYERS). Its wording could not be
 * checked by ear where this was built — the owner is the one to confirm it.
 */
export interface AdhanRecording {
  id: string;
  nameEn: string;
  nameAr: string;
  /** File name inside `adhan-audio/`. */
  file: string;
  /** The page it was published on, with its licence. */
  sourceUrl: string;
  licence: string;
}

export const ADHAN_RECORDING: AdhanRecording = {
  id: "aaqib-azeez",
  nameEn: "Aaqib Azeez",
  nameAr: "عاقب عزيز",
  file: "aaqib-azeez.mp3",
  sourceUrl: "https://commons.wikimedia.org/wiki/File:The_Adhan_-_Muslim_Call_to_Prayer_-_Aaqib_Azeez.mp3",
  licence: "CC0",
};
