/**
 * First run, or Add location, chose Dropbox: the app starts under a page of its own that waits
 * for the sign-in and asks the connect's questions (`FirstConnect`), then
 * stands aside for Home. Settings has no part in it. Kept in memory alone, so
 * an app closed at the sign-in never opens the browser again by itself.
 */
type FirstConnectPage = typeof import("./FirstConnect").default;
let page: FirstConnectPage | null = null;
/** What a start's connect is for: a first run, or a location just added. */
export type ConnectStart = "first-run" | "added";
let begin: ConnectStart | null = null;

/** Loads that page before the app renders, so it is the first frame, and has one connect begin. */
export async function startWithConnect(from: ConnectStart = "first-run") {
  page = (await import("./FirstConnect")).default;
  begin = from;
}

/**
 * The location whose connect the next start is to begin: only the open one can
 * connect, so one added for Dropbox is opened first, which starts the app
 * again. Kept for that one reload in the page's session storage, so an app
 * closed meanwhile asks for nothing by itself.
 */
const KEY = "boojy-connect-location";
export function connectAfterRestart(id: string | null) {
  try {
    if (id) sessionStorage.setItem(KEY, id);
    else sessionStorage.removeItem(KEY);
  } catch {
    // No session storage: the location opens unconnected, and its menu offers Dropbox.
  }
}
/** Whether this start is to connect `id`, asked once. */
export function connectWasAsked(id: string) {
  try {
    const asked = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return asked === id;
  } catch {
    return false;
  }
}

/** Whether a connect is still to begin: what the first render goes by. */
export const connectToBegin = () => begin !== null;

/** What to begin a connect for now: answered to the first to ask, once; null otherwise. */
export function takeConnect() {
  const asked = begin;
  begin = null;
  return asked;
}

/** The page, on a start that began so; null on any other. */
export const firstConnectPage = () => page;
