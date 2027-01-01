import path from "node:path";
import { app, type BrowserWindow, ipcMain, net, powerMonitor, safeStorage, shell } from "electron";
import type { HeldAnswers } from "../../src/sync/engine";
import type { ConnectAnswer, ConnectQuestions } from "../../src/sync/syncFolder";
import type { SyncProblem } from "../../src/sync/syncStatus";
import { FOLDER_STYLES_FILE } from "../../src/utils/folderStyles.js";
import { PINS_FILE } from "../../src/utils/pinned.js";
import { detectDropboxFolders } from "../dropboxFolders.js";
import { folderStylesChanged } from "../folderStyles.js";
import { pinsChanged } from "../pinned.js";
import { createDesktopSync } from "./desktopSync";
import { dropboxFetch } from "./dropboxFetch";
import { createSignInPage } from "./signInPage";

/** How long quitting waits for the last words to be sent. */
const QUIT_SETTLE_MS = 5000;

const COMPUTER: Record<string, string> = { darwin: "Mac", win32: "Windows", linux: "Linux" };

/**
 * Sync in the main process, which owns the files, and the window's calls to
 * it (`electronAPI.dropbox`). A connect asks its two questions of the window
 * (`sync-question`), which answers each by its number; a new connect, a
 * cancel or a page loading afresh leaves the one before.
 */
export function registerSync(
  getMainWindow: () => BrowserWindow | null,
  /** Every storage location in the list, by its folder. */
  locations: () => string[],
) {
  const tell = (channel: string, payload: unknown) =>
    getMainWindow()?.webContents.send(channel, payload);

  const { signInPage, openAgain } = createSignInPage((url) => shell.openExternal(url));
  const sync = createDesktopSync({
    locations,
    stateDir: path.join(app.getPath("userData"), "sync"),
    sealer: {
      available: () =>
        safeStorage.isEncryptionAvailable() &&
        // Linux without a key store "encrypts" with a password anyone can read.
        (process.platform !== "linux" || safeStorage.getSelectedStorageBackend() !== "basic_text"),
      seal: (text) => safeStorage.encryptString(text),
      open: (bytes) => safeStorage.decryptString(bytes),
    },
    device: {
      name: COMPUTER[process.platform] ?? "Computer",
      fetch: dropboxFetch(
        ((url: string, init?: RequestInit) => net.fetch(url, init)) as typeof fetch,
        // Never in an installed app: the sign-in would go wherever it says.
        app.isPackaged ? undefined : process.env.BOOJY_TEST_DROPBOX,
      ),
      signInPage,
    },
    trash: (file) => shell.trashItem(file),
    dropboxFolders: async () => (await detectDropboxFolders()).map(({ root }) => root),
    onStatus: (status) => tell("sync-status-changed", status),
    // Hidden files, which the watcher does not report.
    onVaultFile: (rel) => {
      if (rel === PINS_FILE) pinsChanged();
      if (rel === FOLDER_STYLES_FILE) folderStylesChanged();
    },
  });
  powerMonitor.on("resume", () => sync.online());

  let connecting: AbortController | null = null;
  let asked = 0;
  const waiting = new Map<number, (answer: unknown) => void>();
  const question = (leave: AbortSignal, body: object): Promise<unknown> =>
    new Promise((resolve) => {
      const id = ++asked;
      const answer = (given: unknown) => {
        waiting.delete(id);
        resolve(given);
      };
      waiting.set(id, answer);
      leave.addEventListener("abort", () => answer(null), { once: true });
      tell("sync-question", { id, ...body });
    });
  const questions = (leave: AbortSignal): ConnectQuestions => ({
    folder: async (folders, taken, account) => {
      const answer = await question(leave, { kind: "folder", folders, taken, account });
      return typeof answer === "string" ? answer : null;
    },
    confirm: async ({ account, folder, contents }) => {
      const id = asked + 1;
      void contents.then((found) => {
        if (waiting.has(id)) tell("sync-contents", { id, contents: found });
      });
      const answer = await question(leave, { kind: "confirm", account, folder });
      return answer === "connect" || answer === "other-account" ? (answer as ConnectAnswer) : null;
    },
  });

  /** A failure crosses to the window by its name: Electron passes only the message of an error thrown. */
  const outcome = async (work: () => Promise<unknown>) => {
    try {
      await work();
      return { ok: true };
    } catch (error) {
      const { name, message, problem } = error as Error & { problem?: SyncProblem };
      return { ok: false, reason: name, message, problem };
    }
  };

  ipcMain.handle("sync-status", () => sync.status());
  ipcMain.handle("sync-connect", () => {
    connecting?.abort();
    const mine = new AbortController();
    connecting = mine;
    return outcome(() => sync.connect(questions(mine.signal), mine.signal));
  });
  const leave = () => connecting?.abort();
  ipcMain.handle("sync-leave-connect", leave);
  ipcMain.handle("sync-open-page", openAgain);
  ipcMain.handle("sync-answer", (_event, id: number, answer: unknown) => waiting.get(id)?.(answer));
  ipcMain.handle("sync-disconnect", () => outcome(() => sync.disconnect()));
  ipcMain.handle("sync-sign-in-again", () => outcome(() => sync.signInAgain()));
  ipcMain.handle("sync-now", () => sync.syncNow());
  ipcMain.handle("sync-answer-held", (_event, answers: HeldAnswers) => sync.answerHeld(answers));

  // The last words written go up before the app does, for a few seconds at most.
  let settled = false;
  app.on("will-quit", (event) => {
    if (settled) return;
    settled = true;
    if (!["waiting", "syncing"].includes(sync.status().state)) return;
    event.preventDefault();
    void sync.settle(QUIT_SETTLE_MS).finally(() => app.quit());
  });

  return {
    open: (dir: string) => {
      // The same one again is setup making its folder, part-way through its connect.
      if (!sync.isOpen(dir)) leave();
      return sync.open(dir);
    },
    connectionOf: sync.connectionOf,
    forget: sync.forget,
    localChanged: sync.localChanged,
    noteRestored: sync.noteRestored,
    noteMoved: sync.noteMoved,
    leaveConnect: leave,
  };
}
