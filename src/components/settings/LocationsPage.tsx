import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useTheme } from "../../hooks/useTheme";
import { isElectronMac } from "../../utils/platform";
import { locationPath, type StorageLocation as VaultEntry } from "../../utils/storageLocations";
import { CloseIcon, InfoIcon, PencilIcon, RevealIcon, SwitchIcon } from "../Icons";
import type { MenuItem } from "../Menu";
import { DropboxFolders } from "./DropboxFolders";
import { AddLocation, LocationItem } from "./LocationItem";
import { BreakablePath, SHOW_IN_FOLDER_LABEL, SmallButton } from "./SettingsPrimitives";

/**
 * Settings → Locations on the desktop: one row a location, A–Z (the main
 * process sorts), each with where it is. A press switches, as the sidebar's
 * menu does. An action that cannot work on a row is left out of its menu,
 * never greyed. Rename is the name in the app alone (electron/vaults.ts); the
 * folder keeps its own. Code calls a location a vault.
 *
 * Add location's Dropbox looks for Dropbox's folder only when pressed, and
 * shows what it found in the button's place. Either way the folder comes from
 * the system's picker, and the app then switches to it.
 */
export interface LocationsPageProps {
  vaults?: VaultEntry[];
  switchVault?: (dir: string) => void;
  /** The picker, opened at `near` when that was found; answers whether a folder was added. */
  addVault?: (near?: string) => Promise<boolean>;
  forgetVault?: (vault: VaultEntry) => void;
  renameVault?: (dir: string, name: string) => Promise<void> | void;
  revealVault?: (dir: string) => void;
  /** Shows a location's details, over the page. */
  onDetails: (vault: VaultEntry) => void;
}

/** The name's field, in the row's place for it. Enter and leaving it save; Escape doesn't. */
function NameField({
  v,
  onEnd,
}: {
  v: VaultEntry;
  /** `byKey`: Enter or Escape, after which the keyboard stays with the row. */
  onEnd: (name: string | null, byKey: boolean) => void;
}) {
  const { TEXT, BG } = useTheme().theme;
  // Enter, Escape and the blur that follows either end the edit once.
  const ended = useRef(false);
  const end = (name: string | null, byKey: boolean) => {
    if (ended.current) return;
    ended.current = true;
    onEnd(name, byKey);
  };
  return (
    <input
      autoFocus
      className="settings-location-field"
      aria-label={`Name for ${v.folderName} in Boojy Notes`}
      defaultValue={v.name}
      placeholder={v.folderName}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") {
          e.preventDefault();
          end(e.currentTarget.value, true);
        } else if (e.key === "Escape") {
          // The field's key: the page stays.
          e.preventDefault();
          e.stopPropagation();
          end(null, true);
        }
      }}
      onBlur={(e) => end(e.currentTarget.value, false)}
      style={{
        display: "block",
        width: "100%",
        height: 26,
        boxSizing: "border-box",
        margin: "-3px 0 2px -7px",
        padding: "0 6px",
        border: `1px solid ${BG.divider}`,
        borderRadius: 6,
        background: BG.editor,
        color: TEXT.primary,
        font: "inherit",
      }}
    />
  );
}

const HERE = isElectronMac ? "On this Mac" : "On this computer";

/** All the desktop knows of a location. Whether Dropbox has synced it is Dropbox's to say. */
export const vaultFacts = (v: VaultEntry): [string, string][] => [
  ["Name", v.name],
  [HERE, v.exists ? v.path : `${v.path} (not found)`],
];

export default function LocationsPage({
  vaults = [],
  switchVault,
  addVault,
  forgetVault,
  renameVault,
  revealVault,
  onDetails,
}: LocationsPageProps) {
  const { TEXT, BG } = useTheme().theme;
  const [editing, setEditing] = useState<string | null>(null);
  const [dropbox, setDropbox] = useState(false);
  const addDropbox = async (near?: string) => {
    if (await addVault?.(near)) setDropbox(false);
  };
  const moreButtons = useRef(new Map<string, HTMLButtonElement>());
  // After a rename the row may move to its new A–Z place: the keyboard
  // stays with the location, on its ···.
  const [refocus, setRefocus] = useState<string | null>(null);
  useEffect(() => {
    if (!refocus) return;
    moreButtons.current.get(refocus)?.focus({ preventScroll: true });
    setRefocus(null);
  }, [refocus]);

  // The open location can be removed only when there is another to switch to.
  const canSwitchAway = vaults.some((o) => !o.current && o.exists);
  const itemsFor = (v: VaultEntry): MenuItem[] => [
    ...(!v.current && v.exists
      ? [
          {
            label: "Switch to",
            icon: <SwitchIcon />,
            testId: "location-switch",
            action: () => switchVault?.(v.path),
          },
        ]
      : []),
    {
      label: "Rename…",
      icon: <PencilIcon />,
      testId: "location-rename",
      action: () => setEditing(v.path),
    },
    ...(v.exists
      ? [
          {
            label: SHOW_IN_FOLDER_LABEL,
            icon: <RevealIcon />,
            testId: "location-reveal",
            action: () => revealVault?.(v.path),
          },
        ]
      : []),
    {
      label: "Location details",
      icon: <InfoIcon />,
      testId: "location-details-open",
      action: () => onDetails(v),
    },
    ...(!v.current || canSwitchAway
      ? [
          {
            label: "Remove location…",
            icon: <CloseIcon size={16} />,
            testId: "location-remove",
            rule: true,
            action: () => forgetVault?.(v),
          },
        ]
      : []),
  ];

  const rename = async (v: VaultEntry, name: string | null, byKey: boolean) => {
    setEditing(null);
    if (name !== null && name.trim() !== v.name) await renameVault?.(v.path, name);
    // A click elsewhere ended it: focus is where that click put it.
    if (byKey) setRefocus(v.path);
  };

  return (
    <>
      <div role="list" aria-label="Locations">
        {vaults.map((v) => (
          <LocationItem
            key={v.path}
            name={v.name}
            label={`${v.name}, ${v.exists ? locationPath(v.path) : "not found"}${v.current ? ", in use" : ""}`}
            cloud={v.cloud}
            missing={!v.exists}
            ticked={v.current}
            tickTestId="location-current"
            onOpen={!v.current && v.exists ? () => switchVault?.(v.path) : undefined}
            items={itemsFor(v)}
            moreLabel={`${v.name} options`}
            moreRef={(el) => {
              if (el) moreButtons.current.set(v.path, el);
              else moreButtons.current.delete(v.path);
            }}
            field={
              editing === v.path ? (
                <NameField v={v} onEnd={(name, byKey) => rename(v, name, byKey)} />
              ) : undefined
            }
            rootProps={{ "data-testid": "settings-location-row", "data-location-path": v.path }}
          >
            {editing === v.path ? (
              "The folder on disk keeps its name."
            ) : (
              <>
                <BreakablePath path={locationPath(v.path)} />
                {!v.exists && " · Not found"}
              </>
            )}
          </LocationItem>
        ))}
      </div>
      {dropbox ? (
        <div
          role="group"
          aria-label="Add Dropbox folder"
          style={{ borderTop: `1px solid ${BG.divider}`, paddingTop: 16 }}
        >
          <DropboxFolders onChoose={addDropbox} />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
            <SmallButton autoFocus onClick={() => addDropbox()}>
              Choose folder…
            </SmallButton>
            <SmallButton onClick={() => setDropbox(false)}>Cancel</SmallButton>
          </div>
        </div>
      ) : (
        <AddLocation here={HERE} onHere={() => addVault?.()} onDropbox={() => setDropbox(true)} />
      )}
      {/* The app writes a file here and hears nothing of it after: it never says "synced". */}
      {vaults.some((v) => v.current && v.exists && v.cloud) && (
        <p
          data-testid="saved-here"
          style={{ margin: "12px 0 0", fontSize: 13, lineHeight: "20px", color: TEXT.muted }}
        >
          Boojy Notes saves your notes on this computer. The sync service’s own app shows when they
          have synced.
        </p>
      )}
    </>
  );
}
