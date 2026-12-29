import { version as appVersion } from "../../../package.json";
import { useSettings } from "../../context/SettingsContext";
import { useTheme } from "../../hooks/useTheme";
import { RefreshIcon } from "../Icons";
import type { MenuItem } from "../Menu";
import { Dropdown } from "./rows";

interface UpdateStatus {
  state: "idle" | "checking" | "available" | "up-to-date" | "downloading" | "downloaded" | "error";
  version?: string;
  percent?: number;
  message?: string;
}

/**
 * Updates, at the right of the desktop's footer: the button says how they
 * stand in a word or two, its menu the whole of it, with the automatic switch
 * and the one thing to do now (check, try again, or restart into one that is
 * ready). A check leaves the menu open, so its answer is read where it was asked.
 */
export default function UpdatesMenu() {
  const { autoUpdateEnabled, changeAutoUpdate, updateStatus } = useSettings() as {
    autoUpdateEnabled: boolean;
    changeAutoUpdate: (enabled: boolean) => void;
    updateStatus: UpdateStatus | null;
  };
  const { TEXT, SEMANTIC } = useTheme().theme;
  const { state = "idle", version, percent = 0 } = updateStatus ?? {};
  const check = () => window.electronAPI?.checkForUpdate?.();
  const install = () => window.electronAPI?.installUpdate?.();

  const says: Record<UpdateStatus["state"], { short: string; whole: string; act?: MenuItem }> = {
    idle: {
      short: "Updates",
      whole: autoUpdateEnabled ? "Checks when the app starts" : "Not checked yet",
    },
    checking: {
      short: "Checking…",
      whole: "Checking for updates…",
      act: { label: "Checking…", disabled: true },
    },
    "up-to-date": { short: "Up to date", whole: `v${appVersion} is the latest version` },
    available: {
      short: "Downloading…",
      whole: `v${version} available · downloading`,
      act: { label: "Downloading…", disabled: true },
    },
    downloading: {
      short: `Downloading ${percent}%`,
      whole: `Downloading update · ${percent}%`,
      act: { label: "Downloading…", disabled: true },
    },
    downloaded: {
      short: "Update ready",
      whole: `v${version} is ready to install`,
      act: { label: "Restart to update", action: install },
    },
    error: {
      short: "Couldn’t check",
      whole: "Couldn’t check for updates. Try again later.",
      act: { label: "Try again", action: check },
    },
  };
  const { short, whole, act = { label: "Check for updates", action: check } } = says[state];
  const color = state === "error" ? SEMANTIC.error : undefined;

  return (
    <div role="status" data-testid="update-status" style={{ maxWidth: "100%" }}>
      <Dropdown
        label="Updates"
        color={color}
        stays
        footer={
          <div
            data-testid="update-detail"
            style={{
              padding: "6px 10px 4px",
              fontSize: 12,
              lineHeight: "17px",
              color: color ?? TEXT.muted,
            }}
          >
            {whole}
          </div>
        }
        items={[
          {
            label: "Automatic updates",
            role: "menuitemcheckbox",
            checked: autoUpdateEnabled,
            action: () => changeAutoUpdate(!autoUpdateEnabled),
          },
          { ...act, icon: <RefreshIcon />, testId: "update-act" },
        ]}
      >
        {short}
      </Dropdown>
    </div>
  );
}
