import http from "node:http";
import type { SyncDevice } from "../../src/sync/syncWorker";

/**
 * Dropbox's page opens in the person's own browser, which Dropbox then sends
 * to an address on this computer that the app listens at for that one
 * sign-in. A `boojynotes://` link would need every system to know it belongs
 * to the app. Dropbox takes only the addresses registered for the app, port
 * included, so this one is fixed.
 */
export const SIGN_IN_PORT = 47823;
const REDIRECT = `http://localhost:${SIGN_IN_PORT}/oauth`;

/** Nobody says when a browser's tab is closed: a sign-in left this long is cancelled. */
const LEFT_AFTER_MS = 10 * 60_000;

const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Boojy Notes</title>
<meta name="viewport" content="width=device-width">
<style>:root{color-scheme:light dark}body{font:18px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0 24px;text-align:center}</style>
<p>Go back to Boojy Notes to continue.<br>You can close this tab.</p></html>`;

export function createSignInPage(openInBrowser: (url: string) => Promise<void>) {
  /** The page of the sign-in under way, for a person who closed or lost it. */
  let current: string | null = null;
  const signInPage: SyncDevice["signInPage"] = ({ answered, left }) => {
    const leaving = setTimeout(left, LEFT_AFTER_MS);
    // This sign-in's own mark: any page or program here can call the address,
    // and only Dropbox's answer may end the wait.
    let state: string | null = null;
    const server = http.createServer((request, response) => {
      const url = new URL(request.url ?? "/", REDIRECT);
      const ours = state !== null && url.searchParams.get("state") === state;
      if (request.method !== "GET" || url.pathname !== "/oauth" || !ours) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        // The code is in this page's address: nothing may keep or pass it on.
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        Connection: "close",
      });
      response.end(PAGE);
      answered(url.searchParams);
    });
    return {
      redirectUri: REDIRECT,
      async open(url) {
        state = new URL(url).searchParams.get("state");
        await new Promise<void>((resolve, reject) => {
          server.once("error", reject);
          // This computer alone, never the network.
          server.listen(SIGN_IN_PORT, "127.0.0.1", resolve);
        });
        current = url;
        await openInBrowser(url);
      },
      close() {},
      async end() {
        clearTimeout(leaving);
        current = null;
        server.close();
        server.closeIdleConnections();
      },
    };
  };
  return {
    signInPage,
    /** Opens it again: the same sign-in, still listened for. */
    async openAgain() {
      if (current) await openInBrowser(current);
    },
  };
}
