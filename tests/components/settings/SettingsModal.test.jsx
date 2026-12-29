/** @vitest-environment jsdom */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

// ── Static mocks (hoisted) ────────────────────────────────────────────────────

vi.mock("../../../src/hooks/useTheme", () => ({
  useTheme: () => ({
    theme: {
      TEXT: { primary: "#fff", secondary: "#aaa", muted: "#666" },
      BG: {
        dark: "#1a1a1e",
        editor: "#1a1a1e",
        elevated: "#2a2a2e",
        surface: "#333",
        divider: "#444",
        hover: "#555",
        darkest: "#111",
      },
      ACCENT: { primary: "#A4CACE", text: "#A4CACE", onAccent: "#FFFFFF" },
      button: { bg: "transparent", border: "#444" },
      SEMANTIC: {},
      modalBg: "#1a1a1e",
      modalShadow: "0 0 20px rgba(0,0,0,0.5)",
      overlay: (opacity) => `rgba(255,255,255,${opacity})`,
    },
    isDark: true,
    themeMode: "night",
    setThemeMode: vi.fn(),
  }),
}));

vi.mock("../../../src/hooks/useFocusTrap", () => ({
  useFocusTrap: vi.fn(),
}));

// Mutable settings state so tests can toggle settingsOpen and the page
const settingsState = {};
vi.mock("../../../src/context/SettingsContext", () => ({
  useSettings: () => settingsState,
  SettingsProvider: ({ children }) => children,
}));

import SettingsModal from "../../../src/components/settings/SettingsModal";

const VAULTS = [
  { path: "/Users/x/Notes", name: "Notes", folderName: "Notes", current: true, exists: true },
  { path: "/Users/x/Uni", name: "Uni", folderName: "Uni", current: false, exists: true },
];
const modal = (over = {}) => (
  <SettingsModal isDesktop vaults={VAULTS} switchVault={vi.fn()} addVault={vi.fn()} {...over} />
);

beforeEach(() => {
  Object.assign(settingsState, {
    settingsOpen: true,
    setSettingsOpen: vi.fn(),
    settingsPage: "main",
    setSettingsPage: vi.fn((page) => {
      settingsState.settingsPage = page;
    }),
    uiScale: 100,
    setUiScale: vi.fn(),
    spelling: { enabled: true, languages: ["en-GB"], available: ["en-GB"], setBySystem: false },
    autoUpdateEnabled: true,
    updateStatus: { state: "idle" },
  });
});
afterEach(cleanup);

describe("SettingsModal", () => {
  it("is one dialog named Settings, and nothing while closed", () => {
    const { container, rerender } = render(modal());
    const dialog = screen.getByRole("dialog", { name: "Settings" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    settingsState.settingsOpen = false;
    rerender(modal());
    expect(container.innerHTML).toBe("");
  });

  it("holds the theme, the size, the open location, spelling and updates, each a row", () => {
    render(modal());
    for (const name of ["Theme, Dark", "Larger", "Locations, Notes", "Updates"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    expect(screen.getByRole("switch", { name: "Check spelling" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Boojy Notes" })).toBeInTheDocument();
  });

  it("leaves out what the web build has none of", () => {
    render(modal({ isDesktop: false }));
    expect(screen.getByRole("button", { name: "Theme, Dark" })).toBeInTheDocument();
    for (const gone of [/^Locations/, /^Updates/]) {
      expect(screen.queryByRole("button", { name: gone })).toBeNull();
    }
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("opens Locations in the same dialog; Back and Escape return, × closes", () => {
    const { rerender } = render(modal());
    fireEvent.click(screen.getByTestId("settings-locations"));
    rerender(modal());
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("list", { name: "Locations" })).toBeInTheDocument();
    expect(screen.queryByTestId("theme-choice")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(settingsState.settingsPage).toBe("main");
    rerender(modal());
    expect(screen.getByTestId("settings-locations")).toHaveFocus();

    settingsState.settingsPage = "locations";
    rerender(modal());
    fireEvent.keyDown(document, { key: "Escape" });
    expect(settingsState.settingsPage).toBe("main");
    expect(settingsState.setSettingsOpen).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close settings" }));
    expect(settingsState.setSettingsOpen).toHaveBeenCalledWith(false);
  });

  it("closes on Escape from its rows", () => {
    render(modal());
    fireEvent.keyDown(document, { key: "Escape" });
    expect(settingsState.setSettingsOpen).toHaveBeenCalledWith(false);
  });

  it("shows a location's details over the list; Escape closes them alone", () => {
    settingsState.settingsPage = "locations";
    render(modal());
    fireEvent.click(screen.getByRole("button", { name: "Uni options" }));
    fireEvent.click(screen.getByTestId("location-details-open"));
    expect(screen.getByRole("dialog", { name: "Location details" })).toHaveTextContent(
      "/Users/x/Uni",
    );
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Location details" })).toBeNull();
    expect(settingsState.settingsPage).toBe("locations");
    expect(settingsState.setSettingsOpen).not.toHaveBeenCalled();
  });

  // The pane keeps the size and place it opened with while the app resizes
  // behind it: a panel that grows as you press the button inside it moves that
  // button out from under the pointer . It is not
  // excluded from the scale — the next time it opens it is drawn at whatever
  // the scale is then.
  describe("its own scale", () => {
    const pane = () => screen.getByRole("dialog");

    it("carries no zoom of its own at the scale it opened with", () => {
      render(modal());
      expect(pane().style.zoom).toBe("");
      expect(pane().style.getPropertyValue("--ui-scale")).toBe("1");
    });

    it("cancels the difference when the scale changes while it is open", () => {
      const { rerender } = render(modal());
      settingsState.uiScale = 200;
      rerender(modal());
      // 100 / 200: the pane is drawn at the size it opened with.
      expect(pane().style.zoom).toBe("0.5");
      expect(pane().style.getPropertyValue("--ui-scale")).toBe("1");

      settingsState.uiScale = 50;
      rerender(modal());
      expect(pane().style.zoom).toBe("2");
    });

    it("opens at the scale of the day, so reopening picks up the new one", () => {
      const { rerender } = render(modal());
      settingsState.uiScale = 150;
      rerender(modal());
      expect(Number(pane().style.zoom)).toBeCloseTo(100 / 150, 5);

      // Closed, then opened again at 150.
      settingsState.settingsOpen = false;
      rerender(modal());
      settingsState.settingsOpen = true;
      rerender(modal());
      expect(pane().style.zoom).toBe("");
      expect(pane().style.getPropertyValue("--ui-scale")).toBe("1.5");
    });

    // The shell's scale shortcuts are the one thing allowed to act over
    // Settings, and they find the pane by this attribute (`useAppKeyboard`).
    it("names itself so the scale shortcuts can tell it from any other modal", () => {
      render(modal());
      expect(pane()).toHaveAttribute("data-settings-pane");
    });
  });
});
