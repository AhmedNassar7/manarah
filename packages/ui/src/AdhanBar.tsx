import type { PrayerName } from "@manarah/core";
import { useTranslation } from "./i18n/index.js";
import { Icon } from "./icons/Icon.js";
import { VolumeControl } from "./Volume.js";

export interface AdhanBarProps {
  /** The prayer that has come in; none when the adhan is only being tried out from Settings. */
  prayer?: PrayerName;
  /** "blocked": the browser refused to play sound until the page is tapped. */
  status: "playing" | "blocked";
  reciter: string;
  onPlay: () => void;
  onStop: () => void;
}

/** Shown while the adhan sounds, with its volume and a way to stop it — or, where the browser blocked it, a way to start it. */
export function AdhanBar({ prayer, status, reciter, onPlay, onStop }: AdhanBarProps) {
  const { t, language } = useTranslation();
  const blocked = status === "blocked";
  const title = prayer
    ? t("adhan.title", { prayer: t(`prayer.name.${prayer[0].toUpperCase()}${prayer.slice(1)}`) })
    : t("adhan.name");

  return (
    <section className="adhan-bar" role="region" aria-label={t("adhan.name")} dir={language === "ar" ? "rtl" : "ltr"} lang={language}>
      <Icon name="mosque" size={24} />
      <div className="adhan-bar-text" role="status">
        <strong>{title}</strong>
        <span>{blocked ? t("adhan.blocked") : reciter}</span>
      </div>
      {blocked ? (
        <button type="button" className="settings-button" onClick={onPlay}>
          <Icon name="play" size={16} filled /> {t("adhan.play")}
        </button>
      ) : (
        <VolumeControl className="adhan-bar-volume" />
      )}
      <button type="button" className="adhan-bar-stop" aria-label={blocked ? t("adhan.dismiss") : t("adhan.stop")} onClick={onStop}>
        <Icon name={blocked ? "close" : "stop"} size={20} />
      </button>
    </section>
  );
}
