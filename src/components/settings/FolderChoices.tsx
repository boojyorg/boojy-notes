import { useState } from "react";
import { THIS_DEVICE } from "../../constants/setupCopy";
import { useTheme } from "../../hooks/useTheme";
import { rowStyle } from "../../phone/pageParts";
import { APP_FOLDER, folderChosen, folderClash } from "../../sync/syncFolder";
import { isPhone } from "../../utils/platform";
import { FolderIcon, NewFolderIcon } from "../Icons";
import { CHOICE_GLYPH, Choice, DropboxGlyph } from "./setupParts";

/** Said of what another location on this device syncs with. */
const USED = "Used by another location";
const SMALL = isPhone ? 14 : 13;
const GLYPH = isPhone ? 20 : 16;
const GAP = isPhone ? 10 : 8;
const PRESS = isPhone ? "press" : "settings-button";

/**
 * The folders in the Dropbox's Boojy Notes a location can sync with: all of
 * it, one of them, or a new one. A press is the answer. The phone's page and
 * the desktop's dialog each frame it.
 */
export function FolderChoices({
  folders,
  taken,
  account,
  onAnswer,
}: {
  folders: string[];
  /** The Dropbox folders this device's other locations sync with: shown, never offered. */
  taken: string[];
  /** Whose Dropbox it is, said first: a browser may have been signed in to another. */
  account: string | null;
  onAnswer: (folder: string) => void;
}) {
  const { theme } = useTheme();
  const { TEXT, BG } = theme;
  const row = {
    ...rowStyle(theme),
    flexShrink: 0,
    ...(isPhone
      ? {}
      : {
          gap: 10,
          minHeight: 40,
          padding: "6px 12px",
          border: `1px solid ${theme.button.border}`,
          borderRadius: 10,
          background: BG.elevated,
          fontSize: 14,
        }),
  };
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  let usable = true;
  try {
    usable = !folderClash(folderChosen(name || " ", folders), taken);
  } catch {
    usable = false;
  }
  const allUsed = folderClash("", taken);
  /** Another location has all of it: not even a new folder would be free. */
  const noneFree = taken.includes("");
  const choice = (label: string, folder: string) => {
    // Two locations over one Dropbox folder would each take the other's notes for its own.
    const used = folderClash(folder, taken);
    return (
      <button
        key={label}
        type="button"
        className={PRESS}
        data-testid="sync-folder-choice"
        aria-disabled={used}
        onClick={() => !used && onAnswer(folder)}
        style={{ ...row, color: used ? TEXT.muted : TEXT.primary }}
      >
        <span style={{ display: "flex", color: used ? TEXT.muted : TEXT.secondary }}>
          <FolderIcon size={GLYPH} />
        </span>
        <span style={{ flexGrow: 1, minWidth: 0, overflowWrap: "anywhere" }}>{label}</span>
        {used && <span style={{ fontSize: SMALL }}>{USED}</span>}
      </button>
    );
  };
  return (
    <>
      {account && (
        <p
          data-testid="sync-folder-account"
          style={{
            margin: "0 2px 14px",
            fontSize: 14,
            lineHeight: "20px",
            textAlign: isPhone ? "left" : "center",
            overflowWrap: "anywhere",
            color: TEXT.secondary,
          }}
        >
          {account}
        </p>
      )}
      {noneFree && (
        <p style={{ margin: "0 2px 10px", fontSize: SMALL, lineHeight: "20px", color: TEXT.muted }}>
          {`Another location on ${THIS_DEVICE} syncs with all of ${APP_FOLDER}, so no folder in it is free. Disconnect that one first.`}
        </p>
      )}
      <Choice
        icon={<DropboxGlyph size={CHOICE_GLYPH} />}
        label="Sync everything"
        detail={allUsed ? USED : "All your notes and folders"}
        disabled={allUsed}
        testId="sync-folder-choice"
        onClick={() => onAnswer("")}
      />
      <div
        role="group"
        aria-labelledby="one-folder"
        style={{ display: "flex", flexDirection: "column", gap: GAP, marginTop: 18 }}
      >
        <p
          id="one-folder"
          style={{ margin: "0 2px", fontSize: SMALL, lineHeight: 20 / 14, color: TEXT.secondary }}
        >
          Or sync just one folder
        </p>
        {folders.map((folder) => choice(folder, folder))}
        {naming ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (usable) onAnswer(name);
            }}
            style={{ ...row, padding: `6px 8px 6px ${isPhone ? 16 : 12}px` }}
          >
            <span style={{ display: "flex", color: TEXT.secondary }}>
              <NewFolderIcon size={GLYPH} />
            </span>
            <input
              autoFocus
              aria-label="New folder's name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Escape") return;
                // The field's key: the question stays.
                e.preventDefault();
                setNaming(false);
              }}
              placeholder="Folder name"
              style={{
                flexGrow: 1,
                minWidth: 0,
                border: "none",
                outline: "none",
                background: "transparent",
                color: TEXT.primary,
                font: "inherit",
              }}
            />
            <button
              type="submit"
              aria-disabled={!usable}
              style={{
                minHeight: isPhone ? 44 : 28,
                padding: "0 14px",
                border: `1px solid ${BG.divider}`,
                borderRadius: isPhone ? 10 : 8,
                background: "transparent",
                color: usable ? TEXT.primary : TEXT.muted,
                font: "inherit",
                fontWeight: 600,
              }}
            >
              Create
            </button>
          </form>
        ) : (
          <button
            type="button"
            className={PRESS}
            data-testid="sync-folder-new"
            aria-disabled={noneFree}
            onClick={() => !noneFree && setNaming(true)}
            style={{ ...row, color: noneFree ? TEXT.muted : TEXT.primary }}
          >
            <span style={{ display: "flex", color: noneFree ? TEXT.muted : TEXT.secondary }}>
              <NewFolderIcon size={GLYPH} />
            </span>
            <span style={{ flexGrow: 1 }}>New folder…</span>
          </button>
        )}
      </div>
    </>
  );
}
