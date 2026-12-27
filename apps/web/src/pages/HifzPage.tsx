import { useNavigate } from "react-router-dom";
import { dayKey, readerFontScale, type HifzState, type VerseRef } from "@manarah/core";
import { getVersesForSurah, SURAHS } from "@manarah/data";
import { HifzPlan, useTranslation } from "@manarah/ui";
import { useHifzParts } from "../hifz-parts.js";
import { withViewTransition } from "../view-transition.js";

export interface HifzPageProps {
  state: HifzState;
  onChange: (state: HifzState) => void;
  onReview: (done: boolean) => void;
  onNavigate: (ref: VerseRef) => void;
  readerFontStep: number;
}

/** Memorization review: what is due today, and what is known by heart. */
export function HifzPage({ state, onChange, onReview, onNavigate, readerFontStep }: HifzPageProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const parts = useHifzParts(true);

  return (
    <>
      <h2 className="section-title">{t("hifz.title")}</h2>
      {parts ? (
        <HifzPlan
          surahs={SURAHS}
          parts={parts}
          state={state}
          today={dayKey(new Date())}
          onChange={onChange}
          onReview={onReview}
          loadVerses={getVersesForSurah}
          onOpen={(ref) => {
            onNavigate(ref);
            withViewTransition(() => navigate("/quran"));
          }}
          fontScale={readerFontScale(readerFontStep)}
        />
      ) : (
        <p>{t("hifz.loading")}</p>
      )}
    </>
  );
}
