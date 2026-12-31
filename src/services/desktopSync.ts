import type { SyncAPI } from "../hooks/useSyncStatus";
import type { FolderContents } from "../sync/syncFolder";
import { createSyncStatus, SyncProblemError, type SyncStatus } from "../sync/syncStatus";
import type { SyncOutcome } from "../types/global";

type Bridge = NonNullable<NonNullable<Window["electronAPI"]>["dropbox"]>;

/** A call that failed in the main process, as the error it was: known by its name. */
function settled(outcome: SyncOutcome) {
  if (outcome.ok) return;
  const { reason, message, problem } = outcome;
  if (problem) throw new SyncProblemError(problem);
  // What `fetch` throws, which is how being offline is known.
  if (reason === "TypeError") throw new TypeError(message);
  throw Object.assign(new Error(message), { name: reason });
}

/** The desktop's sync, which the main process runs (electron/sync/), as the shared hook asks for it. */
export function createDesktopSyncAPI(bridge: Bridge): SyncAPI {
  // The window draws before the main process can answer: off until it has.
  let latest: SyncStatus = createSyncStatus().status();
  let heard = false;
  const listeners = new Set<(status: SyncStatus) => void>();
  const take = (status: SyncStatus) => {
    heard = true;
    latest = status;
    for (const listener of listeners) listener(status);
  };
  bridge.onStatus(take);
  bridge.status().then(
    // An event since the question is newer than its answer.
    (status) => !heard && take(status),
    (error) => console.error("[sync] no status:", error),
  );

  return {
    paged: true,
    status: () => latest,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    openPage: () => void bridge.openPage(),
    syncNow: () => void bridge.syncNow(),
    answerHeld: (answers) => void bridge.answerHeld(answers),
    signInAgain: async () => settled(await bridge.signInAgain()),
    disconnect: async () => settled(await bridge.disconnect()),
    async connect(ask, leave) {
      const found = new Map<number, (contents: FolderContents) => void>();
      const stops = [
        bridge.onQuestion(async (question) => {
          // A connect that was left: the next one's questions are not its own.
          if (leave?.aborted) return;
          if (question.kind === "folder") {
            const folder = await ask.folder(question.folders, question.taken, question.account);
            await bridge.answer(question.id, folder);
            return;
          }
          const { id, account, folder } = question;
          const contents = new Promise<FolderContents>((resolve) => found.set(id, resolve));
          await bridge.answer(id, await ask.confirm({ account, folder, contents }));
        }),
        bridge.onContents(({ id, contents }) => found.get(id)?.(contents)),
      ];
      const end = () => void bridge.leaveConnect();
      leave?.addEventListener("abort", end, { once: true });
      try {
        settled(await bridge.connect());
      } finally {
        leave?.removeEventListener("abort", end);
        for (const stop of stops) stop();
      }
    },
  };
}

let api: SyncAPI | undefined;
/** One for the window's life; undefined where the desktop offers no Dropbox. */
export function desktopSync() {
  const bridge = window.electronAPI?.dropbox;
  if (bridge) api ??= createDesktopSyncAPI(bridge);
  return api;
}
