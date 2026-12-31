import { useState } from "react";
import { CHOICE_GLYPH, Choice, DropboxGlyph } from "../components/settings/setupParts";
import { FolderIcon, NewFolderIcon } from "../components/Icons";
import { useModalEscape } from "../hooks/useModalEscape";
import { useTheme } from "../hooks/useTheme";
import { PAGE_PADDING, PageHead, rowStyle } from "./pageParts";
import { APP_FOLDER, folderChosen, folderClash } from "../sync/syncFolder";

/** Said of what another location on this phone syncs with. */
const USED = "Used by another location";

/**
 * A connect's first question, over Settings or a first run's page: which folder in the Dropbox's
 * Boojy Notes these notes sync with. All of it is an action of its own, apart
 * from the folders: in a row like theirs it read as one more folder's name.
 * A press is the answer; Back (and Escape)
 * connects nothing. Asked only when Dropbox holds folders there;
 * `ConfirmConnect` always follows.
 */
export default function ChooseSyncFolder({
  folders,
  taken,
  onAnswer,
}: {
  folders: string[];
  /** The Dropbox folders this phone's other locations sync with: shown, never offered. */
  taken: string[];
  onAnswer: (folder: string | null) => void;
}) {
  const { theme } = useTheme();
  const { TEXT, BG } = theme;
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  useModalEscape(true, () => onAnswer(null));
  const row = rowStyle(theme);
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
        className="press"
        data-testid="sync-folder-choice"
        aria-disabled={used}
        onClick={() => !used && onAnswer(folder)}
        style={{ ...row, color: used ? TEXT.muted : TEXT.primary }}
      >
        <span style={{ display: "flex", color: used ? TEXT.muted : TEXT.secondary }}>
          <FolderIcon size={20} />
        </span>
        <span style={{ flexGrow: 1, minWidth: 0, overflowWrap: "anywhere" }}>{label}</span>
        {used && <span style={{ fontSize: 14 }}>{USED}</span>}
      </button>
    );
  };
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Dropbox folder"
      data-testid="choose-sync-folder"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        gap: 10,
        padding: PAGE_PADDING,
        background: BG.standard,
        overflowY: "auto",
      }}
    >
      <PageHead title="Dropbox folder" onBack={() => onAnswer(null)} />
      {noneFree && (
        <p style={{ margin: "0 2px 10px", fontSize: 14, lineHeight: "20px", color: TEXT.muted }}>
          {`Another location on this phone syncs with all of ${APP_FOLDER}, so no folder in it is free. Disconnect that one first.`}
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
        style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 18 }}
      >
        <p
          id="one-folder"
          style={{ margin: "0 2px", fontSize: 14, lineHeight: 20 / 14, color: TEXT.secondary }}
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
            style={{ ...row, padding: "6px 8px 6px 16px" }}
          >
            <span style={{ display: "flex", color: TEXT.secondary }}>
              <NewFolderIcon size={20} />
            </span>
            <input
              autoFocus
              aria-label="New folder's name"
              value={name}
              onChange={(e) => setName(e.target.value)}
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
                minHeight: 44,
                padding: "0 14px",
                border: `1px solid ${BG.divider}`,
                borderRadius: 10,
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
            className="press"
            data-testid="sync-folder-new"
            aria-disabled={noneFree}
            onClick={() => !noneFree && setNaming(true)}
            style={{ ...row, color: noneFree ? TEXT.muted : TEXT.primary }}
          >
            <span style={{ display: "flex", color: noneFree ? TEXT.muted : TEXT.secondary }}>
              <NewFolderIcon size={20} />
            </span>
            <span style={{ flexGrow: 1 }}>New folder…</span>
          </button>
        )}
      </div>
    </div>
  );
}
