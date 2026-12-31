/// <reference types="vite/client" />

// Truthful mirror of electron/preload.js — every member below exists on the
// bridge, with argument and return shapes taken from the ipcMain handlers
// (imported from them where the main process declares one). When the preload
// changes, change this file in the same commit.

import type { MenuState } from "../../electron/appMenu";
import type { OpenRequest } from "../../electron/openRequests";
import type { OtherFile } from "../../electron/folders";
import type { UntouchedNote } from "../../electron/osTrash";
import type { Version } from "../../electron/history";
import type { SpellingState } from "../../electron/spelling";
import type { FolderStyleChoice, FolderStyleList } from "../utils/folderStyles";
import type { DropboxFolder } from "../../electron/dropboxFolders";
import type { VaultEntry } from "../../electron/vaults";
import type { HeldAnswers } from "../sync/engine";
import type { FolderContents } from "../sync/syncFolder";
import type { SyncProblem, SyncStatus } from "../sync/syncStatus";
import type { Note } from "./notes";

export type { DropboxFolder, OtherFile, SpellingState, UntouchedNote, VaultEntry };

/** How a call to Dropbox sync ended; `reason` is the error's name (`SignInCancelled`, `InsideDropboxError`). */
export type SyncOutcome =
  | { ok: true }
  | { ok: false; reason: string; message: string; problem?: SyncProblem };

/** What a connect asks the window, answered by `dropbox.answer(id, …)`; null leaves the connect. */
export type SyncQuestion =
  /** Which folder in Apps/Boojy Notes: one of these, "" for all of it, or a new name. */
  | { id: number; kind: "folder"; folders: string[]; taken: string[] }
  /** "connect" or "other-account"; what the two folders hold follows (`onContents`). */
  | { id: number; kind: "confirm"; account: string | null; folder: string };

/** userData/settings.json. */
interface DesktopSettings {
  spellCheckEnabled?: boolean;
  spellCheckLanguages?: string[];
  autoUpdateEnabled?: boolean;
  [key: string]: unknown;
}

/** One version in a note's history, as the list shows it. */
export type HistoryVersion = Omit<Version, "src">;

/** Payload of the update-status event. */
interface UpdateStatus {
  state: "idle" | "checking" | "available" | "up-to-date" | "downloading" | "downloaded" | "error";
  version?: string;
  percent?: number;
  message?: string;
}

/** Every subscriber returns an unsubscribe function. */
type Unsubscribe = () => void;

declare global {
  interface Window {
    /** Present on desktop only — the contextBridge API from electron/preload.js. */
    electronAPI?: {
      // Files / vault
      getNotesDir: () => Promise<string>;
      /** The picker, opened at `near` when `detectDropbox` answered with it; null when left. */
      chooseNotesDir: (near?: string) => Promise<string | null>;
      /** Dropbox's folders on this computer, looked for on each call; opens and saves nothing. */
      detectDropbox: () => Promise<DropboxFolder[]>;
      listVaults: () => Promise<VaultEntry[]>;
      /** Only a vault already listed, or Boojy's folder `detectDropbox` found, and present; null otherwise. */
      openVault: (dir: string) => Promise<string | null>;
      forgetVault: (dir: string) => Promise<VaultEntry[]>;
      /** The vault's name in the app alone (empty clears it); the folder keeps its own. */
      renameVault: (dir: string, name: string) => Promise<VaultEntry[]>;
      /** The picker (`near` as above), then the list gains the folder (`dir`), not yet open. Null when left. */
      addVault: (near?: string) => Promise<{ dir: string; vaults: VaultEntry[] } | null>;
      revealVault: (dir: string) => Promise<void>;
      /** First-run setup: `firstRun` only on a launch that has never had a folder. */
      getSetupState: () => Promise<{ firstRun: boolean }>;
      /** Ends setup however it ended; answers with the notes folder, made if it is the default. */
      completeSetup: () => Promise<string>;
      readAllNotes: () => Promise<Record<string, Note>>;
      /** Notes opened from outside the app (electron/openRequests.ts): those held until now, then each as it comes. */
      takeOpenRequests: () => Promise<OpenRequest[]>;
      onOpenRequest: (callback: (request: OpenRequest) => void) => Unsubscribe;
      /** The note at a path in the open location (the index's spelling): its id, and the note when the index had not met the file. */
      noteAt: (rel: string) => Promise<{ id: string; note?: Note } | null>;
      /** A note outside every storage location (electron/outsideNotes.ts): opened, or why not. */
      openOutsideNote: (
        filePath: string,
      ) => Promise<{ note?: Note; id?: string; error?: "missing" | "unreadable" }>;
      writeOutsideNote: (
        note: Note,
      ) => Promise<{ filePath: string; title: string; stale?: boolean; note?: Note }>;
      /** An outside note's file deleted, or moved out of its folder. */
      onOutsideNoteGone: (callback: (gone: { id: string; title: string }) => void) => Unsubscribe;
      /** Look at every open outside note's file again (the window is back at the front). */
      checkOutsideNotes: () => Promise<void>;
      /** The window closed a gone outside note: the main process stops looking for it. */
      forgetOutsideNote: (id: string) => Promise<void>;
      /** `title` is the basename the file actually got, which the title adopts. */
      /**
       * Writes the note and answers with the name the file got. Refused, and
       * nothing written, when the file is not the version the window last
       * took or wrote: `stale` carries the disk version as an outside change.
       */
      writeNote: (note: Note) => Promise<
        | {
            filePath: string;
            title: string;
            stale?: undefined;
            downloaded?: Note;
            /** The name and folder the file had, when this write renamed or moved it. */
            renamedFrom?: { title: string; folder: string | null };
            /** The note's first write: it had no file before. */
            created?: true;
            /** Which file the text is in now, for `trashUntouchedNote`; null if it went at once. */
            file?: string | null;
          }
        | { stale: true; note: Note }
      >;
      /** An offloaded note's text, downloaded; null when it could not be. */
      downloadNote: (id: string) => Promise<Note | null>;
      saveImage: (data: { fileName: string; dataBase64: string }) => Promise<string>;
      saveAttachment: (data: {
        fileName: string;
        dataBase64: string;
      }) => Promise<{ filename: string; size: number }>;
      pickImageFile: () => Promise<{ fileName: string; dataBase64: string } | null>;
      pickFile: () => Promise<{ fileName: string; dataBase64: string; size: number } | null>;
      openExternal: (url: string) => Promise<void>;
      openPath: (absolutePath: string) => Promise<void>;
      showItemInFolder: (absolutePath: string) => Promise<void>;
      resolveAttachment: (filename: string) => Promise<string | null>;
      /** The vault path of the file an embed names, read from its note's folder (`attachmentPath.ts`). */
      locateAttachment: (
        src: string,
        noteFolder: string | null,
        markdown?: boolean,
      ) => Promise<string | null>;
      /** Picks a missing attachment and copies it in under `filename`; false when cancelled. */
      findAttachment: (src: string, markdown?: boolean) => Promise<boolean>;
      getFileSize: (filename: string) => Promise<number | null>;
      copyImageToClipboard: (filename: string) => Promise<boolean>;
      /** A note's Markdown as plain text, with HTML for apps that take formatting. */
      copyTextToClipboard: (payload: { text: string; html?: string }) => Promise<boolean>;
      paste: () => Promise<void>;
      /** Null when the word is spelled right, else up to three guesses. */
      checkSpelling: (word: string, paragraph: string) => Promise<string[] | null>;
      /** Each paragraph's misspelled words, for the app's underline; absent on Windows, where it is Chromium's. */
      checkParagraphs?: (texts: string[]) => Promise<string[][]>;
      /** Windows: a right-click's spelling comes with the menu event, which must not be cancelled. */
      spellingFromMenu: boolean;
      getSpelling: () => Promise<SpellingState>;
      setSpelling: (change: { enabled?: boolean; languages?: string[] }) => Promise<SpellingState>;
      addDictionaryWord: (word: string) => Promise<boolean>;
      /** A spelling dictionary finished loading (off a Mac): what was checked before is stale. */
      onSpellingReady: (callback: () => void) => Unsubscribe;
      removeDictionaryWord: (word: string) => Promise<boolean>;
      openKeyboardSettings: () => Promise<void>;
      onMenuCommand: (callback: (id: string) => void) => () => void;
      setMenuState: (state: MenuState) => void;
      /** Windows and Linux: the application menu's names, for the app's own strip. */
      menuLabels: () => Promise<string[]>;
      /**
       * Opens that menu at the window point `x`, `y` (viewport pixels). `titles`, the
       * strip's names where they sit, let the pointer move the menu to another name.
       */
      popupMenu: (
        label: string,
        x: number,
        y: number,
        titles?: { label: string; left: number; top: number; right: number; bottom: number }[],
      ) => void;
      onMenuClosed: (callback: (label: string) => void) => () => void;
      onMenuOpened: (callback: (label: string) => void) => () => void;
      /** The window buttons' ground and ink, drawn over the strip's right end. */
      setTitleBarOverlay: (colors: { color: string; symbolColor: string }) => void;
      /** The system's surfaces (menus, dialogs, full screen's strip) take the app's theme. */
      setNativeTheme: (mode: "day" | "night" | "auto") => void;
      revealNote: (noteId: string) => Promise<void>;

      // Platform Trash / Recycle Bin
      trashNote: (noteId: string) => Promise<{ trashed: boolean; missing?: boolean }>;
      /**
       * A note the app made, taken back (undoing Move to new note): trashed only
       * while it is the same file with the same bytes and its source's file holds
       * the text again (electron/osTrash.ts).
       */
      trashUntouchedNote: (note: UntouchedNote) => Promise<{ trashed: boolean; missing?: boolean }>;
      /** Recently Deleted: notes the app sent to the Trash in the last 30 days. */
      listDeletedNotes: () => Promise<{ id: string; name: string; folder: string; at: number }[]>;
      restoreDeletedNote: (noteId: string) => Promise<Note | null>;
      purgeDeletedNote: (noteId: string) => Promise<boolean>;
      /** A deleted note's last text, to look at; null once it is gone for good. */
      readDeletedNote: (noteId: string) => Promise<string | null>;
      onDeletedNotesChanged: (callback: () => void) => () => void;
      /** Pinned notes by id, in order; the vault keeps their paths (electron/pinned.ts). */
      readPins: () => Promise<string[]>;
      /** Pins the note, last, or unpins it; answers the list as it now is. */
      togglePin: (noteId: string) => Promise<string[]>;
      /** Pins the notes, last and in this order (one already pinned stays put), or unpins them. */
      setPins: (noteIds: string[], on: boolean) => Promise<string[]>;
      /** Pins the note before another pin, or last (`null`). */
      placePin: (noteId: string, beforeId: string | null) => Promise<string[]>;
      onPinsChanged: (callback: () => void) => () => void;
      /** Folders' icons and colours by path (electron/folderStyles.ts). */
      readFolderStyles: () => Promise<FolderStyleList>;
      /** Gives a folder an icon or a colour, null for the default; answers every folder's. */
      styleFolder: (path: string, choice: FolderStyleChoice) => Promise<FolderStyleList>;
      onFolderStylesChanged: (callback: () => void) => () => void;
      /** Version history (electron/history.ts): a note's past, kept outside the vault. */
      history: {
        savePoint: (
          noteId: string,
        ) => Promise<
          | { ok: true; id: string; at: number }
          | { ok: false; reason: "off" | "nothing" | "unknown"; at?: number }
        >;
        name: (noteId: string, versionId: string, name: string) => Promise<boolean>;
        /** A safety save; resolves whether the file's text is now kept (electron/history.ts `mark`). */
        mark: (
          noteId: string,
          reason: "Before Replace All" | "Before restore" | "Before moving footnotes",
        ) => Promise<{ ok: true } | { ok: false; reason: "off" | "unknown" | "failed" }>;
        leave: (noteId: string) => Promise<void>;
        list: (noteId: string) => Promise<{
          versions: HistoryVersion[];
          off: boolean;
        }>;
        read: (noteId: string, versionId: string) => Promise<string | null>;
        remove: (noteId: string, versionId: string) => Promise<boolean>;
        setOff: (noteId: string, off: boolean, keep?: boolean) => Promise<void>;
        undelete: (noteId: string, version: HistoryVersion) => Promise<boolean>;
        clock24h: () => Promise<boolean | null>;
      };
      trashFile: (relPath: string) => Promise<{ trashed: boolean }>;
      readVaultFile: (relPath: string) => Promise<Uint8Array | null>;

      // Folders are directories. Vault-relative `/` paths; each mutation
      // answers with the path the disk holds (sanitised, de-duplicated).
      readFolders: () => Promise<string[]>;
      readOtherFiles: () => Promise<OtherFile[]>;
      createFolder: (relPath: string) => Promise<{ path: string }>;
      /** Rename (new name, same parent) or move (new parent) in one directory rename. */
      renameFolder: (oldRelPath: string, newRelPath: string) => Promise<{ path: string }>;
      /** Removes the directory only if nothing but OS cruft is left in it. */
      deleteFolder: (relPath: string) => Promise<{ removed: boolean }>;
      /** Copies the directory beside itself as `Name (copy)`, everything in it
       * included; the copied notes come back read from disk with their own ids. */
      duplicateFolder: (
        relPath: string,
      ) => Promise<{ path: string; folders: string[]; notes: Note[] }>;
      /** A directory appeared or vanished outside the app; re-read the folder list. */
      onFoldersChanged: (callback: () => void) => Unsubscribe;
      onAttachmentsChanged: (callback: () => void) => Unsubscribe;

      // File watcher events
      onFileChanged: (callback: (note: Note) => void) => Unsubscribe;
      /** Diagnostic trace (electron/trace.js); `trace` is a no-op unless enabled. */
      traceEnabled: boolean;
      trace: (line: string) => void;
      onFileDeleted: (callback: (data: { filePath: string }) => void) => Unsubscribe;
      /** A note renamed or moved outside the app, as the disk now holds it. */
      onFileMoved: (callback: (note: Note) => void) => Unsubscribe;
      /** The phone only: notes found to have been last edited earlier than was thought, by id. */
      onEditTimes?: (callback: (times: Record<string, number>) => void) => Unsubscribe;
      /** The window has taken up a note's new name after an outside move. */
      outsideMoveTaken: (noteId: string) => Promise<void>;
      /**
       * The window now holds these versions of its notes, as [id, `_version`]:
       * until it says so, a save over text the main process has read is refused.
       */
      versionsTaken: (versions: [id: string, version: string][]) => Promise<void>;

      // Quit/close flush handshake
      onAppWillClose: (callback: () => void) => Unsubscribe;
      flushBeforeCloseDone: () => void;

      // Auto-update (each mutation returns the full settings object)
      checkForUpdate: () => Promise<void>;
      installUpdate: () => Promise<void>;
      setAutoUpdate: (enabled: boolean) => Promise<DesktopSettings>;
      getAutoUpdate: () => Promise<boolean>;
      onUpdateStatus: (callback: (status: UpdateStatus) => void) => Unsubscribe;

      /** Dropbox sync for the open storage location (electron/sync/), where the app offers it. */
      dropbox?: {
        status: () => Promise<SyncStatus>;
        onStatus: (callback: (status: SyncStatus) => void) => Unsubscribe;
        connect: () => Promise<SyncOutcome>;
        leaveConnect: () => Promise<void>;
        /** Dropbox's sign-in page again, while one is waited for. */
        openPage: () => Promise<void>;
        onQuestion: (callback: (question: SyncQuestion) => void) => Unsubscribe;
        onContents: (
          callback: (found: { id: number; contents: FolderContents }) => void,
        ) => Unsubscribe;
        answer: (id: number, answer: string | null) => Promise<void>;
        disconnect: () => Promise<SyncOutcome>;
        signInAgain: () => Promise<SyncOutcome>;
        syncNow: () => Promise<void>;
        answerHeld: (answers: HeldAnswers) => Promise<void>;
      };

      // Window
      setWindowTitle: (title: string) => void;
      /** The interface size as a factor (1 is 100%), so the traffic lights follow their row. */
      setChromeScale: (scale: number) => void;
      /** Whether the window is in macOS full screen now (the traffic lights are hidden). */
      isFullScreen: () => Promise<boolean>;
      /** Every enter or leave of full screen after `isFullScreen` answered. */
      onFullScreenChanged: (callback: (on: boolean) => void) => Unsubscribe;
    };
    /** The Android app's vault (src/phone/install.ts): the note-file calls of `electronAPI`. */
    boojyPhoneAPI?: import("../phone/phoneVault").PhoneVaultAPI & {
      /** The bar above the keyboard's commands (src/phone/commands.ts). */
      onMenuCommand: (listener: (id: string) => void) => () => void;
      /** The system's long-press tap, as a block hold is recognised (src/phone/haptics.ts). */
      holdFelt: () => void;
      /** A finger's long press on the word at a point, for a double-tap that missed it (src/phone/selectWord.ts). */
      selectWordAt: (x: number, y: number) => Promise<void>;
      /** The address the page loads a vault file from, given its vault path (src/utils/attachmentUrl.js). */
      attachmentAddress: (rel: string) => string;
      /** Sync's state and Dropbox's connection, for Home's folder row (src/hooks/useSyncStatus.ts). */
      sync: import("../hooks/useSyncStatus").SyncAPI;
      /** The phone's storage locations (src/phone/locations.ts); opening or adding one starts the app again. */
      locations: {
        /** The list as the start found it, for the first frame; `list` reads it as it is now. */
        listed: import("../phone/locations").LocationRow[];
        list: () => Promise<import("../phone/locations").LocationRow[]>;
        open: (
          id: string,
          saved: () => Promise<unknown>,
          before?: Promise<unknown>,
        ) => Promise<void>;
        add: () => Promise<import("../phone/install").AddAnswer>;
        rename: (id: string, name: string) => Promise<void>;
        remove: (id: string) => Promise<void>;
      };
      /** `settle` is asked before the app starts again to ask for a lost folder; false holds the restart. */
      onFolderLost: (settle: () => Promise<boolean>) => void;
      /** What this start did with typing the last one couldn't save; null once asked. */
      takePutBack: () => import("../phone/unsaved").PutBack | null;
      /** The folder the notes are in, as a person reads it; null when they are inside the app. */
      notesFolder: string | null;
      /** Moves notes kept in the app's storage into a picked folder; absent when they are in one. */
      moveToFolder?: (
        saved: () => Promise<unknown>,
      ) => Promise<import("../phone/install").MoveAnswer>;
    };
    /** Capacitor's bridge, present in the Android app before any script runs. */
    Capacitor?: { isNativePlatform?: () => boolean };
  }
}
