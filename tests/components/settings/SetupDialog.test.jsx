/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ setThemeMode: vi.fn() }));

vi.mock("../../../src/hooks/useTheme", () => ({
  useTheme: () => ({
    theme: {
      TEXT: { primary: "#14110F", secondary: "#47403A", muted: "#7A736C" },
      BG: { elevated: "#fff", divider: "#E9E9E9", surface: "#F4F4F5", hover: "#ECECEC" },
      ACCENT: { primary: "#8FC1C6", onAccent: "#fff" },
      button: { bg: "transparent", border: "#DCDCDC" },
      modalShadow: "none",
    },
    themeMode: "auto",
    setThemeMode: mocks.setThemeMode,
  }),
}));
vi.mock("../../../src/hooks/useFocusTrap", () => ({ useFocusTrap: vi.fn() }));

import SetupDialog from "../../../src/components/settings/SetupDialog";

const props = () => ({
  notesDir: "/Users/tyr/Documents/Boojy/Notes",
  folderExists: false,
  onChooseFolder: vi.fn(async () => true),
  onReveal: vi.fn(),
  onDone: vi.fn(),
});

// First-run setup: one dialog, every way out ends it the same way, the path
// is plain text until the folder exists.
describe("SetupDialog", () => {
  afterEach(() => {
    cleanup();
    delete window.electronAPI;
  });
  beforeEach(() => mocks.setThemeMode.mockClear());

  it("opens on System, names its parts, and shows the default path as text", () => {
    const p = props();
    render(<SetupDialog {...p} />);
    expect(mocks.setThemeMode).toHaveBeenCalledWith("auto");
    const dialog = screen.getByRole("dialog", { name: "Welcome to Boojy Notes" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveTextContent(
      "Your notes are Markdown files you own. Write offline, or keep them in sync across devices.",
    );
    expect(screen.getByTestId("notes-folder-path")).toHaveTextContent("~/Documents/Boojy/Notes");
    expect(screen.queryByRole("button", { name: /Show in Finder|Show in folder/ })).toBeNull();
    // The appearance is Settings' to change.
    expect(screen.queryByRole("radiogroup")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Choose folder…" }));
    expect(p.onChooseFolder).toHaveBeenCalledTimes(1);
  });

  it("makes the path a control once the folder exists", () => {
    const p = { ...props(), folderExists: true };
    render(<SetupDialog {...p} />);
    fireEvent.click(screen.getByRole("button", { name: /Show in Finder|Show in folder/ }));
    expect(p.onReveal).toHaveBeenCalledTimes(1);
  });

  it("Use on this device ends with 'start'; ×, Escape and the scrim end with 'dismiss'", () => {
    const p = props();
    render(<SetupDialog {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "Use on this device" }));
    expect(p.onDone).toHaveBeenLastCalledWith("start");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(p.onDone).toHaveBeenLastCalledWith("dismiss");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(p.onDone).toHaveBeenLastCalledWith("dismiss");
    fireEvent.click(screen.getByTestId("setup-scrim"));
    expect(p.onDone).toHaveBeenLastCalledWith("dismiss");
    expect(p.onDone).toHaveBeenCalledTimes(4);
  });

  it("Sync with Dropbox looks only then, and ends only once a folder is chosen", async () => {
    const at = "/Users/tyr/Dropbox/Apps/Boojy Notes";
    const detectDropbox = vi.fn(async () => [{ root: "/Users/tyr/Dropbox", notesDir: at }]);
    window.electronAPI = { detectDropbox };
    const p = props();
    p.onChooseFolder.mockResolvedValueOnce(false);
    render(<SetupDialog {...p} />);
    expect(detectDropbox).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Sync with Dropbox" }));
    expect(detectDropbox).toHaveBeenCalledTimes(1);
    // The picker is there while it looks, and has the focus.
    expect(screen.getByRole("status")).toHaveTextContent("Looking for your Dropbox folder…");
    expect(screen.getByRole("button", { name: "Choose folder…" })).toHaveFocus();
    const choose = await screen.findByRole("button", { name: `Choose… ${at}` });
    // Finding one chooses nothing by itself.
    expect(p.onChooseFolder).not.toHaveBeenCalled();
    fireEvent.click(choose);
    await waitFor(() => expect(p.onChooseFolder).toHaveBeenCalledWith(at));
    await Promise.resolve();
    expect(p.onDone).not.toHaveBeenCalled();
    fireEvent.click(choose);
    await waitFor(() => expect(p.onDone).toHaveBeenCalledWith("start"));
  });

  it("Back returns to the choice, on the button that led away", () => {
    const p = props();
    render(<SetupDialog {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "Sync with Dropbox" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("dialog", { name: "Welcome to Boojy Notes" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sync with Dropbox" })).toHaveFocus();
    expect(p.onDone).not.toHaveBeenCalled();
  });
});
