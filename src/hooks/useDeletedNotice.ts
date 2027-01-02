import { useCallback, useEffect, useState } from "react";
import type { DeletedNote } from "./useRecentlyDeleted";
import type { ToastKind, ToastOptions } from "./useToast";

/**
 * The notice that the open note was deleted outside the app, with its
 * Restore. It is true only while Recently Deleted holds the note: restored or
 * deleted for good there, by whichever control, the notice ends. One per note.
 */
export function useDeletedNotice({
  items,
  showToast,
  dismissToast,
}: {
  /** What Recently Deleted holds. */
  items: DeletedNote[];
  showToast: (message: string, kind: ToastKind, options: ToastOptions) => number;
  dismissToast: (id: number) => void;
}) {
  /** The notices up, by note: `listed` once the list held it, as it may be read after the notice is made. */
  const [up, setUp] = useState<{ note: string; toast: number; listed: boolean }[]>([]);

  useEffect(() => {
    const held = new Set(items.map((i) => i.id));
    const over = up.filter((n) => n.listed && !held.has(n.note));
    const seen = up.some((n) => !n.listed && held.has(n.note));
    if (!over.length && !seen) return;
    for (const { toast } of over) dismissToast(toast);
    setUp(
      up
        .filter((n) => !over.includes(n))
        .map((n) => ({ ...n, listed: n.listed || held.has(n.note) })),
    );
  }, [items, up, dismissToast]);

  return useCallback(
    (note: string, title: string, restore: () => void) => {
      const toast = showToast(
        `"${title}" was deleted outside Boojy Notes. It's kept in Recently Deleted.`,
        "notice",
        { key: `deleted-outside:${note}`, action: { label: "Restore", run: restore } },
      );
      setUp((was) => [...was.filter((n) => n.note !== note), { note, toast, listed: false }]);
    },
    [showToast],
  );
}
