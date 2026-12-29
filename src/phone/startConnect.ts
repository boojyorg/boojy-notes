/**
 * First run chose Dropbox: the app starts under a page of its own that waits
 * for the sign-in and asks the connect's questions (`FirstConnect`), then
 * stands aside for Home. Settings has no part in it. Kept in memory alone, so
 * an app closed at the sign-in never opens the browser again by itself.
 */
type FirstConnectPage = typeof import("./FirstConnect").default;
let page: FirstConnectPage | null = null;
let begin = false;

/** Loads that page before the app renders, so it is the first frame, and has one connect begin. */
export async function startWithConnect() {
  page = (await import("./FirstConnect")).default;
  begin = true;
}

/** Whether a connect is still to begin: what the first render goes by. */
export const connectToBegin = () => begin;

/** Whether to begin that connect now: true for the first to ask, once. */
export function takeConnect() {
  const asked = begin;
  begin = false;
  return asked;
}

/** The page, on a start that began so; null on any other. */
export const firstConnectPage = () => page;
