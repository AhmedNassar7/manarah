import { useEffect, useState } from "react";
import {
  computePrayerTimes,
  qiblaBearing,
  qiblaDistanceKm,
  withDefaultSettings,
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  type City,
  type Coordinates,
  type DailyPrayerTimes,
  type Language,
  type UserSettings,
} from "@manarah/core";
import { findCities } from "@manarah/data";
import { ChromeSyncStore } from "@manarah/storage";
import {
  CitySearch,
  FridayReminderSetting,
  NightPrayerSetting,
  SuhoorReminderSetting,
  WeeklyFastSetting,
  LanguageProvider,
  LanguageSwitcher,
  ObservanceReminderSettings,
  PrayerCountdown,
  PrayerReminderSettings,
  QiblaCompass,
  useTranslation,
} from "@manarah/ui";

const store = new ChromeSyncStore();

// The extension popup has no Quran reader of its own, and its
// chrome.storage.sync data is a separate store from the web app's IndexedDB
// (no bridge between them). Rather than fake a "last read" preview from data
// the popup can't actually see, this links straight to the web app, which
// already resumes to `settings.lastRead` itself on load.
const MANARAH_WEB_URL = "https://ahmednassar7.github.io/manarah/";

function tomorrowsFajrFor(coordinates: Coordinates, settings: UserSettings["prayerTimesSettings"]): Date {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  return computePrayerTimes(coordinates, tomorrow, settings).fajr;
}

export function Popup() {
  const [times, setTimes] = useState<DailyPrayerTimes | null>(null);
  const [tomorrowsFajr, setTomorrowsFajr] = useState<Date | null>(null);
  const [coordinates, setCoordinates] = useState<Coordinates | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [language, setLanguage] = useState<Language>(DEFAULT_SETTINGS.language);
  const [reminders, setReminders] = useState<ReminderChoices>(DEFAULT_SETTINGS);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const settings = withDefaultSettings(await store.get<UserSettings>(SETTINGS_STORAGE_KEY));
      setLanguage(settings.language);
      setReminders(settings);

      if (settings.coordinates) {
        setCoordinates(settings.coordinates);
        setTimes(computePrayerTimes(settings.coordinates, new Date(), settings.prayerTimesSettings, settings.hijriAdjustment));
        setTomorrowsFajr(tomorrowsFajrFor(settings.coordinates, settings.prayerTimesSettings));
      }

      navigator.geolocation.getCurrentPosition(
        async (position) => {
          if (cancelled) return;
          const nextCoordinates = { latitude: position.coords.latitude, longitude: position.coords.longitude };
          // Read again: a GPS fix can take a while, and the user may have changed a setting meanwhile.
          const latest = withDefaultSettings(await store.get<UserSettings>(SETTINGS_STORAGE_KEY));
          const nextSettings: UserSettings = { ...latest, coordinates: nextCoordinates };
          await store.set(SETTINGS_STORAGE_KEY, nextSettings);
          setCoordinates(nextCoordinates);
          setTimes(computePrayerTimes(nextCoordinates, new Date(), nextSettings.prayerTimesSettings, nextSettings.hijriAdjustment));
          setTomorrowsFajr(tomorrowsFajrFor(nextCoordinates, nextSettings.prayerTimesSettings));
        },
        (geoError) => {
          if (!cancelled && !settings.coordinates) setError(geoError.message);
        }
      );
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCitySelect(city: City) {
    const nextCoordinates = { latitude: city.latitude, longitude: city.longitude };
    const settings = withDefaultSettings(await store.get<UserSettings>(SETTINGS_STORAGE_KEY));
    const nextSettings: UserSettings = { ...settings, coordinates: nextCoordinates };
    await store.set(SETTINGS_STORAGE_KEY, nextSettings);
    setError(null);
    setCoordinates(nextCoordinates);
    setTimes(computePrayerTimes(nextCoordinates, new Date(), nextSettings.prayerTimesSettings, nextSettings.hijriAdjustment));
    setTomorrowsFajr(tomorrowsFajrFor(nextCoordinates, nextSettings.prayerTimesSettings));
  }

  async function handleLanguageChange(nextLanguage: Language) {
    setLanguage(nextLanguage);
    const settings = withDefaultSettings(await store.get<UserSettings>(SETTINGS_STORAGE_KEY));
    await store.set(SETTINGS_STORAGE_KEY, { ...settings, language: nextLanguage });
  }

  async function handleRemindersChange(patch: Partial<ReminderChoices>) {
    setReminders((prev) => ({ ...prev, ...patch }));
    const settings = withDefaultSettings(await store.get<UserSettings>(SETTINGS_STORAGE_KEY));
    await store.set(SETTINGS_STORAGE_KEY, { ...settings, ...patch });
  }

  return (
    <LanguageProvider language={language} onLanguageChange={handleLanguageChange}>
      <PopupBody
        times={times}
        tomorrowsFajr={tomorrowsFajr}
        coordinates={coordinates}
        error={error}
        onCitySelect={handleCitySelect}
        reminders={reminders}
        onRemindersChange={(patch) => void handleRemindersChange(patch)}
      />
    </LanguageProvider>
  );
}

/** The reminder settings, which the extension keeps separately from the web app's. */
type ReminderChoices = Pick<
  UserSettings,
  | "prayerReminders"
  | "fridayReminder"
  | "weeklyFastReminder"
  | "suhoorReminderMinutes"
  | "nightPrayerReminder"
  | "observanceReminders"
  | "mutedObservances"
>;

interface PopupBodyProps {
  times: DailyPrayerTimes | null;
  tomorrowsFajr: Date | null;
  coordinates: Coordinates | null;
  error: string | null;
  onCitySelect: (city: City) => void;
  reminders: ReminderChoices;
  onRemindersChange: (patch: Partial<ReminderChoices>) => void;
}

function PopupBody({
  times,
  tomorrowsFajr,
  coordinates,
  error,
  onCitySelect,
  reminders,
  onRemindersChange,
}: PopupBodyProps) {
  const { t, language } = useTranslation();

  return (
    <div className="popup-shell">
      <header className="app-header">
        <h1 lang={language}>{t("app.name")}</h1>
        <LanguageSwitcher />
      </header>
      {error && (
        <div className="alert">
          <p>{error}</p>
          <CitySearch search={findCities} onSelect={onCitySelect} placeholder={t("citySearch.placeholderPopupFallback")} />
        </div>
      )}
      {times && <PrayerCountdown todaysTimes={times} tomorrowsFajr={tomorrowsFajr ?? undefined} />}
      {coordinates && (
        // No orientation sensor in a browser extension popup — static, north-up compass.
        <QiblaCompass bearing={qiblaBearing(coordinates)} distanceKm={qiblaDistanceKm(coordinates)} />
      )}
      <details className="popup-reminders">
        <summary>{t("reminders.title")}</summary>
        <PrayerReminderSettings
          reminders={reminders.prayerReminders}
          onChange={(prayerReminders) => onRemindersChange({ prayerReminders })}
        />
        <FridayReminderSetting
          enabled={reminders.fridayReminder}
          onChange={(fridayReminder) => onRemindersChange({ fridayReminder })}
        />
        <WeeklyFastSetting
          enabled={reminders.weeklyFastReminder}
          onChange={(weeklyFastReminder) => onRemindersChange({ weeklyFastReminder })}
        />
        <SuhoorReminderSetting
          minutes={reminders.suhoorReminderMinutes}
          onChange={(suhoorReminderMinutes) => onRemindersChange({ suhoorReminderMinutes })}
        />
        <NightPrayerSetting
          enabled={reminders.nightPrayerReminder}
          onChange={(nightPrayerReminder) => onRemindersChange({ nightPrayerReminder })}
        />
        <label className="settings-row">
          <span>{t("hijri.reminders")}</span>
          <input
            type="checkbox"
            checked={reminders.observanceReminders}
            onChange={(event) => onRemindersChange({ observanceReminders: event.target.checked })}
          />
        </label>
        {reminders.observanceReminders && (
          <ObservanceReminderSettings
            muted={reminders.mutedObservances}
            onChange={(mutedObservances) => onRemindersChange({ mutedObservances })}
          />
        )}
      </details>
      <a className="popup-continue-reading" href={`${MANARAH_WEB_URL}#/quran`} target="_blank" rel="noreferrer">
        <span className="popup-continue-reading-title">{t("popup.continueReading")}</span>
        <span className="popup-continue-reading-hint">{t("popup.continueReadingHint")}</span>
      </a>
    </div>
  );
}
