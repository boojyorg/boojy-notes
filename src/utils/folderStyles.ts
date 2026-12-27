import { remapFolderPath, withinFolder } from "./vaultPath";

/**
 * The icons and colours given to folders, as the vault keeps them:
 * `.boojy/folders.json`, by vault-relative path (`/`-separated). Only what was
 * chosen is written: a folder that looks as every folder does has no entry,
 * and a choice this version doesn't know is kept, drawn as the default.
 *
 * Pure, so the desktop's main process and the phone read and change the file
 * by the same rules. A Map, never an object: a folder may be called anything.
 */
export const FOLDER_STYLES_FILE = ".boojy/folders.json";

export interface FolderStyle {
  icon?: string;
  colour?: string;
}
export type FolderStyles = ReadonlyMap<string, FolderStyle>;
/** The same as it crosses to the window. */
export type FolderStyleList = [path: string, style: FolderStyle][];

/** What the picker asks for: null is the default, a part left out stays as it is. */
export interface FolderStyleChoice {
  icon?: string | null;
  colour?: string | null;
}

/** The colours in the picker's order; null is the default. `theme.folderColours` holds the inks. */
export const FOLDER_COLOURS = [
  { id: null, label: "Default" },
  { id: "red", label: "Red" },
  { id: "orange", label: "Orange" },
  { id: "yellow", label: "Yellow" },
  { id: "green", label: "Green" },
  { id: "blue", label: "Blue" },
  { id: "purple", label: "Purple" },
  { id: "pink", label: "Pink" },
] as const;

/** The icons in the picker's order, six to a row; null is the default. `Icons.jsx` draws them. */
export const FOLDER_ICONS = [
  { id: null, label: "Folder" },
  { id: "house", label: "House" },
  { id: "briefcase", label: "Briefcase" },
  { id: "graduation-cap", label: "Graduation cap" },
  { id: "book-open", label: "Open book" },
  { id: "file-text", label: "Document" },
  { id: "heart", label: "Heart" },
  { id: "star", label: "Star" },
  { id: "lightbulb", label: "Light bulb" },
  { id: "bookmark", label: "Bookmark" },
  { id: "calendar-days", label: "Calendar" },
  { id: "list-checks", label: "Checklist" },
  { id: "utensils", label: "Utensils" },
  { id: "shopping-cart", label: "Shopping cart" },
  { id: "wallet", label: "Wallet" },
  { id: "plane", label: "Plane" },
  { id: "car", label: "Car" },
  { id: "map-pin", label: "Map pin" },
  { id: "dumbbell", label: "Dumbbell" },
  { id: "leaf", label: "Leaf" },
  { id: "music", label: "Music" },
  { id: "camera", label: "Camera" },
  { id: "wrench", label: "Wrench" },
  { id: "gift", label: "Gift" },
] as const;

/** One change, always applied to the file as it is now. A folder takes what is in it along. */
export type FolderStyleChange =
  | { path: string; choice: FolderStyleChoice }
  /** Renamed or moved by the app: whatever the new path was once given gives way. */
  | { moved: [from: string, to: string] }
  | { copied: [from: string, to: string] }
  /** Deleted, or a path about to be a new folder's. */
  | { removed: string };

/** The parts that were chosen, or null for none. */
function kept({ icon, colour }: { icon?: unknown; colour?: unknown }): FolderStyle | null {
  const style: FolderStyle = {};
  if (typeof icon === "string" && icon) style.icon = icon;
  if (typeof colour === "string" && colour) style.colour = colour;
  return style.icon || style.colour ? style : null;
}

/** The styles, or null when there is no file or it is not this format. */
export function readableFolderStyles(text: string | null): FolderStyles | null {
  if (!text) return null;
  try {
    const folders = (JSON.parse(text) as { folders?: unknown } | null)?.folders;
    if (!folders || typeof folders !== "object" || Array.isArray(folders)) return null;
    const styles = new Map<string, FolderStyle>();
    for (const [path, value] of Object.entries(folders)) {
      const style = value && typeof value === "object" ? kept(value) : null;
      if (path && style) styles.set(path, style);
    }
    return styles;
  } catch {
    return null;
  }
}

/** An absent or unreadable file gives none: never repaired on read, only replaced by the next choice. */
export const parseFolderStyles = (text: string | null): FolderStyles =>
  readableFolderStyles(text) ?? new Map();

/** Sorted by path, so two devices holding the same styles hold the same bytes. */
export function serializeFolderStyles(styles: FolderStyles): string {
  const folders = Object.fromEntries([...styles].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return `${JSON.stringify({ version: 1, folders }, null, 2)}\n`;
}

export function changeFolderStyles(styles: FolderStyles, change: FolderStyleChange): FolderStyles {
  if ("path" in change) {
    const next = new Map(styles);
    const style = kept({ ...styles.get(change.path), ...change.choice });
    if (style) next.set(change.path, style);
    else next.delete(change.path);
    return next;
  }
  const without = (gone: string[]) =>
    [...styles].filter(([path]) => !gone.some((folder) => withinFolder(path, folder)));
  if ("removed" in change) return new Map(without([change.removed]));
  const [from, to] = "moved" in change ? change.moved : change.copied;
  const there = [...styles]
    .filter(([path]) => withinFolder(path, from))
    .map(([path, style]): [string, FolderStyle] => [remapFolderPath(from, to)(path), style]);
  return new Map([...without("moved" in change ? [from, to] : [to]), ...there]);
}

/**
 * Two devices changed the file apart (sync): one from both, each folder's icon
 * and colour judged on its own against `base`, what both last held. A part one
 * side changed takes that change, back to the default included; changed on
 * both, or with no `base` to judge by, `there`'s stands where it has one.
 *
 * Merging the result again with the same `there` gives the same result, so a
 * merge cut short is finished by doing it again.
 */
export function mergeFolderStyles(
  base: FolderStyles | null,
  here: FolderStyles,
  there: FolderStyles,
): FolderStyles {
  const merged = new Map<string, FolderStyle>();
  for (const path of new Set([...here.keys(), ...there.keys()])) {
    const part = (name: keyof FolderStyle) => {
      const [was, h, t] = [base, here, there].map((styles) => styles?.get(path)?.[name]);
      if (!base) return t ?? h;
      return t === was ? h : t;
    };
    const style = kept({ icon: part("icon"), colour: part("colour") });
    if (style) merged.set(path, style);
  }
  return merged;
}
