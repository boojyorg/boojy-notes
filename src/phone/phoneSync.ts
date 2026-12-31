import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import type { TakenFolder } from "../sync/syncFolder";
import {
  createSyncWorker,
  type SyncDevice,
  type SyncFiles,
  type SyncStore,
} from "../sync/syncWorker";

/** Dropbox's page comes back through this address, which the app answers. */
const REDIRECT = "boojynotes://oauth";
/** Back from the browser with no answer from Dropbox in this long: cancelled. */
const SIGN_IN_GRACE_MS = 2000;

/**
 * Android's side of a sign-in and of the worker's wake-ups. Dropbox's page
 * opens in the phone's browser, over the app: back in the app with no answer
 * means the page was closed. The web view's `online` event is not relied on:
 * it did not fire after aeroplane mode.
 */
export const phoneDevice: SyncDevice = {
  signInPage({ answered, left }) {
    let back = false;
    let leaving: ReturnType<typeof setTimeout> | undefined;
    const handles = [
      App.addListener("appUrlOpen", ({ url }) => {
        if (!url.startsWith(REDIRECT)) return;
        back = true;
        clearTimeout(leaving);
        answered(new URL(url.replace(REDIRECT, "https://localhost/oauth")).searchParams);
      }),
      App.addListener("resume", () => {
        if (back) return;
        clearTimeout(leaving);
        leaving = setTimeout(() => {
          if (!back) left();
        }, SIGN_IN_GRACE_MS);
      }),
    ];
    return {
      redirectUri: REDIRECT,
      open: (url) => Browser.open({ url }),
      close: () => {
        Browser.close().catch(() => {});
      },
      async end() {
        clearTimeout(leaving);
        for (const handle of handles) (await handle).remove();
      },
    };
  },
  watch({ active, online }) {
    App.addListener("appStateChange", ({ isActive }) => active(isActive));
    window.addEventListener("online", online);
  },
};

/** Sign-in and sync for one of the phone's storage locations (`syncWorker.ts`). */
export const createPhoneSync = (
  files: SyncFiles,
  local: SyncStore,
  options?: { taken?: () => Promise<TakenFolder[]> },
) => createSyncWorker(files, local, phoneDevice, options);
