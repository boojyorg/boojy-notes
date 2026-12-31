import type { Sync } from "../../hooks/useSyncStatus";
import { heldActions, type HeldPrompt, removeHeldPrompt, syncAction } from "../../utils/syncWords";
import { SyncingIcon, SyncOfflineIcon, TrashIcon, VaultIcon } from "../Icons";
import type { MenuItem } from "../Menu";

/**
 * What the open location's ··· holds of sync, on the desktop and the phone:
 * its connect while there is no Dropbox, else the one thing to do now, the
 * answers a question waits for, and the way out. Sync is the open one's
 * alone: a closed location has none of these.
 */
export function syncItems(
  sync: Sync,
  confirm: (prompt: HeldPrompt) => Promise<boolean>,
): MenuItem[] {
  if (sync.status.state === "off") {
    return [
      {
        label: "Sync with Dropbox…",
        icon: <VaultIcon cloud />,
        testId: "sync-connect",
        action: () => sync.connect(),
      },
    ];
  }
  const act = syncAction(sync);
  const [keep, remove] = heldActions(sync, (from, held) => confirm(removeHeldPrompt(from, held)));
  const answers = keep
    ? [
        { ...keep, icon: <VaultIcon cloud /> },
        { ...remove, icon: <TrashIcon /> },
      ]
    : [];
  // The answers stand in for Try again, which would only ask once more; a
  // sign-in that has gone must still be mended first, so that row stays.
  const showAct = act && (!answers.length || act.testId === "sync-sign-in");
  return [
    ...(showAct ? [{ ...act, icon: <SyncingIcon /> }] : []),
    ...answers,
    {
      label: "Disconnect Dropbox",
      icon: <SyncOfflineIcon />,
      testId: "sync-disconnect",
      action: () => sync.disconnect(),
    },
  ];
}

/** Whose Dropbox and how it stands, under a location's name; trouble is said aloud as it comes. */
export function SyncLines({
  account,
  lines,
  warn,
  live,
  warning,
}: {
  account: string | false | null;
  lines: string[];
  warn: boolean;
  /** The open location's, which changes as you look. */
  live: boolean;
  /** The ink of trouble. */
  warning: string;
}) {
  return (
    <>
      {account && <span style={{ display: "block" }}>{account}</span>}
      {lines.length > 0 && (
        <span
          role={live ? (warn ? "alert" : "status") : undefined}
          style={{ color: warn ? warning : undefined }}
        >
          {lines.map((line) => (
            <span key={line} style={{ display: "block" }}>
              {line}
            </span>
          ))}
        </span>
      )}
    </>
  );
}
