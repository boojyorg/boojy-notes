import fs from "node:fs";
import path from "node:path";
import {
  createSyncWorker,
  readBinding,
  SignInCancelled,
  type SyncDevice,
  type SyncFiles,
} from "../../src/sync/syncWorker";
import type { ConnectQuestions } from "../../src/sync/syncFolder";
import type { HeldAnswers } from "../../src/sync/engine";
import { createSyncStatus, type SyncStatus } from "../../src/sync/syncStatus";
import { vaultKey } from "../vaultFs.js";
import { createPrivateFiles, type Sealer } from "./privateFiles";
import { createVaultStore } from "./vaultStore";

/** The folder is Dropbox's own app's to sync: two at it would each send the other's half-done work. */
export class InsideDropboxError extends Error {
  name = "InsideDropboxError";
}

const real = (dir: string) => {
  try {
    return fs.realpathSync(dir);
  } catch {
    return path.resolve(dir);
  }
};
const holds = (outer: string, inner: string) => {
  const rel = path.relative(outer, inner);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};

/** Whether either folder is in the other, wherever links lead. */
export const overlap = (a: string, b: string) => holds(real(a), real(b)) || holds(real(b), real(a));

type Worker = ReturnType<typeof createSyncWorker>;
type Vault = ReturnType<typeof createVaultStore>;

/**
 * Sync for the storage location that is open, one at a time: opening another
 * stops the first where it is, and it goes on when it is opened again. Each
 * location has its own Dropbox folder and sign-in, kept in userData under the
 * location's key (`vaultKey`).
 */
export function createDesktopSync({
  stateDir,
  sealer,
  device,
  trash,
  dropboxFolders,
  onStatus,
  onVaultFile,
}: {
  stateDir: string;
  sealer: Sealer;
  device: Omit<SyncDevice, "watch">;
  trash: (file: string) => Promise<void>;
  /** Where Dropbox's own app keeps its folders on this computer. */
  dropboxFolders: () => Promise<string[]>;
  onStatus: (status: SyncStatus) => void;
  onVaultFile: (rel: string) => void;
}) {
  const off = createSyncStatus().status();
  let open: {
    dir: string;
    worker: Worker;
    vault: Vault;
    files: SyncFiles;
    online: () => void;
  } | null = null;
  /** What each location keeps only while the app runs (`createPrivateFiles`), by its key. */
  const memories = new Map<string, Map<string, Uint8Array>>();
  /** Openings, one after another: the last worker has finished before the next begins. */
  let turn: Promise<void> = Promise.resolve();

  const status = () => open?.worker.status.status() ?? off;

  function begin(dir: string) {
    let online = () => {};
    const key = vaultKey(dir);
    const memory = memories.get(key) ?? new Map<string, Uint8Array>();
    memories.set(key, memory);
    const files = createPrivateFiles(path.join(stateDir, key), sealer, memory);
    const vault = createVaultStore({ notesDir: dir, state: files, trash, onVaultFile });
    const worker = createSyncWorker(files, vault.store, {
      ...device,
      // The app syncs whether or not its window is in front.
      watch(on) {
        online = on.online;
      },
    });
    const mine = { dir, worker, vault, files, online: () => online() };
    worker.status.subscribe((now) => {
      if (open === mine) onStatus(now);
    });
    return mine;
  }

  const current = () => {
    if (!open) throw new Error("No storage location is open");
    return open;
  };

  return {
    status,
    /** The location now open. Nothing starts for one with no Dropbox. */
    open(dir: string) {
      const before = open;
      if (before?.dir === dir) return turn;
      const mine = begin(dir);
      open = mine;
      onStatus(status());
      turn = turn
        .then(() => before?.worker.stop())
        .then(async () => {
          if (open === mine && (await readBinding(mine.files))) await mine.worker.start();
        })
        .catch((error) => console.error("[sync] not started:", error));
      return turn;
    },
    /** The app wrote to the vault, or something else did (`file`, unless sync itself just made it so). */
    localChanged(file?: string) {
      if (!open || (file && open.vault.knows(file))) return;
      open.worker.localChanged();
    },
    async noteRestored(rel: string) {
      const { vault, files } = open ?? {};
      if (files && (await readBinding(files))) await vault?.noteRestored(rel);
    },
    /** The computer woke, or came online. */
    online: () => open?.online(),

    async connect(ask: ConnectQuestions, leave?: AbortSignal) {
      const mine = current();
      const { dir, worker } = mine;
      if ((await dropboxFolders()).some((root) => overlap(root, dir))) {
        throw new InsideDropboxError("Dropbox's own app syncs this folder");
      }
      await turn;
      if (open !== mine) throw new SignInCancelled();
      await worker.start();
      await worker.connect(ask, leave);
    },
    disconnect: () => current().worker.disconnect(),
    signInAgain: () => current().worker.signInAgain(),
    syncNow: () => current().worker.syncNow(),
    answerHeld: (answers: HeldAnswers) => current().worker.answerHeld(answers),

    /**
     * Before the app goes: what was just written is sent, if that takes no
     * longer than `limit`. Anything left goes up at the next start.
     */
    async settle(limit: number) {
      const worker = open?.worker;
      if (!worker || !["waiting", "syncing"].includes(status().state)) return;
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          stop();
          resolve();
        };
        const timer = setTimeout(done, limit);
        const stop = worker.status.subscribe(({ state }) => {
          if (state !== "waiting" && state !== "syncing") done();
        });
        worker.syncNow();
      });
    },
  };
}
