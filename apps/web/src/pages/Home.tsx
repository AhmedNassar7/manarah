import { Link } from "react-router-dom";
import {
  currentHijriDate,
  dayKey,
  hifzToday,
  todaysRecord,
  qiblaBearing,
  qiblaDistanceKm,
  toCalendarDate,
  type Coordinates,
  type DailyPrayerTimes,
  type HifzState,
  type ProgressPrayer,
  type ProgressState,
} from "@manarah/core";
import { HISTORICAL_EVENTS } from "@manarah/data";
import { useHifzParts } from "../hifz-parts.js";
import { useTransitionLink } from "../view-transition.js";
import { todaysMaghrib } from "./CalendarPage.js";
import {
  HijriToday,
  Icon,
  LocationSummary,
  OnThisDay,
  PrayerHero,
  PrayerTimesList,
  ProgressCard,
  QiblaCompass,
  RamadanCountdown,
  useTranslation,
  type LocationSummaryProps,
} from "@manarah/ui";

export interface HomeProps {
  locationSummary: LocationSummaryProps;
  coordinates: Coordinates | undefined;
  times: DailyPrayerTimes | null;
  tomorrowsFajr: Date | null;
  heading: number | undefined;
  hijriAdjustment: number;
  progress: ProgressState;
  hifz: HifzState;
  onPrayerToggle: (prayer: ProgressPrayer, done: boolean) => void;
}

const QUICK_LINKS = [
  { to: "/prayer", icon: "mosque", labelKey: "app.sectionPrayer", hue: "prayer" },
  { to: "/qibla", icon: "qibla", labelKey: "app.sectionQibla", hue: "qibla" },
  { to: "/quran", icon: "quran", labelKey: "app.sectionQuran", hue: "quran" },
  { to: "/hifz", icon: "hifz", labelKey: "app.sectionHifz", hue: "hifz" },
  { to: "/hadith", icon: "hadith", labelKey: "app.sectionHadith", hue: "hadith" },
  { to: "/calendar", icon: "calendar", labelKey: "app.sectionCalendar", hue: "calendar" },
  { to: "/zakat", icon: "zakat", labelKey: "app.sectionZakat", hue: "zakat" },
  { to: "/azkar", icon: "azkar", labelKey: "app.sectionAzkar", hue: "azkar" },
  { to: "/tasbih", icon: "tasbih", labelKey: "app.sectionTasbih", hue: "tasbih" },
  { to: "/challenge", icon: "trophy", labelKey: "app.sectionChallenge", hue: "challenge" },
] as const;

function QuickLink({ link, label }: { link: (typeof QUICK_LINKS)[number]; label: string }) {
  const onClick = useTransitionLink(link.to);
  return (
    <Link to={link.to} className="home-link-card" data-hue={link.hue} onClick={onClick}>
      <Icon name={link.icon} size={24} />
      <span>{label}</span>
    </Link>
  );
}

/** On the Ramadan card: the way to the month's timetable. */
function RamadanTimetableLink() {
  const { t } = useTranslation();
  const onClick = useTransitionLink("/prayer/ramadan");
  return (
    <Link to="/prayer/ramadan" className="ramadan-card-link" aria-label={t("ramadan.timetable")} onClick={onClick}>
      {t("ramadan.timetableLink")} <Icon name="chevron-right" size={16} />
    </Link>
  );
}

/** Today's memorization review, for those who use it: how many pages are left, and the way there. */
function HifzReminder({ hifz, now }: { hifz: HifzState; now: Date }) {
  const { t } = useTranslation();
  const onClick = useTransitionLink("/hifz");
  const used = Object.keys(hifz.parts).length > 0;
  const parts = useHifzParts(used);
  if (!used || !parts) return null;
  const { totalPages, donePages } = hifzToday(hifz, parts, dayKey(now));
  if (totalPages === 0) return null;
  const left = totalPages - donePages;
  return (
    <Link to="/hifz" className="card hifz-home" data-hue="hifz" onClick={onClick}>
      <Icon name="hifz" size={24} />
      <span>{left > 0 ? t("hifz.homeLeft", { count: left }) : t("hifz.done")}</span>
      <Icon name="chevron-right" size={16} />
    </Link>
  );
}

/**
 * The landing page: the day's sky with the next prayer, the day's timetable,
 * the Ramadan countdown and the Qibla — then a way into every other section
 * (the tiles show on phones; on desktop the sidebar already does that job).
 */
export function Home({ locationSummary, coordinates, times, tomorrowsFajr, heading, hijriAdjustment, progress, hifz, onPrayerToggle }: HomeProps) {
  const { t } = useTranslation();
  const now = new Date();
  const hijri = currentHijriDate(now, { maghrib: todaysMaghrib(times, now), adjustment: hijriAdjustment });

  return (
    <>
      <LocationSummary {...locationSummary} />

      {/* Without a location there are no prayer times, so the hero is absent — keep the date visible. */}
      {!times && (
        <p className="home-hijri">
          <Icon name="calendar" size={16} /> <HijriToday hijri={hijri} />
        </p>
      )}

      <div className={times ? "home-grid home-grid-full" : "home-grid"}>
        {times && <PrayerHero todaysTimes={times} tomorrowsFajr={tomorrowsFajr ?? undefined} hijri={hijri} />}
        {times && <PrayerTimesList todaysTimes={times} tracking={{ done: todaysRecord(progress, now).prayers, onToggle: onPrayerToggle }} />}
        <div className="home-side">
          <ProgressCard progress={progress} today={now} />
          <HifzReminder hifz={hifz} now={now} />
          <RamadanCountdown todayCivil={toCalendarDate(now)} adjustment={hijriAdjustment} link={<RamadanTimetableLink />} />
          <OnThisDay events={HISTORICAL_EVENTS} todayCivil={toCalendarDate(now)} adjustment={hijriAdjustment} upcomingCount={1} />
          {coordinates && (
            <QiblaCompass
              bearing={qiblaBearing(coordinates)}
              distanceKm={qiblaDistanceKm(coordinates)}
              heading={heading}
            />
          )}
        </div>
      </div>

      <div className="home-links">
        {QUICK_LINKS.map((link) => (
          <QuickLink key={link.to} link={link} label={t(link.labelKey)} />
        ))}
      </div>
    </>
  );
}
