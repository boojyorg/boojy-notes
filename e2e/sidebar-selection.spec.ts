import { expect, type Page, test } from "@playwright/test";
import { MOD } from "./fixtures";

// Notes and folders selected together on the web build, whose folders live in
// memory: the same menus, names and moves as the desktop's
// (electron/sidebar-selection.spec.ts proves the files).

const add = { modifiers: [MOD] as ("Meta" | "Control")[] };
const note = (page: Page, title: string) =>
  page.locator('[role="tree"] [data-note-id]').filter({ hasText: title });
const folder = (page: Page, path: string) =>
  page.locator(`[role="tree"] [data-folder-path="${path}"]`);

test("notes and a folder go into a new folder together, then are deleted together", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForSelector("[data-editor]", { timeout: 10000 });
  for (const title of ["Alpha", "Beta"]) {
    await page.keyboard.press(`${MOD}+n`);
    await page.keyboard.type(title);
    await expect(note(page, title)).toBeVisible();
  }
  await page.keyboard.press(`${MOD}+Shift+n`);
  await page.getByTestId("rename-field").fill("Work");
  await page.keyboard.press("Enter");
  await expect(folder(page, "Work")).toBeVisible();

  // The last note made is open and was never clicked: a Shift-click ranges from it.
  await expect(note(page, "Beta")).toHaveClass(/is-open/);
  await note(page, "Alpha").click({ modifiers: ["Shift"] });
  await expect(page.locator('[role="tree"] .is-held')).toHaveText(["Alpha", "Beta"]);
  await page.keyboard.press("Escape");

  await note(page, "Alpha").click(add);
  await folder(page, "Work").click(add);
  await folder(page, "Work").click({ button: "right" });
  await page.getByRole("menuitem", { name: "New folder with 2 items" }).click();
  // The name is one of the things selected: the new folder gets a free one.
  await page.getByLabel("Folder name").fill("Work");
  await page.keyboard.press("Enter");
  await expect(folder(page, "Work-2/Work")).toBeVisible();
  await expect(note(page, "Alpha")).toHaveAttribute("aria-level", "2");

  await folder(page, "Work-2").click(add);
  await note(page, "Beta").click(add);
  await note(page, "Beta").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete 2 items…" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Delete 2 items?" });
  await expect(dialog).toContainText("2 notes will be permanently deleted, 1 of them inside");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.locator('[role="tree"] :is([data-note-id], [data-folder-path])')).toHaveCount(
    0,
  );
});
