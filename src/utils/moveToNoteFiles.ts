/**
 * Whether the files a run of blocks names (a picture, a PDF) are the same
 * ones from another folder. A path in a note may be read from the note's own
 * folder, and unlike a path to a note it is never rewritten, so a run that
 * would lose or swap one stays. The disk is asked, not the sidebar's list,
 * which is capped and re-read only now and then.
 */
import type { Block, NoteData } from "../types/notes";
import { pathsToFiles } from "./linkRewrite";
import { vaultLinkPlaces } from "./vaultLinkTarget";

/** `locate-attachment`: the vault path of the file `src` names for a note in `folder`. */
export type LocateFile = (
  src: string,
  folder: string | null,
  markdown?: boolean,
) => Promise<string | null>;

/** A vault path as a Markdown address, so that no character of it is read as anything else. */
const address = (path: string) => path.split("/").map(encodeURIComponent).join("/");

/** The file a Markdown link opens, in the order a click looks (`handleVaultLinkClick`). */
async function linkedFile(dest: string, folder: string | null, locate: LocateFile) {
  const places = (vaultLinkPlaces(dest, folder) ?? []).filter((p) => p.path);
  for (const { path } of places) {
    // The answer is another path when only a file of that name was found.
    if ((await locate(address(path), null, true)) === path) return path;
  }
  const bare = places.find((p) => !p.path.includes("/"));
  return bare ? locate(address(bare.path), null, true) : null;
}

export async function filesStay(
  blocks: readonly Block[],
  from: string | null,
  to: string | null,
  noteData: NoteData,
  locate: LocateFile | undefined,
): Promise<boolean> {
  if (!locate) return true;
  for (const b of blocks) {
    if ((b.type !== "image" && b.type !== "file") || !b.src) continue;
    const markdown = (b as { format?: string }).format === "md";
    if ((await locate(b.src, from, markdown)) !== (await locate(b.src, to, markdown))) return false;
  }
  for (const dest of pathsToFiles(blocks, from, noteData)) {
    if ((await linkedFile(dest, from, locate)) !== (await linkedFile(dest, to, locate)))
      return false;
  }
  return true;
}
