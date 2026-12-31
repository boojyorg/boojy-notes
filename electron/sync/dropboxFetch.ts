/**
 * How the main process reaches Dropbox: Chromium's network, which uses the
 * system's proxy and trusts the certificates the system does (Node's own
 * fetch does neither, and a virus checker that reads traffic breaks it).
 * Failures are told as a page's `fetch` tells them, which is what sync reads
 * as offline. Each request has a limit: one cut off by the computer sleeping
 * would otherwise be waited on for good.
 */
const MINUTE = 60_000;
const limitFor = (url: string) =>
  url.includes("/longpoll") ? 2.5 * MINUTE : url.includes("//content.") ? 10 * MINUTE : MINUTE;

/** `standIn` is a test's server in Dropbox's place: every host becomes a path on it. */
export const dropboxFetch = (send: typeof fetch, standIn?: string): typeof fetch =>
  (async (input: string, init?: RequestInit) => {
    const url = standIn ? input.replace("https://", `${standIn}/`) : input;
    try {
      return await send(url, { ...init, signal: AbortSignal.timeout(limitFor(input)) });
    } catch (error) {
      throw new TypeError(`Failed to fetch: ${(error as Error)?.message ?? error}`);
    }
  }) as typeof fetch;
