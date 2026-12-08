import { useEffect } from "react";
import { registerPlugin } from "@capacitor/core";

/** The app's own native plugin (android/…/StartPlugin.java). */
const Start = registerPlugin<{ shown(): Promise<void> }>("Start");

/**
 * How long a start that rendered without its notes gives them to arrive
 * before it shows anyway. Notes read before the render (install.ts) are in
 * the list well inside it; a read still going is not waited for.
 */
export const NOTES_LAND_MS = 150;

/**
 * Lets go of Android's launch screen, which MainActivity keeps up until
 * told: the app shows once, with its notes, never as a blank page and then
 * an empty Home. A phone without the plugin shows as it always did.
 */
export function useStartShown(on: boolean, loading: boolean): void {
  useEffect(() => {
    if (!on) return;
    const shown = () => void Start.shown().catch(() => {});
    if (!loading) return shown();
    const late = setTimeout(shown, NOTES_LAND_MS);
    return () => clearTimeout(late);
  }, [on, loading]);
}
