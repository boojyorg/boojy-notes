/**
 * Pinned notes, from the outside: the section in the sidebar, and
 * `.boojy/pinned.json` in the vault, which holds their paths in order.
 *
 * The file comes with the first pin and follows the note through a rename, a
 * move and a folder rename; it is read again after a restart, and when the
 * window is come back to (another device's change arrives through the sync
 * folder). A note deleted in the app is unpinned: Undo pins it again where
 * it stood, a later restore does not. A path that names no note is kept, unseen. Pinning never touches
 * a note's own file.
 */
import { expect, test, type Page } from "@playwright/test";
import {
  type AppHandle,
  expandAllFolders,
  launchApp,
  MOD,
  mdFiles,
  moveNoteToFolder,
  renameRow,
} from "./harness";

const FILES = {
  "Plan.md": "Plan.\n",
  "Ideas.md": "Ideas.\n",
  "Home/Plan.md": "Home plan.\n",
  "Work/Brief.md": "Brief.\n",
};
const FILE = ".boojy/pinned.json";

const pins = (page: Page) => page.locator("[data-pinned-id]");
const row = (page: Page, title: string) =>
  page.locator(".sidebar-scroll [data-note-id]").filter({ hasText: title }).first();
const onDisk = (h: AppHandle) =>
  h.vault.exists(FILE) ? (JSON.parse(h.vault.read(FILE)).pinned as string[]) : null;

async function choose(page: Page, title: string, item: "Pin" | "Unpin" | "Delete") {
  await row(page, title).click({ button: "right" });
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}
/** The window is come back to, as after a look at another app. */
const comeBack = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));

test("a pin is kept in the vault by path, follows its note through a rename, a move and a folder rename, and is there after a restart", async () => {
  const h = await launchApp(FILES);
  try {
    await expandAllFolders(h.page);
    const notes = mdFiles(h.vault);
    await expect(h.page.getByTestId("pinned-section")).toHaveCount(0);
    // A folder merely opened is never written into.
    expect(h.vault.exists(".boojy")).toBe(false);

    await choose(h.page, "Brief", "Pin");
    await choose(h.page, "Ideas", "Pin");
    await expect(pins(h.page)).toHaveText(["Brief", "Ideas"]);
    expect(onDisk(h)).toEqual(["Work/Brief.md", "Ideas.md"]);
    expect(h.vault.read(FILE)).toBe(
      '{\n  "version": 1,\n  "pinned": [\n    "Work/Brief.md",\n    "Ideas.md"\n  ]\n}\n',
    );
    // The menu says which it would do, and nothing else in the vault changed.
    await row(h.page, "Brief").click({ button: "right" });
    // (Within the menu: on Windows and Linux the window strip has menu items too.)
    await expect(h.page.getByRole("menu").getByRole("menuitem").first()).toHaveText("Unpin");
    await h.page.keyboard.press("Escape");
    expect(mdFiles(h.vault)).toEqual(notes);

    // A pinned row opens its note, and both of its rows are lit.
    await pins(h.page).first().click();
    await expect(h.page.locator("[data-title]").first()).toHaveText("Brief");
    await expect(pins(h.page).first()).toHaveClass(/is-open/);
    await expect(row(h.page, "Brief")).toHaveClass(/is-open/);

    await renameRow(h.page, "Brief", "Summary");
    await expect.poll(() => onDisk(h)).toEqual(["Work/Summary.md", "Ideas.md"]);
    await expect(pins(h.page)).toHaveText(["Summary", "Ideas"]);

    await moveNoteToFolder(h.page, "Summary", "Home");
    await expect.poll(() => onDisk(h)).toEqual(["Home/Summary.md", "Ideas.md"]);

    await renameRow(h.page, "Home", "House");
    await expect.poll(() => onDisk(h)).toEqual(["House/Summary.md", "Ideas.md"]);
    await expect(pins(h.page)).toHaveText(["Summary", "Ideas"]);

    await h.restart();
    await expect(pins(h.page)).toHaveText(["Summary", "Ideas"]);
    expect(h.vault.read("House/Summary.md")).toBe("Brief.\n");
  } finally {
    await h.close();
  }
});

test("the shortcut pins the open note; two pins of one name show their folder; the last unpin leaves an empty list", async () => {
  const h = await launchApp(FILES);
  try {
    await expandAllFolders(h.page);
    await h.openNote("Ideas");
    await h.page.keyboard.press(`${MOD}+Shift+p`);
    await expect(pins(h.page)).toHaveText(["Ideas"]);

    // Two notes named Plan: the one in Home (folders come first), then the root's.
    const plans = h.page.locator(".sidebar-scroll [data-note-id]").filter({ hasText: "Plan" });
    await expect(plans).toHaveCount(2);
    for (const plan of [plans.last(), plans.first()]) {
      await plan.click({ button: "right" });
      await h.page.getByRole("menuitem", { name: "Pin", exact: true }).click();
    }
    await expect.poll(() => onDisk(h)).toEqual(["Ideas.md", "Plan.md", "Home/Plan.md"]);
    // Only the one that needs it says where it is.
    await expect(pins(h.page)).toHaveText(["Ideas", "Plan", "PlanHome"]);
    await expect(pins(h.page).locator("[data-pin-hint]")).toHaveText(["Home"]);

    // The shortcut unpins too; then the rest, from their own rows' menus.
    await h.page.keyboard.press(`${MOD}+Shift+p`);
    await expect(pins(h.page)).toHaveCount(2);
    for (let left = 2; left > 0; left--) {
      await pins(h.page).first().click({ button: "right" });
      await h.page.getByRole("menuitem", { name: "Unpin", exact: true }).click();
      await expect(pins(h.page)).toHaveCount(left - 1);
    }
    await expect(h.page.getByTestId("pinned-section")).toHaveCount(0);
    expect(onDisk(h)).toEqual([]);
  } finally {
    await h.close();
  }
});

test("a selection is pinned together, keeping the pins and order there are, and unpinned together once all of it is pinned", async () => {
  const h = await launchApp({ ...FILES, "Zebra.md": "Zebra.\n" });
  try {
    await expandAllFolders(h.page);
    await choose(h.page, "Zebra", "Pin");
    await choose(h.page, "Ideas", "Pin");
    const notes = mdFiles(h.vault);

    // Mixed: Ideas is pinned already, Brief is not.
    for (const title of ["Ideas", "Brief"])
      await row(h.page, title).click({ modifiers: ["ControlOrMeta"] });
    await row(h.page, "Ideas").click({ button: "right" });
    const items = h.page.getByRole("menu", { name: "Context menu" }).getByRole("menuitem");
    await expect(items).toHaveText([
      "Pin",
      "New folder with 2 notes",
      "Move 2 notes to…",
      "Delete 2 notes…",
    ]);
    await items.first().click();
    await expect(pins(h.page)).toHaveText(["Zebra", "Ideas", "Brief"]);
    expect(onDisk(h)).toEqual(["Zebra.md", "Ideas.md", "Work/Brief.md"]);

    // The selection stands, so the same menu now takes both back.
    await expect(row(h.page, "Ideas")).toHaveClass(/is-held/);
    await expect(row(h.page, "Brief")).toHaveClass(/is-held/);
    await row(h.page, "Brief").click({ button: "right" });
    await expect(items.first()).toHaveText("Unpin");
    await items.first().click();
    await expect(pins(h.page)).toHaveText(["Zebra"]);
    expect(onDisk(h)).toEqual(["Zebra.md"]);
    expect(mdFiles(h.vault)).toEqual(notes);
  } finally {
    await h.close();
  }
});

test("the menu key on a row outside a selection is that note's alone, in the tree and in Pinned; inside, it is the selection's", async () => {
  const h = await launchApp({ ...FILES, "Zebra.md": "Zebra.\n" });
  try {
    await expandAllFolders(h.page);
    await choose(h.page, "Zebra", "Pin");
    const items = h.page.getByRole("menu", { name: "Context menu" }).getByRole("menuitem");
    const item = (name: string) => h.page.getByRole("menuitem", { name, exact: true });
    const selectTwo = async () => {
      await row(h.page, "Zebra").click();
      for (const title of ["Ideas", "Brief"])
        await row(h.page, title).click({ modifiers: ["ControlOrMeta"] });
    };

    // Inside the selection: the selection's menu, and the selection stands.
    await selectTwo();
    await row(h.page, "Brief").focus();
    await h.page.keyboard.press("Shift+F10");
    await expect(items).toHaveText([
      "Pin",
      "New folder with 2 notes",
      "Move 2 notes to…",
      "Delete 2 notes…",
    ]);
    await h.page.keyboard.press("Escape");
    await expect(row(h.page, "Ideas")).toHaveClass(/is-held/);

    // Outside it, in the tree: Pin pins the focused note only.
    const plan = h.page.locator(".sidebar-scroll [data-note-id]").filter({ hasText: "Plan" });
    await plan.last().focus();
    await h.page.keyboard.press("Shift+F10");
    await expect(item("Delete 2 notes…")).toHaveCount(0);
    await expect(row(h.page, "Ideas")).not.toHaveClass(/is-held/);
    await item("Pin").click();
    await expect.poll(() => onDisk(h)).toEqual(["Zebra.md", "Plan.md"]);

    // In Pinned: Move to… moves the focused pin's note only.
    await selectTwo();
    await pins(h.page).filter({ hasText: "Zebra" }).focus();
    await h.page.keyboard.press("ContextMenu");
    await expect(item("Delete 2 notes…")).toHaveCount(0);
    await item("Move to…").click();
    const picker = h.page.getByTestId("move-picker");
    await expect(picker).toHaveAttribute("aria-label", "Move “Zebra” to");
    await picker.locator('[data-pick-folder="Work"]').click();
    await expect.poll(() => h.vault.exists("Work/Zebra.md")).toBe(true);
    expect(h.vault.exists("Ideas.md")).toBe(true);

    // And Delete deletes the focused note only.
    await selectTwo();
    await plan.last().focus();
    await h.page.keyboard.press("ContextMenu");
    await item("Delete").click();
    await expect.poll(() => h.vault.exists("Plan.md")).toBe(false);
    expect(mdFiles(h.vault)).toEqual([
      "Home/Plan.md",
      "Ideas.md",
      "Work/Brief.md",
      "Work/Zebra.md",
    ]);
  } finally {
    await h.close();
  }
});

test("a note deleted in the app is unpinned, and a restore from Recently Deleted does not pin it again", async () => {
  const h = await launchApp(FILES);
  try {
    await choose(h.page, "Ideas", "Pin");
    await choose(h.page, "Plan", "Pin");
    await choose(h.page, "Ideas", "Delete");
    await expect.poll(() => onDisk(h)).toEqual(["Plan.md"]);
    await expect(pins(h.page)).toHaveText(["Plan"]);

    await h.page.getByTestId("recently-deleted-row").click();
    const bin = h.page.getByRole("dialog", { name: "Recently Deleted" });
    await bin.getByRole("option").hover();
    await bin.getByRole("button", { name: "Restore “Ideas”" }).click();
    await expect.poll(() => h.vault.exists("Ideas.md")).toBe(true);
    await expect(row(h.page, "Ideas")).toBeVisible();
    await expect(pins(h.page)).toHaveText(["Plan"]);
    expect(onDisk(h)).toEqual(["Plan.md"]);
  } finally {
    await h.close();
  }
});

test("Undo of a delete puts the pin back in its place", async () => {
  test.skip(process.platform === "linux", "Linux CI has no desktop Trash");
  const h = await launchApp(FILES);
  try {
    await choose(h.page, "Ideas", "Pin");
    await choose(h.page, "Plan", "Pin");
    await choose(h.page, "Ideas", "Delete");
    await expect.poll(() => onDisk(h)).toEqual(["Plan.md"]);
    // Undo, there and then: the note is back, pinned first as it was.
    await h.page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect.poll(() => onDisk(h)).toEqual(["Ideas.md", "Plan.md"]);
    await expect(pins(h.page)).toHaveText(["Ideas", "Plan"]);
    expect(h.vault.read("Ideas.md")).toBe("Ideas.\n");
  } finally {
    await h.close();
  }
});

test("a list changed outside is shown on coming back and never overwritten; a path with no note waits, unseen; a malformed file is left alone", async () => {
  const h = await launchApp(FILES);
  try {
    await choose(h.page, "Ideas", "Pin");
    // Another device pinned two notes, one of which has not arrived here yet.
    h.vault.write(FILE, '{"version":1,"pinned":["Later.md","Plan.md","Ideas.md"]}');
    await comeBack(h.page);
    await expect(pins(h.page)).toHaveText(["Plan", "Ideas"]);

    // A change made here is made to that list, and keeps the waiting path in its place.
    await choose(h.page, "Ideas", "Unpin");
    await expect.poll(() => onDisk(h)).toEqual(["Later.md", "Plan.md"]);
    // Changed again outside with the window still in front: the next change
    // here is made to the newer list, not to the one last shown.
    h.vault.write(FILE, '{"version":1,"pinned":["Later.md"]}');
    await choose(h.page, "Ideas", "Pin");
    await expect.poll(() => onDisk(h)).toEqual(["Later.md", "Ideas.md"]);
    await expect(pins(h.page)).toHaveText(["Ideas"]);

    // The note arrives: its pin is shown, where the list has it.
    h.vault.write("Later.md", "Later.\n");
    await expect(pins(h.page)).toHaveText(["Later", "Ideas"]);

    // Not this format: nothing is shown, and nothing rewrites it unasked.
    h.vault.write(FILE, "{ not json");
    await comeBack(h.page);
    await expect(h.page.getByTestId("pinned-section")).toHaveCount(0);
    await renameRow(h.page, "Ideas", "Thoughts");
    await expect.poll(() => h.vault.exists("Thoughts.md")).toBe(true);
    expect(h.vault.read(FILE)).toBe("{ not json");
  } finally {
    await h.close();
  }
});
