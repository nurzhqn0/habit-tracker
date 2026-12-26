import type { Preferences } from "~~/shared/types/api";
import { NO, SKIP, UNKNOWN, YES_AUTO, YES_MANUAL } from "~~/shared/types/habits";

/** `next_toggle_value` of the backend's `app/domain/models/entry.py`. The two have to agree. */
export function nextToggleValue(value: number, prefs: Preferences | null): number {
  switch (value) {
    case YES_AUTO:
      return YES_MANUAL;
    case YES_MANUAL:
      return prefs?.skip_days_enabled ? SKIP : NO;
    case SKIP:
      return NO;
    case NO:
      return prefs?.show_question_marks ? UNKNOWN : YES_MANUAL;
    default:
      return YES_MANUAL;
  }
}
