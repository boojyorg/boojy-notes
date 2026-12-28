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
    await expect(choice(page, "Red")).toBeFocused();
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

/** A choice's tile as it is drawn: its ground, its ring, its size and how far off its cell's centre. */
const tile = (page: Page, name: string) =>
  choice(page, name).evaluate((el) => {
    const square = el.firstElementChild as HTMLElement;
    const [s, c] = [square.getBoundingClientRect(), el.getBoundingClientRect()];
    return {
      ground: getComputedStyle(square).backgroundColor,
      ring: getComputedStyle(square).outlineStyle,
      round: getComputedStyle(square).borderRadius === "50%",
      size: [Math.round(s.width), Math.round(s.height)],
      off: Math.round(
        Math.abs(s.x + s.width / 2 - c.x - c.width / 2) +
          Math.abs(s.y + s.height / 2 - c.y - c.height / 2),
      ),
    };
  });

test("a choice's tile: clear at rest, grey under the pointer, a step darker once chosen; a ring for the keys alone", async () => {
  const h = await launchApp(FILES);
  try {
    const { page } = h;
    await openPicker(page, "Work");
    for (const [rest, chosen, side] of [
      ["Red", "Blue", 30],
      ["Star", "Leaf", 30],
    ] as const) {
      expect(await tile(page, rest)).toEqual({
        ground: "rgba(0, 0, 0, 0)",
        ring: "none",
        round: rest === "Red",
        size: [side, side],
        off: 0,
      });
      await choice(page, rest).hover();
      const hovered = (await tile(page, rest)).ground;
      expect(hovered).not.toBe("rgba(0, 0, 0, 0)");
      await choice(page, chosen).click();
      await expect(choice(page, chosen)).toHaveAttribute("aria-checked", "true");
      const { ground, ring, size, off } = await tile(page, chosen);
      expect([hovered, "rgba(0, 0, 0, 0)"]).not.toContain(ground);
      expect({ ring, size, off }).toEqual({ ring: "none", size: [side, side], off: 0 });
    }
    // Hovered for longer than a chip waits, nothing names it on screen.
    await choice(page, "Star").hover();
    await page.waitForTimeout(900);
    await expect(page.getByTestId("chrome-tooltip")).toHaveCount(0);

    // The keys ring what they reach; a click on that very choice takes the ring off.
    await page.keyboard.press("ArrowRight");
    await expect(choice(page, "Music")).toBeFocused();
    expect((await tile(page, "Music")).ring).toBe("solid");
    await choice(page, "Music").click();
    expect((await tile(page, "Music")).ring).toBe("none");
    // The whole cell is the button, beyond its square.
    const cell = (await choice(page, "Gift").boundingBox())!;
    await page.mouse.click(cell.x + 1, cell.y + 1);
    await expect(choice(page, "Gift")).toHaveAttribute("aria-checked", "true");
  } finally {
    await h.close();
  }
});

test("eight across in one grid: every tile 4px from the next, a wider gap under the swatches, at 200% too", async () => {
  const h = await launchApp(FILES);
  try {
    const { page } = h;
    for (const scale of [100, 200]) {
      await page.evaluate((s) => localStorage.setItem("boojy-ui-scale", String(s)), scale);
      await page.reload();
      await openPicker(page, "Work");
      const { tiles, box, screen } = await picker(page).evaluate((el) => ({
        tiles: [...el.querySelectorAll(".folder-style-tile")].map((t) =>
          t.getBoundingClientRect().toJSON(),
        ),
        box: el.getBoundingClientRect().toJSON(),
        screen: [window.innerWidth, window.innerHeight],
      }));
      const px = (n: number) => Math.round((n * 100) / scale);
      expect(px(box.width)).toBe(286);
      expect(box.right).toBeLessThanOrEqual(screen[0]);
      expect(box.bottom).toBeLessThanOrEqual(screen[1]);
      for (const [i, t] of tiles.entries()) {
        expect([px(t.width), px(t.height)]).toEqual([30, 30]);
        if (i % 8) expect(px(t.left - tiles[i - 1].right)).toBe(4);
        if (i >= 8) {
          expect(px(t.top - tiles[i - 8].bottom)).toBe(i < 16 ? 10 : 4);
          expect(px(t.left - tiles[i - 8].left)).toBe(0);
        }
      }
      await page.keyboard.press("Escape");
    }
  } finally {
    await h.close();
  }
});

test("a row stays lit while its menu, or the picker it led to, is open, and no longer", async () => {
  const h = await launchApp(FILES);
  try {
    const { page } = h;
    await expandAllFolders(page);
    const ground = (path: string) =>
      row(page, path).evaluate((el) => getComputedStyle(el).backgroundColor);
    const away = () => page.mouse.move(700, 500);
    await away();
    const plain = await ground("Home");
    // The note left open keeps its own pill throughout.
    const note = (name: string) => tree(page).locator(".sidebar-note", { hasText: name });
    await note("List").click();

    for (const open of [
      () => row(page, "Work").click({ button: "right" }),
      async () => {
        await row(page, "Work").hover();
        await row(page, "Work").getByRole("button", { name: "Folder actions" }).click();
      },
    ]) {
      await open();
      await away();
      await expect(page.getByRole("menu")).toBeVisible();
      expect(await ground("Work")).not.toBe(plain);
      expect(await ground("Home")).toBe(plain);
      // Watched through the hand-over: no frame without the pill.
      await row(page, "Work").evaluate((el) => {
        const w = window as unknown as { __unlit: number };
        w.__unlit = 0;
        new MutationObserver(() => {
          if (!el.classList.contains("is-held")) w.__unlit++;
        }).observe(el, { attributes: true, attributeFilter: ["class"] });
      });
      await page.getByRole("menuitem", { name: "Icon and colour" }).click();
      await choice(page, "Blue").click();
      await away();
      expect(await ground("Work")).not.toBe(plain);
      expect(await page.evaluate(() => (window as unknown as { __unlit: number }).__unlit)).toBe(0);
      await page.keyboard.press("Escape");
      await expect(picker(page)).toHaveCount(0);
      await expect.poll(() => ground("Work")).toBe(plain);
      await expect(note("List")).toHaveClass(/is-open/);
    }

    // A note's row, by its ···.
    await note("Brief").hover();
    await note("Brief").getByRole("button", { name: "Note actions" }).click();
    await away();
    await expect(note("Brief")).toHaveClass(/is-held/);
    await page.keyboard.press("Escape");
    await expect(note("Brief")).not.toHaveClass(/is-held/);
  } finally {
    await h.close();
  }
});
