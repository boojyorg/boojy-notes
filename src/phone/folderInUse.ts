import { folderLabel, type PickedFolder } from "./folderFiles";

/** A folder a storage location keeps its notes in, and what the location is called. */
export interface HeldFolder {
  folder: PickedFolder;
  location: string;
}

/**
 * Why a picked folder can't be a location's: one location has it (`same`), it
 * is `inside` that location's folder, or `around` it. Two locations over the
 * same files would each sync, and delete, the other's.
 */
export interface FolderInUse {
  inUse: "same" | "inside" | "around";
  /** The location in the way. */
  location: string;
  /** Its folder, as a person reads it. */
  folder: string;
}

/** A granted tree's place on the phone (`primary:Documents/Notes`), read from its address. */
const placeOf = (tree: string) => {
  const at = tree.indexOf("/tree/");
  return at < 0 ? tree : decodeURIComponent(tree.slice(at + 6));
};

/** How the folder `tree` shares files with one of `held`; null when it shares none. */
export function folderInUse(tree: string, held: HeldFolder[]): FolderInUse | null {
  const picked = placeOf(tree);
  for (const { folder, location } of held) {
    const place = placeOf(folder.tree);
    const inUse =
      picked === place
        ? "same"
        : picked.startsWith(`${place}/`)
          ? "inside"
          : place.startsWith(`${picked}/`)
            ? "around"
            : null;
    if (inUse) return { inUse, location, folder: folderLabel(folder) };
  }
  return null;
}

/** The refusal in words: which location is in the way, where it is, and what to choose instead. */
export function whyInUse({ inUse, location, folder }: FolderInUse) {
  if (inUse === "same")
    return `The location “${location}” already keeps its notes in that folder (${folder}). Choose a different folder.`;
  if (inUse === "inside")
    return `That folder is inside ${folder}, where the location “${location}” keeps its notes. Choose a folder outside it.`;
  return `That folder contains ${folder}, where the location “${location}” keeps its notes. Choose a folder that doesn't contain it.`;
}
