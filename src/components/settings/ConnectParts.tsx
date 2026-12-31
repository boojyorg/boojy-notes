import { type ReactNode, useEffect, useState } from "react";
import { THIS_DEVICE } from "../../constants/setupCopy";
import { useTheme } from "../../hooks/useTheme";
import { type ConnectPlan, type FolderContents, syncFolderPath } from "../../sync/syncFolder";
import { isPhone } from "../../utils/platform";
import { MonitorIcon, PhoneIcon } from "../Icons";
import { DropboxGlyph } from "./setupParts";

/** What a connect's last word says, on the desktop's dialog and the phone's page alike. */

export const CHECK_INBOX = "Check your inbox for Dropbox's message.";
export const CONNECT = "Connect and sync";
export const BOTH_WAYS = "Changes and deletions sync both ways.";

/**
 * What the first sync will do to these two folders, or null when they are both
 * empty and it does nothing; where one is unknown, what is true of any two.
 */
export function firstSyncMeans({ here, dropbox }: FolderContents) {
  if (here === false && dropbox === false) return null;
  if (here && dropbox === false) {
    return `The notes on ${THIS_DEVICE}, and any files with them, will be copied to Dropbox.`;
  }
  if (here === false && dropbox) {
    return `The notes in the Dropbox folder, and any files with them, will be copied to ${THIS_DEVICE}.`;
  }
  return here && dropbox
    ? "Both folders have notes. They will be put together, and if a note differs, both versions are kept."
    : "Notes in the two folders will be put together, and if a note differs, both versions are kept.";
}

/** What a plan's two folders hold, once looked at, and what that means in words. */
export function useFirstSync(plan: ConnectPlan) {
  const [contents, setContents] = useState<FolderContents | null>(null);
  useEffect(() => {
    let gone = false;
    setContents(null);
    plan.contents.then((found) => !gone && setContents(found));
    return () => {
      gone = true;
    };
  }, [plan]);
  return {
    looked: contents !== null,
    means: contents ? firstSyncMeans(contents) : "Checking what is in the two folders…",
  };
}

const GLYPH = isPhone ? 24 : 20;

/** One of the two folders that will sync: whose it is, over where it is. */
function Place({ icon, side, path }: { icon: ReactNode; side: string; path: string }) {
  const { TEXT, ACCENT } = useTheme().theme;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: isPhone ? 16 : 14 }}>
      <span style={{ display: "flex", flexShrink: 0, color: ACCENT.text }}>{icon}</span>
      <span style={{ minWidth: 0 }}>
        <span
          style={{
            display: "block",
            fontSize: isPhone ? 14 : 13,
            lineHeight: isPhone ? 20 / 14 : "18px",
            color: TEXT.secondary,
          }}
        >
          {side}
        </span>{" "}
        <span
          style={{
            display: "block",
            fontSize: isPhone ? undefined : 14,
            lineHeight: isPhone ? 1.5 : "20px",
            fontWeight: 500,
            overflowWrap: "anywhere",
          }}
        >
          {path}
        </span>
      </span>
    </div>
  );
}

/** The two folders that will sync, joined by a line from one glyph to the other. */
export function SyncPlaces({ here, folder }: { here: string; folder: string }) {
  const { ACCENT } = useTheme().theme;
  return (
    <div style={{ maxWidth: "100%", textAlign: "left" }}>
      <Place
        icon={isPhone ? <PhoneIcon size={GLYPH} /> : <MonitorIcon size={GLYPH} />}
        side={`On ${THIS_DEVICE}`}
        path={here}
      />
      <div
        aria-hidden="true"
        style={{
          width: 2,
          height: 18,
          margin: `-3px 0 -3px ${GLYPH / 2 - 1}px`,
          background: ACCENT.primary,
        }}
      />
      <Place
        icon={<DropboxGlyph size={GLYPH} />}
        side="In Dropbox"
        path={syncFolderPath(folder).replace(/^Dropbox\//, "")}
      />
    </div>
  );
}
