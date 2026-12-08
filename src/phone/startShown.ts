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
 * told. Every screen a start can end on says so: the app, and whatever
 * stands in its place (setup, a lost folder, a move, a failure). A phone
 * without the plugin shows as it always did.
 */
export function startShown(): void {
  Start.shown().catch(() => {});
}

/**
 * The app's own telling: once, with its notes, never a blank page and then
 * an empty Home.
 */
export function useStartShown(on: boolean, loading: boolean): void {
  useEffect(() => {
    if (!on) return;
    if (!loading) return startShown();
    const late = setTimeout(startShown, NOTES_LAND_MS);
    return () => clearTimeout(late);
  }, [on, loading]);
}

/** A screen in the app's place, drawn: the launch screen goes. */
export function StartShown(): null {
  useStartShown(true, false);
  return null;
}
