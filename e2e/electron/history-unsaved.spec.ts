/**
 * What the history does when the note's own save fails first. A save point, a
 * restore and the list all speak of the file, so with typing that never
 * reached it each would be about older text: a receipt for words that were not
 * kept, or a restore over the only copy of them. Each refuses, says so, and
 * the typing stays to be saved. Needs the real app: the save, the safety save
 * and the versions are the main process's.
 */
import { expect, test } from "@playwright/test";
import {
  type AppHandle,
  END_OF_LINE,
  launchApp,
  MOD,
  noteText,
  sleep,
  waitForFile,
} from "./harness";

let h: AppHandle;
test.afterEach(async () => h.close());

type Handlers = Map<string, (...args: unknown[]) => unknown>;

/** Every save of `title` (every note's without one) fails until `fixed()`. */
async function failSaves(title?: string) {
  await h.app.evaluate(({ ipcMain }, only) => {
    const handlers = (ipcMain as unknown as { _invokeHandlers: Handlers })._invokeHandlers;
    const real = handlers.get("write-note") as (...args: unknown[]) => unknown;
    (globalThis as unknown as { fixed: () => void }).fixed = () => handlers.set("write-note", real);
    handlers.set("write-note", (...args) => {
      if (!only || (args[1] as { title: string }).title === only) throw new Error("disk full");
      return real(...args);
    });
  }, title);
  return () => h.app.evaluate(() => (globalThis as unknown as { fixed: () => void }).fixed());
}

/** The answer of one of the history's calls, in place of its own. */
const answer = (channel: string, value: unknown) =>
  h.app.evaluate(
    ({ ipcMain }, [name, result]) => {
      const handlers = (ipcMain as unknown as { _invokeHandlers: Handlers })._invokeHandlers;
      handlers.set(name as string, () => result);
    },
    [channel, value],
  );

async function type(text: string) {
  await h.page.locator("[data-block-id]").first().click();
  await h.page.keyboard.press(END_OF_LINE);
  await h.page.keyboard.type(text);
}
const openHistory = async () => {
  await h.page.locator("button[aria-label='Note actions']").click();
  await h.page.getByRole("menuitem", { name: /Version History/ }).click();
};
const versions = () => h.page.getByRole("listbox", { name: "Versions" });
const toast = (text: string) => h.page.locator("[data-toast-kind]").filter({ hasText: text });

/** A save point's receipt, never its refusal. */
const receipt = () =>
  h.page.locator("[data-toast-kind='done']").filter({ hasText: /^Save point$/ });

/**
 * The open note's save points as its real history holds them: how many, with
 * the newest version one of them and holding exactly `text`.
 */
async function expectPoints(count: number, text: string) {
  await openHistory();
  await expect(versions()).toBeFocused();
  const rows = versions().getByRole("option");
  await expect(rows.filter({ hasText: "Save point" })).toHaveCount(count);
  await expect(rows.nth(1)).toContainText("Save point"); // the first row is Now
  await h.page.keyboard.press("ArrowDown");
  await expect(h.page.locator("[data-past-version]")).toHaveText(text);
  await h.page.keyboard.press("Escape");
  await expect(versions()).toHaveCount(0);
}

/**
 * "Text." with a save point of "Text. one", its receipt come and gone: while
 * one shows, the next ⌘S names that point and makes no other. The file is
 * written before the receipt, so its absence alone can be too early.
 */
async function open() {
  h = await launchApp({ "Essay.md": "Text.\n", "Other.md": "Other.\n" });
  await h.openNote("Essay");
  await type(" one");
  await h.page.keyboard.press(`${MOD}+s`);
  await waitForFile(h.vault.file("Essay.md"), (t) => t === "Text. one\n");
  await expect(receipt()).toBeVisible();
  await expect(receipt()).toHaveCount(0, { timeout: 8_000 });
}

test("a save point is refused while the note can't be saved, and works once it can", async () => {
  await open();
  const fixed = await failSaves();
  await type(" two");
  await h.page.keyboard.press(`${MOD}+s`);
  await expect(toast("Save point not made")).toBeVisible();
  expect(h.vault.read("Essay.md")).toBe("Text. one\n");
  expect(await noteText(h.page)).toBe("Text. one two");

  await fixed();
  await h.page.keyboard.press(`${MOD}+s`);
  await expect(receipt()).toBeVisible();
  await expect(toast("Save point not made")).toHaveCount(0);
  expect(h.vault.read("Essay.md")).toBe("Text. one two\n");
  await expectPoints(2, "Text. one two");
});

test("another note that can't be saved doesn't hold up this one's save point", async () => {
  await open();
  await failSaves("Other");
  await h.openNote("Other");
  await type(" more");
  await expect(toast("Failed to save")).toBeVisible();
  await h.openNote("Essay");
  await type(" two");
  await h.page.keyboard.press(`${MOD}+s`);
  await expect(receipt()).toBeVisible();
  expect(h.vault.read("Essay.md")).toBe("Text. one two\n");
  await expectPoints(2, "Text. one two");
  // The other note was failing all the while.
  expect(h.vault.read("Other.md")).toBe("Other.\n");
  await expect(toast("Failed to save")).toBeVisible();
});

test("Version History doesn't open over typing that isn't saved, which survives to the file and a restart", async () => {
  await open();
  const fixed = await failSaves();
  await type(" two");
  await openHistory();
  await expect(toast("Version History not opened")).toBeVisible();
  await expect(versions()).toHaveCount(0);
  // Away and back, and the window left: still there, still to be saved.
  await h.openNote("Other");
  await h.page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await h.openNote("Essay");
  await expect.poll(() => noteText(h.page)).toBe("Text. one two");

  await fixed();
  // The retry alone: nothing is typed or pressed.
  await waitForFile(h.vault.file("Essay.md"), (t) => t === "Text. one two\n", { timeout: 10_000 });
  await h.restart();
  await h.openNote("Essay");
  expect(await noteText(h.page)).toBe("Text. one two");
});

test("a restore whose safety save fails changes nothing", async () => {
  await open();
  await type(" two");
  await openHistory();
  await expect(versions()).toBeFocused();
  await answer("history-mark", { ok: false, reason: "failed" });
  await h.page.keyboard.press("ArrowDown");
  await h.page.keyboard.press("ArrowDown");
  await h.page.keyboard.press("Enter");
  await expect(toast("Not restored")).toBeVisible();
  await sleep(1500);
  expect(h.vault.read("Essay.md")).toBe("Text. one two\n");
});
