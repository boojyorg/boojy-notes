/**
 * A folder's icon and colour, from the outside: the picker from its menu, and
 * `.boojy/folders.json` in the vault, which holds them by path. The folder's
 * name, its notes and the pins' file are never touched; the choice follows the
 * folder through a rename and a move, is there after a restart, and another
 * device's is read when the window is come back to.
 */
import { expect, type Page, test } from "@playwright/test";
import {
  type AppHandle,
  expandAllFolders,
  launchApp,
  mdFiles,
  moveFolderTo,
  renameRow,
} from "./harness";

const FILES = { "Work/Brief.md": "Brief.\n", "Work/Deep/Old.md": "Old.\n", "Home/List.md": "L.\n" };
const FILE = ".boojy/folders.json";
const PINS = '{"version":1,"pinned":["Work/Brief.md"]}';

const tree = (page: Page) => page.locator(".sidebar-scroll [role='tree']");
const row = (page: Page, path: string) => tree(page).locator(`[data-folder-path="${path}"]`);
const glyph = (page: Page, path: string) => row(page, path).locator("svg").first();
const picker = (page: Page) => page.getByTestId("folder-style-picker");
const choice = (page: Page, name: string) => picker(page).getByRole("radio", { name, exact: true });
const onDisk = (h: AppHandle) =>
  h.vault.exists(FILE) ? JSON.parse(h.vault.read(FILE)).folders : null;
const ink = (page: Page, path: string) =>
  row(page, path).evaluate((el) => [
    getComputedStyle(el).color,
    getComputedStyle(el.querySelector("svg") as SVGElement).stroke,
  ]);

async function openPicker(page: Page, path: string) {
  await row(page, path).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Icon and colour" }).click();
  await expect(picker(page)).toBeVisible();
}

test("a folder's icon and colour apply at once, are kept in the vault by path, and follow the folder", async () => {
  const h = await launchApp(FILES, { prepare: (v) => v.write(".boojy/pinned.json", PINS) });
  try {
    const { page } = h;
    await expandAllFolders(page);
    const notes = mdFiles(h.vault);
    const [label] = await ink(page, "Work");
    await openPicker(page, "Work");
    // Merely opened, it writes nothing.
    expect(onDisk(h)).toBeNull();
    await choice(page, "Blue").click();
    await expect.poll(() => onDisk(h)).toEqual({ Work: { colour: "blue" } });
    await choice(page, "Briefcase").click();
    await expect.poll(() => onDisk(h)).toEqual({ Work: { icon: "briefcase", colour: "blue" } });
    await expect(glyph(page, "Work")).toHaveClass(/lucide-briefcase/);
    await expect(choice(page, "Blue")).toHaveAttribute("aria-checked", "true");
    // Still open: a press outside closes it, and does nothing else.
    await page.mouse.click(700, 500);
    await expect(picker(page)).toHaveCount(0);

    // The glyph alone is coloured; the row opens and shuts as it did.
    const [labelNow, stroke] = await ink(page, "Work");
    expect(labelNow).toBe(label);
    expect(stroke).not.toBe(label);
    await row(page, "Work").click();
    await expect(row(page, "Work")).toHaveAttribute("aria-expanded", "false");
    await row(page, "Work").click();

    // The first of each is the default, on its own.
    await openPicker(page, "Work/Deep");
    await choice(page, "Star").click();
    await choice(page, "Red").click();
    await choice(page, "Folder").click();
    await expect.poll(() => onDisk(h)?.["Work/Deep"]).toEqual({ colour: "red" });
    await expect(glyph(page, "Work/Deep")).toHaveClass(/lucide-folder/);
    await page.keyboard.press("Escape");

    await renameRow(page, "Work", "Jobs");
    const jobs = { icon: "briefcase", colour: "blue" };
    await expect.poll(() => onDisk(h)).toEqual({ Jobs: jobs, "Jobs/Deep": { colour: "red" } });
    await expect(glyph(page, "Jobs")).toHaveClass(/lucide-briefcase/);
    await moveFolderTo(page, "Jobs", "Home");
    await expect
      .poll(() => onDisk(h))
      .toEqual({ "Home/Jobs": jobs, "Home/Jobs/Deep": { colour: "red" } });

    await h.restart();
    await expandAllFolders(h.page);
    await expect(glyph(h.page, "Home/Jobs")).toHaveClass(/lucide-briefcase/);
    expect(mdFiles(h.vault)).toEqual(
      notes.map((rel) => rel.replace(/^Work\//, "Home/Jobs/")).sort(),
    );
    expect(h.vault.read("Home/Jobs/Brief.md")).toBe("Brief.\n");
    expect(JSON.parse(h.vault.read(".boojy/pinned.json")).pinned).toEqual(["Home/Jobs/Brief.md"]);
  } finally {
    await h.close();
  }
});

test("another device's choice shows when the window is come back to; a malformed file is plain folders", async () => {
  const h = await launchApp(FILES, { prepare: (v) => v.write(FILE, "{ not json") });
  try {
    const { page } = h;
    await expect(glyph(page, "Work")).toHaveClass(/lucide-folder/);
    h.vault.write(FILE, '{"version":1,"folders":{"Work":{"icon":"leaf"},"Home":{"icon":"new"}}}');
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(glyph(page, "Work")).toHaveClass(/lucide-leaf/);
    await expect(glyph(page, "Home")).toHaveClass(/lucide-folder/);
    // A choice here keeps both.
    await openPicker(page, "Work");
    await choice(page, "Green").click();
    await expect
      .poll(() => onDisk(h))
      .toEqual({ Home: { icon: "new" }, Work: { icon: "leaf", colour: "green" } });
  } finally {
    await h.close();
  }
});

test("the picker from the keyboard: opened from the row's menu, chosen, and focus back on the row", async () => {
  const h = await launchApp(FILES);
  try {
    const { page } = h;
    await row(page, "Work").focus();
    await page.keyboard.press("Shift+F10");
    await expect(page.getByRole("menu")).toBeFocused();
    await page.keyboard.type("Icon");
    await page.keyboard.press("Enter");
    await expect(picker(page)).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(choice(page, "Default")).toBeFocused();
    await page.keyboard.press("ArrowRight");
    // Focus from the keys names the swatch, as a rest on it does.
    await expect(page.getByTestId("chrome-tooltip")).toHaveText("Red");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(choice(page, "Folder")).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Space");
    await expect.poll(() => onDisk(h)).toEqual({ Work: { icon: "house", colour: "red" } });
    await page.keyboard.press("Escape");
    await expect(picker(page)).toHaveCount(0);
    await expect(row(page, "Work")).toBeFocused();
  } finally {
    await h.close();
  }
});
