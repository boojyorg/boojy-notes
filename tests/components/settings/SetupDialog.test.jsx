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

  it("leaves the theme alone where the app was used before", () => {
    render(<SetupDialog {...props()} fresh={false} />);
    expect(mocks.setThemeMode).not.toHaveBeenCalled();
  });

  it("a folder that syncs already goes on with it, never to a second sign-in", () => {
    window.electronAPI = { detectDropbox: vi.fn(async () => []) };
    const p = { ...props(), onSignIn: vi.fn() };
    render(<SetupDialog {...p} syncing />);
    const choice = screen.getByRole("button", { name: DROPBOX });
    expect(choice).toHaveTextContent("Already on for this folder");
    fireEvent.click(choice);
    expect(p.onDone).toHaveBeenCalledWith("start");
    expect(p.onSignIn).not.toHaveBeenCalled();
    expect(window.electronAPI.detectDropbox).not.toHaveBeenCalled();
  });

  it("makes the path a control once the folder exists", () => {
    const p = { ...props(), folderExists: true };
    render(<SetupDialog {...p} />);
    fireEvent.click(screen.getByRole("button", { name: /Show in Finder|Show in folder/ }));
    expect(p.onReveal).toHaveBeenCalledTimes(1);
  });

  it("Use on this computer ends with 'start'; × and Escape dismiss, an outside click does nothing", () => {
    const p = props();
    render(<SetupDialog {...p} />);
    fireEvent.click(screen.getByRole("button", { name: LOCAL }));
    expect(p.onDone).toHaveBeenLastCalledWith("start");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(p.onDone).toHaveBeenLastCalledWith("dismiss");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(p.onDone).toHaveBeenLastCalledWith("dismiss");
    expect(p.onDone).toHaveBeenCalledTimes(3);
    fireEvent.click(screen.getByTestId("setup-scrim"));
    expect(p.onDone).toHaveBeenCalledTimes(3);
  });

  it.each([
    ["Back", () => fireEvent.click(screen.getByRole("button", { name: "Back" }))],
    ["Escape", () => fireEvent.keyDown(document, { key: "Escape" })],
  ])("%s returns to the welcome, on the choice that led away", async (_way, goBack) => {
    window.electronAPI = {
      detectDropbox: vi.fn(async () => ["/Users/tyr/Dropbox/Apps/Boojy Notes"]),
    };
    const p = props();
    render(<SetupDialog {...p} />);
    fireEvent.click(screen.getByRole("button", { name: DROPBOX }));
    expect(await screen.findByRole("button", { name: /^Use your Dropbox folder/ })).toHaveFocus();
    goBack();
    expect(screen.getByRole("dialog", { name: "Welcome to Boojy Notes" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: DROPBOX })).toHaveFocus();
    expect(p.onDone).not.toHaveBeenCalled();
  });

  describe("Sync with Dropbox", () => {
    const AT = "/Users/tyr/Dropbox/Apps/Boojy Notes";
    const found = (folders) => {
      window.electronAPI = { detectDropbox: vi.fn(async () => folders) };
      return { ...props(), onSignIn: vi.fn(), onUseFolder: vi.fn(async () => true) };
    };

    it("signs in at once when Dropbox's own app has no notes here, once however often pressed", async () => {
      const p = found([]);
      render(<SetupDialog {...p} />);
      expect(window.electronAPI.detectDropbox).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: DROPBOX }));
      fireEvent.click(screen.getByRole("button", { name: DROPBOX }));
      await waitFor(() => expect(p.onSignIn).toHaveBeenCalledOnce());
      expect(p.onDone).not.toHaveBeenCalled();
    });

    it("offers the notes Dropbox's app has here first: one press uses them, with no picker", async () => {
      const p = found([AT]);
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
      const p = found([AT]);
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
