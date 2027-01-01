import { type ComponentType, useEffect, useRef, useState } from "react";
import { useSettings } from "../../context/SettingsContext";
import { useHeldScale } from "../../hooks/useHeldScale";
import { atScale } from "../../utils/uiScale";
import { ChromeButton as ChromeButtonJsx } from "../EditorChrome";
import { BackIcon } from "../Icons";
import AppearanceRows from "./AppearanceRows";
import { DialogShell } from "./DialogShell";
import LocationDetails from "./LocationDetails";
import LocationsPage, { type LocationsPageProps, vaultFacts } from "./LocationsPage";
import SettingsFooter from "./SettingsFooter";
import { SettingsRule } from "./SettingsPrimitives";
import SpellingRows from "./SpellingRows";
import UpdatesMenu from "./UpdatesMenu";
import { PageRow } from "./rows";

const ChromeButton = ChromeButtonJsx as unknown as ComponentType<Record<string, unknown>>;

const SETTINGS_WIDTH = 460;
/** The pane's height at the least, so Locations opens in a pane the size of the one it came from. */
const SETTINGS_MIN_H = 400;

/**
 * Settings on the desktop: one pane of aligned rows, and Locations, a page in
 * the same pane with Back. Escape there is Back, as Android's is; × and a
 * click outside close Settings from either.
 */
export default function SettingsModal({
  isDesktop,
  standsAside = false,
  ...locations
}: Omit<LocationsPageProps, "onDetails"> & {
  isDesktop: boolean;
  /** A Dropbox connect begun here is under way, in a dialog of its own: this is back where it was after. */
  standsAside?: boolean;
}) {
  const { settingsOpen, setSettingsOpen, settingsPage, setSettingsPage } = useSettings() as {
    settingsOpen: boolean;
    setSettingsOpen: (open: boolean) => void;
    settingsPage: "main" | "locations";
    setSettingsPage: (page: "main" | "locations") => void;
  };
  // The pane keeps the interface size it opened with (`useHeldScale`).
  const open = settingsOpen && !standsAside;
  const heldScale = useHeldScale(open);
  const vaults = locations.vaults ?? [];
  const onLocations = isDesktop && settingsPage === "locations";
  /** The location whose details are up, by path. */
  const [detailed, setDetailed] = useState<string | null>(null);
  const shown = onLocations ? vaults.find((v) => v.path === detailed) : undefined;

  // A page turned leaves its button behind: focus waits on the pane, or
  // comes back to the row that led away, each page from its top.
  const was = useRef(settingsPage);
  useEffect(() => {
    if (was.current === settingsPage) return;
    was.current = settingsPage;
    setDetailed(null);
    const pane = document.querySelector<HTMLElement>("[data-settings-pane]");
    if (!pane) return;
    pane.scrollTop = 0;
    const row = pane.querySelector<HTMLElement>('[data-testid="settings-locations"]');
    (row ?? pane).focus({ preventScroll: true });
  }, [settingsPage]);

  const back = () => setSettingsPage("main");
  return (
    <DialogShell
      open={open}
      label="Settings"
      closeOnOutsideClick
      title={
        onLocations ? (
          <>
            <span style={{ display: "inline-flex", margin: "0 -4px 0 -10px" }}>
              <ChromeButton label="Back" onClick={back}>
                <BackIcon />
              </ChromeButton>
            </span>
            <span>Locations</span>
          </>
        ) : (
          <span>Settings</span>
        )
      }
      onClose={() => setSettingsOpen(false)}
      onEscape={onLocations ? back : undefined}
      takesEscape={!shown}
      closeAriaLabel="Close settings"
      width={SETTINGS_WIDTH}
      padding="16px 24px 20px"
      headerGap={10}
      paneProps={{ "data-settings-pane": "" }}
      paneStyle={{
        overflowX: "hidden",
        minHeight: isDesktop ? `min(${SETTINGS_MIN_H}px, ${atScale("100vh - 48px")})` : undefined,
        ...heldScale,
      }}
    >
      {onLocations ? (
        <LocationsPage {...locations} onDetails={(v) => setDetailed(v.path)} />
      ) : (
        <>
          <AppearanceRows />
          {isDesktop && (
            <>
              <SettingsRule />
              <PageRow
                label="Locations"
                value={vaults.find((v) => v.current)?.name ?? ""}
                testId="settings-locations"
                onOpen={() => setSettingsPage("locations")}
              />
              <SettingsRule />
              <SpellingRows />
            </>
          )}
          <SettingsFooter>{isDesktop && <UpdatesMenu />}</SettingsFooter>
        </>
      )}
      {shown && (
        <LocationDetails
          facts={vaultFacts(shown, locations.sync)}
          status={shown.current ? locations.sync?.status : undefined}
          onClose={() => setDetailed(null)}
        />
      )}
    </DialogShell>
  );
}
