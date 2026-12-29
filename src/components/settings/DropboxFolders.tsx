import { useEffect, useState } from "react";
import { useTheme } from "../../hooks/useTheme";
import type { DropboxFolder } from "../../types/global";
import { SmallButton } from "./SettingsPrimitives";

/**
 * Which Dropbox folder to choose, and the ones found on this computer: first
 * run's Dropbox step and Settings' Add Dropbox folder… alike. Mounting it is
 * the user asking for Dropbox, so it looks then and never before. A row opens
 * the picker at its folder; choosing is always the picker's, so nothing is
 * picked for the user and a folder inside can be chosen instead. The caller
 * keeps a plain way to the picker beside it, which waits for nothing here.
 *
 * Paths are whole, never `~`: with two accounts the path is what tells them
 * apart. A folder on disk says nothing about whether Dropbox is syncing it,
 * and neither does this.
 */
export function DropboxFolders({
  onChoose,
  later,
}: {
  onChoose: (near: string) => void;
  /** What else can be done when there is no notes folder yet. */
  later?: string;
}) {
  const { theme } = useTheme();
  const { TEXT } = theme;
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

  const status = !found
    ? "Looking for your Dropbox folder…"
    : found.length > 0
      ? "Found on this computer:"
      : "No Dropbox folder was found on this computer. If you have one, choose it yourself: the notes are usually in Apps, then Boojy Notes.";
  const text = { margin: "0 0 12px", fontSize: 14, lineHeight: "22px", color: TEXT.secondary };
  return (
    <>
      <p style={text}>
        On a computer, Dropbox’s own app does the syncing: Boojy Notes saves here, and Dropbox’s app
        shows when that has synced. Choose the same folder as on your phone:{" "}
        <strong>Boojy Notes</strong>, or the folder inside it if your phone uses one. In Dropbox,
        keep that folder available offline.
      </p>
      <p role="status" style={{ ...text, margin: 0 }}>
        {status}
      </p>
      {!!found?.length && (
        <ul
          aria-label="Dropbox folders"
          style={{ listStyle: "none", margin: "8px 0 0", padding: 0, display: "grid", gap: 10 }}
        >
          {found.map(({ root, notesDir }) => {
            const at = notesDir ?? root;
            return (
              <li key={at} style={{ display: "flex", alignItems: "center", gap: 16 }}>
                <div style={{ flex: 1, minWidth: 0, fontSize: 14, lineHeight: "20px" }}>
                  <div style={{ color: TEXT.primary, overflowWrap: "anywhere" }}>{at}</div>
                  {!notesDir && (
                    <div style={{ color: TEXT.muted, fontSize: 13 }}>
                      No Boojy Notes folder seen in Apps. Dropbox may name Apps in your language.
                    </div>
                  )}
                </div>
                <SmallButton aria-label={`Choose… ${at}`} onClick={() => onChoose(at)}>
                  Choose…
                </SmallButton>
              </li>
            );
          })}
        </ul>
      )}
      {found && !found.some((f) => f.notesDir) && (
        <p style={{ ...text, margin: "12px 0 0" }}>
          Not there yet? Connect Dropbox in Boojy Notes on your Android phone first, which makes the
          folder.{later && ` ${later}`}
        </p>
      )}
    </>
  );
}
