import { useRef, useState } from "react";
import type { AdhanSlot } from "@manarah/core";
import { useTranslation } from "./i18n/index.js";
import { Icon } from "./icons/Icon.js";
import { ReminderSwitch, type ReminderSwitchProps } from "./ReminderSettings.js";

/** What came of picking a file. */
export type ChooseAdhanResult = "saved" | "not-audio" | "too-big" | "not-saved";

export interface AdhanSettingProps extends ReminderSwitchProps {
  /** Whose recording the app comes with. */
  reciter: string;
  /** Names of the person's own files, where they picked one. */
  own: Partial<Record<AdhanSlot, string>>;
  /** Plays what is set for these prayers once, to hear what it is like. */
  onListen: (slot: AdhanSlot) => void;
  onChoose: (slot: AdhanSlot, file: File) => Promise<ChooseAdhanResult>;
  onRemove: (slot: AdhanSlot) => void;
}

/** The adhan at prayer time: on or off, and which one — the app's own recording, or files from the person's device. Fully controlled. */
export function AdhanSetting({ reciter, own, onListen, onChoose, onRemove, ...props }: AdhanSettingProps) {
  const { t } = useTranslation();
  const [message, setMessage] = useState<string | null>(null);

  async function choose(slot: AdhanSlot, file: File) {
    setMessage(t("adhan.file.checking"));
    const result = await onChoose(slot, file);
    setMessage(t(result === "saved" && !props.enabled ? "adhan.file.savedOff" : `adhan.file.${result}`));
  }

  function remove(slot: AdhanSlot) {
    onRemove(slot);
    setMessage(t(slot === "fajr" ? "adhan.file.removedFajr" : "adhan.file.removed"));
  }

  return (
    <div className="adhan-setting">
      <ReminderSwitch {...props} title={t("adhan.setting")} help={t("adhan.settingHelp")} />
      <SlotRow slot="others" own={own.others} current={own.others ?? reciter} onListen={onListen} onChoose={choose} onRemove={remove} />
      <SlotRow slot="fajr" own={own.fajr} current={own.fajr} onListen={onListen} onChoose={choose} onRemove={remove} />
      <p className="adhan-message" role="status">
        {message}
      </p>
      <p className="settings-hint">{t("adhan.file.help")}</p>
    </div>
  );
}

interface SlotRowProps {
  slot: AdhanSlot;
  /** The person's own file, if they picked one. */
  own: string | undefined;
  /** What plays now; none when these prayers are silent. */
  current: string | undefined;
  onListen: (slot: AdhanSlot) => void;
  onChoose: (slot: AdhanSlot, file: File) => Promise<void>;
  onRemove: (slot: AdhanSlot) => void;
}

function SlotRow({ slot, own, current, onListen, onChoose, onRemove }: SlotRowProps) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const prayers = t(`adhan.slot.${slot}`);

  return (
    <div className="adhan-slot" role="group" aria-label={prayers}>
      <p className="adhan-slot-name">
        <strong>{prayers}</strong> <span>{current ? <bdi>{current}</bdi> : t("adhan.silent")}</span>
      </p>
      <div className="settings-actions">
        {current && (
          <button type="button" className="settings-button" onClick={() => onListen(slot)}>
            <Icon name="play" size={16} filled /> {t("adhan.listen")}
          </button>
        )}
        <button type="button" className="settings-button" onClick={() => input.current?.click()}>
          <Icon name="upload" size={16} /> {t("adhan.file.choose")}
        </button>
        {own && (
          <button type="button" className="settings-button" onClick={() => onRemove(slot)}>
            <Icon name="close" size={16} /> {t(slot === "fajr" ? "adhan.file.remove" : "adhan.file.useBuiltIn")}
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="audio/*"
        hidden
        aria-label={`${t("adhan.file.choose")} — ${prayers}`}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = ""; // so the same file can be picked again
          if (file) void onChoose(slot, file);
        }}
      />
    </div>
  );
}
