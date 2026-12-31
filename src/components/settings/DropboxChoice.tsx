import { USE_DROPBOX } from "../../constants/setupCopy";
import { displayPath } from "../../utils/storageLocations";
import { VaultIcon } from "../Icons";
import { BreakablePath } from "./SettingsPrimitives";
import { CHOICE_GLYPH, Choice, DropboxGlyph } from "./setupParts";

/** A Dropbox on a drive slow to answer is not waited for: signing in needs none of it. */
const LOOK_MS = 1500;

/**
 * The folders Boojy's phone app syncs, where Dropbox's own app keeps them on
 * this computer. Looked for only once Dropbox is asked for.
 */
export async function findBoojyFolders(): Promise<string[]> {
  const nothing = new Promise<null>((resolve) => setTimeout(() => resolve(null), LOOK_MS));
  const look = Promise.resolve(window.electronAPI?.detectDropbox?.()).catch(() => null);
  const found = await Promise.race([look, nothing]);
  return (found ?? []).flatMap(({ notesDir }) => notesDir ?? []);
}

/** The desktop syncs by itself (electron/sync/), so Dropbox is a sign-in, not only a folder to pick. */
export const syncsItself = () => !!window.electronAPI?.dropbox;

/**
 * Dropbox's own app is here with the notes in it: use them as they are, or
 * sign in and let Boojy sync a folder of its own. One each where two accounts
 * both hold notes; the path tells them apart.
 */
export function DropboxChoice({
  folders,
  onUse,
  onSignIn,
}: {
  folders: string[];
  onUse: (dir: string) => void;
  onSignIn: () => void;
}) {
  return (
    <div role="group" aria-label={USE_DROPBOX} style={{ display: "grid", gap: 10, flexShrink: 0 }}>
      {folders.map((dir) => (
        <Choice
          key={dir}
          icon={<VaultIcon size={CHOICE_GLYPH} />}
          label="Use your Dropbox folder"
          detail={
            <>
              <span style={{ display: "block", overflowWrap: "anywhere" }}>
                <BreakablePath path={displayPath(dir)} />
              </span>
              The Dropbox app keeps it in sync
            </>
          }
          testId="dropbox-use-folder"
          onClick={() => onUse(dir)}
        />
      ))}
      <Choice
        icon={<DropboxGlyph size={CHOICE_GLYPH} />}
        label="Sign in to Dropbox instead"
        detail="Boojy Notes syncs by itself"
        testId="dropbox-sign-in"
        onClick={onSignIn}
      />
    </div>
  );
}
