/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ setThemeMode: vi.fn() }));

vi.mock("../../../src/hooks/useTheme", () => ({
  useTheme: () => ({
    theme: {
      TEXT: { primary: "#14110F", secondary: "#47403A", muted: "#7A736C" },
      BG: { elevated: "#fff", divider: "#E9E9E9", surface: "#F4F4F5", hover: "#ECECEC" },
      ACCENT: { primary: "#8FC1C6", text: "#2F6A70", onAccent: "#fff" },
      button: { bg: "transparent", border: "#DCDCDC" },
      modalShadow: "none",
    },
    themeMode: "auto",
    setThemeMode: mocks.setThemeMode,
  }),
}));
vi.mock("../../../src/components/Wordmark", () => ({ Lockup: () => <img alt="Boojy Notes" /> }));
vi.mock("../../../src/hooks/useFocusTrap", () => ({ useFocusTrap: vi.fn() }));

import SetupDialog from "../../../src/components/settings/SetupDialog";

const props = () => ({
  notesDir: "/Users/tyr/Documents/Boojy/Notes",
  folderExists: false,
  onChooseFolder: vi.fn(async () => true),
  onReveal: vi.fn(),
  onDone: vi.fn(),
});

const LOCAL = /^Use on this computer/;
const DROPBOX = /^Sync with Dropbox/;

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
    expect(screen.getByRole("heading", { name: "Boojy Notes" })).toBeInTheDocument();
    expect(dialog).toHaveTextContent("Your notes are ordinary files you own.");
    // The phone's two ways on, each with what it takes.
    expect(screen.getByRole("button", { name: LOCAL })).toHaveTextContent("No account needed");
    expect(screen.getByRole("button", { name: DROPBOX })).toHaveTextContent(
      "Same notes on every device",
    );
    expect(screen.getByTestId("notes-folder-path")).toHaveTextContent("~/Documents/Boojy/Notes");
    expect(screen.queryByRole("button", { name: /Show in Finder|Show in folder/ })).toBeNull();
    // The appearance is Settings' to change.
    expect(screen.queryByRole("radiogroup")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Change notes folder" }));
    expect(p.onChooseFolder).toHaveBeenCalledTimes(1);
  });

  it("makes the path a control once the folder exists", () => {
    const p = { ...props(), folderExists: true };
    render(<SetupDialog {...p} />);
    fireEvent.click(screen.getByRole("button", { name: /Show in Finder|Show in folder/ }));
    expect(p.onReveal).toHaveBeenCalledTimes(1);
  });

  it("Use on this computer ends with 'start'; ×, Escape and the scrim end with 'dismiss'", () => {
    const p = props();
    render(<SetupDialog {...p} />);
    fireEvent.click(screen.getByRole("button", { name: LOCAL }));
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
    fireEvent.click(screen.getByRole("button", { name: DROPBOX }));
    expect(detectDropbox).toHaveBeenCalledTimes(1);
    // The picker is there while it looks, and has the focus.
    expect(screen.getByRole("status")).toHaveTextContent("Looking for your Dropbox folder…");
    expect(screen.getByRole("button", { name: "Choose folder" })).toHaveFocus();
    await screen.findByText(at);
    const choose = screen.getByRole("button", { name: "Choose folder" });
    // Finding one chooses nothing by itself.
    expect(p.onChooseFolder).not.toHaveBeenCalled();
    fireEvent.click(choose);
    await waitFor(() => expect(p.onChooseFolder).toHaveBeenCalledWith(at));
    await Promise.resolve();
    expect(p.onDone).not.toHaveBeenCalled();
    fireEvent.click(choose);
    await waitFor(() => expect(p.onDone).toHaveBeenCalledWith("start"));
  });

  it.each([
    ["Back", () => fireEvent.click(screen.getByRole("button", { name: "Back" }))],
    ["Escape", () => fireEvent.keyDown(document, { key: "Escape" })],
  ])("%s returns to the welcome, on the choice that led away", (_way, goBack) => {
    const p = props();
    render(<SetupDialog {...p} />);
    fireEvent.click(screen.getByRole("button", { name: DROPBOX }));
    goBack();
    expect(screen.getByRole("dialog", { name: "Welcome to Boojy Notes" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: DROPBOX })).toHaveFocus();
    expect(p.onDone).not.toHaveBeenCalled();
  });

  // The desktop syncs by itself: Dropbox is a sign-in.
  describe("where the desktop can sync by itself", () => {
    const AT = "/Users/tyr/Dropbox/Apps/Boojy Notes";
    const found = (folders) => {
      window.electronAPI = { dropbox: {}, detectDropbox: vi.fn(async () => folders) };
      return { ...props(), onSignIn: vi.fn(), onUseFolder: vi.fn(async () => true) };
    };

    it("signs in at once when Dropbox's own app has no notes here, once however often pressed", async () => {
      const p = found([{ root: "/Users/tyr/Dropbox", notesDir: null }]);
      render(<SetupDialog {...p} />);
      fireEvent.click(screen.getByRole("button", { name: DROPBOX }));
      fireEvent.click(screen.getByRole("button", { name: DROPBOX }));
      await waitFor(() => expect(p.onSignIn).toHaveBeenCalledOnce());
      expect(p.onDone).not.toHaveBeenCalled();
    });

    it("offers the notes Dropbox's app has here first: one press uses them, with no picker", async () => {
      const p = found([{ root: "/Users/tyr/Dropbox", notesDir: AT }]);
      render(<SetupDialog {...p} />);
      fireEvent.click(screen.getByRole("button", { name: DROPBOX }));
      const use = await screen.findByRole("button", { name: /^Use your Dropbox folder/ });
      expect(use).toHaveTextContent("~/Dropbox/Apps/Boojy Notes");
      expect(use).toHaveTextContent("The Dropbox app keeps it in sync");
      fireEvent.click(use);
      await waitFor(() => expect(p.onDone).toHaveBeenCalledWith("start"));
      expect(p.onUseFolder).toHaveBeenCalledExactlyOnceWith(AT);
      expect(p.onChooseFolder).not.toHaveBeenCalled();
      expect(p.onSignIn).not.toHaveBeenCalled();
    });

    it("signs in instead when asked, and is where it was if that is left", async () => {
      const p = found([{ root: "/Users/tyr/Dropbox", notesDir: AT }]);
      const { rerender } = render(<SetupDialog {...p} />);
      fireEvent.click(screen.getByRole("button", { name: DROPBOX }));
      fireEvent.click(await screen.findByRole("button", { name: /^Sign in to Dropbox instead/ }));
      expect(p.onSignIn).toHaveBeenCalledOnce();
      rerender(<SetupDialog {...p} open={false} />);
      expect(screen.queryByRole("dialog")).toBeNull();
      rerender(<SetupDialog {...p} open />);
      expect(screen.getByRole("button", { name: /^Use your Dropbox folder/ })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Back" }));
      expect(screen.getByRole("button", { name: LOCAL })).toBeInTheDocument();
    });
  });
});
