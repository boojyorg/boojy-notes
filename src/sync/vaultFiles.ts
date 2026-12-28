import {
  FOLDER_STYLES_FILE,
  mergeFolderStyles,
  parseFolderStyles,
  readableFolderStyles,
  serializeFolderStyles,
} from "../utils/folderStyles";
import { mergePins, parsePins, PINS_FILE, readablePins, serializePins } from "../utils/pinned";

/** How two devices' versions of one of the app's own files become one. */
export interface VaultFile {
  /** Whether the text is this file's format: one that isn't has no say in a merge. */
  readable: (text: string) => boolean;
  /** One text from both, judged against what both last held (null: not known). */
  merge: (base: string | null, here: string, there: string) => string;
}

/**
 * The app's own files in the vault, by path: the only hidden files that sync.
 * Every device must agree on them and no one could put them back together from
 * a conflicted copy, so changes on both sides are merged. Each is no note:
 * never deleted by a sync, never counted when notes seem lost.
 */
export const VAULT_FILES: ReadonlyMap<string, VaultFile> = new Map([
  [
    PINS_FILE,
    {
      readable: (text) => readablePins(text) !== null,
      merge: (base, here, there) =>
        serializePins(mergePins(readablePins(base), parsePins(here), parsePins(there))),
    },
  ],
  [
    FOLDER_STYLES_FILE,
    {
      readable: (text) => readableFolderStyles(text) !== null,
      merge: (base, here, there) =>
        serializeFolderStyles(
          mergeFolderStyles(
            readableFolderStyles(base),
            parseFolderStyles(here),
            parseFolderStyles(there),
          ),
        ),
    },
  ],
]);
