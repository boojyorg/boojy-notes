/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DropboxFolder } from "../../../src/types/global";

vi.mock("../../../src/hooks/useTheme", () => ({
  useTheme: () => ({
    theme: {
      TEXT: { primary: "#14110F", secondary: "#47403A", muted: "#7A736C" },
      BG: { divider: "#E9E9E9" },
      button: { bg: "transparent", border: "#DCDCDC" },
    },
  }),
}));

import { DropboxFolders } from "../../../src/components/settings/DropboxFolders";

/** The part on screen, over a computer whose search answers `found`. */
function show(found: () => Promise<DropboxFolder[]>) {
  window.electronAPI = { detectDropbox: vi.fn(found) } as unknown as Window["electronAPI"];
  const onChoose = vi.fn();
  render(<DropboxFolders onChoose={onChoose} later="Add it later." />);
  return onChoose;
}

describe("DropboxFolders", () => {
  afterEach(() => {
    cleanup();
    delete window.electronAPI;
  });

  it("shows every account's whole path, and opens the picker at the one pressed", async () => {
    const mine = "/Users/ana/Dropbox (Personal)/Apps/Boojy Notes";
    const work = "D:\\Dropbox (Acme)\\Apps\\Boojy Notes";
    const onChoose = show(async () => [
      { root: "/Users/ana/Dropbox (Personal)", notesDir: mine },
      { root: "D:\\Dropbox (Acme)", notesDir: work },
    ]);
    expect(await screen.findByText(mine)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: `Choose… ${work}` }));
    expect(onChoose.mock.calls).toEqual([[work]]);
    expect(screen.queryByText(/Not there yet/)).toBeNull();
    // It asks for the phone's folder and an offline copy, and claims no sync.
    expect(screen.getByText(/same folder as on your phone/)).toHaveTextContent("available offline");
  });

  it("offers the Dropbox folder itself where no notes folder was seen", async () => {
    const onChoose = show(async () => [{ root: "/Users/ana/Dropbox", notesDir: null }]);
    fireEvent.click(await screen.findByRole("button", { name: "Choose… /Users/ana/Dropbox" }));
    expect(onChoose).toHaveBeenCalledWith("/Users/ana/Dropbox");
    expect(screen.getByText(/No Boojy Notes folder seen in Apps/)).toBeInTheDocument();
    expect(screen.getByText(/Not there yet/)).toHaveTextContent("Add it later.");
  });

  it.each([
    ["finds none", async () => []],
    ["fails", async () => Promise.reject(new Error("no"))],
  ])("says none was found when the search %s", async (_how, found) => {
    show(found);
    expect(await screen.findByText(/No Dropbox folder was found/)).toBeInTheDocument();
    expect(screen.queryByRole("list")).toBeNull();
  });
});
