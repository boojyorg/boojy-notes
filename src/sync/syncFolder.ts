/**
 * The Dropbox folder a device's notes sync with: one in Apps/Boojy Notes,
 * the only part of a Dropbox the app can reach, or that folder itself,
 * written "". Chosen at a connect and kept in the binding
 * (`state/binding.json`); changing it is a disconnect and a connect.
 */

/** What Dropbox calls the app's folder, and so what the notes' folder is called when it is that one. */
export const APP_FOLDER = "Boojy Notes";

/**
 * Asked at a connect while Dropbox holds folders there: one of `folders`, ""
 * for the app folder itself, a new name, or null to connect nothing.
 */
export type ChooseFolder = (
  folders: string[],
  /** Those this device's other storage locations sync with, in the account signed in: never offered. */
  taken: string[],
  /** The email of the account signed in; null when Dropbox has none it has verified. */
  account: string | null,
) => Promise<string | null>;

/** A Dropbox folder another storage location on this device syncs with. */
export interface TakenFolder {
  folder: string;
  /** Whose Dropbox; unknown in a binding made before accounts were bound. */
  accountId?: string;
}
/** The folders of `others` that are in this account, or may be. */
export const takenIn = (accountId: string, others: TakenFolder[]) =>
  others.filter((t) => !t.accountId || t.accountId === accountId).map((t) => t.folder);

/** Whether each side holds any files, in folders too; null where that couldn't be found out. */
export interface FolderContents {
  /** The storage location's folder, on this device. */
  here: boolean | null;
  dropbox: boolean | null;
}

/** What a connect is about to do, for the person to check before it does. */
export interface ConnectPlan {
  /** The email of the account signed in; null when Dropbox has none it has verified. */
  account: string | null;
  /** The Dropbox folder, "" for the app folder itself. */
  folder: string;
  /** Looked up while the question is on show; never rejects. */
  contents: Promise<FolderContents>;
}

/** Go on, sign in again with another account, or connect nothing. */
export type ConnectAnswer = "connect" | "other-account" | null;

/** What a connect asks the person, in this order; nothing is kept or synced before `confirm` says so. */
export interface ConnectQuestions {
  folder: ChooseFolder;
  confirm: (plan: ConnectPlan) => Promise<ConnectAnswer>;
}

/** Whether a folder in Dropbox can be a location's: not an app's hidden one, nor the pictures' store. */
export const holdsNotes = (folder: string) =>
  !folder.startsWith(".") && folder.toLowerCase() !== "attachments";

/**
 * The folder a choice names: the one Dropbox holds under that name (it
 * ignores case), else a new one, which the first pass makes. Throws for a
 * name that is no single folder.
 */
export function folderChosen(choice: string, folders: string[]) {
  if (choice === "") return "";
  const name = choice.trim();
  if (!name || /[/\\]/.test(name) || !holdsNotes(name)) {
    throw new Error("That folder name can't be used");
  }
  return folders.find((f) => f.toLowerCase() === name.toLowerCase()) ?? name;
}

/** The folder's name as Home and Settings show it. */
export const syncFolderName = (folder: string) => folder || APP_FOLDER;

/**
 * Where the folder is in a Dropbox, as the desktop shows a location there.
 * Dropbox names the Apps folder in the account's language and the app can't
 * see which, so `Apps` is the usual name, not a promise.
 */
export const syncFolderPath = (folder: string) =>
  `Dropbox/Apps/${APP_FOLDER}${folder ? `/${folder}` : ""}`;

/**
 * Whether `folder` is one another storage location on this device syncs with
 * (`taken`): the same folder, or the app folder itself beside any folder in
 * it. Two locations over one Dropbox folder would each read the other's
 * notes as its own, and delete them.
 */
export const folderClash = (folder: string, taken: string[]) =>
  taken.some((t) => t === "" || folder === "" || t.toLowerCase() === folder.toLowerCase());
