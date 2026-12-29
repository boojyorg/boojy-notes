import { localDay } from "./localDay";

/** The name a note's unsaved version is kept under when the file changed outside the app. */
export function conflictCopyTitle(title: string | undefined, date = new Date()) {
  return `${title || "Untitled"} (conflicted copy ${localDay(date)})`;
}
