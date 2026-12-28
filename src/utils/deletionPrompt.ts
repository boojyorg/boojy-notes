/**
 * What to ask before a deletion, if anything. One place owns the wording so
 * every prompt says what actually happens rather than what sounds dramatic.
 *
 * Desktop moves a note's Markdown file to the OS Trash, where it can be
 * recovered; a single note therefore goes at once (with a quiet toast), and
 * only a folder or a bulk selection asks first. A file in a folder that is
 * not a Boojy Notes note is never touched; the folder itself is removed only
 * when nothing is left in it, and the prompt says so. The web build has no
 * Trash: deletion is permanent there, so every kind asks, in the danger colour.
 * The phone has no system Trash either: its notes go to Recently Deleted.
 */

export type DeletionKind = "note" | "folder" | "bulk";

export interface DeletionPrompt {
  title: string;
  message: string;
  confirmLabel: string;
  danger: boolean;
}

export interface DeletionContext {
  /** How many notes the action removes, those inside its folders included. */
  count: number;
  /** A bulk selection's folders, and how many of `count` lie inside them. */
  folders?: number;
  inside?: number;
  /** A bulk selection's rows, as its menu counts them: `3 items`. */
  selected?: string;
  /** The note's title, or the folder's name, for the wording. */
  name?: string;
  /** Web deletion is permanent; desktop deletion is a move to the Trash. */
  isWeb: boolean;
  /** The phone's notes go to its Recently Deleted, not a system Trash. */
  isPhone?: boolean;
}

const notes = (n: number) => `${n} note${n === 1 ? "" : "s"}`;

/** A selection with folders in it always asks, and counts what is inside them. */
function mixedPrompt({
  count,
  folders = 0,
  inside = 0,
  selected,
  isWeb,
}: DeletionContext): DeletionPrompt {
  const where = `inside the selected folder${folders === 1 ? "" : "s"}`;
  const fate = isWeb ? "be permanently deleted" : "move to the system Trash";
  const lead =
    count === 0
      ? `There are no notes ${where}.`
      : inside === count
        ? `${notes(count)} ${where} will ${fate}.`
        : `${notes(count)} will ${fate}${inside ? `, ${inside} of them ${where}` : ""}.`;
  return {
    title: `Delete ${selected}?`,
    message: isWeb
      ? `${lead} This can't be undone.`
      : `${lead} Any file that is not a note stays exactly where it is, and a folder is removed only if nothing is left in it.`,
    confirmLabel: isWeb || count === 0 ? "Delete" : "Move to Trash",
    danger: isWeb,
  };
}

export function deletionPrompt(kind: DeletionKind, ctx: DeletionContext): DeletionPrompt | null {
  const { count, isWeb } = ctx;
  const name = ctx.name || "Untitled";
  if (kind === "bulk" && ctx.folders) return mixedPrompt(ctx);

  if (isWeb) {
    if (kind === "note")
      return {
        title: "Delete note?",
        message: `"${name}" will be permanently deleted. This can't be undone.`,
        confirmLabel: "Delete",
        danger: true,
      };
    if (kind === "folder")
      return {
        title: "Delete folder?",
        message: `"${name}" and all notes inside it will be permanently deleted. This can't be undone.`,
        confirmLabel: "Delete",
        danger: true,
      };
    if (count === 0) return null;
    return {
      title: `Delete ${notes(count)}?`,
      message: "These will be permanently deleted. This can't be undone.",
      confirmLabel: "Delete",
      danger: true,
    };
  }

  // Desktop: a single note is recoverable from the Trash, so it needs no prompt.
  if (kind === "note") return null;

  if (kind === "folder") {
    // No note is at stake: an empty directory goes, one holding other files stays.
    if (count === 0) return null;
    if (ctx.isPhone)
      return {
        title: `Move ${notes(count)} to Recently Deleted?`,
        message: `The ${count === 1 ? "note" : "notes"} in "${name}" will wait in Recently Deleted for 30 days. Any file in it that is not a note stays exactly where it is, and the folder is removed only if nothing is left in it.`,
        confirmLabel: "Delete",
        danger: false,
      };
    return {
      title: `Move ${notes(count)} to the Trash?`,
      message: `The ${count === 1 ? "note" : "notes"} in "${name}" will move to the system Trash. Any file in it that is not a note stays exactly where it is, and the folder is removed only if nothing is left in it.`,
      confirmLabel: "Move to Trash",
      danger: false,
    };
  }

  if (count === 0) return null;
  if (ctx.isPhone)
    return {
      title: `Move ${notes(count)} to Recently Deleted?`,
      message: `${count === 1 ? "It" : "They"} can be restored from Recently Deleted for 30 days. Nothing else is touched.`,
      confirmLabel: "Delete",
      danger: false,
    };
  return {
    title: `Move ${notes(count)} to the Trash?`,
    message: `${count === 1 ? "It" : "They"} can be restored from the system Trash. Nothing else is touched.`,
    confirmLabel: "Move to Trash",
    danger: false,
  };
}

/** The toast after a single desktop note has been sent to the Trash. */
/** A note the app deleted: it waits in Recently Deleted (and the OS Trash) for 30 days. */
export function binnedToast(name?: string): string {
  return `"${name || "Untitled"}" moved to Recently Deleted`;
}

export function trashedToast(name?: string): string {
  return `"${name || "Untitled"}" moved to the Trash`;
}
