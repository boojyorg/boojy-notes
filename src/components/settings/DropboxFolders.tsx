import { type ReactNode, useEffect, useId, useState } from "react";
import { THIS_COMPUTER } from "../../constants/setupCopy";
import { useTheme } from "../../hooks/useTheme";
import type { DropboxFolder } from "../../types/global";
import { FolderOpenIcon } from "../Icons";
import { SmallButton } from "./SettingsPrimitives";

const placeOf = ({ root, notesDir }: DropboxFolder) => notesDir ?? root;

/**
 * Which Dropbox folder to choose, the ones found on this computer, and the
 * button that opens the picker: first run's Dropbox step and Settings' Add
 * location alike. Mounting it is the user asking for Dropbox, so it looks then
 * and never before. Choosing is always the picker's, so nothing is picked for
 * the user and a folder inside can be chosen instead. The one button opens the
 * picker at the folder found; with two accounts each has its own, and the one
 * button starts nowhere in particular. It waits for nothing here.
 *
 * Paths are whole, never `~`: with two accounts the path is what tells them
 * apart. A folder on disk says nothing about whether Dropbox is syncing it,
 * and neither does this. Lines fall as the caller aligns them (`textAlign`).
 */
export function DropboxFolders({
  onChoose,
  later,
  children,
}: {
  onChoose: (near?: string) => void;
  /** What else can be done when there is no notes folder yet. */
  later?: string;
  /** What stands beside the button. */
  children?: ReactNode;
}) {
  const { TEXT } = useTheme().theme;
  const id = useId();
  const [found, setFound] = useState<DropboxFolder[] | null>(null);
  useEffect(() => {
    let left = false;
    const show = (folders: DropboxFolder[]) => {
      if (!left) setFound(folders);
    };
    Promise.resolve(window.electronAPI?.detectDropbox?.()).then(
      (folders) => show(folders ?? []),
      () => show([]),
    );
    return () => {
      left = true;
    };
  }, []);

  const only = found?.length === 1 ? found[0] : null;
  const text = {
    margin: 0,
    fontSize: 14,
    lineHeight: "20px",
    textWrap: "pretty",
    color: TEXT.secondary,
  } as const;
  const small = { ...text, fontSize: 13, lineHeight: "18px" };
  const path = { ...text, color: TEXT.primary, fontWeight: 500, overflowWrap: "anywhere" } as const;
  const unseen = (
    <span style={{ ...small, display: "block", fontWeight: 400 }}>
      No Boojy Notes folder seen in Apps, which Dropbox may name in your language.
    </span>
  );
  return (
    <>
      <p style={text}>Choose the same folder as on your phone.</p>
      <div role="status" id={id} style={{ marginTop: 14 }}>
        <p style={small}>
          {!found
            ? "Looking for your Dropbox folder…"
            : found.length > 0
              ? `Found on ${THIS_COMPUTER}`
              : "No Dropbox folder found. If you have one, look in Apps, then Boojy Notes."}
        </p>
        {only && (
          <p style={path}>
            {placeOf(only)}
            {!only.notesDir && unseen}
          </p>
        )}
      </div>
      {!!found && found.length > 1 && (
        <ul
          aria-label="Dropbox folders"
          style={{
            listStyle: "none",
            margin: "8px 0 0",
            padding: 0,
            display: "grid",
            gap: 10,
            textAlign: "left",
          }}
        >
          {found.map((folder) => {
            const at = placeOf(folder);
            return (
              <li key={at} style={{ display: "flex", alignItems: "center", gap: 16 }}>
                <span style={{ ...path, flex: 1, minWidth: 0 }}>
                  {at}
                  {!folder.notesDir && unseen}
                </span>
                <SmallButton aria-label={`Choose ${at}`} onClick={() => onChoose(at)}>
                  Choose
                </SmallButton>
              </li>
            );
          })}
        </ul>
      )}
      {found && !found.some((f) => f.notesDir) && (
        <p style={{ ...small, marginTop: 10 }}>
          Not there yet? Connect Dropbox on your Android phone first.{later && ` ${later}`}
        </p>
      )}
      <div style={{ display: "inline-flex", gap: 8, marginTop: 18 }}>
        <SmallButton
          autoFocus
          kind="strong"
          icon={<FolderOpenIcon />}
          aria-describedby={id}
          onClick={() => onChoose(only ? placeOf(only) : undefined)}
        >
          Choose folder
        </SmallButton>
        {children}
      </div>
      <p style={{ ...small, marginTop: 14 }}>
        Dropbox’s own app does the syncing. In it, keep this folder available offline.
      </p>
    </>
  );
}
