import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  addHifzParts,
  daysUntilDue,
  gradeHifzPart,
  HIFZ_GRADES,
  HIFZ_PER_DAY_OPTIONS,
  hifzIntervals,
  hifzStrength,
  hifzSummary,
  hifzToday,
  removeHifzPart,
  type HifzGrade,
  type HifzPart,
  type HifzState,
  type Surah,
  type Verse,
  type VerseRef,
} from "@manarah/core";
import { formatDays, useTranslation } from "./i18n/index.js";
import { Icon } from "./icons/Icon.js";

export interface HifzPlanProps {
  surahs: Surah[];
  /** The whole Quran in parts, in mushaf order. */
  parts: HifzPart[];
  state: HifzState;
  /** Today's local day, "YYYY-MM-DD". */
  today: string;
  onChange: (state: HifzState) => void;
  /** One part was reviewed (true), or its review was undone (false). */
  onReview: (done: boolean) => void;
  loadVerses: (surah: number) => Promise<Verse[]>;
  onOpen: (ref: VerseRef) => void;
  /** Text-size multiplier for the verses, as in the reader. */
  fontScale?: number;
}

/** What was just done, and the plan to go back to if it was a slip of the finger. */
interface LastChange {
  message: string;
  before: HifzState;
  wasReview: boolean;
}

/** Names of surahs and parts, and "tomorrow / in 7 days", in the user's language. */
function useHifzText(surahs: Surah[]) {
  const { t, language } = useTranslation();
  const surahName = (number: number) => {
    const surah = surahs.find((s) => s.number === number);
    return (language === "ar" ? surah?.nameArabic : surah?.nameTransliterated) ?? String(number);
  };
  const verses = (part: HifzPart) => t(part.fromAyah === part.toAyah ? "hifz.verse" : "hifz.verses", { from: part.fromAyah, to: part.toAyah });
  const partName = (part: HifzPart) => `${surahName(part.surah)}${language === "ar" ? "،" : ","} ${verses(part)}`;
  const when = (days: number) => (days <= 1 ? t("hifz.tomorrow") : t("hifz.inDays", { days: formatDays(language, days) }));
  return { t, language, surahName, verses, partName, when };
}

/**
 * Memorization review: today's pages one at a time — recite, uncover, say how
 * it went — and below them what the person knows by heart. Fully controlled;
 * the schedule itself is `packages/core/hifz`.
 */
export function HifzPlan({ surahs, parts, state, today, onChange, onReview, loadVerses, onOpen, fontScale = 1 }: HifzPlanProps) {
  const { t, language, partName, when } = useHifzText(surahs);
  const [last, setLast] = useState<LastChange | null>(null);
  // "One more page" is for the day it was asked on.
  const [extra, setExtra] = useState({ day: today, pages: 0 });
  // Grading replaces the card, so the keyboard focus must follow to the next one.
  const moveFocus = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const extraPages = extra.day === today ? extra.pages : 0;
  const plan = useMemo(() => hifzToday(state, parts, today, extraPages), [state, parts, today, extraPages]);
  const summary = useMemo(() => hifzSummary(state, parts), [state, parts]);
  const current = plan.queue[0];

  function change(next: HifzState, message: string, wasReview = false) {
    setLast({ message, before: state, wasReview });
    onChange(next);
    if (wasReview) onReview(true);
  }

  function grade(part: HifzPart, value: HifzGrade) {
    moveFocus.current = true;
    const days = hifzIntervals(state, parts, part.id, today)[value];
    change(gradeHifzPart(state, parts, part.id, value, today), t("hifz.reviewed", { part: partName(part), when: when(days) }), true);
  }

  function undo() {
    if (!last) return;
    // The Undo button goes away: a review brings its card back, anything else returns to the heading.
    if (last.wasReview) moveFocus.current = true;
    else heading.current?.focus();
    onChange(last.before);
    if (last.wasReview) onReview(false);
    setLast(null);
  }

  // The last page of the day leaves no card to move to.
  useEffect(() => {
    if (current || !moveFocus.current) return;
    moveFocus.current = false;
    heading.current?.focus();
  }, [current]);

  const nextDue = Math.min(...parts.filter((p) => p.id in state.parts).map((p) => Math.max(1, daysUntilDue(state.parts[p.id], today))));

  return (
    <div className="hifz-grid" dir={language === "ar" ? "rtl" : "ltr"} lang={language}>
      <section className="card hifz-today">
        <div className="hifz-today-head">
          <h3 ref={heading} tabIndex={-1}>
            {t("hifz.today")}
          </h3>
          {plan.totalPages > 0 && <span>{t("hifz.progress", { done: plan.donePages, total: plan.totalPages })}</span>}
        </div>
        {plan.totalPages > 0 && (
          <div
            className="progress-bar"
            role="progressbar"
            aria-label={t("hifz.today")}
            aria-valuemin={0}
            aria-valuemax={plan.totalPages}
            aria-valuenow={plan.donePages}
          >
            <span style={{ width: `${(plan.donePages / plan.totalPages) * 100}%` }} />
          </div>
        )}

        <p className="hifz-last" role="status">
          {last && <span>{last.message}</span>}
        </p>
        {last && (
          <button type="button" className="settings-button hifz-undo" onClick={undo}>
            <Icon name="undo" size={16} /> {t("hifz.undo")}
          </button>
        )}

        {summary.parts === 0 ? (
          <>
            <p>{t("hifz.intro")}</p>
            <p className="hifz-start">{t("hifz.start")}</p>
          </>
        ) : current ? (
          <ReviewCard
            key={`${today}|${current.id}`}
            part={current}
            surahs={surahs}
            intervals={hifzIntervals(state, parts, current.id, today)}
            loadVerses={loadVerses}
            onGrade={(value) => grade(current, value)}
            onOpen={onOpen}
            fontScale={fontScale}
            moveFocus={moveFocus}
          />
        ) : (
          <div className="hifz-finished">
            <p className="hifz-finished-title">
              {plan.donePages > 0 && <Icon name="check" size={20} />} {t(plan.donePages > 0 ? "hifz.done" : "hifz.nothingDue")}
            </p>
            {plan.waitingPages > 0 ? (
              <>
                <p>{t("hifz.waiting", { count: plan.waitingPages })}</p>
                <button
                  type="button"
                  className="settings-button"
                  // From the pages already done, not from the day's amount: they differ after the amount is lowered.
                  onClick={() => {
                    moveFocus.current = true;
                    setExtra({ day: today, pages: plan.totalPages + 1 - state.perDay });
                  }}
                >
                  {t("hifz.more")}
                </button>
              </>
            ) : (
              <p>{t("hifz.nextDue", { when: when(nextDue) })}</p>
            )}
          </div>
        )}
      </section>

      <Library
        surahs={surahs}
        parts={parts}
        state={state}
        today={today}
        onChange={change}
        onPerDayChange={(perDay) => {
          setLast(null); // undoing an earlier step must not bring the old amount back
          onChange({ ...state, perDay });
        }}
      />
    </div>
  );
}

interface ReviewCardProps {
  part: HifzPart;
  surahs: Surah[];
  intervals: Record<HifzGrade, number>;
  loadVerses: (surah: number) => Promise<Verse[]>;
  onGrade: (grade: HifzGrade) => void;
  onOpen: (ref: VerseRef) => void;
  fontScale: number;
  moveFocus: { current: boolean };
}

/** One part to recite. The text is covered; the grades appear only once all of it has been uncovered, so a double tap can't grade the next part unseen. */
function ReviewCard({ part, surahs, intervals, loadVerses, onGrade, onOpen, fontScale, moveFocus }: ReviewCardProps) {
  const { t, surahName, verses, when } = useHifzText(surahs);
  const [text, setText] = useState<Verse[] | "failed" | null>(null);
  const [shown, setShown] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const question = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (moveFocus.current) heading.current?.focus();
    moveFocus.current = false;
  }, [moveFocus]);

  useEffect(() => {
    let cancelled = false;
    loadVerses(part.surah).then(
      (loaded) => !cancelled && setText(loaded),
      () => !cancelled && setText("failed"),
    );
    return () => {
      cancelled = true;
    };
  }, [loadVerses, part.surah]);

  const own = Array.isArray(text) ? text.filter((v) => v.ayah >= part.fromAyah && v.ayah <= part.toAyah) : [];
  const before = Array.isArray(text) ? text.find((v) => v.ayah === part.fromAyah - 1) : undefined;
  const uncovered = text === "failed" || (own.length > 0 && shown >= own.length);

  // The buttons that uncovered the last verse are gone: carry on at the question — without
  // scrolling to it, since the text above it is what the person is about to read.
  useEffect(() => {
    if (shown > 0 && uncovered) question.current?.focus({ preventScroll: true });
  }, [shown, uncovered]);

  return (
    <article className="hifz-card" style={fontScale !== 1 ? ({ "--reader-scale": fontScale } as CSSProperties) : undefined}>
      <h4 ref={heading} tabIndex={-1}>
        {surahName(part.surah)} <span>{verses(part)}</span>
      </h4>
      <p className="hifz-place">{t("hifz.place", { page: part.page, juz: part.juz })}</p>

      {text === null && <p>{t("hifz.loading")}</p>}
      {text === "failed" && <p>{t("hifz.textFailed")}</p>}

      {!uncovered && text !== null && (
        <>
          {before && (
            <div className="hifz-follows">
              <p>{t("hifz.follows")}</p>
              <VerseText verses={[before]} />
            </div>
          )}
          <p className="hifz-recite">{t("hifz.recite")}</p>
        </>
      )}
      {shown > 0 && <VerseText verses={own.slice(0, shown)} />}
      {!uncovered && text !== null && (
        <div className="settings-actions">
          <button type="button" className="settings-button" onClick={() => setShown(shown + 1)}>
            {t("hifz.showNext")}
          </button>
          <button type="button" className="hifz-check" onClick={() => setShown(own.length)}>
            {t("hifz.showAll")}
          </button>
        </div>
      )}

      {uncovered && (
        <>
          <p className="hifz-question" ref={question} tabIndex={-1}>
            {t("hifz.question")}
          </p>
          <div className="hifz-grades">
            {HIFZ_GRADES.map((value) => (
              <button key={value} type="button" data-grade={value} onClick={() => onGrade(value)}>
                <strong>{t(`hifz.grade.${value}`)}</strong> <small>{when(intervals[value])}</small>
              </button>
            ))}
          </div>
        </>
      )}
      <button type="button" className="hifz-open" onClick={() => onOpen({ surah: part.surah, ayah: part.fromAyah })}>
        {t("hifz.open")}
      </button>
    </article>
  );
}

function VerseText({ verses }: { verses: Verse[] }) {
  return (
    <p className="hifz-text" dir="rtl" lang="ar">
      {verses.map((v) => (
        <span key={v.ayah}>
          {v.uthmaniText} <span className="hifz-ayah">{`\uFD3F${v.ayah}\uFD3E`}</span>{" "}
        </span>
      ))}
    </p>
  );
}

interface LibraryProps {
  surahs: Surah[];
  parts: HifzPart[];
  state: HifzState;
  today: string;
  onChange: (state: HifzState, message: string) => void;
  onPerDayChange: (perDay: number) => void;
}

/** What is memorized: add a whole surah or juz', or open a juz' and tick single parts. */
function Library({ surahs, parts, state, today, onChange, onPerDayChange }: LibraryProps) {
  const { t, language, surahName } = useHifzText(surahs);
  const summary = useMemo(() => hifzSummary(state, parts), [state, parts]);
  const juzs = useMemo(() => {
    const groups = new Map<number, HifzPart[]>();
    for (const part of parts) groups.set(part.juz, [...(groups.get(part.juz) ?? []), part]);
    return [...groups];
  }, [parts]);

  function add(chosen: HifzPart[], name: string) {
    onChange(addHifzParts(state, chosen.map((p) => p.id), today), t("hifz.added", { name }));
  }

  return (
    <section className="card hifz-library">
      <h3>{t("hifz.library")}</h3>
      {summary.parts > 0 && (
        <>
          <p>{t("hifz.summary", { pages: summary.pages, parts: summary.parts })}</p>
          <label className="settings-row">
            <span>
              {t("hifz.perDay")}
              <small className="settings-hint hifz-round">{t("hifz.round", { days: formatDays(language, summary.roundDays) })}</small>
            </span>
            <select value={state.perDay} onChange={(event) => onPerDayChange(Number(event.target.value))}>
              {HIFZ_PER_DAY_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </>
      )}

      <AddRow
        label={t("hifz.addSurah")}
        buttonLabel={t("hifz.addSurahButton")}
        options={surahs.map((s) => ({ value: s.number, label: `${s.number}. ${surahName(s.number)}` }))}
        isComplete={(surah) => parts.every((p) => p.surah !== surah || p.id in state.parts)}
        onAdd={(surah) => add(parts.filter((p) => p.surah === surah), surahName(surah))}
      />
      <AddRow
        label={t("hifz.addJuz")}
        buttonLabel={t("hifz.addJuzButton")}
        options={juzs.map(([juz]) => ({ value: juz, label: t("quranNavigator.juzLabel", { n: juz }) }))}
        isComplete={(juz) => parts.every((p) => p.juz !== juz || p.id in state.parts)}
        onAdd={(juz) => add(parts.filter((p) => p.juz === juz), t("quranNavigator.juzLabel", { n: juz }))}
      />

      <p className="settings-hint">{t("hifz.partNote")}</p>
      <div className="hifz-juzs">
        {juzs.map(([juz, own]) => (
          <JuzParts key={juz} juz={juz} parts={own} surahs={surahs} state={state} today={today} onChange={onChange} />
        ))}
      </div>
      <p className="settings-hint">{t("hifz.private")}</p>
    </section>
  );
}

interface AddRowProps {
  label: string;
  buttonLabel: string;
  options: { value: number; label: string }[];
  /** Already memorized in full, so there is nothing to add. */
  isComplete: (value: number) => boolean;
  onAdd: (value: number) => void;
}

function AddRow({ label, buttonLabel, options, isComplete, onAdd }: AddRowProps) {
  const { t } = useTranslation();
  const [value, setValue] = useState("");
  const id = useId();
  return (
    <div className="hifz-add">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(event) => setValue(event.target.value)}>
        <option value="">{t("hifz.choose")}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={isComplete(option.value)}>
            {option.label}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="settings-button"
        aria-label={buttonLabel}
        disabled={value === ""}
        onClick={() => {
          onAdd(Number(value));
          setValue("");
        }}
      >
        <Icon name="plus" size={16} /> {t("hifz.add")}
      </button>
    </div>
  );
}

interface JuzPartsProps {
  juz: number;
  parts: HifzPart[];
  surahs: Surah[];
  state: HifzState;
  today: string;
  onChange: (state: HifzState, message: string) => void;
}

/** One juz' of the library, closed until opened (all 665 parts at once would be a very long page). */
function JuzParts({ juz, parts, surahs, state, today, onChange }: JuzPartsProps) {
  const { t, partName, when } = useHifzText(surahs);
  const [open, setOpen] = useState(false);
  const known = parts.filter((p) => p.id in state.parts);
  const weak = known.filter((p) => hifzStrength(state.parts[p.id]) === "weak").length;

  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <Icon name="chevron-down" size={16} />
        <span>{t("quranNavigator.juzLabel", { n: juz })}</span>
        <span className="hifz-juz-count">
          {weak > 0 && <span className="hifz-weak-count">{t("hifz.weakCount", { count: weak })}</span>}
          {known.length > 0 && <span>{t("hifz.count", { done: known.length, total: parts.length })}</span>}
        </span>
      </summary>
      {open && (
        <ul>
          {parts.map((part) => {
            const record = state.parts[part.id];
            const strength = record && hifzStrength(record);
            const due = record ? daysUntilDue(record, today) : 0;
            return (
              <li key={part.id}>
                <label className="settings-row">
                  <span>
                    {partName(part)}
                    <small className="hifz-part-detail">
                      {t("quranNavigator.pageLabel", { n: part.page })}
                      {strength && (
                        <>
                          {" · "}
                          <span data-strength={strength}>{t(`hifz.strength.${strength}`)}</span>
                          {strength !== "new" && ` · ${due <= 0 ? t("hifz.dueNow") : when(due)}`}
                        </>
                      )}
                    </small>
                  </span>
                  <input
                    type="checkbox"
                    aria-label={partName(part)}
                    checked={record !== undefined}
                    onChange={(event) =>
                      event.target.checked
                        ? onChange(addHifzParts(state, [part.id], today), t("hifz.added", { name: partName(part) }))
                        : onChange(removeHifzPart(state, part.id), t("hifz.removed", { name: partName(part) }))
                    }
                  />
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </details>
  );
}
