/**
 * Picking several notes without a modifier: Select in a note's menu, Select
 * notes in a folder's. Plain clicks pick, the location's row counts and has
 * Done, and a picked row's menu or drag acts on them all.
 */
import { expect, type Page, test } from "@playwright/test";
import { type AppHandle, expandAllFolders, launchApp, mdFiles, sleep } from "./harness";

const FILES = {
  "Uni/Essay.md": "Essay.\n",
  "Uni/Lecture.md": "Lecture.\n",
  "Work/Brief.md": "Brief.\n",
  "Shopping.md": "Shopping.\n",
  "Timetable.md": "Timetable.\n",
};

const row = (page: Page, title: string) =>
  page.locator('[role="tree"] [data-note-id]').filter({ hasText: title });
const folder = (page: Page, path: string) =>
  page.locator(`.sidebar-scroll [data-folder-path="${path}"]`);
const count = (page: Page) => page.getByTestId("selection-count");
const picked = (page: Page) => page.locator('[role="tree"] [data-note-id][aria-selected="true"]');
/** The row's menu alone: off the Mac the window strip's File, Edit… are menu items too. */
const items = (page: Page) =>
  page.getByRole("menu", { name: "Context menu" }).getByRole("menuitem");
const item = (page: Page, name: string) =>
  page.getByRole("menu", { name: "Context menu" }).getByRole("menuitem", { name, exact: true });

async function start(h: AppHandle, title: string) {
  await row(h.page, title).click({ button: "right" });
  await item(h.page, "Select").click();
  await expect(count(h.page)).toHaveText("1 selected");
}

async function withApp(run: (h: AppHandle) => Promise<void>) {
  const h = await launchApp(FILES);
  try {
    await expandAllFolders(h.page);
    await row(h.page, "Shopping").click();
    await run(h);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
}

test("Select, plain clicks, then the menu moves them all; nothing opens and no row shifts", () =>
  withApp(async (h) => {
    const top = async (title: string) => (await row(h.page, title).boundingBox())?.y;
    const before = [await top("Essay"), await top("Timetable")];
    await start(h, "Essay");
    expect([await top("Essay"), await top("Timetable")]).toEqual(before);
    // The open note gives up its grey: only what is picked wears it.
    await expect(row(h.page, "Shopping")).not.toHaveClass(/is-open/);
    await row(h.page, "Lecture").click();
    await row(h.page, "Timetable").click();
    await row(h.page, "Lecture").click();
    await expect(count(h.page)).toHaveText("2 selected");
    await expect(picked(h.page)).toHaveText(["Essay", "Timetable"]);

    // A row outside: its own menu, and the selection stands.
    await row(h.page, "Brief").click({ button: "right" });
    await expect(item(h.page, "Rename")).toBeVisible();
    await h.page.keyboard.press("Escape");
    await expect(count(h.page)).toHaveText("2 selected");

    await row(h.page, "Timetable").getByRole("button", { name: "Note actions" }).click();
    await expect(items(h.page)).toHaveText(["Pin 2 notes", "Move 2 notes to…", "Delete 2 notes"]);
    await item(h.page, "Move 2 notes to…").click();
    await h.page.getByTestId("move-picker").locator('[data-pick-folder="Work"]').click();
    await expect
      .poll(() => mdFiles(h.vault))
      .toEqual([
        "Shopping.md",
        "Uni/Lecture.md",
        "Work/Brief.md",
        "Work/Essay.md",
        "Work/Timetable.md",
      ]);
    await expect(count(h.page)).toHaveCount(0);
    await expect(row(h.page, "Shopping")).toHaveClass(/is-open/);
  }));

test("Done, Escape, empty space and writing in the note all end it; a click then opens again", () =>
  withApp(async (h) => {
    const { page } = h;
    await start(h, "Essay");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await expect(count(page)).toHaveCount(0);

    await start(h, "Essay");
    await page.keyboard.press("Escape");
    await expect(count(page)).toHaveCount(0);

    await start(h, "Essay");
    const list = await page.locator(".sidebar-scroll").boundingBox();
    if (!list) throw new Error("no list");
    await page.mouse.click(list.x + list.width / 2, list.y + list.height - 12);
    await expect(count(page)).toHaveCount(0);

    await start(h, "Essay");
    await page.locator("[data-block-id]").first().click();
    await expect(count(page)).toHaveCount(0);

    await row(page, "Timetable").click();
    await expect(row(page, "Timetable")).toHaveClass(/is-open/);
  }));

test("a folder's Select notes opens it with nothing picked; closing it lets its notes go", () =>
  withApp(async (h) => {
    const { page } = h;
    await folder(page, "Uni").click();
    await folder(page, "Uni").click({ button: "right" });
    await item(page, "Select notes").click();
    await expect(count(page)).toHaveText("0 selected");
    await expect(folder(page, "Uni")).toHaveAttribute("aria-expanded", "true");
    for (const title of ["Essay", "Lecture", "Timetable"]) await row(page, title).click();
    await expect(count(page)).toHaveText("3 selected");
    await folder(page, "Uni").click();
    await expect(count(page)).toHaveText("1 selected");
  }));

test("a cancelled delete keeps the selection, and Escape there is the dialog's", () =>
  withApp(async (h) => {
    const { page } = h;
    await start(h, "Essay");
    await row(page, "Timetable").click();
    await page.keyboard.press("ControlOrMeta+Backspace");
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toHaveAccessibleName(/2 notes/);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(count(page)).toHaveText("2 selected");
    expect(mdFiles(h.vault)).toHaveLength(5);
  }));

test("dragging a picked row takes them all; one that is not picked goes alone", () =>
  withApp(async (h) => {
    const { page } = h;
    const drag = async (title: string, path: string) => {
      const from = await row(page, title).boundingBox();
      const to = await folder(page, path).boundingBox();
      if (!from || !to) throw new Error("no row");
      await page.mouse.move(from.x + 60, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(from.x + 70, from.y + from.height / 2 - 12, { steps: 3 });
      await page.mouse.move(to.x + 60, to.y + to.height / 2, { steps: 8 });
      await expect(folder(page, path)).toHaveAttribute("data-drop-target", "");
      await page.mouse.up();
    };
    await start(h, "Essay");
    await row(page, "Timetable").click();
    await drag("Lecture", "Work");
    await expect.poll(() => h.vault.exists("Work/Lecture.md")).toBe(true);
    await expect(count(page)).toHaveText("2 selected");
    await sleep(300);
    await drag("Timetable", "Work");
    await expect.poll(() => h.vault.exists("Work/Essay.md")).toBe(true);
    expect(h.vault.exists("Work/Timetable.md")).toBe(true);
    await expect(count(page)).toHaveCount(0);
  }));
