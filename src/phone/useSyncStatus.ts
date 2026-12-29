import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ToastKind, ToastOptions } from "../hooks/useToast";
import { getAPI } from "../services/apiProvider";
import { describeProblem, problemsKey, type SyncStatus } from "../sync/syncStatus";
import type { HeldAnswers } from "../sync/engine";
import { takeConnect } from "./reopenSettings";
import type { ConnectAnswer, ConnectPlan, ConnectQuestions } from "./syncFolder";
import { signInFailed } from "./syncWords";

/** Sync as the app sees it (install.ts hands it over on the phone). */
export interface PhoneSyncAPI {
  status(): SyncStatus;
  subscribe(listener: (status: SyncStatus) => void): () => void;
  syncNow(): void;
  /** The answer to one side holding none of the synced files; the next pass acts on it. */
  answerHeld(answer: HeldAnswers): void;
  /** Throws when the sign-in is cancelled, fails or is another account's: the one before stands. */
  signInAgain(): Promise<void>;
  /**
   * Signs in and binds a Dropbox folder, asking which when there are some and
   * always for a last word; throws when cancelled or failed, connecting nothing.
   */
  connect(ask: ConnectQuestions): Promise<void>;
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
 * the note's screen too; once every problem it told of has gone and the notes
 * are synced, a receipt says so. Being offline is no news.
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
  /** A connect waiting for its last word: Settings shows what it will do, and answers once. */
  const [confirming, setConfirming] = useState<{
    plan: ConnectPlan;
    answer: (answer: ConnectAnswer) => void;
  } | null>(null);

  useEffect(() => {
    if (!api) return;
    const leave = api.subscribe(setStatus);
    // One said between the first frame and here (offline, a pass fails at once) was missed.
    setStatus(api.status());
    return leave;
  }, [api]);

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

  const signInAgain = useCallback(
    async function again(): Promise<void> {
      try {
        await api?.signInAgain();
      } catch (error) {
        console.log("[sync] sign-in again:", (error as Error)?.message ?? error);
        if (cancelled(error)) return;
        // Said each time: the button that asked took the standing warning away.
        showToast(signInFailed(error, "sign in to"), "warning", {
          key: TOAST_KEY,
          action: { label: "Sign in again", run: again },
        });
      }
    },
    [api, showToast],
  );

  const syncNow = useCallback(() => api?.syncNow(), [api]);
  const answerHeld = useCallback((answer: HeldAnswers) => api?.answerHeld(answer), [api]);

  const connect = useCallback(async () => {
    try {
      await api?.connect({
        folder: (folders) =>
          new Promise((resolve) =>
            setChoosing({
              folders,
              answer: (folder) => {
                setChoosing(null);
                resolve(folder);
              },
            }),
          ),
        confirm: (plan) =>
          new Promise((resolve) =>
            setConfirming({
              plan,
              answer: (answer) => {
                setConfirming(null);
                resolve(answer);
              },
            }),
          ),
      });
    } catch (error) {
      if (cancelled(error)) return;
      console.log("[sync] connect:", (error as Error)?.message ?? error);
      showToast(signInFailed(error, "connect to"), "warning", { key: TOAST_KEY });
    }
  }, [api, showToast]);

  // First run chose Dropbox: the connect Settings' menu begins, begun once.
  useEffect(() => {
    if (api && takeConnect()) connect();
  }, [api, connect]);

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
    // No problem left, but nothing settled yet either: not "synced" until it is.
    if (!key && status.state !== "synced") return;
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
        ? {
            status: shown,
            choosing,
            confirming,
            syncNow,
            answerHeld,
            signInAgain,
            connect,
            disconnect,
          }
        : null,
    [api, shown, choosing, confirming, syncNow, answerHeld, signInAgain, connect, disconnect],
  );
}

export type PhoneSync = NonNullable<ReturnType<typeof useSyncStatus>>;
