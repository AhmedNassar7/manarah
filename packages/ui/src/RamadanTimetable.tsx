import { useState } from "react";
import {
  clampHijriAdjustment,
  MAX_HIJRI_ADJUSTMENT,
  type DailyPrayerTimes,
  type RamadanTimetable as Timetable,
} from "@manarah/core";
import { useTranslation } from "./i18n/index.js";

export interface RamadanTimetableProps {
  timetable: Timetable;
  /** Today's civil date as UTC midnight (core's toCalendarDate). */
  todayCivil: Date;
  /** The user's Hijri adjustment in days. */
  adjustment: number;
  onAdjustmentChange: (days: number) => void;
}

const ALL: Array<{ key: keyof DailyPrayerTimes; name: string }> = [
  { key: "fajr", name: "Fajr" },
  { key: "sunrise", name: "Sunrise" },
  { key: "dhuhr", name: "Dhuhr" },
  { key: "asr", name: "Asr" },
  { key: "maghrib", name: "Maghrib" },
  { key: "isha", name: "Isha" },
];
const FAST = ALL.filter(({ key }) => key === "fajr" || key === "maghrib");
/** What the two ends of the fast mean, under the prayer's name. */
const ROLE: Partial<Record<keyof DailyPrayerTimes, string>> = { fajr: "ramadan.suhoorEnds", maghrib: "ramadan.iftar" };

/**
 * The whole of Ramadan, day by day: when suhoor ends and when iftar is, with
 * the other prayers on request. Its dates are calculated, so it says so, and
 * the first day can be moved to the one announced locally.
 */
export function RamadanTimetable({ timetable, todayCivil, adjustment, onAdjustmentChange }: RamadanTimetableProps) {
  const { t, language } = useTranslation();
  const [showAll, setShowAll] = useState(false);

  // "-u-nu-latn": Western digits in Arabic too, matching the rest of the app. The dates are civil days held as UTC.
  const locale = language === "ar" ? "ar-u-nu-latn" : "en";
  const time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" });
  const rowDate = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const longDate = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

  const { days } = timetable;
  const today = days.find((d) => d.date.getTime() === todayCivil.getTime());
  const shown = today ?? days[0];
  const columns = showAll ? ALL : FAST;
  const shift = clampHijriAdjustment(adjustment);
  const showTime = (at: Date) => (
    <time dateTime={at.toISOString()} dir="ltr">
      {time.format(at)}
    </time>
  );

  return (
    <section className="ramadan-timetable card" dir={language === "ar" ? "rtl" : "ltr"} lang={language}>
      <div className="ramadan-timetable-head">
        <div>
          <h3>{t("ramadan.timetableYear", { year: timetable.year })}</h3>
          <p>{t(today ? "ramadan.todayIs" : "ramadan.firstDayIs", { day: shown.day, date: longDate.format(shown.date) })}</p>
        </div>
        <dl className="ramadan-fast">
          {FAST.map(({ key }) => (
            <div key={key}>
              <dt>{t(ROLE[key]!)}</dt>
              <dd>{showTime(shown.times[key])}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="ramadan-start">
        <p>{t("ramadan.moveHelp")}</p>
        {/* A later Hijri date everywhere means that Ramadan begins earlier. */}
        <div className="settings-actions">
          <button
            type="button"
            className="settings-button"
            disabled={shift >= MAX_HIJRI_ADJUSTMENT}
            onClick={() => onAdjustmentChange(shift + 1)}
          >
            {t("ramadan.moveEarlier")}
          </button>
          <button
            type="button"
            className="settings-button"
            disabled={shift <= -MAX_HIJRI_ADJUSTMENT}
            onClick={() => onAdjustmentChange(shift - 1)}
          >
            {t("ramadan.moveLater")}
          </button>
        </div>
      </div>

      <label className="settings-row">
        <span>{t("ramadan.showAll")}</span>
        <input type="checkbox" checked={showAll} onChange={(event) => setShowAll(event.target.checked)} />
      </label>

      {/* All six times don't fit a phone: the table scrolls by itself, and the keyboard can reach it to do so. */}
      <div className="ramadan-table-scroll" role="region" aria-label={t("ramadan.timetable")} tabIndex={showAll ? 0 : undefined}>
        <table className="ramadan-table" data-all={showAll || undefined}>
          <thead>
            <tr>
              <th scope="col">{t("ramadan.day")}</th>
              {columns.map(({ key, name }) => (
                <th key={key} scope="col">
                  {t(`prayer.name.${name}`)}
                  {ROLE[key] && <small>{t(ROLE[key]!)}</small>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.day} aria-current={d === today ? "date" : undefined}>
                <th scope="row">
                  <strong>{d.day}</strong> <span>{rowDate.format(d.date)}</span>
                </th>
                {columns.map(({ key }) => (
                  <td key={key}>{showTime(d.times[key])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="settings-hint">{t("ramadan.timetableNote")}</p>
    </section>
  );
}
