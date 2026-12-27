import type {
  HifzPart,
  Reciter,
  Surah,
  TafsirEdition,
  Translation,
  TranslationAudio,
  TranslationEdition,
  Verse,
  VerseLocation,
  VerseRef,
} from "@manarah/core";
import {
  buildHifzParts,
  buildQuranSearchIndex,
  pickRandomVerse,
  searchQuranIndex,
  type QuranSearchIndex,
  type QuranSearchOptions,
  type QuranSearchResponse,
} from "@manarah/core";
import surahsData from "./surahs.json";

/**
 * Uthmani Quran text (114 surahs, 6236 verses), fetched from the AlQuran
 * Cloud API's "quran-uthmani" edition (api.alquran.cloud) — a mirror of the
 * standard Uthmani mushaf text also used by Tanzil and Quran.com. Verified
 * by verse/surah count (114 surahs, 6236 verses) at fetch time, 2026-09-15.
 * Not hand-typed, to avoid the risk of transcription errors in scripture.
 *
 * Surah metadata (this file) is small and stays eagerly bundled; the full
 * verse text (~1.6MB) is dynamically imported on first use via
 * getVersesForSurah/getAllVerses, so it doesn't sit in every consumer's
 * initial bundle — only pages that actually render Quran text pay for it.
 */
export const SURAHS: Surah[] = surahsData as Surah[];

let versesPromise: Promise<Verse[]> | null = null;

function loadVerses(): Promise<Verse[]> {
  versesPromise ??= import("./verses.json").then((mod) => (mod.default ?? mod) as unknown as Verse[]);
  return versesPromise;
}

export function getSurah(number: number): Surah | undefined {
  return SURAHS.find((s) => s.number === number);
}

export async function getVersesForSurah(surahNumber: number): Promise<Verse[]> {
  const verses = await loadVerses();
  return verses.filter((v) => v.surah === surahNumber);
}

/** All 6236 verses — for data-integrity checks/tooling. App code should prefer getVersesForSurah, which loads on demand. */
export function getAllVerses(): Promise<Verse[]> {
  return loadVerses();
}

/** Picks a verse uniformly at random (e.g. for a new-tab "verse of the day"), with its surah metadata attached. */
export async function getRandomVerse(): Promise<{ verse: Verse; surah: Surah }> {
  const verses = await loadVerses();
  const verse = pickRandomVerse(verses);
  return { verse, surah: getSurah(verse.surah)! };
}

/**
 * Translation text, fetched from the AlQuran Cloud API (api.alquran.cloud)
 * and converted to this package's flat {surah, ayah, ...} shape — same
 * sourcing/verification approach as the Uthmani text above, and lazily
 * loaded the same way so untranslated readers don't pay for it.
 */
export const TRANSLATION_EDITIONS: TranslationEdition[] = [
  { id: "en.sahih", name: "Saheeh International", language: "en" },
];

/** The edition shown by default, and the one full-text search runs against. */
export const DEFAULT_TRANSLATION_EDITION_ID = "en.sahih";

const translationLoaders: Record<string, () => Promise<{ default: Translation[] } | Translation[]>> = {
  "en.sahih": () => import("./translations/en-sahih.json"),
};

const translationPromises: Partial<Record<string, Promise<Translation[]>>> = {};

function loadTranslation(editionId: string): Promise<Translation[]> {
  const loader = translationLoaders[editionId];
  if (!loader) throw new Error(`Unknown translation edition: ${editionId}`);

  translationPromises[editionId] ??= loader().then((mod) => ("default" in mod ? mod.default : mod));
  return translationPromises[editionId]!;
}

export async function getTranslationForSurah(surahNumber: number, editionId: string): Promise<Translation[]> {
  const translations = await loadTranslation(editionId);
  return translations.filter((t) => t.surah === surahNumber);
}

const searchIndexPromises: Partial<Record<string, Promise<QuranSearchIndex>>> = {};

function loadSearchIndex(translationEditionId: string): Promise<QuranSearchIndex> {
  searchIndexPromises[translationEditionId] ??= Promise.all([loadVerses(), loadTranslation(translationEditionId)]).then(
    ([verses, translations]) => buildQuranSearchIndex(verses, translations)
  );
  return searchIndexPromises[translationEditionId]!;
}

/**
 * Full-text search across all 6236 verses: an Arabic query searches the
 * Arabic text (harakat-insensitive), anything else searches the given
 * translation. The first call loads the verse text and translation and
 * folds them into an in-memory index (tens of ms); later calls are plain
 * substring scans, fast enough to run on every keystroke.
 */
export async function searchQuran(
  query: string,
  translationEditionId: string = DEFAULT_TRANSLATION_EDITION_ID,
  options?: QuranSearchOptions
): Promise<QuranSearchResponse> {
  return searchQuranIndex(await loadSearchIndex(translationEditionId), query, options);
}

/**
 * Per-verse juz'/page/manzil/ruku'/sajdah placement, from the same AlQuran
 * Cloud API response the translation text was fetched from (every ayah
 * comes back with this metadata attached) — no separate fetch needed.
 * Verified: 30 distinct juz', 604 distinct pages, 15 sajdah verses, all
 * matching the standard 15-line Madani mushaf.
 */
export const JUZ_COUNT = 30;
export const PAGE_COUNT = 604;

let metadataPromise: Promise<VerseLocation[]> | null = null;

function loadMetadata(): Promise<VerseLocation[]> {
  metadataPromise ??= import("./metadata.json").then((mod) => (mod.default ?? mod) as unknown as VerseLocation[]);
  return metadataPromise;
}

export async function getVerseLocation(surah: number, ayah: number): Promise<VerseLocation | undefined> {
  const metadata = await loadMetadata();
  return metadata.find((m) => m.surah === surah && m.ayah === ayah);
}

let hifzPartsPromise: Promise<HifzPart[]> | null = null;

/** The whole Quran divided into the parts memorization review works with. */
export function getHifzParts(): Promise<HifzPart[]> {
  hifzPartsPromise ??= loadMetadata().then(buildHifzParts);
  return hifzPartsPromise;
}

/** The first verse belonging to the given juz' (1-30) — where a "jump to Juz' N" navigation choice should land. */
export async function getJuzStart(juz: number): Promise<VerseRef | undefined> {
  const metadata = await loadMetadata();
  const match = metadata.find((m) => m.juz === juz);
  return match ? { surah: match.surah, ayah: match.ayah } : undefined;
}

/** The first verse on the given mushaf page (1-604) — where a "jump to Page N" navigation choice should land. */
export async function getPageStart(page: number): Promise<VerseRef | undefined> {
  const metadata = await loadMetadata();
  const match = metadata.find((m) => m.page === page);
  return match ? { surah: match.surah, ayah: match.ayah } : undefined;
}

/**
 * A curated set of well-known reciters, each verified against EveryAyah.com's
 * own published reciter list (everyayah.com/data/recitations.js) — folder
 * names there are exact and case-sensitive, so they're copied verbatim
 * rather than guessed. Picked for name recognition and audio quality
 * (128kbps+ where available) rather than listing all ~80 entries.
 */
export const RECITERS: Reciter[] = [
  { id: "alafasy", everyAyahSubfolder: "Alafasy_128kbps" },
  {
    id: "abdul-basit",
    everyAyahSubfolder: "Abdul_Basit_Murattal_192kbps",
    styles: { mujawwad: "Abdul_Basit_Mujawwad_128kbps" },
  },
  { id: "sudais", everyAyahSubfolder: "Abdurrahmaan_As-Sudais_192kbps" },
  { id: "shuraym", everyAyahSubfolder: "Saood_ash-Shuraym_128kbps" },
  {
    id: "husary",
    everyAyahSubfolder: "Husary_128kbps",
    styles: { mujawwad: "Husary_128kbps_Mujawwad", muallim: "Husary_Muallim_128kbps" },
  },
  {
    id: "minshawy",
    everyAyahSubfolder: "Minshawy_Murattal_128kbps",
    styles: { mujawwad: "Minshawy_Mujawwad_192kbps" },
  },
  { id: "maher-almuaiqly", everyAyahSubfolder: "MaherAlMuaiqly128kbps" },
  { id: "muhammad-ayyoub", everyAyahSubfolder: "Muhammad_Ayyoub_128kbps" },
  { id: "abdullah-basfar", everyAyahSubfolder: "Abdullah_Basfar_192kbps" },
  { id: "yasser-dussary", everyAyahSubfolder: "Yasser_Ad-Dussary_128kbps" },
  { id: "nasser-alqatami", everyAyahSubfolder: "Nasser_Alqatami_128kbps" },
];

/**
 * The verses' translation read aloud (English, Saheeh International, read by
 * Ibrahim Walk) — the same per-verse files and naming as the recitations, so
 * the player can read each verse and then its translation. Folder verified
 * live 2026-11-05 for the first, a middle and the last verse. Other languages
 * exist on EveryAyah (Urdu, Persian, Azerbaijani, Bosnian); this is the one
 * wired in so far.
 */
export const TRANSLATION_AUDIO: TranslationAudio = {
  id: "en-sahih-walk",
  language: "en",
  everyAyahSubfolder: "English/Sahih_Intnl_Ibrahim_Walk_192kbps",
};

/**
 * Tafsir editions served by the Quran.com API — the classical Ahl al-Sunnah
 * canon from the plan (Ibn Kathir, al-Tabari, al-Qurtubi, al-Baghawi,
 * as-Sa'di), plus the short, plain-language al-Tafsir al-Muyassar (King Fahd
 * Complex), plus the abridged English Ibn Kathir so English-language
 * readers have one they can read. Resource ids copied from the API's own
 * /resources/tafsirs listing and each fetched live for 2:255 on 2026-09-30,
 * not guessed. Display names live in the UI dictionaries (`tafsir.edition.<id>`).
 */
export const TAFSIR_EDITIONS: TafsirEdition[] = [
  { id: "ibn-kathir-en", quranComId: 169, language: "en" },
  { id: "muyassar", quranComId: 16, language: "ar" },
  { id: "ibn-kathir", quranComId: 14, language: "ar" },
  { id: "saadi", quranComId: 91, language: "ar" },
  { id: "baghawi", quranComId: 94, language: "ar" },
  { id: "qurtubi", quranComId: 90, language: "ar" },
  { id: "tabari", quranComId: 15, language: "ar" },
];
