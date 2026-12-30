/**
 * Settings on the desktop: one pane, its rows, and Locations as a page inside
 * it. Adding a location opens it once the open notes are saved; leaving the
 * picker adds nothing. The theme persists.
 */
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import {
  addLocation,
  answerPicker,
  appGround,
  chooseTheme,
  closeSettings,
  dropboxSays,
  END_OF_LINE,
  launchApp,
  MOD,
  openLocations,
  pickerStarts,
  type AppHandle,
} from "./harness";

const openSettings = async (h: AppHandle) => {
  await h.page.getByTestId("sidebar-settings-row").click();
  const settings = h.page.getByRole("dialog", { name: "Settings" });
  await expect(settings).toBeVisible();
  return settings;
};
const atLocations = async (h: AppHandle) => {
  await openLocations(h.page);
  return h.page.getByRole("dialog", { name: "Settings" });
};

test("the open location is ticked; its ··· menu leaves out what cannot work", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  try {
    const settings = await atLocations(h);
    const row = settings.getByTestId("settings-location-row");
    await expect(row.getByTestId("location-current").locator("svg")).toBeVisible();
    await expect(row).toContainText(path.basename(h.vault.dir));
    const more = settings.getByRole("button", { name: `${path.basename(h.vault.dir)} options` });
    await more.click();
    const menu = h.page.getByTestId("location-menu");
    // The only location, and the open one: nothing to switch to, nothing to remove.
    await expect(menu.getByRole("menuitem")).toHaveText([
      "Rename…",
      /Show in (Finder|folder)/,
      "Location details",
    ]);
    // At once, before focus has reached the menu: the menu's Escape, not the page's.
    await h.page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(row).toBeVisible();

    // Details, a small dialog over the page; Escape closes it, then goes back, then closes.
    await more.click();
    await menu.getByRole("menuitem", { name: "Location details" }).click();
    const details = h.page.getByRole("dialog", { name: "Location details" });
    await expect(details).toContainText(h.vault.dir);
    await h.page.keyboard.press("Escape");
    await expect(details).toHaveCount(0);
    await expect(row).toBeVisible();
    await h.page.keyboard.press("Escape");
    await expect(settings.getByTestId("settings-locations")).toBeFocused();
    await h.page.keyboard.press("Escape");
    await expect(settings).toHaveCount(0);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("leaving Add location's picker adds nothing; a folder chosen is listed and opened, the note saved first", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  try {
    const other = path.join(path.dirname(h.vault.dir), "Other");
    fs.mkdirSync(other);
    fs.writeFileSync(path.join(other, "Elsewhere.md"), "Other vault.\n");
    await h.openNote("Alpha");
    await h.page.locator("[data-block-id]").first().click();
    await h.page.keyboard.press(END_OF_LINE);
    await h.page.keyboard.type(" More.");
    const settings = await atLocations(h);
    const rows = settings.getByTestId("settings-location-row");
    await answerPicker(h, null);
    await settings.getByRole("button", { name: "Add location" }).click();
    await h.page.getByTestId("location-add-here").click();
    await expect.poll(() => pickerStarts(h)).toHaveLength(1);
    await expect(rows).toHaveCount(1);

    await addLocation(h, other);
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: "Other" }).getByTestId("location-current")).toBeVisible();
    const config = JSON.parse(fs.readFileSync(path.join(h.userData, "config.json"), "utf-8"));
    expect(config.notesDir).toBe(other);
    expect(config.vaults).toEqual([h.vault.dir, other]);
    expect(h.vault.read("Alpha.md")).toBe("Alpha. More.\n");
    await closeSettings(h.page);
    await expect(h.page.getByRole("treeitem").filter({ hasText: "Elsewhere" })).toBeVisible();
    // Nothing moved.
    expect(fs.readdirSync(other).filter((f) => f.endsWith(".md"))).toEqual(["Elsewhere.md"]);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

// The folder is listed, so nothing is lost, but the note that can't be saved is not left behind.
test("a folder added while a note can't be saved is listed, not opened, and says why", async () => {
  test.skip(process.platform === "win32", "Windows ignores a directory's mode bits");
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  try {
    const other = path.join(path.dirname(h.vault.dir), "Other");
    fs.mkdirSync(other);
    await h.openNote("Alpha");
    fs.chmodSync(h.vault.dir, 0o500);
    await h.page.locator("[data-block-id]").first().click();
    await h.page.keyboard.press(END_OF_LINE);
    await h.page.keyboard.type(" More.");
    const settings = await atLocations(h);
    await addLocation(h, other);
    const rows = settings.getByTestId("settings-location-row");
    await expect(rows).toHaveCount(2);
    await expect(
      h.page.getByRole("alert").filter({ hasText: "Boojy Notes stayed here" }),
    ).toBeVisible();
    await expect(rows.filter({ hasText: "Other" }).getByTestId("location-current")).toHaveCount(0);
    const config = JSON.parse(fs.readFileSync(path.join(h.userData, "config.json"), "utf-8"));
    expect(config.notesDir).toBe(h.vault.dir);
    await closeSettings(h.page);
    await expect(h.page.locator("[data-block-id]").first()).toHaveText("Alpha. More.");
  } finally {
    fs.chmodSync(h.vault.dir, 0o700);
    await h.close();
  }
});

test("Add location → Dropbox looks when chosen, adds through the picker and opens the folder", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  try {
    const root = path.join(h.root, "Dropbox");
    const synced = path.join(root, "Apps", "Boojy Notes");
    fs.mkdirSync(synced, { recursive: true });
    dropboxSays(h, { personal: root });
    const configFile = path.join(h.userData, "config.json");
    const before = fs.readFileSync(configFile, "utf-8");

    const settings = await atLocations(h);
    const rows = settings.getByTestId("settings-location-row");
    const open = async () => {
      await settings.getByRole("button", { name: "Add location" }).click();
      await h.page.getByTestId("location-add-dropbox").click();
    };
    await expect(settings).not.toContainText(synced);
    await open();
    const part = settings.getByRole("group", { name: "Add Dropbox folder" });
    const choose = part.getByRole("button", { name: "Choose folder" });
    await expect(part.getByRole("status")).toContainText(synced);
    await expect(choose).toBeInViewport();

    // Left picker: the part stays. Cancel: the button is back.
    await answerPicker(h, null);
    await choose.click();
    await expect.poll(() => pickerStarts(h)).toEqual([synced]);
    await expect(part).toBeVisible();
    await part.getByRole("button", { name: "Cancel" }).click();
    await expect(part).toHaveCount(0);
    await expect(settings.getByRole("button", { name: "Add location" })).toBeVisible();
    await expect(rows).toHaveCount(1);
    expect(fs.readFileSync(configFile, "utf-8")).toBe(before);

    await open();
    await expect(part.getByRole("status")).toContainText(synced);
    await answerPicker(h, synced);
    await choose.click();
    await expect(part).toHaveCount(0);
    await expect(rows).toHaveCount(2);
    await expect(
      rows.filter({ hasText: "Boojy Notes" }).getByTestId("location-current"),
    ).toBeVisible();
    const config = JSON.parse(fs.readFileSync(configFile, "utf-8"));
    expect(config.notesDir).toBe(synced);
    expect(config.vaults).toEqual([h.vault.dir, synced]);
    expect(fs.existsSync(path.join(synced, "Alpha.md"))).toBe(false);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("the theme switches live and persists; updates are the footer's menu", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  try {
    const settings = await openSettings(h);
    const ground = () => appGround(h.page);
    await expect(settings.getByTestId("theme-choice")).toHaveText("Light");
    await chooseTheme(h.page, "Dark");
    await expect.poll(ground).toBe("rgb(28, 28, 28)");
    await expect(settings).toContainText(/Made by Tyr · v\d+\.\d+\.\d+/);
    await settings.getByRole("button", { name: /^Updates/ }).click();
    await expect(h.page.getByRole("menuitemcheckbox", { name: "Automatic updates" })).toBeVisible();
    await expect(h.page.getByTestId("update-act")).toBeVisible();
    await h.page.keyboard.press("Escape");
    await h.page.keyboard.press("Escape");
    await h.restart();
    await expect.poll(ground).toBe("rgb(28, 28, 28)");
    const again = await openSettings(h);
    await expect(again.getByTestId("theme-choice")).toHaveText("Dark");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

// Menus, dialogs and full screen's title strip are drawn by the system: they
// take the app's theme, not the Mac's (a dark app wore a light strip).
test("the system's own surfaces take the app's theme", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  try {
    const source = () => h.app.evaluate(({ nativeTheme }) => nativeTheme.themeSource);
    await expect.poll(source).toBe("light");
    await openSettings(h);
    for (const [name, expected] of [
      ["Dark", "dark"],
      ["System", "system"],
      ["Light", "light"],
    ] as const) {
      await chooseTheme(h.page, name);
      await expect.poll(source).toBe(expected);
    }
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

// Escape is a key, so Chromium would ring whatever focus goes back to: a
// clicked row lit up as Settings closed. Focus goes back ringed only if
// it was ringed when Settings opened.
test("closing Settings hands focus back with a ring only if it had one", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  try {
    const row = h.page.getByTestId("sidebar-settings-row");
    const ringed = () => row.evaluate((el) => el.matches(":focus-visible"));

    // Settings takes focus a frame after it opens; an Escape before then
    // would be pressed on the row itself.
    const settings = await openSettings(h);
    await expect(settings).toBeFocused();
    await h.page.keyboard.press("Escape");
    await expect(settings).toHaveCount(0);
    await expect(row).toBeFocused();
    expect(await ringed()).toBe(false);

    // Reached by keyboard (a key, then focus moved in script, standing in for
    // Tab): the ring is the user's place, and it comes back with them. A
    // modifier alone is not keyboard use to Chromium.
    await h.page.keyboard.press("Escape");
    await row.evaluate((el: HTMLElement) => {
      el.blur();
      el.focus();
    });
    expect(await ringed()).toBe(true);
    await h.page.keyboard.press("Enter");
    await expect(settings).toBeFocused();
    await h.page.keyboard.press("Escape");
    await expect(row).toBeFocused();
    expect(await ringed()).toBe(true);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

// A larger interface, a long name and a deep path: the pane widens, then wraps.
test("nothing is cut or scrolls sideways at 100, 150 and 200%, on either page", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  try {
    const long = path.join(
      h.root,
      "A folder inside a folder with a long name",
      "Lecture notes and reading for the whole of the final year, both semesters",
    );
    fs.mkdirSync(long, { recursive: true });
    await atLocations(h);
    await addLocation(h, long);
    await expect(h.page.getByTestId("settings-location-row")).toHaveCount(2);
    await closeSettings(h.page);
    const cut = () =>
      h.page.evaluate(() => {
        const pane = document.querySelector("[data-settings-pane]") as HTMLElement;
        const side = pane.getBoundingClientRect();
        return [pane, ...pane.querySelectorAll<HTMLElement>("*:not(wbr)")]
          .filter((el) => {
            const box = el.getBoundingClientRect();
            const style = getComputedStyle(el);
            return (
              box.right > side.right + 1 ||
              box.left < side.left - 1 ||
              style.textOverflow === "ellipsis" ||
              (style.overflowX !== "visible" && el.scrollWidth > el.clientWidth + 1)
            );
          })
          .map((el) => el.outerHTML.slice(0, 120));
      });
    for (const larger of [0, 4, 2]) {
      for (let i = 0; i < larger; i++) await h.page.keyboard.press(`${MOD}+=`);
      const settings = await openSettings(h);
      expect(await cut()).toEqual([]);
      // A word is never broken where there is room for it, and every label is one size.
      const updates = await settings
        .getByRole("button", { name: /^Updates/ })
        .locator("span")
        .evaluate((el) => el.getBoundingClientRect().height);
      const sizes = await settings.evaluate((el) =>
        ["Theme", "Interface size", "Locations", "Check spelling"].map((label) => {
          const at = [...el.querySelectorAll("div, span")].find((e) => e.textContent === label);
          return at && getComputedStyle(at).fontSize;
        }),
      );
      expect(new Set(sizes).size).toBe(1);
      const line = await settings
        .getByTestId("theme-choice")
        .locator("span")
        .evaluate((el) => el.getBoundingClientRect().height);
      expect(updates).toBeLessThan(line * 1.5);
      await settings.getByTestId("settings-locations").click();
      await expect(settings.getByRole("list", { name: "Locations" })).toBeVisible();
      expect(await cut()).toEqual([]);
      await closeSettings(h.page);
    }
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});
