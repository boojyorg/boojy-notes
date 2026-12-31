/**
 * External edits are never silently overwritten.
 *
 * Policy (2026-09-06): a change made outside the app to a note that is not
 * being edited wins at once; so does one to the open note when nothing is
 * pending locally. Reproduces two review findings (B2): a note edited outside
 * while the user types in another note was written back over with the old
 * bytes; and an outside edit to the open note inside 1.5 s of the app's own
 * save was dropped by the watcher's timer before its bytes were looked at.
 * Needs the real app: the text-commit and write debounces, the watcher and
 * its echo suppression are what the bug lives in.
 */
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import {
  END_OF_LINE,
  SETTLE_MS,
  holdSaves,
  launchApp,
  noteText,
  sleep,
  waitForFile,
  copyTitle,
} from "./harness";

test("a note edited outside while typing in another note keeps the outside edit", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha body.\n", "Beta.md": "Beta body.\n" });
  try {
    await h.openNote("Alpha");
    await h.page.locator("[data-block-id]").first().click();
    await h.page.keyboard.press(END_OF_LINE);
    // Type slowly enough that the text-commit debounce is always pending.
    await h.page.keyboard.type(" one", { delay: 120 });
    h.vault.write("Beta.md", "Beta body.\nAdded outside.\n");
    await h.page.keyboard.type(" two three four", { delay: 120 });
    await waitForFile(h.vault.file("Alpha.md"), (t) => t.includes("four"));
    await sleep(SETTLE_MS);

    expect(h.vault.read("Beta.md"), "the outside edit survives on disk").toBe(
      "Beta body.\nAdded outside.\n",
    );
    expect(h.vault.read("Alpha.md")).toBe("Alpha body. one two three four\n");
    await h.openNote("Beta");
    expect(await noteText(h.page)).toBe("Beta body.\nAdded outside.");
    await sleep(SETTLE_MS);
    expect(h.vault.read("Beta.md")).toBe("Beta body.\nAdded outside.\n");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("an outside edit to the open note just after the app's own save is shown, and stays on disk", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha body.\n" });
  try {
    await h.openNote("Alpha");
    await h.page.locator("[data-block-id]").first().click();
    await h.page.keyboard.press(END_OF_LINE);
    await h.page.keyboard.type(" one");
    await waitForFile(h.vault.file("Alpha.md"), (t) => t.includes(" one"));
    // Inside the 1.5 s own-write window, with nothing pending locally.
    await sleep(400);
    h.vault.write("Alpha.md", "Alpha body. one\nAdded outside.\n");

    await expect
      .poll(() => noteText(h.page), { timeout: 5_000 })
      .toBe("Alpha body. one\nAdded outside.");
    await sleep(SETTLE_MS);
    expect(h.vault.read("Alpha.md")).toBe("Alpha body. one\nAdded outside.\n");

    // Typing on, without a click, is an edit of the outside version where
    // the caret was: the outside line is still there after the save. (The
    // two lines are one paragraph; the caret kept its place on the first.)
    await h.page.keyboard.type(" more");
    await waitForFile(h.vault.file("Alpha.md"), (t) => t.includes(" more"));
    await sleep(SETTLE_MS);
    expect(h.vault.read("Alpha.md")).toBe("Alpha body. one more\nAdded outside.\n");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("an outside edit to the open note while edits are pending keeps both: disk under the name, yours in a conflict copy you continue in", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha body.\n" });
  try {
    await h.openNote("Alpha");
    await h.page.locator("[data-block-id]").first().click();
    await h.page.keyboard.press(END_OF_LINE);
    await h.page.keyboard.type(" mine", { delay: 60 });
    // Before the text commit and the write debounce have fired.
    h.vault.write("Alpha.md", "Alpha body.\nTheirs, from outside.\n");

    const copyName = copyTitle("Alpha");
    await expect(h.page.getByRole("textbox", { name: "Note title" })).toHaveText(copyName, {
      timeout: 5_000,
    });
    await expect(h.page.getByText("changed outside Boojy Notes")).toBeVisible();
    // The caret carried over: typing on continues the copy, at the end of the line.
    await h.page.keyboard.type(" still", { delay: 60 });
    await waitForFile(h.vault.file(`${copyName}.md`), (t) => t.includes("still"));
    await sleep(SETTLE_MS);

    expect(h.vault.read("Alpha.md"), "the outside version keeps the name").toBe(
      "Alpha body.\nTheirs, from outside.\n",
    );
    expect(h.vault.read(`${copyName}.md`)).toBe("Alpha body. mine still\n");
    expect(await noteText(h.page)).toBe("Alpha body. mine still");
    expect(
      h.vault
        .list()
        .filter((f) => f.endsWith(".md"))
        .sort(),
    ).toEqual(["Alpha.md", `${copyName}.md`].sort());

    // The original opens as the outside version, and is clean. (The harness's
    // row match is by substring, and the copy's title contains "Alpha" too.)
    await h.page
      .locator('[role="treeitem"]')
      .filter({ hasText: "Alpha" })
      .filter({ hasNotText: "version)" })
      .click();
    await expect(h.page.getByRole("textbox", { name: "Note title" })).toHaveText("Alpha");
    expect(await noteText(h.page)).toBe("Alpha body.\nTheirs, from outside.");
    await sleep(SETTLE_MS);
    expect(h.vault.read("Alpha.md")).toBe("Alpha body.\nTheirs, from outside.\n");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("a space typed just before the switch to the conflict copy is kept by the next letter", async () => {
  // The copy mounts with the space as HTML hides it, at the end of the line:
  // unless it is shown again, the next letter takes its place ("nineten").
  const h = await launchApp({ "Alpha.md": "begin\n" });
  try {
    await h.openNote("Alpha");
    await h.page.locator("[data-block-id]").first().click();
    await h.page.keyboard.press(END_OF_LINE);
    await h.page.keyboard.type(" nine ");
    h.vault.write("Alpha.md", "begin\nTheirs, from outside.\n");

    const copyName = copyTitle("Alpha");
    await expect(h.page.getByRole("textbox", { name: "Note title" })).toHaveText(copyName, {
      timeout: 5_000,
    });
    await h.page.keyboard.type("ten");
    await waitForFile(h.vault.file(`${copyName}.md`), (t) => t.includes("ten"));
    await sleep(SETTLE_MS);

    expect(await noteText(h.page)).toBe("begin nine ten");
    expect(h.vault.read(`${copyName}.md`)).toBe("begin nine ten\n");
    expect(h.vault.read("Alpha.md")).toBe("begin\nTheirs, from outside.\n");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("an outside write that lands inside the app's own save window is kept, and the local edit goes to a copy", async () => {
  // Regression (2026-09-15, the last-writer race): the app's debounced save
  // never looked at the file before writing it. An outside write inside that
  // window (~800 ms after the last keystroke; the watcher reports a write only
  // once the file has been stable for 300 ms, so a write in the second half
  // of the window is reported after the save) was written over, and the
  // watcher then dropped the event as the save's own echo: the outside edit
  // was lost with no copy and no toast.
  const h = await launchApp({ "Alpha.md": "Alpha body.\n" });
  try {
    await h.openNote("Alpha");
    await h.page.locator("[data-block-id]").first().click();
    await h.page.keyboard.press(END_OF_LINE);
    await h.page.keyboard.type(" mine");
    await sleep(600);
    h.vault.write("Alpha.md", "Alpha body.\nTheirs, from outside.\n");

    const copyName = copyTitle("Alpha");
    await expect(h.page.getByRole("textbox", { name: "Note title" })).toHaveText(copyName, {
      timeout: 5_000,
    });
    await sleep(SETTLE_MS);
    expect(h.vault.read("Alpha.md"), "the outside version keeps the name").toBe(
      "Alpha body.\nTheirs, from outside.\n",
    );
    expect(h.vault.read(`${copyName}.md`)).toBe("Alpha body. mine\n");
    expect(
      h.vault
        .list()
        .filter((f) => f.endsWith(".md"))
        .sort(),
    ).toEqual(["Alpha.md", `${copyName}.md`].sort());
    expect(await noteText(h.page)).toBe("Alpha body. mine");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("an outside change to a note with pending edits that is no longer on screen keeps both, and the editor stays where it is", async () => {
  // Regression (2026-09-15): the conflict rule ran only for the open note. A
  // note the user had typed in and switched away from inside the save window
  // took the disk version at once, and its pending keystrokes were discarded
  // with no copy and no toast.
  const h = await launchApp({ "Alpha.md": "Alpha body.\n", "Beta.md": "Beta body.\n" });
  try {
    // The edits must still be unsaved when the outside change lands. The save
    // runs 800 ms after the last key, and a slow runner's note switch took
    // longer: " mine" was on disk first, so there was rightly no copy. Hold
    // every save until the outside change is on disk, however slow the runner.
    const releaseSaves = await holdSaves(h);
    await h.openNote("Alpha");
    await h.page.locator("[data-block-id]").first().click();
    await h.page.keyboard.press(END_OF_LINE);
    await h.page.keyboard.type(" mine");
    await h.openNote("Beta");
    h.vault.write("Alpha.md", "Alpha body.\nTheirs, from outside.\n");
    await releaseSaves();

    const copyName = copyTitle("Alpha");
    await waitForFile(h.vault.file(`${copyName}.md`), (t) => t.includes("mine"));
    await expect(h.page.getByText("changed outside Boojy Notes")).toBeVisible();
    await sleep(SETTLE_MS);
    expect(h.vault.read("Alpha.md")).toBe("Alpha body.\nTheirs, from outside.\n");
    expect(h.vault.read(`${copyName}.md`)).toBe("Alpha body. mine\n");
    // The user was reading Beta; the copy is a row to open, not a jump.
    await expect(h.page.getByRole("textbox", { name: "Note title" })).toHaveText("Beta");
    await h.openNote(copyName);
    expect(await noteText(h.page)).toBe("Alpha body. mine");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("when the conflict copy cannot be written, blur and quit never put the local version over the outside edit", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha body.\n" });
  try {
    // Make the copy's write fail, and only the copy's: the atomic write opens
    // `.~<name>.md.tmp` beside the file, so a directory in its place fails it
    // with EISDIR while `Alpha.md` itself stays perfectly writable.
    const copyName = copyTitle("Alpha");
    const blocker = path.join(h.vault.dir, `.~${copyName}.md.tmp`);
    fs.mkdirSync(blocker);

    await h.openNote("Alpha");
    await h.page.locator("[data-block-id]").first().click();
    await h.page.keyboard.press(END_OF_LINE);
    await h.page.keyboard.type(" mine", { delay: 60 });
    h.vault.write("Alpha.md", "Alpha body.\nTheirs, from outside.\n");
    await expect(h.page.getByText("could not be saved as a copy")).toBeVisible({ timeout: 5_000 });

    // The local work is still here, and the outside version is untouched.
    expect(await noteText(h.page)).toBe("Alpha body. mine");
    expect(h.vault.read("Alpha.md")).toBe("Alpha body.\nTheirs, from outside.\n");

    // Blur, as switching apps does, then wait out every debounce and retry.
    await h.page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await sleep(SETTLE_MS);
    expect(h.vault.read("Alpha.md"), "after blur").toBe("Alpha body.\nTheirs, from outside.\n");
    expect(h.vault.exists(`${copyName}.md`)).toBe(false);

    // Quit (its flush before close is the last chance to write anything).
    await h.quit();
    expect(h.vault.read("Alpha.md"), "after quit").toBe("Alpha body.\nTheirs, from outside.\n");
    expect(h.vault.exists(`${copyName}.md`)).toBe(false);
  } finally {
    await h.close();
  }
});
