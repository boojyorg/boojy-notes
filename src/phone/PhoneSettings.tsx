import { type RefObject, useEffect, useRef, useState } from "react";
import AppearanceRows from "../components/settings/AppearanceRows";
import LocationDetails from "../components/settings/LocationDetails";
import { PageRow } from "../components/settings/rows";
import SettingsFooter from "../components/settings/SettingsFooter";
import { SettingsRule } from "../components/settings/SettingsPrimitives";
import { Z } from "../constants/zIndex";
import { useSettings } from "../context/SettingsContext";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { useHeldScale } from "../hooks/useHeldScale";
import { useModalEscape } from "../hooks/useModalEscape";
import { useTheme } from "../hooks/useTheme";
import ConnectPages from "./ConnectPages";
import { detailsOf, type LocationRow, liveRows } from "./locations";
import PhoneLocations, { type removePrompt } from "./PhoneLocations";
import { PAGE_PADDING, PageHead } from "./pageParts";
import RenameLocation from "./RenameLocation";
import type { PhoneStorage } from "./usePhoneStorage";
import type { Sync } from "../hooks/useSyncStatus";

/**
 * Settings on the phone: a page of its own in Home's place, with the
 * desktop's rows at a finger's size, and Locations, a page inside it. Back
 * (Android's is Escape) returns from Locations to the rows, and from them to Home.
 */
export default function PhoneSettings({
  open,
  sync,
  storage,
  confirm,
  onClose,
}: {
  open: boolean;
  sync: Sync | null;
  /** Where the notes are kept: its own, not sync's (`usePhoneStorage`). */
  storage: PhoneStorage;
  /** Asks before a removal (the app's confirm dialog). */
  confirm: (prompt: ReturnType<typeof removePrompt>) => Promise<boolean>;
  onClose: () => void;
}) {
  const { theme } = useTheme();
  const { settingsPage, setSettingsPage } = useSettings() as {
    settingsPage: "main" | "locations";
    setSettingsPage: (page: "main" | "locations") => void;
  };
  const pageRef = useRef<HTMLDivElement>(null);
  useFocusTrap(pageRef as RefObject<HTMLElement>, open, "container");
  const connecting = !!(sync?.joining || sync?.choosing || sync?.confirming);
  const [renaming, setRenaming] = useState<LocationRow | null>(null);
  /** The location whose details are on show, by id: its row is live. */
  const [detailed, setDetailed] = useState<string | null>(null);
  const rows = liveRows(storage.locations, sync?.status);
  const onLocations = settingsPage === "locations" && rows.length > 0;
  const shown = rows.find((row) => row.id === detailed) ?? null;
  const back = onLocations ? () => setSettingsPage("main") : onClose;
  // A page or question standing over this one takes Back first.
  useModalEscape(open && !connecting && !renaming && !shown, back);
  // The page keeps the interface size it opened with: the − and + stay under the finger.
  const heldScale = useHeldScale(open);
  // Each page from its top, focus on the page: the button that turned it has gone.
  const was = useRef(onLocations);
  useEffect(() => {
    if (was.current === onLocations) return;
    was.current = onLocations;
    if (!pageRef.current) return;
    pageRef.current.scrollTop = 0;
    pageRef.current.focus({ preventScroll: true });
  }, [onLocations]);

  if (!open) return null;

  return (
    <div
      ref={pageRef}
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      tabIndex={-1}
      data-testid="phone-settings"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: Z.SETTINGS_INNER,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        padding: PAGE_PADDING,
        background: theme.BG.standard,
        color: theme.TEXT.primary,
        fontSize: 16,
        lineHeight: "24px",
        overflowX: "hidden",
        overflowY: "auto",
        outline: "none",
        ...heldScale,
      }}
    >
      <PageHead title={onLocations ? "Locations" : "Settings"} onBack={back} />

      {onLocations ? (
        <PhoneLocations
          rows={rows}
          sync={sync}
          storage={storage}
          confirm={confirm}
          onRename={setRenaming}
          onDetails={setDetailed}
        />
      ) : (
        <>
          <AppearanceRows />
          {rows.length > 0 && (
            <>
              <SettingsRule />
              <PageRow
                label="Locations"
                value={rows.find((row) => row.open)?.name ?? ""}
                testId="settings-locations"
                onOpen={() => setSettingsPage("locations")}
              />
            </>
          )}
          <SettingsFooter />
        </>
      )}
      {/* A first run's connect has a page of its own (FirstConnect). */}
      {sync && !sync.joining && <ConnectPages sync={sync} storage={storage} />}
      {shown && (
        <LocationDetails
          facts={detailsOf(shown)}
          status={shown.open ? sync?.status : undefined}
          onClose={() => setDetailed(null)}
        />
      )}
      {renaming && (
        <RenameLocation
          name={renaming.name}
          taken={rows.filter((l) => l.id !== renaming.id).map((l) => l.name)}
          onRename={async (name) => {
            if (await storage.renameLocation(renaming.id, name)) setRenaming(null);
          }}
          onClose={() => setRenaming(null)}
        />
      )}
    </div>
  );
}
