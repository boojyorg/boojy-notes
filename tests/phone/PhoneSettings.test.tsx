/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsProvider } from "../../src/context/SettingsContext";
import { ThemeProvider } from "../../src/context/ThemeContext";
import type { LocationRow } from "../../src/phone/locations";
import { removePrompt } from "../../src/phone/PhoneLocations";
import { removeHeldPrompt } from "../../src/utils/syncWords";
import PhoneSettings from "../../src/phone/PhoneSettings";
import { connectWasAsked } from "../../src/phone/startConnect";
import { settingsToReopen } from "../../src/phone/reopenSettings";
import type { PhoneStorage } from "../../src/phone/usePhoneStorage";
import type { Sync } from "../../src/hooks/useSyncStatus";
import type { SyncStatus } from "../../src/sync/syncStatus";

vi.mock("../../src/utils/platform", async (original) => ({
  ...(await original<typeof import("../../src/utils/platform")>()),
  isPhone: true,
}));

afterEach(cleanup);

const OFF: SyncStatus = {
  state: "off",
  folder: null,
  account: null,
  lastSynced: null,
  problems: [],
  progress: null,
  trying: false,
  unreachable: false,
  kept: [],
};
const SYNCED: SyncStatus = { ...OFF, state: "synced", folder: "Personal" };
const sync = (over: Partial<Sync> = {}): Sync => ({
  status: OFF,
  choosing: null,
  confirming: null,
  // A question is only ever asked by a connect under way.
  joining: !!(over.choosing || over.confirming),
  leaveConnect: vi.fn(),
  syncNow: vi.fn(),
  answerHeld: vi.fn(),
  signInAgain: vi.fn(async () => {}),
  connect: vi.fn(async () => {}),
  disconnect: vi.fn(async () => {}),
  ...over,
});
/** The first location, open, in a folder; as the list was read at start (sync is live). */
const MAIN: LocationRow = {
  id: "main",
  name: "Phone",
  named: false,
  open: true,
  dropbox: null,
  phone: "Documents/Boojy Notes",
  account: null,
  lastSynced: null,
};
const WORK: LocationRow = {
  id: "w",
  name: "Work",
  named: true,
  open: false,
  dropbox: "Team",
  phone: "Documents/Work",
  account: null,
  lastSynced: null,
};
const storageOf = (over: Partial<PhoneStorage> = {}): PhoneStorage => ({
  notesFolder: "Documents/Boojy Notes",
  moveToFolder: undefined,
  locations: [MAIN],
  openLocation: vi.fn(async () => true),
  addLocation: vi.fn(async () => "new" as string | null),
  renameLocation: vi.fn(async () => true),
  removeLocation: vi.fn(async () => true),
  ...over,
});
const show = (
  s: Sync | null,
  storage: PhoneStorage = storageOf(),
  { onClose = vi.fn(), confirm = vi.fn(async () => true) } = {},
) => {
  const page = (shown: Sync | null) => (
    <ThemeProvider>
      <SettingsProvider>
        <PhoneSettings open sync={shown} storage={storage} confirm={confirm} onClose={onClose} />
      </SettingsProvider>
    </ThemeProvider>
  );
  const { rerender } = render(page(s));
  // The locations have a page of their own inside Settings.
  const way = screen.queryByTestId("settings-locations");
  if (way) fireEvent.click(way);
  /** Sync has moved on behind the page. */
  const now = (next: Sync) => rerender(page(next));
  return { onClose, confirm, now };
};
const menuOf = (id: string) => {
  fireEvent.click(screen.getByTestId(`location-more-${id}`));
  return screen.getAllByRole("menuitem").map((el) => el.textContent);
};
const rowLabel = (id: string) =>
  screen.getByTestId(`location-${id}`).closest("[role=listitem]")?.getAttribute("aria-label");
const rowText = (id: string) => screen.getByTestId(`location-${id}`).textContent;

describe("Settings on the phone", () => {
  // One list, as the desktop's: no section for the folder and another for Dropbox.
  it("lists the storage locations, each by its name, the open one ticked", () => {
    show(sync({ status: SYNCED }), storageOf({ locations: [MAIN, WORK] }));
    expect(screen.getByRole("heading", { name: "Locations" })).toBeTruthy();
    // The open one follows sync as it is now: its Dropbox folder names it.
    expect(rowText("main")).toBe("Personal");
    expect(rowText("w")).toBe("Work");
    expect(rowLabel("main")).toMatch(/, open$/);
    expect(rowLabel("w")).not.toMatch(/open/);
    expect(screen.queryByText("Notes folder")).toBeNull();
    expect(screen.queryByText(/On a computer/)).toBeNull();
  });

  // As on the desktop: the row is the way to it, and its ··· is what can be done to it.
  it("opens a location on a press of its row; the open one is not there to press", () => {
    const storage = storageOf({ locations: [MAIN, WORK] });
    show(sync(), storage);
    expect(screen.getByTestId("location-main").tagName).toBe("DIV");
    expect(screen.getByTestId("location-main").getAttribute("aria-current")).toBe("true");
    fireEvent.click(screen.getByTestId("location-w"));
    expect(storage.openLocation).toHaveBeenCalledWith("w", expect.any(Promise));
    // The app starts again in it, here in Settings: not on Home, a step from where it was asked.
    expect(settingsToReopen()).toBe(true);
    expect(settingsToReopen()).toBe(false);
    expect(screen.queryByRole("menu")).toBeNull();
    // The ··· opens the menu and opens nothing.
    fireEvent.click(screen.getByRole("button", { name: "More for Work" }));
    expect(screen.getByRole("menu")).toBeTruthy();
    expect(storage.openLocation).toHaveBeenCalledOnce();
  });

  // The app starts again on this page: with the tick moved at the press, nothing else changes.
  it("moves the tick at the press, before the app has started again, and back if it can't", async () => {
    let fail = () => {};
    const openLocation = vi.fn(() => new Promise<boolean>((done) => (fail = () => done(false))));
    show(sync(), storageOf({ locations: [MAIN, WORK], openLocation }));
    const ticked = () =>
      screen
        .getByTestId("location-tick")
        .closest("[data-testid^='location-']:not([data-testid='location-tick'])")
        ?.getAttribute("data-testid");
    expect(ticked()).toBe("location-main");
    fireEvent.click(screen.getByTestId("location-w"));
    expect(ticked()).toBe("location-w");
    expect(screen.getAllByTestId("location-tick")).toHaveLength(1);
    // The press lets go of its grey at once and fades, as any press does: held
    // through the restart, the card stood grey until the new page and then snapped.
    const card = (id: string) => screen.getByTestId(`location-${id}`).parentElement;
    expect(card("w")?.hasAttribute("data-opening")).toBe(true);
    expect(openLocation).toHaveBeenCalledWith("w", expect.any(Promise));
    fail();
    await waitFor(() => expect(ticked()).toBe("location-main"));
    expect(card("w")?.hasAttribute("data-opening")).toBe(false);
  });

  it("doesn't ask a later start for Settings when the location could not be opened", async () => {
    const storage = storageOf({ locations: [MAIN, WORK], openLocation: vi.fn(async () => false) });
    show(sync(), storage);
    fireEvent.click(screen.getByTestId("location-w"));
    await waitFor(() => expect(storage.openLocation).toHaveBeenCalled());
    await waitFor(() => expect(settingsToReopen()).toBe(false));
  });

  it("says a location that doesn't sync is on this phone only, and no path", () => {
    show(sync(), storageOf({ locations: [MAIN, { ...WORK, dropbox: null, phone: null }] }));
    expect(rowText("main")).toBe("PhoneOn this phone only");
    expect(rowText("w")).toBe("WorkOn this phone only");
    expect(screen.queryByRole("status")).toBeNull();
  });

  // The open one is live: learnt or synced while the page is up, it shows without another start.
  it("says whose Dropbox each syncs with and when it last did, offline too, and drops both with it", () => {
    const at = new Date();
    at.setHours(9, 42, 0, 0);
    const work = { ...WORK, account: "sam@example.com", lastSynced: null };
    const { now } = show(sync({ status: SYNCED }), storageOf({ locations: [MAIN, work] }));
    expect(rowText("main")).not.toMatch(/@|Last synced/);
    expect(rowText("w")).toContain("sam@example.com");
    expect(rowText("w")).not.toContain("Last synced");
    const known = { ...SYNCED, account: "alex@example.com", lastSynced: at.getTime() };
    now(sync({ status: known }));
    expect(rowText("main")).toMatch(/alex@example\.com.*Last synced: .*9.42/);
    // What matters more now takes the time's place; the time is in the details.
    now(sync({ status: { ...known, state: "offline" } }));
    expect(rowText("main")).toBe(
      "Personalalex@example.comCan't reach Dropbox. Changes will sync when it can be reached.",
    );
    expect(rowLabel("main")).toMatch(
      /^Personal, alex@example\.com, Can't reach Dropbox\. Changes will sync when it can be reached\., open$/,
    );
    now(sync({ status: OFF }));
    expect(rowText("main")).toBe("PhoneOn this phone only");
  });

  it("says every problem in full on the row, with the account it is about", () => {
    const problems: SyncStatus["problems"] = [
      { kind: "signed-out" },
      { kind: "too-large", path: "Trip.mov" },
    ];
    const status: SyncStatus = {
      ...SYNCED,
      state: "problem",
      account: "alex@example.com",
      lastSynced: 1,
      problems,
    };
    show(sync({ status }), storageOf({ locations: [MAIN, WORK] }));
    const alert = within(screen.getByTestId("location-main")).getByRole("alert");
    expect(alert.textContent).toMatch(/signed out of Dropbox.*“Trip.mov” is over 150 MB/);
    expect(rowText("main")).toContain("alex@example.com");
    expect(rowText("main")).not.toContain("Last synced");
    // The trouble is the open one's: the other says nothing of it.
    expect(rowText("w")).toBe("Work");
  });

  describe("a location's details", () => {
    const page = () => within(screen.getByRole("dialog", { name: "Location details" }));
    const facts = () => screen.getAllByRole("definition").map((el) => el.textContent);
    const open = (id: string) => {
      menuOf(id);
      fireEvent.click(screen.getByText("Location details"));
    };

    it("tells all of an open or a closed one, following sync, and goes back without opening it", () => {
      const at = Date.now() - 1000;
      const work = { ...WORK, account: "sam@example.com", lastSynced: at };
      const storage = storageOf({ locations: [MAIN, work] });
      const { onClose, now } = show(sync({ status: SYNCED }), storage);
      open("w");
      expect(facts()).toEqual([
        "Work",
        "sam@example.com",
        "Dropbox/Apps/Boojy Notes/Team",
        "Documents/Work",
        expect.any(String),
      ]);
      fireEvent.click(page().getByRole("button", { name: "Close details" }));
      expect(screen.queryByRole("dialog", { name: "Location details" })).toBeNull();
      open("main");
      expect(facts()).toEqual([
        "Personal",
        "Not known yet",
        "Dropbox/Apps/Boojy Notes/Personal",
        "Documents/Boojy Notes",
      ]);
      const offline = { ...SYNCED, state: "offline", account: "alex@example.com", lastSynced: at };
      now(sync({ status: offline as SyncStatus }));
      expect(facts()[1]).toBe("alex@example.com");
      expect(facts()).toHaveLength(5);
      // Android's Back: the details close, Settings stays.
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("dialog", { name: "Location details" })).toBeNull();
      expect(onClose).not.toHaveBeenCalled();
      expect(storage.openLocation).not.toHaveBeenCalled();
    });

    it("has only a name and a place for one that doesn't sync", () => {
      show(sync(), storageOf({ locations: [{ ...MAIN, phone: null }] }));
      open("main");
      expect(facts()).toEqual(["Phone", "Inside the app"]);
    });
  });

  describe("the open location's menu", () => {
    it("offers to sync it with Dropbox while it doesn't, then to rename it", () => {
      const s = sync();
      show(s);
      expect(menuOf("main")).toEqual(["Sync with Dropbox…", "Location details", "Rename…"]);
      fireEvent.click(screen.getByText("Sync with Dropbox…"));
      expect(s.connect).toHaveBeenCalledOnce();
    });

    it("syncs now or disconnects once it does", () => {
      const s = sync({ status: SYNCED });
      show(s);
      expect(menuOf("main")).toEqual([
        "Sync now",
        "Disconnect Dropbox",
        "Location details",
        "Rename…",
      ]);
      fireEvent.click(screen.getByText("Disconnect Dropbox"));
      expect(s.disconnect).toHaveBeenCalledOnce();
    });

    it("leads with Sign in again when Dropbox wants the person, and says why under the row", () => {
      show(sync({ status: { ...SYNCED, state: "problem", problems: [{ kind: "signed-out" }] } }));
      expect(screen.getByRole("alert").textContent).toMatch(/signed out of Dropbox/);
      expect(menuOf("main")[0]).toBe("Sign in again");
    });

    it("says where the way to put a problem right is, and answers the press", () => {
      const full: SyncStatus = {
        ...SYNCED,
        state: "problem",
        problems: [{ kind: "dropbox-full" }],
      };
      const { now } = show(sync({ status: full }));
      const said = () => screen.getByRole("alert").textContent;
      expect(said()).toMatch(/Dropbox is full.*Try again is in the ··· menu\.$/);
      expect(menuOf("main")[0]).toBe("Try again");
      now(sync({ status: { ...full, trying: true } }));
      expect(said()).toMatch(/Dropbox is full.*Trying again…$/);
      now(sync({ status: { ...full, unreachable: true } }));
      expect(said()).toMatch(/Can't reach Dropbox at the moment\./);
      now(sync({ status: { ...full, problems: [{ kind: "signed-out" }] } }));
      expect(said()).toMatch(/Sign in again is in the ··· menu\.$/);
      // Nothing there would help a file: only its own words.
      now(sync({ status: { ...full, problems: [{ kind: "too-large", path: "a" }] } }));
      expect(said()).not.toMatch(/···/);
    });

    it("says when changes only wait to sync", () => {
      show(sync({ status: { ...SYNCED, state: "waiting", lastSynced: 1 } }));
      expect(screen.getByRole("status").textContent).toBe("Waiting to sync");
    });

    // The cloud says synced: words are for what it can't say.
    it("says no more than when it last synced while synced, and that a sync is under way", () => {
      show(sync({ status: SYNCED }));
      expect(screen.queryByText(/Synced with Dropbox/)).toBeNull();
      cleanup();
      show(sync({ status: { ...SYNCED, state: "syncing", progress: { done: 3, total: 40 } } }));
      expect(screen.getByRole("status").textContent).toBe("Syncing… 3 of 40");
      cleanup();
      // One file, or none counted yet: the last sync's time would read as nothing going on.
      for (const progress of [null, { done: 0, total: 1 }]) {
        show(sync({ status: { ...SYNCED, state: "syncing", lastSynced: 1, progress } }));
        expect(screen.getByRole("status").textContent).toBe("Syncing…");
        expect(rowText("main")).not.toContain("Last synced");
        cleanup();
      }
    });

    it("moves notes kept inside the app to a folder, where the phone can", () => {
      const moveToFolder = vi.fn(async () => {});
      show(
        sync(),
        storageOf({ notesFolder: null, moveToFolder, locations: [{ ...MAIN, phone: null }] }),
      );
      expect(menuOf("main")).toEqual([
        "Sync with Dropbox…",
        "Location details",
        "Rename…",
        "Move to a folder…",
      ]);
      fireEvent.click(screen.getByText("Move to a folder…"));
      expect(moveToFolder).toHaveBeenCalledOnce();
    });

    it("has no sync to offer where the app has none", () => {
      show(null);
      expect(menuOf("main")).toEqual(["Location details", "Rename…"]);
    });
  });

  // Sync and a move need the location open; a removal needs it closed.
  describe("a closed location's menu", () => {
    it("tells of it, renames it or removes it, and nothing else", () => {
      show(sync(), storageOf({ locations: [MAIN, WORK] }));
      expect(menuOf("w")).toEqual(["Location details", "Rename…", "Remove location…"]);
    });

    it("removes it only once asked, saying its folder and its Dropbox stay", async () => {
      const storage = storageOf({ locations: [MAIN, WORK] });
      const confirm = vi.fn(async () => false);
      show(sync(), storage, { confirm });
      menuOf("w");
      fireEvent.click(screen.getByText("Remove location…"));
      await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
      expect(confirm.mock.calls[0][0]).toMatchObject({
        message: "The folder and its notes stay in Documents/Work. Nothing in Dropbox changes.",
        danger: false,
      });
      expect(storage.removeLocation).not.toHaveBeenCalled();
      confirm.mockResolvedValueOnce(true);
      menuOf("w");
      fireEvent.click(screen.getByText("Remove location…"));
      await waitFor(() => expect(storage.removeLocation).toHaveBeenCalledWith("w"));
    });

    // Inside the app there is no folder to keep: the notes go with the location.
    it("says a location kept inside the app loses its notes, in the danger colour", () => {
      expect(removePrompt({ ...WORK, dropbox: null, phone: null })).toMatchObject({
        message:
          "Its notes are kept inside the app, so they will be deleted from this phone. This can't be undone.",
        confirmLabel: "Remove and delete",
        danger: true,
      });
      expect(removePrompt({ ...WORK, phone: null }).message).toMatch(/copies in Dropbox stay/);
    });
  });

  describe("renaming a location", () => {
    it("asks the name over the page, starting from the one it has, and keeps the page on a clash", async () => {
      const storage = storageOf({ locations: [MAIN, WORK] });
      show(sync(), storage);
      menuOf("w");
      fireEvent.click(screen.getByText("Rename…"));
      const page = within(screen.getByRole("dialog", { name: "Rename location" }));
      const field = page.getByLabelText("Name") as HTMLInputElement;
      expect(field.value).toBe("Work");
      fireEvent.change(field, { target: { value: "phone" } });
      fireEvent.click(page.getByRole("button", { name: "Rename" }));
      expect(page.getByRole("alert").textContent).toBe("Another location has this name.");
      // Its own name is no clash.
      fireEvent.change(field, { target: { value: "Journal" } });
      fireEvent.click(page.getByRole("button", { name: "Rename" }));
      await waitFor(() => expect(storage.renameLocation).toHaveBeenCalledWith("w", "Journal"));
      await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "Rename location" })).toBeNull(),
      );
    });
  });

  describe("a connect asking which Dropbox folder", () => {
    const asking = (answer = vi.fn(), taken: string[] = []) => {
      const { onClose } = show(
        sync({
          choosing: { folders: ["Personal", "Work"], taken, account: "a@example.com", answer },
        }),
        storageOf(),
      );
      return { answer, onClose };
    };
    const rows = () => screen.getAllByTestId("sync-folder-choice").map((el) => el.textContent);

    it("offers the app folder first, then each folder, and answers with the one tapped", () => {
      const { answer } = asking();
      expect(rows()).toEqual(["Sync everything All your notes and folders", "Personal", "Work"]);
      // An action, apart from the folders: only they stand under this.
      const folders = screen.getByRole("group", { name: "Or sync just one folder" });
      expect(within(folders).queryByText("Sync everything")).toBeNull();
      expect(within(folders).getByText("Personal")).toBeTruthy();
      expect(within(folders).getByText("New folder…")).toBeTruthy();
      fireEvent.click(screen.getByText("Work"));
      expect(answer).toHaveBeenCalledWith("Work");
      fireEvent.click(screen.getByText("Sync everything"));
      expect(answer).toHaveBeenLastCalledWith("");
    });

    // Two locations over one Dropbox folder would each take the other's notes for its own.
    it("shows, but never offers, a folder another location on this phone syncs with", () => {
      const { answer } = asking(vi.fn(), ["work"]);
      expect(rows()).toEqual([
        "Sync everything Used by another location",
        "Personal",
        "WorkUsed by another location",
      ]);
      fireEvent.click(screen.getAllByTestId("sync-folder-choice")[2]);
      fireEvent.click(screen.getAllByTestId("sync-folder-choice")[0]);
      expect(answer).not.toHaveBeenCalled();
      fireEvent.click(screen.getByTestId("sync-folder-new"));
      fireEvent.change(screen.getByLabelText("New folder's name"), { target: { value: "WORK" } });
      fireEvent.click(screen.getByRole("button", { name: "Create" }));
      expect(answer).not.toHaveBeenCalled();
    });

    it("offers no new folder while another location syncs with everything", () => {
      asking(vi.fn(), [""]);
      const make = screen.getByTestId("sync-folder-new");
      expect(make.getAttribute("aria-disabled")).toBe("true");
      fireEvent.click(make);
      expect(screen.queryByLabelText("New folder's name")).toBeNull();
    });

    it("takes a new folder's name, but none that is no single folder", () => {
      const { answer } = asking();
      fireEvent.click(screen.getByTestId("sync-folder-new"));
      const field = screen.getByLabelText("New folder's name");
      const create = screen.getByRole("button", { name: "Create" });
      for (const bad of ["", "a/b"]) {
        fireEvent.change(field, { target: { value: bad } });
        expect(create.getAttribute("aria-disabled")).toBe("true");
        fireEvent.click(create);
      }
      expect(answer).not.toHaveBeenCalled();
      fireEvent.change(field, { target: { value: "Recipes" } });
      fireEvent.click(create);
      expect(answer).toHaveBeenCalledWith("Recipes");
    });

    // Back answers the question, not Settings under it.
    it("connects nothing on Back or Escape, leaving Settings open", () => {
      const { answer, onClose } = asking();
      fireEvent.keyDown(document, { key: "Escape" });
      fireEvent.click(
        within(screen.getByTestId("choose-sync-folder")).getByRole("button", { name: "Back" }),
      );
      expect(answer.mock.calls).toEqual([[null], [null]]);
      expect(onClose).not.toHaveBeenCalled();
    });
  });

  describe("a connect's last word", () => {
    const asking = (plan = {}, storage = {}) => {
      const answer = vi.fn();
      const { onClose } = show(
        sync({
          confirming: {
            plan: {
              account: "alex@example.com",
              folder: "Personal",
              contents: Promise.resolve({ here: true, dropbox: true }),
              ...plan,
            },
            answer,
          },
        }),
        storageOf(storage),
      );
      const page = within(screen.getByRole("dialog", { name: "Connect to Dropbox" }));
      return { answer, onClose, page };
    };
    const BOTH_WAYS = "Changes and deletions sync both ways.";

    it("shows the account and both folders, and what a sync does to them", async () => {
      const { page } = asking();
      expect(page.getByText("alex@example.com")).toBeTruthy();
      expect(page.getByText("Apps/Boojy Notes/Personal")).toBeTruthy();
      expect(page.getByText("Documents/Boojy Notes")).toBeTruthy();
      expect(await page.findByText(/both versions are kept/)).toBeTruthy();
      expect(page.getByText(BOTH_WAYS)).toBeTruthy();
      cleanup();
      const { page: bare } = asking({ account: null, folder: "" }, { notesFolder: null });
      expect(bare.getByText("Email not verified yet.")).toBeTruthy();
      expect(bare.getByText("Check your inbox for Dropbox's message.")).toBeTruthy();
      expect(bare.getByText("Apps/Boojy Notes")).toBeTruthy();
      expect(bare.getByText("Inside the app")).toBeTruthy();
    });

    it.each([
      [true, false, /on this phone.*copied to Dropbox/],
      [false, true, /in the Dropbox folder.*copied to this phone/],
      [true, true, /Both folders have notes.*both versions are kept/],
      // Not known is never taken for empty.
      [null, false, /^Notes in the two folders.*both versions are kept/],
      [false, null, /^Notes in the two folders.*both versions are kept/],
      [null, null, /^Notes in the two folders.*both versions are kept/],
    ])("says what applies: phone %s, Dropbox %s", async (here, dropbox, says) => {
      const { page } = asking({ contents: Promise.resolve({ here, dropbox }) });
      expect(await page.findByText(says)).toBeTruthy();
      expect(page.getByText(BOTH_WAYS)).toBeTruthy();
    });

    it("says nothing more of two empty folders, and can then connect", async () => {
      const { answer, page } = asking({
        contents: Promise.resolve({ here: false, dropbox: false }),
      });
      await waitFor(() => expect(page.getByRole("status").textContent).toBe(""));
      expect(page.getByText(BOTH_WAYS)).toBeTruthy();
      fireEvent.click(page.getByRole("button", { name: "Connect and sync" }));
      expect(answer).toHaveBeenCalledWith("connect");
    });

    it("holds Connect until it has said what that does; the ways out are open", () => {
      const { answer, page } = asking({ contents: new Promise(() => {}) });
      expect(page.getByText(BOTH_WAYS)).toBeTruthy();
      fireEvent.click(page.getByRole("button", { name: "Connect and sync" }));
      expect(answer).not.toHaveBeenCalled();
      fireEvent.click(page.getByRole("button", { name: "Change Dropbox account" }));
      fireEvent.click(page.getByRole("button", { name: "Back" }));
      expect(answer.mock.calls).toEqual([["other-account"], [null]]);
    });

    it("connects, or asks for another account, only on its own button", async () => {
      const { answer, page } = asking();
      await page.findByText(/both versions are kept/);
      expect(document.activeElement?.tagName).not.toBe("BUTTON");
      fireEvent.click(page.getByRole("button", { name: "Connect and sync" }));
      fireEvent.click(page.getByRole("button", { name: "Change Dropbox account" }));
      expect(answer.mock.calls).toEqual([["connect"], ["other-account"]]);
    });

    it("connects nothing on Back or Escape, leaving Settings open", () => {
      const { answer, onClose, page } = asking();
      fireEvent.keyDown(document, { key: "Escape" });
      fireEvent.click(page.getByRole("button", { name: "Back" }));
      expect(answer.mock.calls).toEqual([[null], [null]]);
      expect(onClose).not.toHaveBeenCalled();
    });
  });

  describe("adding a storage location", () => {
    const add = (choice: string) => {
      fireEvent.click(screen.getByRole("button", { name: "Add location" }));
      fireEvent.click(screen.getByTestId(choice));
    };

    it("goes straight to Android's folder screen, then opens the folder added, back in Settings", async () => {
      const storage = storageOf();
      show(sync(), storage);
      add("location-add-here");
      expect(storage.addLocation).toHaveBeenCalledOnce();
      await waitFor(() =>
        expect(storage.openLocation).toHaveBeenCalledWith("new", expect.any(Promise)),
      );
      expect(settingsToReopen()).toBe(true);
      expect(connectWasAsked("new")).toBe(false);
    });

    it("for Dropbox opens it to connect there, not in Settings", async () => {
      const storage = storageOf();
      show(sync(), storage);
      add("location-add-dropbox");
      await waitFor(() => expect(storage.openLocation).toHaveBeenCalledOnce());
      expect(settingsToReopen()).toBe(false);
      expect(connectWasAsked("new")).toBe(true);
    });

    // Its edits could not be saved, or the folder screen was left: no later start acts on it.
    it("asks nothing of a later start when it could not be opened, or none was added", async () => {
      const openLocation = vi.fn(async () => false);
      show(sync(), storageOf({ openLocation }));
      add("location-add-dropbox");
      await waitFor(() => expect(openLocation).toHaveBeenCalledOnce());
      await waitFor(() => expect(connectWasAsked("new")).toBe(false));
      cleanup();
      const left = storageOf({ addLocation: vi.fn(async () => null) });
      show(sync(), left);
      add("location-add-here");
      await waitFor(() => expect(left.addLocation).toHaveBeenCalledOnce());
      expect(left.openLocation).not.toHaveBeenCalled();
    });

    it("offers no Dropbox without sync, and no locations where the app has none (a browser)", () => {
      show(null);
      fireEvent.click(screen.getByRole("button", { name: "Add location" }));
      expect(screen.queryByTestId("location-add-dropbox")).toBeNull();
      cleanup();
      show(sync(), storageOf({ locations: [] }));
      expect(screen.queryByTestId("location-add")).toBeNull();
      expect(screen.queryByText("Locations")).toBeNull();
    });
  });

  it("goes back from Locations to the rows, then out", () => {
    const { onClose } = show(sync());
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByTestId("settings-locations").textContent).toBe("LocationsPhone");
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  // Try again would only ask once more: the two answers stand in its place.
  it("offers to put the notes back or remove them when Dropbox has none of them", async () => {
    const asked = sync({
      status: {
        ...SYNCED,
        state: "problem",
        problems: [{ kind: "all-deleted", count: 36, notes: 36, set: "shown" }],
      },
    });
    const confirm = vi.fn(async () => false);
    show(asked, undefined, { confirm });
    expect(screen.getByText(/Dropbox no longer has 36 notes/)).toBeTruthy();
    const items = menuOf("main");
    expect(items.slice(0, 3)).toEqual([
      "Put back in Dropbox",
      "Remove from this phone",
      "Disconnect Dropbox",
    ]);
    fireEvent.click(screen.getByTestId("sync-keep"));
    expect(asked.answerHeld).toHaveBeenCalledWith({ allDeleted: "keep" });

    // The removal asks first, saying how many; declined, nothing is answered.
    fireEvent.click(screen.getByTestId("location-more-main"));
    fireEvent.click(screen.getByTestId("sync-remove"));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0][0]).toMatchObject({ title: "Remove 36 notes from this phone?" });
    expect(asked.answerHeld).toHaveBeenCalledTimes(1);

    confirm.mockResolvedValue(true);
    fireEvent.click(screen.getByTestId("location-more-main"));
    fireEvent.click(screen.getByTestId("sync-remove"));
    await waitFor(() =>
      expect(asked.answerHeld).toHaveBeenLastCalledWith({ allDeleted: { remove: "shown" } }),
    );
  });

  it("offers to bring the notes back or delete them in Dropbox when the phone has none of them", async () => {
    const asked = sync({
      status: {
        ...SYNCED,
        state: "problem",
        problems: [{ kind: "all-missing", count: 36, notes: 36, set: "shown" }],
      },
    });
    const confirm = vi.fn(async () => false);
    show(asked, undefined, { confirm });
    expect(screen.getByText(/This phone no longer has 36 notes/)).toBeTruthy();
    expect(menuOf("main").slice(0, 3)).toEqual([
      "Bring back to this phone",
      "Delete from Dropbox",
      "Disconnect Dropbox",
    ]);
    fireEvent.click(screen.getByTestId("sync-keep"));
    expect(asked.answerHeld).toHaveBeenCalledWith({ allMissing: "keep" });

    // Declined, the deletion answers nothing: Dropbox keeps its files.
    fireEvent.click(screen.getByTestId("location-more-main"));
    fireEvent.click(screen.getByTestId("sync-remove"));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0][0]).toMatchObject({ title: "Delete 36 notes from Dropbox?" });
    expect(asked.answerHeld).toHaveBeenCalledTimes(1);

    confirm.mockResolvedValue(true);
    fireEvent.click(screen.getByTestId("location-more-main"));
    fireEvent.click(screen.getByTestId("sync-remove"));
    await waitFor(() =>
      expect(asked.answerHeld).toHaveBeenLastCalledWith({ allMissing: { remove: "shown" } }),
    );
  });

  // A pass behind the open confirmation finds one more: the yes was to the two on show.
  it("answers for the files the confirmation showed, not for what a pass has found since", async () => {
    const status = (count: number, set: string): Partial<Sync> => ({
      status: {
        ...SYNCED,
        state: "problem",
        problems: [{ kind: "all-missing", count, notes: count, set }],
      },
    });
    let say: (yes: boolean) => void = () => {};
    const confirm = vi.fn(() => new Promise<boolean>((resolve) => (say = resolve)));
    const two = sync(status(2, "A and B"));
    const { now } = show(two, undefined, { confirm });
    fireEvent.click(screen.getByTestId("location-more-main"));
    fireEvent.click(screen.getByTestId("sync-remove"));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    now(sync({ ...status(3, "A, B and C"), answerHeld: two.answerHeld }));
    expect(screen.getByText(/This phone no longer has 3 notes/)).toBeTruthy();
    say(true);
    await waitFor(() =>
      expect(two.answerHeld).toHaveBeenCalledWith({ allMissing: { remove: "A and B" } }),
    );
  });

  it("speaks of one note as one", () => {
    expect(removeHeldPrompt("dropbox", { count: 1, notes: 1 })).toMatchObject({
      title: "Delete 1 note from Dropbox?",
      message:
        "This phone no longer has it. It will also go from your computer and any other device that syncs with this folder.",
    });
    expect(removeHeldPrompt("here", { count: 1, notes: 1 }).title).toBe(
      "Remove 1 note from this phone?",
    );
  });

  // A sign-in that has gone must be mended before either answer can act.
  it("keeps Sign in again beside the two answers", () => {
    show(
      sync({
        status: {
          ...SYNCED,
          state: "problem",
          problems: [
            { kind: "signed-out" },
            { kind: "all-deleted", count: 36, notes: 36, set: "shown" },
          ],
        },
      }),
    );
    expect(menuOf("main").slice(0, 3)).toEqual([
      "Sign in again",
      "Put back in Dropbox",
      "Remove from this phone",
    ]);
  });

  it("goes back on its arrow and on Escape, but an open menu takes its own Escape", () => {
    const { onClose } = show(sync());
    fireEvent.click(screen.getByTestId("location-more-main"));
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.getByRole("list", { name: "Locations" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  // The phone has no keys for the interface size: Settings is the only way to it.
  it("keeps the interface size beside the theme", () => {
    show(sync());
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByTestId("theme-choice")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Larger" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Smaller" })).toBeTruthy();
  });

  // The whole page grew under the finger at each press of − or +, moving the button pressed.
  it("holds its size while the interface size changes under it, and takes the new one when next opened", () => {
    const Page = ({ open }: { open: boolean }) => (
      <ThemeProvider>
        <SettingsProvider>
          <PhoneSettings
            open={open}
            sync={sync()}
            storage={storageOf()}
            confirm={async () => true}
            onClose={() => {}}
          />
        </SettingsProvider>
      </ThemeProvider>
    );
    const view = render(<Page open />);
    const page = () => screen.getByTestId("phone-settings");
    expect(page().style.zoom).toBe("");
    const before = Number(page().style.getPropertyValue("--ui-scale"));
    fireEvent.click(screen.getByRole("button", { name: "Larger" }));
    // The app is larger now; the page's own zoom cancels exactly that.
    const zoom = Number(page().style.zoom);
    expect(zoom).toBeGreaterThan(0);
    expect(zoom).toBeLessThan(1);
    expect(Number(page().style.getPropertyValue("--ui-scale"))).toBe(before);
    view.rerender(<Page open={false} />);
    view.rerender(<Page open />);
    expect(page().style.zoom).toBe("");
    expect(Number(page().style.getPropertyValue("--ui-scale"))).toBeGreaterThan(before);
  });

  // A closed menu leaves a copy of itself for a moment, still a `menu` by role:
  // Back then was no one's, and Android's Back put the app in the background.
  it("goes back on Escape while a closed menu's leaving copy is still there", () => {
    const { onClose } = show(sync());
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    const ghost = document.createElement("div");
    ghost.setAttribute("role", "menu");
    ghost.className = "motion-ghost";
    document.body.append(ghost);
    const esc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    document.body.dispatchEvent(esc);
    ghost.remove();
    expect(onClose).toHaveBeenCalledOnce();
    expect(esc.defaultPrevented).toBe(true);
  });

  it("is nothing while closed", () => {
    render(
      <ThemeProvider>
        <SettingsProvider>
          <PhoneSettings
            open={false}
            sync={sync()}
            storage={storageOf()}
            confirm={async () => true}
            onClose={() => {}}
          />
        </SettingsProvider>
      </ThemeProvider>,
    );
    expect(screen.queryByTestId("phone-settings")).toBeNull();
  });
});
