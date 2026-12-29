/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  changeAutoUpdate: vi.fn(),
  settings: {
    autoUpdateEnabled: true,
    updateStatus: { state: "idle" } as { state: string; version?: string; percent?: number },
  },
}));

vi.mock("../../../src/context/SettingsContext", () => ({
  useSettings: () => ({
    autoUpdateEnabled: mocks.settings.autoUpdateEnabled,
    changeAutoUpdate: mocks.changeAutoUpdate,
    updateStatus: mocks.settings.updateStatus,
  }),
}));

vi.mock("../../../src/context/LayoutContext", () => ({
  useLayout: () => ({ accentColor: "#2A737D" }),
}));

vi.mock("../../../src/hooks/useTheme", () => ({
  useTheme: () => ({
    theme: {
      TEXT: { primary: "#14110F", secondary: "#47403A", muted: "#7A736C" },
      ACCENT: { primary: "#2A737D", onAccent: "#FFFFFF", text: "#2A737D" },
      SEMANTIC: { error: "#D43030" },
      BG: { hover: "#ECECEC", divider: "#E9E9E9", surface: "#F4F4F5" },
      button: { bg: "transparent", border: "#DCDCDC" },
      overlay: (alpha: number) => `rgba(0,0,0,${alpha})`,
    },
  }),
}));

import UpdatesMenu from "../../../src/components/settings/UpdatesMenu";

describe("UpdatesMenu", () => {
  afterEach(cleanup);

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.settings.autoUpdateEnabled = true;
    mocks.settings.updateStatus = { state: "idle" };
  });

  /** The menu under the footer's button. */
  const open = () => {
    const view = render(<UpdatesMenu />);
    fireEvent.click(screen.getByRole("button", { name: /^Updates/ }));
    return view;
  };

  it("ticks Automatic updates, and a press turns it off with the menu still open", () => {
    open();
    const row = screen.getByRole("menuitemcheckbox", { name: "Automatic updates" });
    expect(row).toHaveAttribute("aria-checked", "true");
    fireEvent.click(row);
    expect(mocks.changeAutoUpdate).toHaveBeenCalledWith(false);
    expect(screen.getByRole("menu")).toBeInTheDocument();
  });

  // The button says it in a word or two, the menu whole, with the one thing to do now.
  it("walks the states: idle, checking, up to date, downloading, ready, error", () => {
    const states: Array<[typeof mocks.settings.updateStatus, string, string, RegExp]> = [
      [{ state: "idle" }, "Updates", "Check for updates", /Checks when the app starts/],
      [{ state: "checking" }, "Checking…", "Checking…", /Checking for updates/],
      [
        { state: "up-to-date" },
        "Up to date",
        "Check for updates",
        /v\d+\.\d+\.\d+.* is the latest/,
      ],
      [{ state: "available", version: "9.9.9" }, "Downloading…", "Downloading…", /v9\.9\.9 avail/],
      [{ state: "downloading", percent: 42 }, "Downloading 42%", "Downloading…", /update · 42%/],
      [
        { state: "downloaded", version: "9.9.9" },
        "Update ready",
        "Restart to update",
        /v9\.9\.9 is ready to install/,
      ],
      [{ state: "error" }, "Couldn’t check", "Try again", /Couldn’t check for updates/],
    ];
    for (const [status, short, act, whole] of states) {
      mocks.settings.updateStatus = status;
      const view = open();
      expect(screen.getByTestId("update-status")).toHaveTextContent(short);
      expect(screen.getByTestId("update-detail")).toHaveTextContent(whole);
      const row = screen.getByTestId("update-act");
      expect(row).toHaveTextContent(act);
      const busy = ["checking", "available", "downloading"].includes(status.state);
      expect(row.getAttribute("aria-disabled")).toBe(busy ? "true" : null);
      view.unmount();
    }
  });

  it("checks, and installs one that is ready", () => {
    const check = vi.fn();
    const install = vi.fn();
    Object.assign(window.electronAPI, { checkForUpdate: check, installUpdate: install });
    const view = open();
    fireEvent.click(screen.getByTestId("update-act"));
    expect(check).toHaveBeenCalledOnce();
    view.unmount();
    mocks.settings.updateStatus = { state: "downloaded", version: "9.9.9" };
    open();
    fireEvent.click(screen.getByTestId("update-act"));
    expect(install).toHaveBeenCalledOnce();
  });
});
