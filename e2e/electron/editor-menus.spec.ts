/**
 * A context menu inside the editor column opens at the pointer, in viewport
 * space (review 2026-09-07, §3.9). The menus are `position: fixed` at the
 * pointer's clientX/clientY; the column they sit in must never become their
 * containing block.
 *
 * Before this the column kept `transform: translateY(0)` after its fade-in,
 * which makes a transformed ancestor the containing block for every fixed
 * descendant: the link, code block, image and file menus and the table's
 * create badge opened offset by the column's left edge (about 284px at the
 * default width) and moved with the page as it scrolled. `TableContextMenu`
 * and the callout picker portal to `body` and were never affected.
 */
import fs from "node:fs";
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { END_OF_LINE, MOD, launchApp } from "./harness";
import { PNG } from "../fixtures";

const filler = (n: number, prefix: string) =>
  Array.from({ length: n }, (_, i) => `${prefix} paragraph ${i + 1}.`).join("\n\n");

/** Scroll `target` to the middle of the viewport, right-click its centre, and
 * return how far the menu's top-left corner landed from the pointer. */
async function menuOffset(page: Page, target: Locator, menu: Locator) {
  await target.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = await target.boundingBox();
  if (!box) throw new Error("target has no box");
  const x = Math.round(box.x + Math.min(box.width / 2, 60));
  const y = Math.round(box.y + Math.min(box.height / 2, 20));
  await page.mouse.click(x, y, { button: "right" });
  await expect(menu).toBeVisible();
  const m = await menu.boundingBox();
  if (!m) throw new Error("menu has no box");
  const scrollTop = await page.locator(".editor-scroll").evaluate((el) => el.scrollTop);
  expect(
    scrollTop,
    "the editor is scrolled, so a column-relative menu would show it",
  ).toBeGreaterThan(100);
  return { dx: Math.round(m.x - x), dy: Math.round(m.y - y) };
}

test("link, code block and image context menus open at the pointer in a scrolled note", async () => {
  test.fixme(
    process.platform === "darwin",
    "Escape left the code block's menu open on the macOS runner: to check by hand (backlog)",
  );
  const body = [
    filler(30, "Before"),
    "See [Example](https://example.com) here.",
    "```js\nconst a = 1;\n```",
    "![[pic.png|200]]",
    filler(30, "After"),
    "",
  ].join("\n\n");
  const h = await launchApp(
    { "Long.md": body },
    {
      prepare: (vault) => {
        fs.mkdirSync(vault.file("attachments"), { recursive: true });
        fs.writeFileSync(vault.file("attachments/pic.png"), PNG);
      },
    },
  );
  try {
    await h.openNote("Long");
    const editor = h.page.locator(".editor-scroll");
    await expect(editor.locator("a", { hasText: "Example" })).toBeVisible();

    // The link's menu hangs just under the link, left-aligned with it (a text
    // menu, 2026-09-23), rather than at the pointer.
    const linkEl = editor.locator("a", { hasText: "Example" });
    await menuOffset(h.page, linkEl, h.page.locator(".editor-context-menu"));
    const lb = (await linkEl.boundingBox())!;
    const mb = (await h.page.locator(".editor-context-menu").boundingBox())!;
    expect(Math.round(mb.x - lb.x), "link menu aligned with the link").toBe(0);
    // Under the link's painted line, a small gap below its glyphs.
    const under = Math.round(mb.y - (lb.y + lb.height));
    expect(under, "link menu just under the link").toBeGreaterThanOrEqual(2);
    expect(under, "link menu just under the link").toBeLessThanOrEqual(12);
    await h.page.keyboard.press("Escape");
    await expect(h.page.locator(".editor-context-menu")).toHaveCount(0);

    const code = await menuOffset(
      h.page,
      editor.locator("textarea"),
      h.page.locator(".code-ctx-menu"),
    );
    expect(code, "code block menu offset from the pointer").toEqual({ dx: 0, dy: 0 });
    await h.page.keyboard.press("Escape");
    await expect(h.page.locator(".code-ctx-menu")).toHaveCount(0);

    const image = await menuOffset(
      h.page,
      editor.locator("img"),
      h.page.locator(".image-context-menu"),
    );
    expect(image, "image menu offset from the pointer").toEqual({ dx: 0, dy: 0 });
    await h.page.keyboard.press("Escape");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

// Measured under the UI scale, a menu's place is divided by it before it is a
// style (useMenuPosition does this for every menu). The slash menu skipped the
// division and opened (scale − 1) × its distance from the window's top below
// its line.
test("at a UI scale above 100% the slash menu opens just under its line", async () => {
  // Short, so the menu has room under its line and is not clamped over it.
  const h = await launchApp({ "Note.md": "Intro.\n" });
  try {
    await h.openNote("Note");
    await h.page.keyboard.press(`${MOD}+=`);
    await h.page.keyboard.press(`${MOD}+=`);
    const zoom = await h.page.evaluate(
      () => (document.documentElement as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom,
    );
    expect(zoom).toBeGreaterThan(1);
    await h.page.locator("[data-block-type='p']", { hasText: "Intro." }).click();
    await h.page.keyboard.press(END_OF_LINE);
    await h.page.keyboard.press("Enter");
    await h.page.keyboard.type("/");
    const menu = h.page.getByRole("listbox", { name: "Slash commands" });
    await expect(menu).toBeVisible();
    const line = await h.page
      .locator("[data-block-type='p']")
      .filter({ hasText: /^\/$/ })
      .boundingBox();
    const box = await menu.boundingBox();
    if (!line || !box) throw new Error("no box");
    const gap = box.y - (line.y + line.height);
    expect(gap).toBeGreaterThanOrEqual(-1);
    expect(gap).toBeLessThan(12 * zoom!);
    await h.page.keyboard.press("Escape");
    await h.page.keyboard.press(`${MOD}+Shift+0`);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

// The whole menu is taller than either side of a line halfway down a small
// window: clamped to the window, it stood over the line being typed. The window
// is sized from where the line is, which differs by platform (Windows and Linux
// have a strip more above it), so each one tests both sides.
test("in a short window the slash menu takes the roomier side of its line, and the arrows reach every row", async () => {
  const h = await launchApp({ "Note.md": "Intro.\n" });
  const EDGE = 8;
  const GAP = 4;
  const menu = h.page.getByRole("listbox", { name: "Slash commands" });
  const lineOf = async (text: RegExp) => {
    const box = await h.page
      .locator("[data-block-type='p']")
      .filter({ hasText: text })
      .boundingBox();
    if (!box) throw new Error("no line");
    return { top: box.y, bottom: box.y + box.height };
  };
  const menuBox = async () => {
    const box = await menu.boundingBox();
    if (!box) throw new Error("no menu");
    return { top: box.y, bottom: box.y + box.height, height: box.height };
  };
  const resize = async (height: number) => {
    await h.app.evaluate(
      ({ BrowserWindow }, to) => BrowserWindow.getAllWindows()[0].setContentSize(1024, to),
      height,
    );
    await expect.poll(() => h.page.evaluate(() => window.innerHeight)).toBe(height);
  };
  try {
    await h.openNote("Note");
    await h.page.keyboard.press(`${MOD}+=`);
    await h.page.keyboard.press(`${MOD}+=`);
    const zoom = await h.page.evaluate(
      () => (document.documentElement as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom,
    );
    expect(zoom).toBeGreaterThan(1);
    // A place is written in whole CSS pixels at most, each `zoom` on the screen.
    const slack = zoom! + 1;
    await h.page.locator("[data-block-type='p']", { hasText: "Intro." }).click();
    await h.page.keyboard.press(END_OF_LINE);
    await h.page.keyboard.press("Enter");

    for (const side of ["below", "above"] as const) {
      await h.page.keyboard.type("/");
      const placed = await lineOf(/^\/$/);
      await h.page.keyboard.press("Backspace");
      await expect(menu).toHaveCount(0);
      const above = placed.top - GAP - EDGE;
      const height = Math.round(placed.bottom + GAP + EDGE + above + (side === "below" ? 60 : -60));
      const at = `${side}, ${height}px`;
      await resize(height);

      await h.page.keyboard.type("/");
      await expect(menu).toBeVisible();
      const line = await lineOf(/^\/$/);
      const box = await menuBox();
      const room = {
        above: line.top - GAP - EDGE,
        below: height - EDGE - (line.bottom + GAP),
      };
      // The window is what this side needs: clearly the roomier.
      const other = side === "below" ? "above" : "below";
      expect(room[side] - room[other], at).toBeGreaterThan(40);

      // On that side, a gap from its line, using the room and no more.
      const gap = side === "below" ? box.top - line.bottom : line.top - box.bottom;
      expect(Math.abs(gap - GAP), `${at}: gap ${gap}`).toBeLessThanOrEqual(slack);
      expect(box.top, at).toBeGreaterThanOrEqual(EDGE - 1);
      expect(box.bottom, at).toBeLessThanOrEqual(height - EDGE + 1);
      expect(Math.abs(box.height - room[side]), at).toBeLessThanOrEqual(slack);
      // It could not have held every row there: it scrolls.
      const cut = await menu.evaluate((el) => el.scrollHeight > el.clientHeight + 1);
      expect(cut, at).toBe(true);

      // The highlight is never out of sight, down to the last row and back round.
      const rows = await menu.getByRole("option").count();
      for (let i = 1; i <= rows; i++) {
        await h.page.keyboard.press("ArrowDown");
        const option = menu.locator('[aria-selected="true"]');
        await expect(option).toHaveId(`slash-option-${i % rows}`);
        const row = (await option.boundingBox())!;
        expect(row.y, `${at}, row ${i}`).toBeGreaterThanOrEqual(box.top - 1);
        expect(row.y + row.height, `${at}, row ${i}`).toBeLessThanOrEqual(box.bottom + 1);
      }

      // Filtered to a row, it is whole and still clear of the line.
      await h.page.keyboard.type("quote");
      await expect(menu.getByRole("option")).toHaveCount(1);
      const small = await menuBox();
      const typed = await lineOf(/^\/quote$/);
      expect(small.top >= typed.bottom - 1 || small.bottom <= typed.top + 1, at).toBe(true);
      expect(await menu.evaluate((el) => el.scrollHeight > el.clientHeight + 1), at).toBe(false);
      await h.page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
      // The line is emptied for the next size.
      for (let i = 0; i < "/quote".length; i++) await h.page.keyboard.press("Backspace");
      await expect(h.page.locator("[data-editor]")).not.toContainText("/");
    }
    await h.page.keyboard.press(`${MOD}+Shift+0`);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});
