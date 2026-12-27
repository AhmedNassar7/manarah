import { ramadanTimetable, toCalendarDate, type UserSettings } from "@manarah/core";
import { LocationSummary, RamadanTimetable, SuhoorReminderSetting, useTranslation, type LocationSummaryProps } from "@manarah/ui";

export interface RamadanPageProps {
  locationSummary: LocationSummaryProps;
  settings: UserSettings;
  onSettingsChange: (patch: Partial<UserSettings>) => void;
}

/** The month's suhoor and iftar times: this Ramadan's while it lasts, otherwise the next one's. */
export function RamadanPage({ locationSummary, settings, onSettingsChange }: RamadanPageProps) {
  const { t } = useTranslation();
  const { coordinates, prayerTimesSettings, hijriAdjustment } = settings;
  const today = toCalendarDate(new Date());

  return (
    <>
      <h2 className="section-title">{t("ramadan.timetable")}</h2>
      <LocationSummary {...locationSummary} />
      {coordinates && (
        <RamadanTimetable
          timetable={ramadanTimetable(coordinates, today, prayerTimesSettings, hijriAdjustment)}
          todayCivil={today}
          adjustment={hijriAdjustment}
          onAdjustmentChange={(days) => onSettingsChange({ hijriAdjustment: days })}
        />
      )}
      <div className="card">
        <SuhoorReminderSetting
          minutes={settings.suhoorReminderMinutes}
          onChange={(suhoorReminderMinutes) => onSettingsChange({ suhoorReminderMinutes })}
        />
      </div>
    </>
  );
}
