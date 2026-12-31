import { ReadableStream } from "node:stream/web";

/**
 * How the main process reaches Dropbox: Chromium's network, which uses the
 * system's proxy and trusts the certificates the system does (Node's own
 * fetch does neither, and a virus checker that reads traffic breaks it).
 * Failures are told as a page's `fetch` tells them, which is what sync reads
 * as offline. Each request has a limit: one cut off by the computer sleeping
 * would otherwise be waited on for good. A file is given the time it needs on
 * a slow line: going up, by its size; coming down, for as long as more arrives.
 */
const MINUTE = 60_000;
/** The slowest an upload may be, bytes a second. Nothing tells how far one has got. */
const SLOWEST = 32 * 1024;
const limitFor = (url: string, body: unknown) => {
  if (url.includes("/longpoll")) return 2.5 * MINUTE;
  return MINUTE + (body instanceof Uint8Array ? (body.length / SLOWEST) * 1000 : 0);
};
const failed = (error: unknown) =>
  new TypeError(`Failed to fetch: ${(error as Error)?.message ?? error}`);

/** `standIn` is a test's server in Dropbox's place: every host becomes a path on it. */
export const dropboxFetch = (send: typeof fetch, standIn?: string): typeof fetch =>
  (async (input: string, init?: RequestInit) => {
    const url = standIn ? input.replace("https://", `${standIn}/`) : input;
    const cut = new AbortController();
    const cutAfter = (ms: number) => setTimeout(() => cut.abort(new Error("timed out")), ms);
    let timer = cutAfter(limitFor(input, init?.body));
    let answer: Response;
    try {
      answer = await send(url, { ...init, signal: cut.signal });
    } catch (error) {
      throw failed(error);
    } finally {
      clearTimeout(timer);
    }
    if (!answer.body) return answer;
    const from = answer.body.getReader();
    const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
      async pull(to) {
        timer = cutAfter(MINUTE);
        try {
          const { done, value } = await from.read();
          if (done) to.close();
          else to.enqueue(value);
        } catch (error) {
          to.error(failed(error));
        } finally {
          clearTimeout(timer);
        }
      },
      cancel: (reason) => from.cancel(reason),
    });
    const { status, statusText, headers } = answer;
    return new Response(body as BodyInit, { status, statusText, headers });
  }) as typeof fetch;
