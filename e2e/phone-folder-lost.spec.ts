import { expect, type Page, test } from "@playwright/test";
import {
  backToFront,
  changePickedFolder,
  openPhone,
  PHONE,
  PICKED,
  pickedFolder,
} from "./phoneApp";

/**
 * Typing while the picked notes folder can't be reached (moved, renamed, or
 * its permission taken away). The app starts again to ask for the folder;
 * what was typed is kept in the app's own storage across that, and put back
 * once the folder is chosen: in its note, or beside a version changed meanwhile.
 */
test.use(PHONE);

const write = async (page: Page, title: string, text: string) => {
  await page.locator(".sidebar-note", { hasText: title }).first().click();
  await page.locator("[data-editor] [data-block-id]").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(text);
};
const askedAgain = (page: Page) =>
  page.getByRole("heading", { name: "Boojy Notes can't reach your notes folder" });
const chooseAgain = async (page: Page) => {
  await page.getByRole("button", { name: /Choose the folder again/ }).click();
  await expect(page.locator(".sidebar-scroll [role='tree']")).toBeAttached();
};

test("what was typed after the folder went is in its note once it is chosen again", async ({
  page,
}) => {
  await openPhone(page, {}, [], {}, { folder: { "Shopping.md": "Milk\n", "Other.md": "Other\n" } });
  await changePickedFolder(page, { lost: true });
  await write(page, "Shopping", " and eggs");
  // The note left open is remembered a moment after it is opened; the restart then comes back to it.
  const shopping = page.locator(".sidebar-note", { hasText: "Shopping" }).first();
  const id = await shopping.getAttribute("data-note-id");
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("boojy-ui-state")))
    .toContain(`"activeNote":"${id}"`);
  await backToFront(page);
  await expect(askedAgain(page)).toBeVisible();
  await chooseAgain(page);
  await expect
    .poll(() => pickedFolder(page))
    .toEqual({ "Shopping.md": "Milk and eggs\n", "Other.md": "Other\n" });
  await expect(page.locator("[data-toast-kind]")).toContainText("put back in “Shopping”");
  // The app comes back on the note it was left on, so there is no row to press.
  await expect(page.getByRole("button", { name: "Back to notes" })).toBeVisible();
  await expect(page.locator("[data-editor]")).toContainText("Milk and eggs");
});

test("typing survives leaving the note, and stands beside one changed meanwhile", async ({
  page,
}) => {
  await openPhone(page, {}, [], {}, { folder: { "Shopping.md": "Milk\n", "Other.md": "Other\n" } });
  await changePickedFolder(page, { lost: true });
  await write(page, "Shopping", " and eggs");
  // Home, another note, and typing in that one too.
  await page.getByRole("button", { name: "Back to notes" }).click();
  await write(page, "Other", " words");
  await backToFront(page);
  await expect(askedAgain(page)).toBeVisible();
  await expect(page.getByText("Your latest edits are kept safe")).toBeVisible();
  // Another app wrote the note while the folder was away.
  await changePickedFolder(page, { files: { "Shopping.md": "Bread\n" } });
  await chooseAgain(page);
  await expect
    .poll(async () => Object.entries(await pickedFolder(page)).map(([k, v]) => [k.slice(0, 27), v]))
    .toEqual([
      ["Shopping.md", "Bread\n"],
      ["Other.md", "Other words\n"],
      ["Shopping (conflicted copy 2", "Milk and eggs\n"],
    ]);
});

// Found on an emulator: the choice of another folder finished the lost one's save over its file.
test("a save cut short in the lost folder never goes over another folder's note", async ({
  page,
}) => {
  await openPhone(page, {}, [], {}, { folder: { "Other.md": "Other\n" } });
  await page.evaluate((tree) => {
    type Disk = { files: Map<string, string>; dirs: Set<string> };
    const { __phone } = window as unknown as { __phone: Disk };
    const entry = `${JSON.stringify({ op: "write", path: "Shopping.md" })}\nPending original\n`;
    __phone.dirs.add("journal");
    __phone.files.set("journal/my925xyz-0", btoa(entry));
    // Its folder made again at the same address, with a short note of its own.
    const prefix = `${JSON.stringify({ op: "write", path: "Prefix.md", tree })}\nPending original\n`;
    __phone.files.set("journal/my925xyz-1", btoa(prefix));
  }, PICKED.tree);
  await changePickedFolder(page, {
    lost: true,
    files: { "Shopping.md": "Independent\n", "Prefix.md": "Pending" },
  });
  await page.reload();
  await expect(askedAgain(page)).toBeVisible();
  await chooseAgain(page);
  await expect(page.locator("[data-toast-kind]")).toContainText("2 notes had changed");
  const held = Object.entries(await pickedFolder(page)).map(([k, v]) => [k.slice(0, 27), v]);
  expect(held).toEqual([
    ["Other.md", "Other\n"],
    ["Shopping.md", "Independent\n"],
    ["Prefix.md", "Pending"],
    ["Shopping (conflicted copy 2", "Pending original\n"],
    ["Prefix (conflicted copy 202", "Pending original\n"],
  ]);
});
