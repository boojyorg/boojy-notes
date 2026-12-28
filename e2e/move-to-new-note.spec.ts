import { expect, type Page, test } from "@playwright/test";
import { MOD } from "./fixtures";

// Move to new note…: from the selected blocks' menu, a small popover with the
// name offered, and the blocks' place taken by a link. The files behind it are
// e2e/electron/move-to-new-note.spec.ts's.

const popover = (page: Page) => page.getByRole("dialog", { name: "Move to new note" });
const name = (page: Page) => popover(page).getByRole("textbox", { name: "Name" });
const create = (page: Page) => popover(page).getByRole("button", { name: "Create" });
const item = (page: Page) => page.getByRole("menuitem", { name: "Move to new note…" });

async function source(page: Page) {
  await page.keyboard.press("Meta+/");
  const text = await page.locator("textarea").inputValue();
  await page.keyboard.press("Meta+/");
  return text;
}

/** A note of a line, a section and a line; the section selected with the keys. */
async function start(page: Page, line = "The first step") {
  await page.goto("/");
  await page.locator("[data-title]").first().click();
  await page.keyboard.type("Source");
  await page.locator('[data-editor] [data-block-type="p"]').first().click();
  for (const text of ["Intro", "## Plan", line, "End"]) {
    await page.keyboard.type(text);
    if (text !== "End") await page.keyboard.press("Enter");
  }
  await page.locator('[data-editor] [data-block-type="h2"]').click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Shift+ArrowDown");
}

async function openPopover(page: Page) {
  await page.keyboard.press("Shift+F10");
  await item(page).click();
  await expect(popover(page)).toBeVisible();
}

test("the name is offered selected, and typing replaces it; Enter creates and the note stays open", async ({
  page,
}) => {
  await start(page);
  await openPopover(page);
  await expect(name(page)).toBeFocused();
  await expect(name(page)).toHaveValue("Plan");
  await expect(page.getByTestId("move-to-note-folder")).toHaveText("Notes");
  await page.keyboard.type("Ideas");
  await expect(name(page)).toHaveValue("Ideas");
  await page.keyboard.press("Enter");
  await expect(popover(page)).toHaveCount(0);
  await expect(page.locator("[data-title]").first()).toHaveText("Source");
  await expect(page.getByRole("treeitem", { name: /^Ideas/ })).toBeVisible();
  // The caret is after the link.
  await page.keyboard.type(" next");
  expect(await source(page)).toBe("Intro\n\n[[Ideas]] next\n\nEnd");
  await page.getByRole("treeitem", { name: /^Ideas/ }).click();
  // Another name than the heading's, so the heading is kept.
  expect(await source(page)).toBe("## Plan\n\nThe first step");
});

test("the heading is not said twice, and one undo and one redo take it all", async ({ page }) => {
  await start(page);
  await openPopover(page);
  await create(page).click();
  const row = page.getByRole("treeitem", { name: /^Plan/ });
  await expect(row).toBeVisible();
  await page.keyboard.press(`${MOD}+z`);
  await expect(row).toHaveCount(0);
  await expect(page.locator('[data-editor] [data-block-type="h2"]')).toHaveText("Plan");
  await page.keyboard.press(`${MOD}+Shift+z`);
  await expect(row).toBeVisible();
  expect(await source(page)).toBe("Intro\n\n[[Plan]]\n\nEnd");
  await row.click();
  expect(await source(page)).toBe("The first step");
});

test("Escape, Cancel and a press outside change nothing, and the keys are the note's again", async ({
  page,
}) => {
  await start(page);
  const closers = [
    () => page.keyboard.press("Escape"),
    () => popover(page).getByRole("button", { name: "Cancel" }).click(),
  ];
  for (const close of closers) {
    await openPopover(page);
    // A field's Backspace is the field's, never the selected blocks'.
    await page.keyboard.press("Backspace");
    await expect(create(page)).toBeDisabled();
    await page.keyboard.press("Enter");
    await expect(popover(page)).toBeVisible();
    await close();
    await expect(popover(page)).toHaveCount(0);
    await expect(page.locator("[data-editor]")).toBeFocused();
  }
  // Still selected: the menu opens on the same blocks.
  await openPopover(page);
  await page.mouse.click(700, 600);
  await expect(popover(page)).toHaveCount(0);
  await expect(page.getByRole("treeitem", { name: /^Plan/ })).toHaveCount(0);
  await expect(page.locator('[data-editor] [data-block-type="h2"]')).toHaveText("Plan");
});

test("Tab stays inside, and Enter on Cancel cancels", async ({ page }) => {
  await start(page);
  await openPopover(page);
  await page.keyboard.press("Tab");
  await expect(popover(page).getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(name(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(popover(page)).toHaveCount(0);
  await expect(page.getByRole("treeitem", { name: /^Plan/ })).toHaveCount(0);
});

/** The open note's text replaced by `md`, and the section under its heading selected. */
async function selectIn(page: Page, md: string) {
  await start(page);
  await page.keyboard.press("Escape");
  await page.locator("[data-editor] [data-block-id]").last().click();
  await page.keyboard.press("Meta+/");
  await page.locator("textarea").fill(md);
  await page.keyboard.press("Meta+/");
  // The switch's own text commit is still settling, and it holds back a render.
  await page.waitForTimeout(600);
  await page.locator('[data-editor] [data-block-type="h2"]').click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Shift+ArrowDown");
}

test("a link that would break is refused where the name is, and the name stays", async ({
  page,
}) => {
  const md = "See [[#Plan]]\n\n## Plan\n\nThe first step\n\nEnd";
  await selectIn(page, md);
  await openPopover(page);
  await page.keyboard.press("Enter");
  await expect(popover(page).getByRole("alert")).toContainText("would stop working");
  await expect(name(page)).toBeFocused();
  await expect(name(page)).toHaveValue("Plan");
  await page.keyboard.press("Escape");
  await expect(popover(page)).toHaveCount(0);
  expect(await source(page)).toBe(md);
});

test("a footnote that would be parted from its reference is refused in words", async ({ page }) => {
  const md = "Intro[^1]\n\n## Plan\n\nSee[^1]\n\n[^1]: Note";
  await selectIn(page, md);
  await page.keyboard.press("Shift+F10");
  await item(page).click({ timeout: 3_000 });
  await expect(page.locator("[data-toast-kind]")).toContainText("Footnote [^1] would be parted");
  await expect(popover(page)).toHaveCount(0);
  expect(await source(page)).toBe(md);
});

const picker = (page: Page) => page.getByTestId("move-picker");
const folder = (page: Page) => page.getByTestId("move-to-note-folder");

/** A folder made from the sidebar's own button. */
async function makeFolder(page: Page, called: string) {
  await page.getByRole("button", { name: "New folder" }).first().click();
  await page.keyboard.type(called);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("treeitem", { name: called })).toBeVisible();
}

test("the folder opens the Move to… picker; the name typed survives a choice and a cancel", async ({
  page,
}) => {
  await start(page);
  await makeFolder(page, "Trips");
  await page.locator('[data-editor] [data-block-type="h2"]').click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Shift+ArrowDown");
  await openPopover(page);
  await page.keyboard.type("Ideas");

  // Escape closes the picker alone, and the name has the keys again.
  await folder(page).click();
  await expect(picker(page).getByRole("treeitem", { name: "Notes" })).toHaveAttribute(
    "aria-current",
    "location",
  );
  await page.keyboard.press("Escape");
  await expect(picker(page)).toHaveCount(0);
  await expect(name(page)).toBeFocused();
  await expect(name(page)).toHaveValue("Ideas");
  // So does a press outside both.
  await folder(page).click();
  await expect(picker(page)).toBeVisible();
  await page.mouse.click(5, 400);
  await expect(picker(page)).toHaveCount(0);
  await expect(popover(page)).toBeVisible();

  // By keys: Shift+Tab's way round to the folder, then the picker's own.
  await name(page).focus();
  await page.keyboard.press("Tab");
  await expect(folder(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(folder(page)).toHaveText("Trips");
  await expect(name(page)).toBeFocused();
  await expect(name(page)).toHaveValue("Ideas");
  // The choice is what the picker ticks now, and the root can be had back.
  await folder(page).click();
  await expect(picker(page).getByRole("treeitem", { name: "Trips" })).toHaveAttribute(
    "aria-current",
    "location",
  );
  await picker(page).getByRole("treeitem", { name: "Notes" }).click();
  await expect(folder(page)).toHaveText("Notes");
  await folder(page).click();
  await picker(page).getByRole("treeitem", { name: "Trips" }).click();
  await name(page).press("Enter");
  await expect(popover(page)).toHaveCount(0);

  const row = page.getByRole("treeitem", { name: /^Ideas/ });
  await expect(row).toHaveAttribute("aria-level", "2");
  await expect(page.locator("[data-title]").first()).toHaveText("Source");
  expect(await source(page)).toBe("Intro\n\n[[Ideas]]\n\nEnd");

  // Nothing is remembered: the next starts from the open note's folder.
  await page.locator('[data-editor] [data-block-type="p"]').last().click();
  await page.keyboard.press("Escape");
  await openPopover(page);
  await expect(folder(page)).toHaveText("Notes");
});
