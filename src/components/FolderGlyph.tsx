import { useContext } from "react";
import { FolderStylesContext } from "../context/FolderStylesContext";
import { type Theme, useTheme } from "../hooks/useTheme";
import { FolderIcon } from "./Icons";

/** The ink of a folder's colour; undefined for none, or one this version doesn't know. */
export const folderInk = (theme: Theme, colour?: string | null): string | undefined => {
  const inks: Record<string, string> = theme.folderColours;
  return colour && Object.hasOwn(inks, colour) ? inks[colour] : undefined;
};

/**
 * One of the user's folders, wherever its glyph is drawn: the icon and colour
 * it was given (`.boojy/folders.json`), else the plain folder in the row's own
 * ink. Only the glyph is ever coloured. `plain` keeps the row's ink: a row that
 * can't be chosen.
 */
export default function FolderGlyph({
  path,
  open,
  size,
  plain,
}: {
  /** Vault-relative; null or "" is the root, which is never given one. */
  path: string | null;
  open?: boolean;
  size?: number;
  plain?: boolean;
}) {
  const { theme } = useTheme();
  const style = useContext(FolderStylesContext).get(path ?? "");
  return (
    <FolderIcon
      name={style?.icon}
      open={open}
      size={size}
      color={plain ? undefined : folderInk(theme, style?.colour)}
    />
  );
}
