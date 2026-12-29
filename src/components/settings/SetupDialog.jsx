import { Fragment, useEffect, useRef, useState } from "react";
import { useTheme } from "../../hooks/useTheme";
import {
  NOTES_FOLDER_TITLE,
  SETUP_INTRO,
  USE_DROPBOX,
  USE_LOCALLY,
  WELCOME_TITLE,
} from "../../constants/setupCopy";
import { FolderPathControl, SectionTitle, SmallButton } from "./SettingsPrimitives";
import { FolderOpenIcon } from "../Icons";
import { DialogShell } from "./DialogShell";
import { DropboxFolders } from "./DropboxFolders";

/** Setup's width: Settings' minus a step, enough for the default path and its button on one line. */
export const SETUP_WIDTH = 480;

const BUTTON = { height: 38, padding: "0 22px", fontSize: 14 };

/**
 * First-run setup: one compact dialog over the empty app, in Settings'
 * grammar. The notes folder and two ways on. Every way out saves the folder on
 * screen and it never shows again (`onDone`, with "start" for a choice made
 * and "dismiss" for ×, Escape or a click outside). Nothing here writes a file:
 * the draft note behind the dialog is written at its first keystroke.
 *
 * `folderExists` is false while the default folder is only named: the path is
 * then plain text (a click cannot show a folder that is not there yet).
 * Choosing a folder switches the app behind the scrim live, so an existing
 * Markdown folder shows its notes before you commit.
 *
 * Sync with Dropbox is a step of guidance: on a computer Dropbox's own app
 * does the syncing, so what is asked for is its folder. The step looks for it
 * and shows what it found (`DropboxFolders`); the same picker, opened there,
 * chooses. `onChooseFolder` answers whether one was chosen; a picker that was
 * left changes nothing and stays here.
 */
export default function SetupDialog({ notesDir, folderExists, onChooseFolder, onReveal, onDone }) {
  const { theme, setThemeMode } = useTheme();
  const { TEXT } = theme;
  const [dropbox, setDropbox] = useState(false);
  // Back lands on the button that led away; the first showing focuses the pane.
  const returned = useRef(false);

  // A fresh install starts on System; an existing user never sees this.
  useEffect(() => {
    setThemeMode("auto");
  }, [setThemeMode]);

  const chooseDropbox = async (near) => {
    if (await onChooseFolder(near)) onDone("start");
  };

  const title = dropbox ? USE_DROPBOX : WELCOME_TITLE;
  const text = { margin: "0 0 12px", fontSize: 14, lineHeight: "22px", color: TEXT.secondary };
  const buttons = {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 12,
    marginTop: 28,
  };
  return (
    <DialogShell
      label={title}
      title={title}
      onClose={() => onDone("dismiss")}
      width={SETUP_WIDTH}
      padding="20px 28px 28px"
      headerGap={10}
      scrimTestId="setup-scrim"
    >
      {/* Keyed: each step mounts its own buttons, so `autoFocus` moves the focus with it. */}
      {dropbox ? (
        <Fragment key="dropbox">
          <DropboxFolders
            onChoose={chooseDropbox}
            later="You can start on this device now and add the folder later in Settings."
          />
          <div style={buttons}>
            <SmallButton
              onClick={() => {
                returned.current = true;
                setDropbox(false);
              }}
              style={BUTTON}
            >
              Back
            </SmallButton>
            <SmallButton
              autoFocus
              kind="strong"
              icon={<FolderOpenIcon />}
              onClick={() => chooseDropbox()}
              style={BUTTON}
            >
              Choose folder…
            </SmallButton>
          </div>
        </Fragment>
      ) : (
        <Fragment key="welcome">
          <p style={{ ...text, marginBottom: 24 }}>{SETUP_INTRO}</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <SectionTitle title={NOTES_FOLDER_TITLE} />
            <div
              style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 16px" }}
            >
              <FolderPathControl path={notesDir} onReveal={folderExists ? onReveal : undefined} />
              <div style={{ marginLeft: "auto" }}>
                <SmallButton icon={<FolderOpenIcon />} onClick={() => onChooseFolder()}>
                  Choose folder…
                </SmallButton>
              </div>
            </div>
          </div>
          <div style={buttons}>
            <SmallButton kind="strong" onClick={() => onDone("start")} style={BUTTON}>
              {USE_LOCALLY}
            </SmallButton>
            <SmallButton
              autoFocus={returned.current}
              onClick={() => setDropbox(true)}
              style={BUTTON}
            >
              {USE_DROPBOX}
            </SmallButton>
          </div>
        </Fragment>
      )}
    </DialogShell>
  );
}
