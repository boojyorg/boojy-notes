/**
 * Pinned notes, as the vault keeps them: `.boojy/pinned.json`, an ordered
 * list of vault-relative paths (`/`-separated). Paths, never note ids: an id
 * is this device's own, and the list is every device's.
 *
 * Pure, so the desktop's main process and the phone read and change the file
 * by the same rules.
 */
export const PINS_FILE = ".boojy/pinned.json";

/** One change to the list, always applied to the file as it is now. */
export type PinChange =
  /** Pin the note, last; or unpin it if it is pinned. */
  | { toggle: string }
  /** Pin these notes, last; one already pinned keeps its place. */
  | { added: string[] }
  /** Notes the app moved or renamed: each pin follows its file. */
  | { moved: [from: string, to: string][] }
  /** Notes unpinned together, or deleted by the app. */
  | { removed: string[] }
  /** Pin the note before another pin, or last (`null`, or a pin no longer there). */
  | { placed: string; before: string | null };

/**
 * The list a file's text holds. A missing file, or one that is not this
 * format, holds none: it is never repaired on read, only replaced by the
 * next change the user makes.
 */
export const parsePins = (text: string | null): string[] => readablePins(text) ?? [];

/** The list, or null when there is no file or it is not this format. */
export function readablePins(text: string | null): string[] | null {
  if (!text) return null;
  try {
    const list = (JSON.parse(text) as { pinned?: unknown } | null)?.pinned;
    if (!Array.isArray(list)) return null;
    return [...new Set(list.filter((path): path is string => typeof path === "string" && !!path))];
  } catch {
    return null;
  }
}

/**
 * Two devices changed the list apart (sync): one list from both, judged
 * against `base`, the list both last held. A pin either side added is kept
 * and one either side removed stays removed. The order is `there`'s if it
 * moved a pin both already had, with `here`'s new pins after; otherwise
 * `here`'s, with `there`'s new pins after. With no `base` (two lists that
 * never met), everything pinned on either side is kept, `there`'s first.
 *
 * Merging the result again with the same `there` gives the same list, so a
 * merge cut short is finished by doing it again.
 */
export function mergePins(
  base: readonly string[] | null,
  here: readonly string[],
  there: readonly string[],
): string[] {
  const was = new Set(base ?? []);
  const h = new Set(here);
  const t = new Set(there);
  const kept = (p: string) => (h.has(p) && t.has(p)) || ((h.has(p) || t.has(p)) && !was.has(p));
  // `here`'s order stands unless `there` moved a pin both already had.
  const thereAsBase =
    !!base &&
    there.filter((p) => was.has(p)).join("\n") === base.filter((p) => t.has(p)).join("\n");
  const [spine, rest] = thereAsBase ? [here, there] : [there, here];
  const inSpine = new Set(spine);
  return [...spine, ...rest.filter((p) => !inSpine.has(p))].filter(kept);
}

export const serializePins = (pinned: readonly string[]) =>
  `${JSON.stringify({ version: 1, pinned }, null, 2)}\n`;

/** A path that names no note here stays where it is: its note may be on its way. */
export function changePins(list: readonly string[], change: PinChange): string[] {
  if ("toggle" in change) {
    return list.includes(change.toggle)
      ? list.filter((path) => path !== change.toggle)
      : [...list, change.toggle];
  }
  if ("added" in change) return [...new Set([...list, ...change.added])];
  if ("removed" in change) return list.filter((path) => !change.removed.includes(path));
  if ("placed" in change) {
    const rest = list.filter((path) => path !== change.placed);
    const at = change.before === null ? -1 : rest.indexOf(change.before);
    return at < 0
      ? [...rest, change.placed]
      : [...rest.slice(0, at), change.placed, ...rest.slice(at)];
  }
  const to = new Map(change.moved);
  return [...new Set(list.map((path) => to.get(path) ?? path))];
}

/**
 * What tells apart pinned notes that share a name: for each, the fewest
 * closing folders of its path that no namesake shares (`Work`, then
 * `Clients/Work`), nothing for a note alone in its name or at the root.
 */
export function pinHints(
  notes: readonly { id: string; title?: string; folder?: string | null }[],
): Map<string, string> {
  const hints = new Map<string, string>();
  const byTitle = new Map<string, (typeof notes)[number][]>();
  for (const note of notes) {
    const key = note.title ?? "";
    byTitle.set(key, [...(byTitle.get(key) ?? []), note]);
  }
  for (const same of byTitle.values()) {
    if (same.length < 2) continue;
    const parts = same.map((note) => (note.folder ? note.folder.split("/") : []));
    const deepest = Math.max(...parts.map((p) => p.length));
    for (let depth = 1; depth <= Math.max(deepest, 1); depth++) {
      const tails = parts.map((p) => p.slice(-depth).join("/"));
      if (new Set(tails).size < tails.length && depth < deepest) continue;
      same.forEach((note, i) => tails[i] && hints.set(note.id, tails[i]));
      break;
    }
  }
  return hints;
}
