import { Fragment, useEffect, useRef, useState } from "react";
import {
  DROPBOX_ALREADY_ON,
  NOTES_FOLDER_TITLE,
  SETUP_INTRO,
  THIS_COMPUTER,
  USE_DROPBOX,
  USE_DROPBOX_DETAIL,
  USE_LOCALLY_DETAIL,
  WELCOME_TITLE,
} from "../../constants/setupCopy";
import { useTheme } from "../../hooks/useTheme";
import { MonitorIcon } from "../Icons";
import { Lockup } from "../Wordmark";
import { BackInTitle, DialogShell } from "./DialogShell";
import { DropboxChoice, findBoojyFolders } from "./DropboxChoice";
import { FolderPathControl, SmallButton } from "./SettingsPrimitives";
import {
  CHOICE_GLYPH,
  Choice,
  DropboxGlyph,
  SETUP_PADDING,
  SETUP_WIDTH,
  StepHead,
} from "./setupParts";

/**
 * First-run setup: the phone's welcome as one compact dialog over the empty
 * app, or over the notes as they are after a reinstall or from Settings →
 * Locations. Two ways on, and the notes folder under them. Every way out saves
 * the folder on screen and it does not come back by itself (`onDone`, with "start" for a
 * choice made and "dismiss" for × or Escape on the welcome).
 * Nothing here writes a file: the draft note behind the dialog is written at
 * its first keystroke.
 *
 * `folderExists` is false while the default folder is only named: the path is
 * then plain text (a click cannot show a folder that is not there yet).
 * Choosing a folder switches the app behind the scrim live, so an existing
 * Markdown folder shows its notes before you commit.
 *
 * Sync with Dropbox signs in (`onSignIn`; `ConnectDialog` takes this one's
 * place meanwhile). Where Dropbox's own app has the notes on this computer
 * already, a step first offers those (`DropboxChoice`), with Back (and Escape)
 * to the welcome. A folder picker that was left changes nothing.
 */
export default function SetupDialog({
  open = true,
  fresh = true,
  syncing = false,
  notesDir,
  folderExists,
  onChooseFolder,
  onUseFolder,
  onSignIn,
  onReveal,
  onDone,
}: {
  /** False while a connect it began is under way; it is as it was if that is left. */
  open?: boolean;
  /** The app never ran here before: it starts on System. Otherwise the theme is the user's. */
  fresh?: boolean;
  /** The folder syncs with Dropbox already, from before a reinstall: choosing Dropbox goes on with it. */
  syncing?: boolean;
  notesDir: string;
  folderExists: boolean;
  onChooseFolder: () => void;
  /** Opens a folder found on this computer; answers whether it is open. */
  onUseFolder?: (dir: string) => Promise<boolean>;
  /** Begins the Dropbox sign-in. */
  onSignIn?: () => void;
  onReveal: () => void;
  onDone: (how: "start" | "dismiss") => void;
}) {
  const { theme, setThemeMode } = useTheme();
  const { TEXT } = theme;
  /** The Dropbox step, with the Boojy folders found in Dropbox's own. */
  const [dropbox, setDropbox] = useState<string[] | null>(null);
  // Back lands on the choice that led away; the first showing focuses the pane.
  const returned = useRef(false);

  useEffect(() => {
    if (fresh) setThemeMode("auto");
  }, [fresh, setThemeMode]);

  const back = () => {
    returned.current = true;
    setDropbox(null);
  };
  /** Looking takes no time to speak of, but a second press must not begin a second sign-in. */
  const looking = useRef(false);
  const startDropbox = async () => {
    if (syncing) return onDone("start");
    if (looking.current) return;
    looking.current = true;
    const found = await findBoojyFolders();
    looking.current = false;
    if (found.length) setDropbox(found);
    else signIn();
  };
  const signIn = () => {
    returned.current = true;
    onSignIn?.();
  };
  const openDropbox = async (dir: string) => {
    if (await onUseFolder?.(dir)) onDone("start");
  };

  return (
    <DialogShell
      open={open}
      label={dropbox ? USE_DROPBOX : WELCOME_TITLE}
      title={dropbox && <BackInTitle onBack={back} />}
      onClose={() => onDone("dismiss")}
      onEscape={dropbox ? back : undefined}
      width={SETUP_WIDTH}
      padding={SETUP_PADDING}
      headerGap={0}
      scrimTestId="setup-scrim"
    >
      {/* Keyed: each step mounts its own buttons, so `autoFocus` moves the focus with it. */}
      {dropbox ? (
        <Fragment key="dropbox">
          <StepHead>{USE_DROPBOX}</StepHead>
          <DropboxChoice folders={dropbox} onUse={openDropbox} onSignIn={signIn} />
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
              detail={syncing ? DROPBOX_ALREADY_ON : USE_DROPBOX_DETAIL}
              autoFocus={returned.current}
              onClick={startDropbox}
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
