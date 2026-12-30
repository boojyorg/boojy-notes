/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/hooks/useTheme", () => ({
  useTheme: () => ({
    theme: {
      TEXT: { primary: "#14110F", secondary: "#47403A", muted: "#7A736C" },
      BG: {
        elevated: "#fff",
        editor: "#fff",
        divider: "#E9E9E9",
        surface: "#F4F4F5",
        hover: "#ECECEC",
      },
      ACCENT: { primary: "#8FC1C6", text: "#2A737D" },
      SEMANTIC: { error: "#C62D2D" },
      modalShadow: "none",
      button: { bg: "transparent", border: "#DCDCDC" },
      overlay: (alpha) => `rgba(0,0,0,${alpha})`,
    },
  }),
}));

import LocationsPage, { vaultFacts } from "../../../src/components/settings/LocationsPage";

// Settings → Locations: every location, A–Z as the main process
// sends them, the open one ticked. A row's ··· opens Switch to, Rename…,
// Show in Finder, Location details and Remove location…, leaving out what cannot
// work there. Rename is the name in the app alone.
const VAULTS = [
  {
    path: "/Users/tyr/Documents/University/2026 Semester 1/Notes",
    name: "Notes",
    folderName: "Notes",
    current: true,
    exists: true,
    cloud: false,
  },
  {
    path: "/Volumes/X/Old",
    name: "Old",
    folderName: "Old",
    current: false,
    exists: false,
    cloud: false,
  },
  {
    path: "/Users/tyr/Uni",
    name: "Uni",
    folderName: "Uni",
    current: false,
    exists: true,
    cloud: false,
  },
];

const renderTab = (props = {}) =>
  render(
    <LocationsPage
      vaults={VAULTS}
      switchVault={vi.fn()}
      addVault={vi.fn()}
      forgetVault={vi.fn()}
      renameVault={vi.fn()}
      revealVault={vi.fn()}
      onDetails={vi.fn()}
      {...props}
    />,
  );

describe("a location another app syncs", () => {
  // The desktop knows only that a file is written here; "synced" is not its to say.
  it("says the notes are saved on this computer, and whose word their sync is", () => {
    const inCloud = (i) => VAULTS.map((v, at) => (at === i ? { ...v, cloud: true } : v));
    const open = renderTab({ vaults: inCloud(0) });
    expect(open.getByTestId("saved-here").textContent).toBe(
      "Boojy Notes saves your notes on this computer. The sync service’s own app shows when they have synced.",
    );
    open.unmount();
    // Only of the open one.
    for (const vaults of [VAULTS, inCloud(2)]) {
      const other = renderTab({ vaults });
      expect(other.queryByTestId("saved-here")).toBeNull();
      other.unmount();
    }
  });
});

/** The labels of the row's ··· menu, opened by a click. */
const openMenu = (utils, name) => {
  fireEvent.click(utils.getByRole("button", { name: `${name} options` }));
  return utils.getAllByRole("menuitem").map((el) => el.textContent);
};

describe("LocationsPage", () => {
  afterEach(cleanup);

  it("is one row a location, in the order given, the open one ticked", () => {
    const { getAllByTestId, getByTestId } = renderTab();
    const rows = getAllByTestId("settings-location-row");
    expect(rows.map((r) => r.getAttribute("data-location-path"))).toEqual(
      VAULTS.map((v) => v.path),
    );
    expect(rows[0]).toContainElement(getByTestId("location-current"));
  });

  it("shows the whole path, and a missing one's with Not found", () => {
    const { getAllByTestId } = renderTab();
    const [notes, old] = getAllByTestId("settings-location-row");
    expect(notes).toHaveTextContent("Notes~/Documents/University/2026 Semester 1/Notes");
    expect(old).toHaveTextContent("Old/Volumes/X/Old · Not found");
  });

  it("offers in each menu only what can work there", () => {
    const utils = renderTab();
    expect(openMenu(utils, "Uni")).toEqual([
      "Switch to",
      "Rename…",
      expect.stringMatching(/Show in (Finder|folder)/),
      "Location details",
      "Remove location…",
    ]);
    fireEvent.keyDown(utils.getByRole("menu"), { key: "Escape" });
    expect(openMenu(utils, "Notes")).toEqual([
      "Rename…",
      expect.stringMatching(/Show in (Finder|folder)/),
      "Location details",
      "Remove location…",
    ]);
    fireEvent.keyDown(utils.getByRole("menu"), { key: "Escape" });
    expect(openMenu(utils, "Old")).toEqual(["Rename…", "Location details", "Remove location…"]);
  });

  it("switches, reveals and removes from the menu", () => {
    const switchVault = vi.fn();
    const revealVault = vi.fn();
    const forgetVault = vi.fn();
    const utils = renderTab({ switchVault, revealVault, forgetVault });
    openMenu(utils, "Uni");
    fireEvent.click(utils.getByTestId("location-switch"));
    expect(switchVault).toHaveBeenCalledWith("/Users/tyr/Uni");
    openMenu(utils, "Uni");
    fireEvent.click(utils.getByTestId("location-reveal"));
    expect(revealVault).toHaveBeenCalledWith("/Users/tyr/Uni");
    openMenu(utils, "Notes");
    fireEvent.click(utils.getByTestId("location-remove"));
    expect(forgetVault).toHaveBeenCalledWith(VAULTS[0]);
  });

  it("switches on a click on the row, never on the open or a missing one, nor via its ···", () => {
    const switchVault = vi.fn();
    const utils = renderTab({ switchVault });
    const [notes, old, uni] = utils.getAllByTestId("settings-location-row");
    fireEvent.click(notes);
    fireEvent.click(old);
    fireEvent.click(utils.getByRole("button", { name: "Uni options" }));
    expect(switchVault).not.toHaveBeenCalled();
    fireEvent.keyDown(utils.getByRole("menu"), { key: "Escape" });
    fireEvent.click(within(uni).getByRole("button", { name: /^Uni, / }));
    expect(switchVault).toHaveBeenCalledWith("/Users/tyr/Uni");
  });

  it("offers no Remove on the last location that can be open", () => {
    const utils = renderTab({ vaults: [VAULTS[0], VAULTS[1]] });
    expect(openMenu(utils, "Notes")).not.toContain("Remove location…");
    cleanup();
    const alone = renderTab({ vaults: [VAULTS[0]] });
    expect(openMenu(alone, "Notes")).not.toContain("Remove location…");
  });

  it("renames once on Enter, the blur after it saving nothing more", () => {
    const renameVault = vi.fn();
    const utils = renderTab({ renameVault });
    openMenu(utils, "Uni");
    fireEvent.click(utils.getByTestId("location-rename"));
    const field = utils.getByRole("textbox", { name: "Name for Uni in Boojy Notes" });
    expect(utils.getAllByTestId("settings-location-row")[2]).toHaveTextContent(
      "The folder on disk keeps its name.",
    );
    fireEvent.change(field, { target: { value: "Year 3" } });
    fireEvent.keyDown(field, { key: "Enter" });
    fireEvent.blur(field);
    expect(renameVault).toHaveBeenCalledTimes(1);
    expect(renameVault).toHaveBeenCalledWith("/Users/tyr/Uni", "Year 3");
  });

  it("saves nothing on Escape, nor on the blur after it, nor for an unchanged name", () => {
    const renameVault = vi.fn();
    const utils = renderTab({ renameVault });
    openMenu(utils, "Uni");
    fireEvent.click(utils.getByTestId("location-rename"));
    let field = utils.getByRole("textbox", { name: "Name for Uni in Boojy Notes" });
    fireEvent.change(field, { target: { value: "Nope" } });
    fireEvent.keyDown(field, { key: "Escape" });
    fireEvent.blur(field);
    openMenu(utils, "Uni");
    fireEvent.click(utils.getByTestId("location-rename"));
    field = utils.getByRole("textbox", { name: "Name for Uni in Boojy Notes" });
    fireEvent.blur(field);
    expect(renameVault).not.toHaveBeenCalled();
  });

  it("tells a location's details whole, and no sync it can't know of", () => {
    const onDetails = vi.fn();
    const utils = renderTab({ onDetails });
    openMenu(utils, "Notes");
    fireEvent.click(utils.getByTestId("location-details-open"));
    expect(onDetails).toHaveBeenCalledWith(VAULTS[0]);
    expect(vaultFacts(VAULTS[0])).toEqual([
      ["Name", "Notes"],
      [expect.stringMatching(/^On this (Mac|computer)$/), VAULTS[0].path],
    ]);
    expect(vaultFacts(VAULTS[1])[1][1]).toBe("/Volumes/X/Old (not found)");
  });

  /** Add location's choice, by its test id. */
  const add = (utils, choice) => {
    fireEvent.click(utils.getByRole("button", { name: "Add location" }));
    fireEvent.click(utils.getByTestId(choice));
  };

  it("adds a folder on this computer through the picker", () => {
    const addVault = vi.fn();
    add(renderTab({ addVault }), "location-add-here");
    expect(addVault).toHaveBeenCalledExactlyOnceWith();
  });

  it("Dropbox looks only when chosen, stays for a picker left, and Cancel goes back", async () => {
    const at = "/Users/tyr/Dropbox/Apps/Boojy Notes";
    const detectDropbox = vi.fn(async () => [{ root: "/Users/tyr/Dropbox", notesDir: at }]);
    window.electronAPI = { detectDropbox };
    const addVault = vi.fn(async () => false);
    const utils = renderTab({ addVault });
    const { getByRole, findByText, queryByRole } = utils;
    expect(detectDropbox).not.toHaveBeenCalled();
    add(utils, "location-add-dropbox");
    await findByText(at);
    fireEvent.click(getByRole("button", { name: "Choose folder" }));
    expect(addVault).toHaveBeenLastCalledWith(at);
    await Promise.resolve();
    expect(getByRole("group", { name: "Add Dropbox folder" })).toBeInTheDocument();
    fireEvent.click(getByRole("button", { name: "Cancel" }));
    expect(getByRole("button", { name: "Add location" })).toBeInTheDocument();

    add(utils, "location-add-dropbox");
    addVault.mockResolvedValueOnce(true);
    // At once, before it has looked: the picker opens where it would anyway.
    fireEvent.click(getByRole("button", { name: "Choose folder" }));
    await waitFor(() => expect(queryByRole("group")).toBeNull());
    expect(addVault).toHaveBeenLastCalledWith(undefined);
    delete window.electronAPI;
  });
});
