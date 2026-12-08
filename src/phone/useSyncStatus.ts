import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ToastKind, ToastOptions } from "../hooks/useToast";
import { getAPI } from "../services/apiProvider";
import { describeProblem, problemsKey, type SyncStatus } from "../sync/syncStatus";
import type { AllDeletedAnswer } from "../sync/engine";
import type { ChooseFolder } from "./syncFolder";

/** Sync as the app sees it (install.ts hands it over on the phone). */
export interface PhoneSyncAPI {
  status(): SyncStatus;
  subscribe(listener: (status: SyncStatus) => void): () => void;
  syncNow(): void;
  /** The answer to Dropbox holding none of the synced files; the next pass acts on it. */
  answerAllDeleted(answer: AllDeletedAnswer): void;
  /** Throws when the sign-in is cancelled or fails; nothing changes then. */
  signInAgain(): Promise<void>;
  /**
   * Signs in and binds a Dropbox folder, asking which when there are some;
   * throws when cancelled or failed, connecting nothing.
   */
  connect(choose: ChooseFolder): Promise<void>;
  /** Forgets Dropbox; the notes stay on the phone. */
  disconnect(): Promise<void>;
}

/** Syncing shows only once a pass has taken this long: most end sooner, and the glyph would blink. */
export const SYNCING_SHOWS_AFTER_MS = 600;
const TOAST_KEY = "sync";
/** Dropbox's page closed without an answer (phoneSync.ts): nothing to say. */
const cancelled = (error: unknown) => (error as Error)?.name === "SignInCancelled";

type ShowToast = (message: string, kind?: ToastKind, options?: ToastOptions) => unknown;

const syncAPI = (): PhoneSyncAPI | undefined =>
  (getAPI() as { sync?: PhoneSyncAPI } | undefined)?.sync;

/**
 * Sync's state for Home's folder row, on the phone; null elsewhere. A new
 * problem also says so in a toast, which waits for its ×, so it is seen from
 * the note's screen too; once every problem it told of has gone, a receipt
 * says so. Being offline is no news.
 */
export function useSyncStatus({ showToast }: { showToast: ShowToast }) {
  const api = useRef(syncAPI()).current;
  const [status, setStatus] = useState<SyncStatus | null>(() => api?.status() ?? null);
  const [shown, setShown] = useState<SyncStatus | null>(status);
  const told = useRef("");
  /** A connect waiting to be told the folder: Settings asks, and answers once. */
  const [choosing, setChoosing] = useState<{
    folders: string[];
    answer: (folder: string | null) => void;
  } | null>(null);

  useEffect(() => api?.subscribe(setStatus), [api]);

  // A pass that ends quickly never shows as syncing; the state before it stays.
  // The wait is counted from the pass's start: its progress, a new status per
  // file, must not start it again, or a long pass would never show.
  const latest = useRef(status);
  latest.current = status;
  const syncing = status?.state === "syncing";
  useEffect(() => {
    if (!syncing) return;
    const timer = setTimeout(() => setShown(latest.current), SYNCING_SHOWS_AFTER_MS);
    return () => clearTimeout(timer);
  }, [syncing]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the new status is the trigger
  useEffect(() => {
    if (status && (status.state !== "syncing" || shown?.state === "syncing")) setShown(status);
  }, [status]);

  const signInAgain = useCallback(async () => {
    try {
      await api?.signInAgain();
    } catch (error) {
      // Cancelled: the problem still stands and says what to do.
      console.log("[sync] sign-in again:", (error as Error)?.message ?? error);
    }
  }, [api]);

  const syncNow = useCallback(() => api?.syncNow(), [api]);
  const answerAllDeleted = useCallback(
    (answer: AllDeletedAnswer) => api?.answerAllDeleted(answer),
    [api],
  );

  const connect = useCallback(async () => {
    try {
      await api?.connect(
        (folders) =>
          new Promise((resolve) =>
            setChoosing({
              folders,
              answer: (folder) => {
                setChoosing(null);
                resolve(folder);
              },
            }),
          ),
      );
    } catch (error) {
      if (cancelled(error)) return;
      showToast(`Couldn't connect to Dropbox: ${(error as Error)?.message ?? error}`, "warning", {
        key: TOAST_KEY,
      });
    }
  }, [api, showToast]);

  const disconnect = useCallback(async () => {
    try {
      await api?.disconnect();
      showToast("Dropbox disconnected. Your notes stay on this phone.", "done", { key: TOAST_KEY });
    } catch (error) {
      showToast(`Couldn't disconnect Dropbox: ${(error as Error)?.message ?? error}`, "warning", {
        key: TOAST_KEY,
      });
    }
  }, [api, showToast]);

  useEffect(() => {
    if (!status) return;
    // Nothing connected is nothing to tell of; a later connect starts afresh.
    if (status.state === "off") {
      told.current = "";
      return;
    }
    const key = problemsKey(status.problems);
    if (key === told.current) return;
    if (!key) {
      showToast("Synced again", "done", { key: TOAST_KEY });
    } else {
      const { text, action } = describeProblem(status.problems[0]);
      showToast(text, "warning", {
        key: TOAST_KEY,
        action:
          action === "sign-in"
            ? { label: "Sign in again", run: signInAgain }
            : action === "retry"
              ? { label: "Try again", run: syncNow }
              : undefined,
      });
    }
    told.current = key;
  }, [status, showToast, signInAgain, syncNow]);

  // One object per shown state: the sidebar is memoised on its props.
  return useMemo(
    () =>
      api && shown
        ? { status: shown, choosing, syncNow, answerAllDeleted, signInAgain, connect, disconnect }
        : null,
    [api, shown, choosing, syncNow, answerAllDeleted, signInAgain, connect, disconnect],
  );
}

export type PhoneSync = NonNullable<ReturnType<typeof useSyncStatus>>;
