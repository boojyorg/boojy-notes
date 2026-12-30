import { type ComponentType, Fragment, useEffect, useRef, useState } from "react";
import {
  NOTES_FOLDER_TITLE,
  SETUP_INTRO,
  THIS_COMPUTER,
  USE_DROPBOX,
  USE_DROPBOX_DETAIL,
  USE_LOCALLY_DETAIL,
  WELCOME_TITLE,
} from "../../constants/setupCopy";
import { useTheme } from "../../hooks/useTheme";
import { ChromeButton as ChromeButtonJsx } from "../EditorChrome";
import { BackIcon, MonitorIcon } from "../Icons";
import { Lockup } from "../Wordmark";
import { DialogShell } from "./DialogShell";
import { DropboxFolders } from "./DropboxFolders";
import { FolderPathControl, SmallButton } from "./SettingsPrimitives";
import { CHOICE_GLYPH, Choice, DropboxGlyph } from "./setupParts";

const ChromeButton = ChromeButtonJsx as unknown as ComponentType<Record<string, unknown>>;

/** Setup's width: the two choices and the default path with its button, each on one line. */
export const SETUP_WIDTH = 440;

/**
 * First-run setup: the phone's welcome as one compact dialog over the empty
 * app. Two ways on, and the notes folder under them. Every way out saves the
 * folder on screen and it never shows again (`onDone`, with "start" for a
 * choice made and "dismiss" for ×, a click outside, or Escape on the welcome).
 * Nothing here writes a file: the draft note behind the dialog is written at
 * its first keystroke.
 *
 * `folderExists` is false while the default folder is only named: the path is
 * then plain text (a click cannot show a folder that is not there yet).
 * Choosing a folder switches the app behind the scrim live, so an existing
 * Markdown folder shows its notes before you commit.
 *
 * Sync with Dropbox is a step, with Back (and Escape) to the welcome. On a
 * computer Dropbox's own app does the syncing, so all it asks for is a folder
 * (`DropboxFolders`). `onChooseFolder` answers whether one was chosen; a
 * picker that was left changes nothing and stays here.
 */
export default function SetupDialog({
  notesDir,
  folderExists,
  onChooseFolder,
  onReveal,
  onDone,
}: {
  notesDir: string;
  folderExists: boolean;
  onChooseFolder: (near?: string) => Promise<boolean>;
  onReveal: () => void;
  onDone: (how: "start" | "dismiss") => void;
}) {
  const { theme, setThemeMode } = useTheme();
  const { TEXT } = theme;
  const [dropbox, setDropbox] = useState(false);
  // Back lands on the choice that led away; the first showing focuses the pane.
  const returned = useRef(false);

  // A fresh install starts on System; an existing user never sees this.
  useEffect(() => {
    setThemeMode("auto");
  }, [setThemeMode]);

  const back = () => {
    returned.current = true;
    setDropbox(false);
  };
  const chooseDropbox = async (near?: string) => {
    if (await onChooseFolder(near)) onDone("start");
  };

  return (
    <DialogShell
      label={dropbox ? USE_DROPBOX : WELCOME_TITLE}
      title={
        dropbox && (
          <span style={{ display: "inline-flex", marginLeft: -12 }}>
            <ChromeButton label="Back" onClick={back}>
              <BackIcon />
            </ChromeButton>
          </span>
        )
      }
      onClose={() => onDone("dismiss")}
      onEscape={dropbox ? back : undefined}
      width={SETUP_WIDTH}
      padding="16px 28px 28px"
      headerGap={0}
      scrimTestId="setup-scrim"
    >
      {/* Keyed: each step mounts its own buttons, so `autoFocus` moves the focus with it. */}
      {dropbox ? (
        <Fragment key="dropbox">
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
            <DropboxGlyph size={36} />
            <h1
              style={{
                margin: "0 0 6px",
                fontSize: 20,
                lineHeight: "28px",
                fontWeight: 600,
                color: TEXT.primary,
              }}
            >
              {USE_DROPBOX}
            </h1>
          </div>
          <div style={{ textAlign: "center" }}>
            <DropboxFolders
              onChoose={chooseDropbox}
              later={`Or start on ${THIS_COMPUTER} now and add it later in Settings.`}
            />
          </div>
        </Fragment>
      ) : (
        <Fragment key="welcome">
          <h1 style={{ margin: "4px 0 0", display: "flex", justifyContent: "center" }}>
            <Lockup width={208} />
          </h1>
          <p
            style={{
              margin: "14px 0 28px",
              fontSize: 14,
              lineHeight: "20px",
              textAlign: "center",
              color: TEXT.secondary,
            }}
          >
            {SETUP_INTRO}
          </p>
          <div style={{ display: "grid", gap: 10, flexShrink: 0 }}>
            <Choice
              icon={<MonitorIcon size={CHOICE_GLYPH} />}
              label={`Use on ${THIS_COMPUTER}`}
              detail={USE_LOCALLY_DETAIL}
              onClick={() => onDone("start")}
            />
            <Choice
              icon={<DropboxGlyph size={CHOICE_GLYPH} />}
              label={USE_DROPBOX}
              detail={USE_DROPBOX_DETAIL}
              autoFocus={returned.current}
              onClick={() => setDropbox(true)}
            />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 20 }}>
            <FolderPathControl
              name={NOTES_FOLDER_TITLE}
              path={notesDir}
              onReveal={folderExists ? onReveal : undefined}
            />
            <SmallButton aria-label="Change notes folder" onClick={() => onChooseFolder()}>
              Change
            </SmallButton>
          </div>
        </Fragment>
      )}
    </DialogShell>
  );
}
