import { useRef, useState } from "react";
import { CloseIcon, InfoIcon, MoveToIcon, PencilIcon } from "../components/Icons";
import type { MenuItem } from "../components/Menu";
import { AddLocation, LocationItem } from "../components/settings/LocationItem";
import { SyncLines, syncItems } from "../components/settings/syncItems";
import { useTheme } from "../hooks/useTheme";
import { currentEnterMs } from "../tokens/motion";
import type { LocationRow } from "./locations";
import { reopenSettingsAfterRestart } from "./reopenSettings";
import { connectAfterRestart } from "./startConnect";
import { rowStatus } from "../utils/syncWords";
import type { PhoneStorage } from "./usePhoneStorage";
import type { Sync } from "../hooks/useSyncStatus";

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
  sync: Sync | null;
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
    return [
      ...(sync ? syncItems(sync, confirm) : []),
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
              <SyncLines
                account={account}
                lines={lines}
                warn={warn}
                live={row.open && row.dropbox !== null}
                warning={theme.SEMANTIC.warning}
              />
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
