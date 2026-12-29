import { useRef, useState } from "react";
import {
  CloseIcon,
  InfoIcon,
  MoveToIcon,
  PencilIcon,
  SyncingIcon,
  SyncOfflineIcon,
  TrashIcon,
  VaultIcon,
} from "../components/Icons";
import type { MenuItem } from "../components/Menu";
import { AddLocation, LocationItem } from "../components/settings/LocationItem";
import { useTheme } from "../hooks/useTheme";
import { heldFiles, them } from "../sync/syncStatus";
import { currentEnterMs } from "../tokens/motion";
import type { LocationRow } from "./locations";
import { reopenSettingsAfterRestart } from "./reopenSettings";
import { connectAfterRestart } from "./startConnect";
import { heldActions, rowStatus, syncAction } from "./syncWords";
import type { PhoneStorage } from "./usePhoneStorage";
import type { PhoneSync } from "./useSyncStatus";

/** How much of what leaves the phone can come back. */
const heldRestore = ({ count, notes }: { count: number; notes: number }) =>
  count === notes
    ? `You can restore ${them(count)} from Recently Deleted for 30 days.`
    : "Notes can be restored from Recently Deleted for 30 days; pictures and other files can't.";

/** What letting go of files the other side no longer has asks first. */
export function removeHeldPrompt(
  from: "phone" | "dropbox",
  held: { count: number; notes: number },
) {
  const { count } = held;
  if (from === "dropbox") {
    return {
      title: `Delete ${heldFiles(held)} from Dropbox?`,
      message: `This phone no longer has ${them(count)}. ${count === 1 ? "It" : "They"} will also go from your computer and any other device that syncs with this folder.`,
      confirmLabel: "Delete",
      danger: true,
    };
  }
  return {
    title: `Remove ${heldFiles(held)} from this phone?`,
    message: `Dropbox no longer has ${them(count)}. ${heldRestore(held)}`,
    confirmLabel: "Remove",
    danger: true,
  };
}

/** What Remove asks first: the folder stays, but notes kept inside the app go with it. */
export function removePrompt(row: LocationRow) {
  const title = `Remove "${row.name}" from Boojy Notes?`;
  if (row.phone) {
    return {
      title,
      message: `The folder and its notes stay in ${row.phone}.${
        row.dropbox !== null ? " Nothing in Dropbox changes." : ""
      }`,
      confirmLabel: "Remove",
      danger: false,
    };
  }
  return {
    title,
    message: `Its notes are kept inside the app, so they will be deleted from this phone. ${
      row.dropbox !== null ? "The copies in Dropbox stay." : "This can't be undone."
    }`,
    confirmLabel: "Remove and delete",
    danger: true,
  };
}

/**
 * Settings → Locations on the phone: each location with whose Dropbox and how
 * its sync stands. A press opens it; its ··· holds only what can work: sync
 * and a move need the location open, a removal needs it closed. Where its
 * folders are is its details'.
 */
export default function PhoneLocations({
  rows,
  sync,
  storage,
  confirm,
  onRename,
  onDetails,
}: {
  rows: LocationRow[];
  sync: PhoneSync | null;
  storage: PhoneStorage;
  confirm: (prompt: ReturnType<typeof removePrompt>) => Promise<boolean>;
  onRename: (row: LocationRow) => void;
  onDetails: (id: string) => void;
}) {
  const { theme } = useTheme();
  /** The location a press is opening, while the app starts again in it. */
  const [opening, setOpening] = useState<string | null>(null);
  const move = storage.moveToFolder;
  // Opened from here, the app starts again here: not on Home, a step away from where it was asked.
  // The tick moves at the press: the app then starts again on this same page, so that is all that changes.
  // One added for Dropbox starts under the connect's own page instead (`startConnect.ts`).
  const openFromHere = async (id: string, connect = false) => {
    const land = (on: boolean) =>
      connect ? connectAfterRestart(on ? id : null) : reopenSettingsAfterRestart(on);
    land(true);
    setOpening(id);
    // The press fades out first, as any press does: the restart would hold it grey.
    const faded = new Promise((done) => setTimeout(done, currentEnterMs()));
    if (await storage.openLocation(id, faded)) return;
    land(false);
    setOpening(null);
  };
  // One folder screen at a time: a second press while Android opens it asks nothing.
  const asking = useRef(false);
  const add = async (connect = false) => {
    if (asking.current) return;
    asking.current = true;
    try {
      const id = await storage.addLocation();
      if (id) await openFromHere(id, connect);
    } finally {
      asking.current = false;
    }
  };
  const rename = (row: LocationRow): MenuItem => ({
    label: "Rename…",
    icon: <PencilIcon />,
    testId: "location-rename",
    action: () => onRename(row),
  });
  const details = (row: LocationRow): MenuItem => ({
    label: "Location details",
    icon: <InfoIcon />,
    testId: "location-details-open",
    action: () => onDetails(row.id),
  });
  /** The open location's: sync is its own, and only an open one can sync or move. */
  const openItems = (row: LocationRow): MenuItem[] => {
    const act = sync ? syncAction(sync) : null;
    const [keep, remove] = sync
      ? heldActions(sync, (from, held) => confirm(removeHeldPrompt(from, held)))
      : [];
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
      ...(!sync
        ? []
        : sync.status.state === "off"
          ? [
              {
                label: "Sync with Dropbox…",
                icon: <VaultIcon cloud />,
                testId: "sync-connect",
                action: () => sync.connect(),
              },
            ]
          : [
              ...(showAct ? [{ ...act, icon: <SyncingIcon /> }] : []),
              ...answers,
              {
                label: "Disconnect Dropbox",
                icon: <SyncOfflineIcon />,
                testId: "sync-disconnect",
                action: () => sync.disconnect(),
              },
            ]),
      { ...details(row), rule: sync !== null },
      rename(row),
      ...(move
        ? [
            {
              label: "Move to a folder…",
              icon: <MoveToIcon />,
              testId: "move-to-folder",
              action: () => move(),
            },
          ]
        : []),
    ];
  };
  const closedItems = (row: LocationRow): MenuItem[] => [
    details(row),
    rename(row),
    {
      label: "Remove location…",
      icon: <CloseIcon size={16} />,
      rule: true,
      testId: "location-remove",
      danger: row.phone === null,
      action: async () => {
        if (await confirm(removePrompt(row))) storage.removeLocation(row.id);
      },
    },
  ];

  return (
    <>
      <div role="list" aria-label="Locations">
        {rows.map((row) => {
          const { lines, warn } = rowStatus(row, row.open ? sync?.status : undefined);
          const account = row.dropbox !== null ? row.account : null;
          return (
            <LocationItem
              key={row.id}
              name={row.name}
              label={[
                row.name,
                ...(account ? [account] : []),
                ...lines,
                ...(row.open ? ["open"] : []),
              ].join(", ")}
              cloud={row.dropbox !== null}
              ticked={opening === null ? row.open : row.id === opening}
              tickTestId="location-tick"
              opening={opening !== null}
              onOpen={row.open ? undefined : () => openFromHere(row.id)}
              items={row.open ? openItems(row) : closedItems(row)}
              moreLabel={`More for ${row.name}`}
              moreTestId={`location-more-${row.id}`}
              bodyProps={{ "data-testid": `location-${row.id}` }}
            >
              {account && <span style={{ display: "block" }}>{account}</span>}
              {lines.length > 0 && (
                <span
                  role={row.open && row.dropbox !== null ? (warn ? "alert" : "status") : undefined}
                  style={{ color: warn ? theme.SEMANTIC.warning : undefined }}
                >
                  {lines.map((line) => (
                    <span key={line} style={{ display: "block" }}>
                      {line}
                    </span>
                  ))}
                </span>
              )}
            </LocationItem>
          );
        })}
      </div>
      <AddLocation
        here="On this phone"
        onHere={() => add()}
        onDropbox={sync ? () => add(true) : undefined}
      />
    </>
  );
}
