import { SNOOZE_MINUTES, type DueNotification, type Language, type PrayerName } from "@manarah/core";
import { azkarCategoryName, formatMinutes, translate } from "./translations.js";

export interface NotificationText {
  title: string;
  body: string;
}

/** "fajr" → the dictionary's "prayer.name.Fajr" key, shared with the prayer-times UI. */
function prayerName(prayer: PrayerName, language: Language): string {
  return translate(language, `prayer.name.${prayer[0].toUpperCase()}${prayer.slice(1)}`);
}

/** The notification's snooze button, e.g. "Snooze 10 minutes". */
export function snoozeLabel(language: Language): string {
  return translate(language, "notification.snooze", { minutes: formatMinutes(language, SNOOZE_MINUTES) });
}

/**
 * Renders core's language-neutral DueNotification into title/body text in
 * the user's language. Deliberately free of React so the extension's
 * background service worker can import it (via "@manarah/ui/notifications")
 * without bundling the component library.
 */
export function formatNotification(notification: DueNotification, language: Language): NotificationText {
  const t = (key: string, vars?: Record<string, string | number>) => translate(language, key, vars);
  const categoryList = (categories: Parameters<typeof azkarCategoryName>[0][]) =>
    categories.map((c) => azkarCategoryName(c, language)).join(language === "ar" ? "، " : ", ");

  switch (notification.type) {
    case "prayer": {
      const prayer = prayerName(notification.prayer, language);
      return { title: t("notification.prayerTitle", { prayer }), body: t(notification.iftar ? "notification.iftarBody" : "notification.prayerBody", { prayer }) };
    }
    case "prayer-soon":
      return {
        title: t("notification.prayerSoonTitle", {
          prayer: prayerName(notification.prayer, language),
          minutes: formatMinutes(language, notification.minutes),
        }),
        body: t("notification.prayerSoonBody"),
      };
    case "post-salah-azkar":
      return {
        title: t("notification.postSalahTitle", { prayer: prayerName(notification.prayer, language) }),
        body: categoryList(notification.categories),
      };
    case "azkar-reminder":
      return { title: t(`notification.slot.${notification.slot}`), body: categoryList(notification.categories) };
    case "custom-azkar":
      return {
        title: azkarCategoryName(notification.category, language),
        body: t("notification.customBody", { time: notification.time }),
      };
    case "ramadan-countdown":
      return {
        title: t("notification.ramadanCountdownTitle", { count: notification.daysAway }),
        body: t("notification.ramadanCountdownBody"),
      };
    case "friday":
      return { title: t("notification.fridayTitle"), body: t("notification.fridayBody") };
    case "suhoor":
      return {
        title: t("notification.suhoorTitle", { minutes: formatMinutes(language, notification.minutes) }),
        body: t(notification.confirm ? "notification.suhoorConfirmBody" : "notification.suhoorBody"),
      };
    case "weekly-fast":
      return { title: t(`notification.weeklyFast.${notification.day}`), body: t("notification.weeklyFastBody") };
    case "night-prayer":
      return { title: t("notification.nightPrayerTitle"), body: t("notification.nightPrayerBody") };
    case "unfinished-azkar":
      return {
        title: t(notification.category.trigger === "evening" ? "notification.finishEvening" : "notification.finishMorning"),
        body: t("notification.finishBody", { count: notification.remaining, total: notification.category.items.length }),
      };
    case "observance": {
      const isEid = notification.observance === "eid-al-fitr" || notification.observance === "eid-al-adha";
      return {
        title: t(`hijri.event.${notification.observance}`),
        body:
          notification.when === "tomorrow"
            ? t(notification.observance === "white-days" ? "notification.whiteDaysTomorrow" : "notification.observanceTomorrow")
            : t(isEid ? "notification.eidToday" : "notification.observanceToday"),
      };
    }
  }
}
