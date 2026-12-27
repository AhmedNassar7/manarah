import {
  OBSERVANCE_REMINDER_POLICY,
  prayerReminderFor,
  RAMADAN_COUNTDOWN_REMINDER_ID,
  REMINDER_LEAD_MINUTES,
  REMINDER_PRAYERS,
  setObservanceMuted,
  setPrayerReminder,
  type PrayerName,
  type PrayerReminders,
} from "@manarah/core";
import { formatMinutes, useTranslation } from "./i18n/index.js";
import { Icon } from "./icons/Icon.js";

export interface PrayerReminderSettingsProps {
  reminders: PrayerReminders;
  onChange: (reminders: PrayerReminders) => void;
}

/** What to be notified about for each prayer: its time, the azkar after it, and an early reminder. Fully controlled. */
export function PrayerReminderSettings({ reminders, onChange }: PrayerReminderSettingsProps) {
  const { t, language } = useTranslation();
  const nameOf = (prayer: PrayerName) => t(`prayer.name.${prayer[0].toUpperCase()}${prayer.slice(1)}`);

  return (
    <table className="reminder-table">
      <thead>
        <tr>
          <th scope="col">{t("reminders.prayer")}</th>
          <th scope="col">{t("reminders.atTime")}</th>
          <th scope="col">{t("reminders.azkarAfter")}</th>
          <th scope="col">{t("reminders.before")}</th>
        </tr>
      </thead>
      <tbody>
        {REMINDER_PRAYERS.map((id) => {
          const prayer = nameOf(id);
          const reminder = prayerReminderFor(reminders, id);
          return (
            <tr key={id}>
              <th scope="row">{prayer}</th>
              <td>
                <input
                  type="checkbox"
                  aria-label={t("reminders.atTimeLabel", { prayer })}
                  checked={reminder.atTime}
                  onChange={(event) => onChange(setPrayerReminder(reminders, id, { atTime: event.target.checked }))}
                />
              </td>
              <td>
                <input
                  type="checkbox"
                  aria-label={t("reminders.azkarAfterLabel", { prayer })}
                  checked={reminder.azkarAfter}
                  onChange={(event) => onChange(setPrayerReminder(reminders, id, { azkarAfter: event.target.checked }))}
                />
              </td>
              <td>
                <select
                  aria-label={t("reminders.beforeLabel", { prayer })}
                  value={reminder.minutesBefore}
                  onChange={(event) =>
                    onChange(setPrayerReminder(reminders, id, { minutesBefore: Number(event.target.value) }))
                  }
                >
                  {REMINDER_LEAD_MINUTES.map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {minutes === 0
                        ? t("reminders.beforeOff")
                        : t("reminders.beforeOption", { count: minutes, minutes: formatMinutes(language, minutes) })}
                    </option>
                  ))}
                </select>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export interface ReminderSwitchProps {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}

function ReminderSwitch({ title, help, enabled, onChange }: ReminderSwitchProps & { title: string; help: string }) {
  return (
    <label className="settings-row">
      <div>
        <strong>{title}</strong>
        <p className="settings-hint">{help}</p>
      </div>
      <input type="checkbox" checked={enabled} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

/** The weekly Friday-morning reminder, on or off. Fully controlled. */
export function FridayReminderSetting(props: ReminderSwitchProps) {
  const { t } = useTranslation();
  return <ReminderSwitch {...props} title={t("reminders.friday")} help={t("reminders.fridayHelp")} />;
}

/** The nudge about a morning or evening list left unfinished, on or off. Fully controlled. */
export function FinishAzkarSetting(props: ReminderSwitchProps) {
  const { t } = useTranslation();
  return <ReminderSwitch {...props} title={t("reminders.finishAzkar")} help={t("reminders.finishAzkarHelp")} />;
}

export interface AdhanSettingProps extends ReminderSwitchProps {
  reciter: string;
  /** Plays the recording once, to hear what it is like. */
  onListen: () => void;
}

/** The adhan at prayer time, on or off, with a way to hear it first. Fully controlled. */
export function AdhanSetting({ reciter, onListen, ...props }: AdhanSettingProps) {
  const { t } = useTranslation();
  return (
    <div className="adhan-setting">
      <ReminderSwitch {...props} title={t("adhan.setting")} help={t("adhan.settingHelp")} />
      <button type="button" className="settings-button" onClick={onListen}>
        <Icon name="play" size={16} filled /> {t("adhan.listen", { reciter })}
      </button>
    </div>
  );
}

const OBSERVANCE_IDS = Object.keys(OBSERVANCE_REMINDER_POLICY);

export interface ObservanceReminderSettingsProps {
  /** Ids that are switched off (UserSettings.mutedObservances). */
  muted: readonly string[];
  onChange: (muted: string[]) => void;
}

/** One switch per Islamic observance, plus the "Ramadan is coming" notices. Fully controlled. */
export function ObservanceReminderSettings({ muted, onChange }: ObservanceReminderSettingsProps) {
  const { t } = useTranslation();
  const rows = [
    ...OBSERVANCE_IDS.map((id) => ({ id, label: t(`hijri.event.${id}`) })),
    { id: RAMADAN_COUNTDOWN_REMINDER_ID, label: t("reminders.ramadanCountdown") },
  ];

  return (
    <fieldset className="reminder-observances">
      <legend>{t("reminders.observances")}</legend>
      {rows.map(({ id, label }) => (
        <label key={id} className="settings-row">
          <span>{label}</span>
          <input
            type="checkbox"
            checked={!muted.includes(id)}
            onChange={(event) => onChange(setObservanceMuted(muted, id, !event.target.checked))}
          />
        </label>
      ))}
    </fieldset>
  );
}
