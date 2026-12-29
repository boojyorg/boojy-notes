/**
 * Storage locations: the sidebar's list is named after the open location's
 * folder, and its menu (a click on the name, or ⌘O) switches between them and
 * says what the tree shows besides notes; Settings → Locations adds, and each row's ···
 * switches, renames (in the app alone), reveals and removes. Both list A–Z. Files that are not notes open in their own app; the attachment store
 * is its own row, hidden until asked for.
 */
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { addLocation, closeSettings, launchApp, openLocations, type AppHandle } from "./harness";

const readConfig = (userData: string) =>
  JSON.parse(fs.readFileSync(path.join(userData, "config.json"), "utf-8"));

/** Settings' row for the location named `name`. */
const location = (h: AppHandle, name: string) =>
  h.page.getByRole("listitem", { name: new RegExp(`^${name},`) });

/** The row's ··· menu. */
async function locationMenu(h: AppHandle, name: string) {
  await h.page.getByRole("button", { name: `${name} options` }).click();
  const menu = h.page.getByTestId("location-menu");
  await expect(menu).toBeVisible();
  return menu;
}

/** Finder's order, as the main process sorts. */
const az = (names: string[]) =>
  [...names].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }));

test("a location added in Settings is opened; a press, Switch to and the menu switch", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  try {
    const home = path.basename(h.vault.dir);
    const other = path.join(path.dirname(h.vault.dir), "University");
    fs.mkdirSync(other);
    fs.writeFileSync(path.join(other, "Timetable.md"), "Week 4.\n");

    const label = h.page.getByTestId("vault-label");
    await expect(label).toHaveText(home);

    // Hover lights it as the row's controls light: their grey, full ink.
    const bg = () => label.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(await bg()).toBe("rgba(0, 0, 0, 0)");
    await label.hover();
    await expect.poll(bg).not.toBe("rgba(0, 0, 0, 0)");
    await h.page.mouse.move(600, 400);

    // ⌘O opens the menu from the keyboard; it only switches, and Manage
    // storage locations… is the way to Settings.
    await h.page.keyboard.press("Meta+o");
    const menu = h.page.getByRole("menu", { name: "Storage location" });
    await expect(menu).toBeVisible();
    await expect(menu).not.toContainText("Open folder");
    await menu.getByRole("menuitem", { name: "Manage storage locations…" }).click();
    const settings = h.page.getByRole("dialog", { name: "Settings" });
    await expect(settings.getByRole("list", { name: "Locations" })).toBeInViewport();

    // Add location lists it and opens it, Settings staying where it is.
    await addLocation(h, other);
    const uni = location(h, "University");
    await expect(label).toHaveText("University");
    await expect(uni.getByTestId("location-current").locator("svg")).toBeVisible();
    // The open one offers no Switch to.
    const open = await locationMenu(h, "University");
    await expect(open.getByTestId("location-switch")).toHaveCount(0);
    await h.page.keyboard.press("Escape");

    // Switch to, in the row's ··· menu, switches at once; so does a click on a row.
    await (await locationMenu(h, home)).getByTestId("location-switch").click();
    await expect(label).toHaveText(home);
    await uni.getByRole("button", { name: /^University,/ }).click();
    await expect(label).toHaveText("University");
    await closeSettings(h.page);
    await expect(h.page.getByRole("treeitem").filter({ hasText: "Timetable" })).toBeVisible();
    await expect(h.page.getByRole("treeitem").filter({ hasText: "Alpha" })).toHaveCount(0);
    expect(readConfig(h.userData).notesDir).toBe(other);

    // The menu lists both A–Z, the open one checked, and switches back.
    await label.click();
    await expect(menu.getByRole("menuitemradio")).toHaveText(az([home, "University"]));
    await expect(menu.getByRole("menuitemradio", { name: "University" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await menu.getByRole("menuitemradio", { name: home }).click();
    await expect(label).toHaveText(home);
    await expect(h.page.getByRole("treeitem").filter({ hasText: "Alpha" })).toBeVisible();
    expect(readConfig(h.userData).notesDir).toBe(h.vault.dir);

    // Nothing moved between them.
    expect(fs.existsSync(path.join(other, "Alpha.md"))).toBe(false);
    expect(fs.existsSync(h.vault.file("Timetable.md"))).toBe(false);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("a location gone from disk stays listed, muted and unchosen, and is never recreated", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  try {
    const gone = path.join(path.dirname(h.vault.dir), "Old Journal");
    fs.mkdirSync(gone);
    await openLocations(h.page);
    await addLocation(h, gone);
    await expect(h.page.getByTestId("vault-label")).toHaveText("Old Journal");
    await (await locationMenu(h, path.basename(h.vault.dir)))
      .getByTestId("location-switch")
      .click();
    await expect(h.page.getByTestId("vault-label")).toHaveText(path.basename(h.vault.dir));
    fs.rmSync(gone, { recursive: true });
    await closeSettings(h.page);

    // Settings, opened again, reads the list as it is now.
    await openLocations(h.page);
    await expect(location(h, "Old Journal")).toContainText("Not found");
    await closeSettings(h.page);

    const label = h.page.getByTestId("vault-label");
    await label.click();
    const row = h.page.getByRole("menuitemradio", { name: /Old Journal/ });
    await expect(row).toHaveAttribute("aria-disabled", "true");
    await expect(row).toContainText("Not found");
    await row.click({ force: true });
    await expect(label).toHaveText(path.basename(h.vault.dir));
    await h.page.keyboard.press("Escape");

    // Settings says so too, keeping where it was; its menu offers only what
    // can work, and Remove location… removes it after asking.
    await openLocations(h.page);
    const old = location(h, "Old Journal");
    await expect(old).toContainText("Old Journal · Not found");
    const oldMenu = await locationMenu(h, "Old Journal");
    await expect(oldMenu.getByRole("menuitem")).toHaveText([
      "Rename…",
      "Location details",
      "Remove location…",
    ]);
    await oldMenu.getByTestId("location-remove").click();
    const ask = h.page.getByRole("alertdialog", { name: 'Remove "Old Journal" from Boojy Notes?' });
    await expect(ask).toContainText("The folder and its notes stay in");
    await ask.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(old).toHaveCount(0);
    expect(fs.existsSync(gone)).toBe(false);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("other files show beside the notes; attachments only when asked; both toggles are per vault", async () => {
  const h = await launchApp({
    "Alpha.md": "Alpha.\n",
    "reading-list.pdf": "%PDF-1.4\n",
    "Uni/lecture-3.pptx": "x",
    "attachments/diagram-1.png": "x",
  });
  try {
    const tree = h.page.getByRole("tree");
    const fileRow = tree.getByRole("treeitem", { name: "reading-list.pdf" });
    await expect(fileRow).toBeVisible();
    // Its name without a glyph, and its type as a tag at the row's right edge.
    await expect(fileRow).toHaveText("reading-listpdf");
    await expect(fileRow.locator("svg")).toHaveCount(0);
    const tag = fileRow.locator("[data-file-type]");
    await expect(tag).toHaveCSS("text-transform", "uppercase");
    const [rowBox, tagBox] = [await fileRow.boundingBox(), await tag.boundingBox()];
    expect(rowBox!.x + rowBox!.width - (tagBox!.x + tagBox!.width)).toBeLessThan(12);
    await expect(h.page.getByTestId("attachments-row")).toHaveCount(0);

    await h.page.getByTestId("vault-label").click();
    await h.page.getByRole("menuitemcheckbox", { name: "Show attachments" }).click();
    await h.page.keyboard.press("Escape");
    const store = h.page.getByTestId("attachments-row");
    await expect(store).toBeVisible();
    await store.click();
    await expect(tree.getByRole("treeitem", { name: "diagram-1.png" })).toBeVisible();

    await h.page.getByTestId("vault-label").click();
    await h.page.getByRole("menuitemcheckbox", { name: "Show other files" }).click();
    await h.page.keyboard.press("Escape");
    await expect(tree.getByRole("treeitem", { name: "reading-list.pdf" })).toHaveCount(0);
    await expect(store).toBeVisible();

    // A file added in Finder shows when the window comes back to the front.
    fs.writeFileSync(h.vault.file("attachments/scan.png"), "x");
    await h.page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(tree.getByRole("treeitem", { name: "scan.png" })).toBeVisible();
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("a file that is not a note goes to the Trash from its menu, with a toast", async () => {
  test.skip(process.platform === "linux", "Linux CI has no desktop Trash");
  const h = await launchApp({ "Alpha.md": "Alpha.\n", "handout.pdf": "%PDF-1.4\n" });
  try {
    const row = h.page.getByRole("treeitem", { name: "handout.pdf" });
    await row.click({ button: "right" });
    const menu = h.page.getByRole("menu", { name: "Context menu" });
    await expect(menu.getByRole("menuitem")).toHaveText([
      "Open in Default App",
      process.platform === "darwin" ? "Show in Finder" : "Show in folder",
      "Delete",
    ]);
    await menu.getByRole("menuitem", { name: "Delete" }).click();
    await expect(row).toHaveCount(0);
    await expect(
      h.page.getByRole("status").filter({ hasText: "moved to the Trash" }),
    ).toBeVisible();
    expect(fs.existsSync(h.vault.file("handout.pdf"))).toBe(false);
    expect(fs.existsSync(h.vault.file("Alpha.md"))).toBe(true);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("removing the open location asks, switches to another, then removes it", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  try {
    const home = path.basename(h.vault.dir);
    const other = path.join(path.dirname(h.vault.dir), "University");
    fs.mkdirSync(other);
    await openLocations(h.page);
    await addLocation(h, other);
    const settings = h.page.getByRole("dialog", { name: "Settings" });
    await expect(h.page.getByTestId("vault-label")).toHaveText("University");
    await (await locationMenu(h, home)).getByTestId("location-switch").click();
    await expect(h.page.getByTestId("vault-label")).toHaveText(home);
    await (await locationMenu(h, home)).getByTestId("location-remove").click();
    const ask = h.page.getByRole("alertdialog", { name: `Remove "${home}" from Boojy Notes?` });
    await expect(ask).toContainText('switch to "University"');
    await ask.getByRole("button", { name: "Remove and switch" }).click();
    await expect(h.page.getByTestId("vault-label")).toHaveText("University");
    await expect(settings.getByTestId("settings-location-row")).toHaveCount(1);
    expect(readConfig(h.userData)).toMatchObject({ notesDir: other, vaults: [other] });
    // Nothing on disk was touched.
    expect(fs.existsSync(h.vault.file("Alpha.md"))).toBe(true);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("Rename… names a location in the app alone; Escape keeps the old name; a blank name clears it", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  try {
    const home = path.basename(h.vault.dir);
    const other = path.join(path.dirname(h.vault.dir), "University");
    fs.mkdirSync(other);
    await openLocations(h.page);
    await addLocation(h, other);

    // Escape cancels, and the blur that follows saves nothing.
    await (await locationMenu(h, "University")).getByTestId("location-rename").click();
    const field = h.page.getByRole("textbox", { name: "Name for University in Boojy Notes" });
    await expect(field).toBeFocused();
    await expect(location(h, "University")).toContainText("The folder on disk keeps its name");
    await field.fill("Changed my mind");
    await field.press("Escape");
    await expect(h.page.getByRole("dialog", { name: "Settings" })).toBeVisible();
    await expect(location(h, "University")).toBeVisible();
    expect(readConfig(h.userData).vaultLabels ?? {}).toEqual({});

    // Enter saves once; the row takes its A–Z place and keeps the keyboard.
    await (await locationMenu(h, "University")).getByTestId("location-rename").click();
    await field.fill("Aardvark");
    await field.press("Enter");
    await expect(location(h, "Aardvark")).toContainText("University");
    await expect(h.page.getByRole("button", { name: "Aardvark options" })).toBeFocused();
    const rows = h.page.getByTestId("settings-location-row");
    await expect(rows.first()).toHaveAttribute("data-location-path", other);
    expect(readConfig(h.userData).vaultLabels).toEqual({ [path.resolve(other)]: "Aardvark" });
    // The folder on disk keeps its name.
    expect(fs.existsSync(other)).toBe(true);

    // The open one is named too, in the sidebar and after a restart.
    await (await locationMenu(h, home)).getByTestId("location-switch").click();
    await expect(h.page.getByTestId("vault-label")).toHaveText(home);
    await (await locationMenu(h, home)).getByTestId("location-rename").click();
    await h.page.getByRole("textbox", { name: `Name for ${home} in Boojy Notes` }).fill("Mine");
    await h.page.keyboard.press("Enter");
    await expect(h.page.getByTestId("vault-label")).toHaveText("Mine");
    await h.restart();
    await expect(h.page.getByTestId("vault-label")).toHaveText("Mine");

    // A blank name gives the folder's own name back.
    await openLocations(h.page);
    await (await locationMenu(h, "Mine")).getByTestId("location-rename").click();
    await h.page.getByRole("textbox", { name: `Name for ${home} in Boojy Notes` }).fill("   ");
    await h.page.keyboard.press("Enter");
    await expect(h.page.getByTestId("vault-label")).toHaveText(home);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});
