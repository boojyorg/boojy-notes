import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ToastKind, ToastOptions } from "./useToast";
import { getAPI } from "../services/apiProvider";
import { THIS_DEVICE } from "../constants/setupCopy";
import { desktopSync } from "../services/desktopSync";
import { problemsKey, type SyncStatus } from "../sync/syncStatus";
import type { HeldAnswers } from "../sync/engine";
import { type ConnectStart, connectToBegin, takeConnect } from "../phone/startConnect";
import type { ConnectAnswer, ConnectPlan, ConnectQuestions } from "../sync/syncFolder";
import {
  answerTaken,
  describeProblem,
  keptBoth,
  signInFailed,
  UNREACHABLE,
} from "../utils/syncWords";

/** Sync as the app sees it: install.ts hands it over on the phone, `desktopSync` on a computer. */
export interface SyncAPI {
  /** Every connect stands under a page of its own, one begun in Settings too. */
  paged?: boolean;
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
   * `leave` cancels it while it waits for Dropbox.
   */
  connect(ask: ConnectQuestions, leave?: AbortSignal): Promise<void>;
  /** Dropbox's sign-in page again, while a connect waits for it; where the app can open one. */
  openPage?(): void;
  /** Forgets Dropbox; the notes stay on this device. */
  disconnect(): Promise<void>;
}

/** Syncing, or waiting to, shows only once it has lasted this long: most ends sooner, and the glyph would blink. */
export const SYNCING_SHOWS_AFTER_MS = 600;
const TOAST_KEY = "sync";
/** Apart from sync's own news, which would take it away unread. */
const KEPT_KEY = "sync-kept";
/** Dropbox's page closed without an answer (syncWorker.ts): nothing to say. */
const cancelled = (error: unknown) => (error as Error)?.name === "SignInCancelled";

/** After a connect: that it is made, kept apart from whether anything has synced. */
const FIRST_SYNC = {
  syncing: "Connected to Dropbox. The first sync is under way.",
  offline: "Connected to Dropbox, but it can't be reached now. Your notes will sync when it can.",
  synced: "Connected to Dropbox and synced",
};
const NONE_KEPT: SyncStatus["kept"] = [];

type ShowToast = (message: string, kind?: ToastKind, options?: ToastOptions) => number | undefined;

const syncAPI = (): SyncAPI | undefined =>
  (getAPI() as { sync?: SyncAPI } | undefined)?.sync ?? desktopSync();

/**
 * Sync's state, for Home's folder row on the phone and Settings' and the
 * sidebar's on the desktop; null where there is none. A new
 * problem also says so in a toast, which waits for its ×, so it is seen from
 * the note's screen too; once every problem it told of has gone and the notes
 * are synced, a receipt says so. Being offline is no news. What the person
 * asks for by hand is answered at once, and what it comes to is said, the
 * same problem met again included. Two versions kept of a note are said too,
 * whatever else sync has to say.
 */
export function useSyncStatus({
  showToast,
  dismissToast,
  openSettings,
  onConnectLeft,
  findNotes,
}: {
  showToast: ShowToast;
  dismissToast?: (id: number) => void;
  /** The way to a location's ··· menu, absent while the locations are already on screen. */
  openSettings?: () => void;
  /** A location added for Dropbox was left unconnected: it stays, on this device only. */
  onConnectLeft?: () => void;
  /** Opens Search on these words. */
  findNotes?: (words: string) => void;
}) {
  const api = useRef(syncAPI()).current;
  const [status, setStatus] = useState<SyncStatus | null>(() => api?.status() ?? null);
  const [shown, setShown] = useState<SyncStatus | null>(status);
  const told = useRef("");
  /** The person asked for a try: what it comes to is said, whether or not it is news. */
  const tried = useRef(false);
  const go = useRef({ openSettings, onConnectLeft, findNotes });
  go.current = { openSettings, onConnectLeft, findNotes };
  /** From a connect until its first sync settles: the states met since, so each is said once. */
  const firstSync = useRef<Set<SyncStatus["state"]> | null>(null);
  /** A connect waiting to be told the folder: the page it began on asks, and answers once. */
  const [choosing, setChoosing] = useState<{
    folders: string[];
    /** Another location's: shown, never offered. */
    taken: string[];
    account: string | null;
    answer: (folder: string | null) => void;
  } | null>(null);
  /** A connect waiting for its last word: that page shows what it will do, and answers once. */
  const [confirming, setConfirming] = useState<{
    plan: ConnectPlan;
    answer: (answer: ConnectAnswer) => void;
  } | null>(null);
  /** A connect not yet answered that has a page of its own: a first run's is up from the first frame. */
  const [joining, setJoining] = useState(() => !!api && connectToBegin());
  const leave = useRef<AbortController | null>(null);
  /** Ends that page with nothing connected. */
  const leftUnconnected = useRef(() => {});

  useEffect(() => {
    if (!api) return;
    const leave = api.subscribe(setStatus);
    // One said between the first frame and here (offline, a pass fails at once) was missed.
    setStatus(api.status());
    return leave;
  }, [api]);

  // A pass that ends quickly never shows as syncing, nor a save's short wait
  // for one; the state before it stays. One asked for by hand, or that follows
  // a problem, shows at once: that is the press's answer.
  // The wait is counted from the pass's start: its progress, a new status per
  // file, must not start it again, or a long pass would never show.
  const latest = useRef(status);
  latest.current = status;
  const state = status?.state;
  const passing = state === "syncing" || state === "waiting";
  // biome-ignore lint/correctness/useExhaustiveDependencies: waiting that becomes syncing starts the wait again
  useEffect(() => {
    if (!passing) return;
    const timer = setTimeout(() => setShown(latest.current), SYNCING_SHOWS_AFTER_MS);
    return () => clearTimeout(timer);
  }, [state, passing]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the new status is the trigger
  useEffect(() => {
    if (!status) return;
    const quick = passing && !status.trying;
    if (!quick || shown?.state === state || shown?.state === "problem") setShown(status);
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

  const syncNow = useCallback(() => {
    tried.current = true;
    api?.syncNow();
  }, [api]);
  const answerHeld = useCallback(
    (answer: HeldAnswers) => {
      tried.current = true;
      showToast(answerTaken(answer), "done", { key: TOAST_KEY, icon: "info" });
      api?.answerHeld(answer);
    },
    [api, showToast],
  );

  /** What a new connection has come to; trouble has its own words, which it leaves standing. */
  const tellFirstSync = useCallback(
    ({ state }: SyncStatus) => {
      const met = firstSync.current;
      if (!met || state === "off" || state === "waiting" || met.has(state)) return;
      const news = state !== "problem" && (state !== "syncing" || !met.size);
      met.add(state);
      if (state === "synced") firstSync.current = null;
      if (news) showToast(FIRST_SYNC[state], "done", { key: TOAST_KEY });
    },
    [showToast],
  );

  /** The warning of a connect that failed, which ends as the next one begins. */
  const failedToast = useRef<number | undefined>(undefined);
  const connectFrom = useCallback(
    async function from(place: ConnectStart | "settings"): Promise<void> {
      if (!api) return;
      if (failedToast.current !== undefined) dismissToast?.(failedToast.current);
      failedToast.current = undefined;
      // Under a page of its own, not (on the phone) from the location's menu.
      const first = place !== "settings" || !!api.paged;
      const mine = new AbortController();
      if (first) {
        leave.current = mine;
        setJoining(true);
      }
      // With the question's own end, in one render: no page shows between it and Home.
      const over = () => {
        if (!first || leave.current !== mine) return;
        setJoining(false);
        // Ended with a question still up: a page left by its ×.
        setChoosing(null);
        setConfirming(null);
      };
      let left = false;
      /** Not connected: a first run goes on to Home, a location added goes back to the list. */
      const unconnected = () => {
        over();
        if (left) return;
        left = true;
        if (place === "added") go.current.onConnectLeft?.();
      };
      if (first) leftUnconnected.current = unconnected;
      try {
        await api.connect(
          {
            folder: (folders, taken, account) =>
              new Promise((resolve) =>
                setChoosing({
                  folders,
                  taken,
                  account,
                  answer: (folder) => {
                    setChoosing(null);
                    if (folder === null) unconnected();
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
                    if (answer === null) unconnected();
                    else if (answer !== "other-account") over();
                    resolve(answer);
                  },
                }),
              ),
          },
          mine.signal,
        );
        firstSync.current = new Set();
        tellFirstSync(api.status());
      } catch (error) {
        unconnected();
        if (cancelled(error)) return;
        console.log("[sync] connect:", (error as Error)?.message ?? error);
        failedToast.current = showToast(signInFailed(error, "connect to"), "warning", {
          key: TOAST_KEY,
          // On Home nothing else in sight begins one.
          action:
            place === "first-run"
              ? { label: "Try again", run: () => from("first-run") }
              : undefined,
        });
      } finally {
        over();
      }
    },
    [api, showToast, dismissToast, tellFirstSync],
  );
  const connect = useCallback(
    (place: ConnectStart | "settings" = "settings") => connectFrom(place),
    [connectFrom],
  );
  /** Back, while a start's own connect waits for Dropbox. */
  const leaveConnect = useCallback(() => {
    leftUnconnected.current();
    leave.current?.abort();
  }, []);

  // First run, or Add location, chose Dropbox: the connect Settings' menu begins, begun once.
  useEffect(() => {
    const start = api ? takeConnect() : null;
    if (start) connectFrom(start);
  }, [api, connectFrom]);

  const disconnect = useCallback(async () => {
    try {
      await api?.disconnect();
      showToast(`Dropbox disconnected. Your notes stay on ${THIS_DEVICE}.`, "done", {
        key: TOAST_KEY,
      });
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
      firstSync.current = null;
      tried.current = false;
      return;
    }
    const key = problemsKey(status.problems);
    if (firstSync.current) {
      tellFirstSync(status);
      // Its receipt stands for "Synced again", which it never was before.
      if (status.state === "synced") told.current = key;
    }
    if (status.trying) return;
    const again = tried.current && !!key;
    if (!passing) tried.current = false;
    if (key === told.current && !again) return;
    // No problem left, but nothing settled yet either: not "synced" until it is.
    if (!key && status.state !== "synced") return;
    if (!key) {
      showToast("Synced again", "done", { key: TOAST_KEY });
    } else {
      const { text, action } = describeProblem(status.problems[0]);
      const settings = go.current.openSettings;
      const question = status.problems[0].kind.startsWith("all-");
      showToast(again && status.unreachable ? `${UNREACHABLE} ${text}` : text, "warning", {
        key: TOAST_KEY,
        action:
          action === "sign-in"
            ? { label: "Sign in again", run: signInAgain }
            : action === "retry"
              ? { label: "Try again", run: syncNow }
              : question && settings
                ? { label: "Open Settings", run: settings }
                : undefined,
      });
    }
    told.current = key;
  }, [status, passing, showToast, signInAgain, syncNow, tellFirstSync]);

  const kept = status?.kept ?? NONE_KEPT;
  const keptTold = useRef(0);
  useEffect(() => {
    const news = kept.length > keptTold.current;
    keptTold.current = kept.length;
    if (!news) return;
    const { text, search } = keptBoth(kept);
    showToast(text, "notice", {
      key: KEPT_KEY,
      action:
        search && go.current.findNotes
          ? { label: search.label, run: () => go.current.findNotes?.(search.words) }
          : undefined,
    });
  }, [kept, showToast]);

  // One object per shown state: the sidebar is memoised on its props.
  return useMemo(
    () =>
      api && shown
        ? {
            status: shown,
            choosing,
            confirming,
            joining,
            leaveConnect,
            openPage: api.openPage,
            syncNow,
            answerHeld,
            signInAgain,
            connect,
            disconnect,
          }
        : null,
    [
      api,
      shown,
      choosing,
      confirming,
      joining,
      leaveConnect,
      syncNow,
      answerHeld,
      signInAgain,
      connect,
      disconnect,
    ],
  );
}

export type Sync = NonNullable<ReturnType<typeof useSyncStatus>>;
