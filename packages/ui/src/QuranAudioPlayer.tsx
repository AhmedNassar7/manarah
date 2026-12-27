import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type SyntheticEvent } from "react";
import {
  ayahAudioUrl,
  reciterStyles,
  resolveReciterStyle,
  translationAudioUrl,
  type Reciter,
  type ReciterStyle,
  type Surah,
  type TranslationAudio,
  type Verse,
} from "@manarah/core";
import { useTranslation } from "./i18n/index.js";
import { Icon } from "./icons/Icon.js";
import { VolumeControl } from "./Volume.js";

const REPEAT_OPTIONS = [1, 2, 3, 5];
const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];

export interface QuranAudioPlayerHandle {
  /** Starts playing the given ayah (e.g. from a per-verse play button in QuranReader). */
  playAyah: (ayah: number) => void;
}

export interface QuranAudioPlayerProps {
  reciters: Reciter[];
  reciterId: string;
  onReciterChange: (id: string) => void;
  surah: Surah;
  /** The surah's verses, in ayah order — defines what "next"/"previous" and end-of-surah mean. */
  verses: Verse[];
  /** How the reciter reads (murattal / mujawwad / muallim). Used where the chosen sheikh has it, else murattal. Omit for murattal only. */
  reciterStyle?: ReciterStyle;
  onReciterStyleChange?: (style: ReciterStyle) => void;
  /** A recording of the translation, read per verse. When given, a switch offers to read it after each verse. */
  translationAudio?: TranslationAudio;
  translationAudioEnabled?: boolean;
  onTranslationAudioEnabledChange?: (enabled: boolean) => void;
  /** Notified with the ayah currently sounding (null when paused/stopped), for QuranReader's playingAyah highlight. */
  onPlayingAyahChange: (ayah: number | null) => void;
}

/**
 * A persistent playback bar for Quran recitation: reciter choice, verse
 * repeat count, speed, and play/pause/prev/next — built entirely on
 * EveryAyah.com's per-verse audio files (no surah-wide file + timestamp
 * data needed), so the currently-playing ayah is always known exactly,
 * which is what lets QuranReader highlight/auto-scroll to it for free.
 * Exposes `playAyah` via ref so a per-verse "play" button elsewhere in the
 * page can start playback at a specific verse.
 */
export const QuranAudioPlayer = forwardRef<QuranAudioPlayerHandle, QuranAudioPlayerProps>(function QuranAudioPlayer(
  {
    reciters,
    reciterId,
    onReciterChange,
    reciterStyle,
    onReciterStyleChange,
    translationAudio,
    translationAudioEnabled = false,
    onTranslationAudioEnabledChange,
    surah,
    verses,
    onPlayingAyahChange,
  },
  ref
) {
  const { t } = useTranslation();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [currentAyah, setCurrentAyah] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [repeatCount, setRepeatCount] = useState(1);
  const [repeatsRemaining, setRepeatsRemaining] = useState(1);
  const [speed, setSpeed] = useState(1);
  /** What the current ayah is sounding: its recitation, or (when enabled) the translation that follows it. */
  const [phase, setPhase] = useState<"recitation" | "translation">("recitation");

  const reciter = reciters.find((r) => r.id === reciterId) ?? reciters[0];
  const style = reciter ? resolveReciterStyle(reciter, reciterStyle) : "murattal";
  const availableStyles = reciter ? reciterStyles(reciter) : [];

  useEffect(() => {
    onPlayingAyahChange(isPlaying ? currentAyah : null);
  }, [isPlaying, currentAyah, onPlayingAyahChange]);

  // Stopping the surah (leaving the page, switching surah) shouldn't leave a
  // stale "now playing" verse pointing at a surah that's no longer shown.
  useEffect(() => {
    setCurrentAyah(null);
    setIsPlaying(false);
  }, [surah.number]);

  function playAyah(ayah: number, repeats: number = repeatCount) {
    setPhase("recitation");
    setRepeatsRemaining(repeats);
    setIsPlaying(true);
    setCurrentAyah(ayah);
  }

  useImperativeHandle(ref, () => ({ playAyah: (ayah: number) => playAyah(ayah) }));

  // Loads and plays from the start whenever the target ayah or reciter
  // changes. Deliberately excludes `isPlaying` — a plain pause/resume must
  // not reload the file and restart from 0, see handlePlayPause below.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || currentAyah == null || !reciter) return;
    audio.src =
      phase === "translation" && translationAudio
        ? translationAudioUrl(translationAudio, surah.number, currentAyah)
        : ayahAudioUrl(reciter, surah.number, currentAyah, style);
    audio.playbackRate = speed;
    void audio.play();
    // `speed` is read here (a fresh load starts at the current rate) but
    // deliberately left out of the dependency list — a speed change
    // mid-verse is handled by the effect right below instead, without
    // reloading/restarting the audio from 0.
  }, [currentAyah, reciter, style, phase, surah.number]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = speed;
  }, [speed]);

  function currentIndex(): number {
    return verses.findIndex((v) => v.ayah === currentAyah);
  }

  function advance() {
    const next = verses[currentIndex() + 1];
    if (next) {
      playAyah(next.ayah);
    } else {
      setIsPlaying(false);
    }
  }

  function handleEnded() {
    // The translation is the last thing said about a verse: once it finishes, move on.
    if (phase === "translation") {
      advance();
      return;
    }
    if (repeatsRemaining > 1) {
      setRepeatsRemaining((n) => n - 1);
      void audioRef.current?.play();
      return;
    }
    // Recitation (and its repeats) done: read the translation next, if asked to.
    if (translationAudioEnabled && translationAudio) {
      setPhase("translation");
      return;
    }
    advance();
  }

  /** Paused from outside — the adhan, a phone call, headphones unplugged. (A verse that simply ends also fires "pause", just before "ended".) */
  function handlePaused(event: SyntheticEvent<HTMLAudioElement>) {
    if (event.currentTarget.paused && !event.currentTarget.ended) setIsPlaying(false);
  }

  function handlePlayPause() {
    if (currentAyah == null) {
      const first = verses[0];
      if (first) playAyah(first.ayah);
      return;
    }
    if (isPlaying) {
      audioRef.current?.pause();
      setIsPlaying(false);
    } else {
      void audioRef.current?.play();
      setIsPlaying(true);
    }
  }

  function handlePrevious() {
    const prev = verses[currentIndex() - 1];
    if (prev) playAyah(prev.ayah);
  }

  function handleNext() {
    const next = verses[currentIndex() + 1];
    if (next) playAyah(next.ayah);
  }

  function handleStop() {
    audioRef.current?.pause();
    setIsPlaying(false);
    setCurrentAyah(null);
  }

  const hasPrevious = currentAyah != null && currentIndex() > 0;
  const hasNext = currentAyah != null && currentIndex() < verses.length - 1;

  return (
    <div className="quran-audio-player">
      <audio ref={audioRef} onEnded={handleEnded} onPause={handlePaused} />

      <div className="quran-audio-player-transport">
        <button type="button" onClick={handlePrevious} disabled={!hasPrevious} aria-label={t("quranAudioPlayer.previous")}>
          <Icon name="skip-back" size={20} filled />
        </button>
        <button
          type="button"
          className="quran-audio-player-play"
          onClick={handlePlayPause}
          aria-label={isPlaying ? t("quranAudioPlayer.pause") : t("quranAudioPlayer.play")}
        >
          <Icon name={isPlaying ? "pause" : "play"} size={20} filled />
        </button>
        <button type="button" onClick={handleNext} disabled={!hasNext} aria-label={t("quranAudioPlayer.next")}>
          <Icon name="skip-forward" size={20} filled />
        </button>
        <button type="button" onClick={handleStop} disabled={currentAyah == null} aria-label={t("quranAudioPlayer.stop")}>
          <Icon name="stop" size={16} filled />
        </button>
        <span className="quran-audio-player-status">
          {currentAyah != null ? t("quranAudioPlayer.nowPlaying", { ayah: currentAyah }) : t("quranAudioPlayer.idle")}
        </span>
      </div>

      <div className="quran-audio-player-settings">
        <label>
          {t("quranAudioPlayer.reciter")}
          <select value={reciterId} onChange={(event) => onReciterChange(event.target.value)}>
            {reciters.map((r) => (
              <option key={r.id} value={r.id}>
                {t(`reciter.${r.id}`)}
              </option>
            ))}
          </select>
        </label>

        {availableStyles.length > 1 && (
          <label>
            {t("quranAudioPlayer.style")}
            <select value={style} onChange={(event) => onReciterStyleChange?.(event.target.value as ReciterStyle)}>
              {availableStyles.map((s) => (
                <option key={s} value={s}>
                  {t(`reciterStyle.${s}`)}
                </option>
              ))}
            </select>
          </label>
        )}

        <label>
          {t("quranAudioPlayer.repeat")}
          <select value={repeatCount} onChange={(event) => setRepeatCount(Number(event.target.value))}>
            {REPEAT_OPTIONS.map((n) => (
              <option key={n} value={n}>
                {n}×
              </option>
            ))}
          </select>
        </label>

        <label>
          {t("quranAudioPlayer.speed")}
          <select value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
            {SPEED_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {s}×
              </option>
            ))}
          </select>
        </label>
      </div>

      <VolumeControl className="quran-audio-player-volume" />

      {translationAudio && (
        <label className="quran-audio-player-translation">
          <input
            type="checkbox"
            checked={translationAudioEnabled}
            onChange={(event) => onTranslationAudioEnabledChange?.(event.target.checked)}
          />
          <span>{t("quranAudioPlayer.translationAfter")}</span>
        </label>
      )}
      {phase === "translation" && isPlaying && (
        <p className="quran-audio-player-phase" role="status">
          {t("quranAudioPlayer.readingTranslation")}
        </p>
      )}
    </div>
  );
});
