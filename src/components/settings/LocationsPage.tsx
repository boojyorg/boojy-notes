import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { THIS_COMPUTER, USE_DROPBOX } from "../../constants/setupCopy";
import type { Sync } from "../../hooks/useSyncStatus";
import { useTheme } from "../../hooks/useTheme";
import { locationPath, type StorageLocation as VaultEntry } from "../../utils/storageLocations";
import { connectionOf, type HeldPrompt, locationFacts, rowStatus } from "../../utils/syncWords";
import { CloseIcon, InfoIcon, PencilIcon, RevealIcon, SwitchIcon } from "../Icons";
import type { MenuItem } from "../Menu";
import { DropboxChoice, findBoojyFolders, syncsItself } from "./DropboxChoice";
import { DropboxFolders } from "./DropboxFolders";
import { AddLocation, LocationItem } from "./LocationItem";
import { BreakablePath, SHOW_IN_FOLDER_LABEL, SmallButton } from "./SettingsPrimitives";
import { SyncLines, syncItems } from "./syncItems";

/**
 * Settings → Locations on the desktop: one row a location, A–Z (the main
 * process sorts), each with where it is. A press switches, as the sidebar's
 * menu does. An action that cannot work on a row is left out of its menu,
 * never greyed. Rename is the name in the app alone (electron/vaults.ts); the
 * folder keeps its own. Code calls a location a vault.
 *
 * One that syncs with Dropbox says whose and how it stands, as the phone's
 * rows do; the open one's ··· holds sync's own actions (`syncItems`).
 *
 * Add location's Dropbox looks for Dropbox's folder only when pressed, and
 * shows what it found in the button's place: used as it is, or left for a
 * sign-in with a folder of its own (`DropboxChoice`). With none found the
 * sign-in is next at once: a folder from the system's picker, then the browser.
 */
export interface LocationsPageProps {
  vaults?: VaultEntry[];
  switchVault?: (dir: string) => void;
  /** The picker, opened at `near` when that was found; answers whether a folder was added. */
  addVault?: (near?: string) => Promise<boolean>;
  forgetVault?: (vault: VaultEntry) => void;
  renameVault?: (dir: string, name: string) => Promise<void> | void;
  revealVault?: (dir: string) => void;
  /** Dropbox sync for the open location; null where the desktop offers none. */
  sync?: Sync | null;
  /** Asks before files go (the app's confirm dialog). */
  confirm?: (prompt: HeldPrompt) => Promise<boolean>;
  /** A folder for a new location, then its Dropbox sign-in. */
  addDropbox?: () => void;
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

const HERE = `On ${THIS_COMPUTER}`;

/** All the desktop knows of a location. Whether Dropbox's own app has synced it is that app's to say. */
export const vaultFacts = (v: VaultEntry, sync?: Sync | null) =>
  locationFacts(v.name, v.exists ? v.path : `${v.path} (not found)`, connectionOf(v, sync));

export default function LocationsPage({
  vaults = [],
  switchVault,
  addVault,
  forgetVault,
  renameVault,
  revealVault,
  sync = null,
  confirm,
  addDropbox,
  onDetails,
}: LocationsPageProps) {
  const { TEXT, BG, SEMANTIC } = useTheme().theme;
  const [editing, setEditing] = useState<string | null>(null);
  /** Add location's Dropbox, with the Boojy folders found in Dropbox's own that aren't listed yet. */
  const [dropbox, setDropbox] = useState<string[] | null>(null);
  const chooseDropbox = async (near?: string) => {
    if (await addVault?.(near)) setDropbox(null);
  };
  const looking = useRef(false);
  const startDropbox = async () => {
    if (!syncsItself()) return setDropbox([]);
    if (looking.current) return;
    looking.current = true;
    const found = await findBoojyFolders();
    looking.current = false;
    const fresh = found.filter((dir) => !vaults.some((v) => v.path === dir));
    if (fresh.length) setDropbox(fresh);
    else addDropbox?.();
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
    ...(v.current && v.exists && sync && confirm ? syncItems(sync, confirm) : []),
    {
      label: "Rename…",
      rule: v.current && v.exists && !!sync,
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
        {vaults.map((v) => {
          const synced = connectionOf(v, sync);
          const { lines, warn } = synced
            ? rowStatus(synced, v.current ? sync?.status : undefined)
            : { lines: [], warn: false };
          return (
            <LocationItem
              key={v.path}
              name={v.name}
              label={[
                v.name,
                v.exists ? locationPath(v.path) : "not found",
                ...(synced?.account ? [synced.account] : []),
                ...lines,
                ...(v.current ? ["in use"] : []),
              ].join(", ")}
              cloud={v.cloud || synced !== null}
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
                  {synced && (
                    <SyncLines
                      account={synced.account}
                      lines={lines}
                      warn={warn}
                      live={v.current}
                      warning={SEMANTIC.warning}
                    />
                  )}
                </>
              )}
            </LocationItem>
          );
        })}
      </div>
      {dropbox ? (
        <div
          role="group"
          aria-label={dropbox.length ? USE_DROPBOX : "Add Dropbox folder"}
          style={{ borderTop: `1px solid ${BG.divider}`, paddingTop: 16 }}
        >
          {dropbox.length ? (
            <>
              <DropboxChoice
                folders={dropbox}
                onUse={(dir) => {
                  setDropbox(null);
                  switchVault?.(dir);
                }}
                onSignIn={() => {
                  setDropbox(null);
                  addDropbox?.();
                }}
              />
              <SmallButton style={{ marginTop: 12 }} onClick={() => setDropbox(null)}>
                Cancel
              </SmallButton>
            </>
          ) : (
            <DropboxFolders onChoose={chooseDropbox}>
              <SmallButton onClick={() => setDropbox(null)}>Cancel</SmallButton>
            </DropboxFolders>
          )}
        </div>
      ) : (
        <AddLocation here={HERE} onHere={() => addVault?.()} onDropbox={startDropbox} />
      )}
      {/* Another app's to sync: this one writes a file here and hears nothing of it after. */}
      {vaults.some((v) => v.current && v.exists && v.cloud && !connectionOf(v, sync)) && (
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
