/**
 * Move to new note: the text is in a file at every instant. The new note is on
 * disk before the source gives its blocks up; an undo writes the source back
 * before it takes the note away, and takes away only the file the app wrote,
 * with the bytes it wrote. Crosses the save debounce, IPC, the watcher, the
 * OS Trash and a restart, so proven in the real app.
 */
import fs from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import {
  type AppHandle,
  END_OF_LINE,
  expandAllFolders,
  expectNoTempFiles,
  holdSaves,
  launchApp,
  mdFiles,
  MOD,
  noteText,
  SETTLE_MS,
  sleep,
  waitForFile,
} from "./harness";

const SRC = "Intro.\n\n## Plan\n\nOne.\n\nTwo.\n\nEnd.\n";
const LEFT = "Intro.\n\n[[Plan]]\n\nEnd.\n";
const BODY = "One.\n\nTwo.";
const LINUX_TRASH = "Linux CI has no desktop Trash";

const roots = (page: Page) => page.locator("[data-editor] > [data-block-id]");
const popover = (page: Page) => page.getByRole("dialog", { name: "Move to new note" });
const toast = (page: Page) => page.locator("[data-toast-kind]");

async function clickGrip(page: Page, text: string, shift = false) {
  const root = roots(page).filter({ hasText: text }).first();
  const box = (await root.boundingBox())!;
  await page.mouse.move(box.x + 40, box.y + Math.min(12, box.height / 2));
  const id = await root.getAttribute("data-block-id");
  const grip = page.locator(`[data-testid="block-drag-handle"][data-target-block="${id}"]`);
  await grip.waitFor({ timeout: 2_000 });
  const g = (await grip.boundingBox())!;
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  if (shift) await page.keyboard.down("Shift");
  await page.mouse.down();
  await page.mouse.up();
  if (shift) await page.keyboard.up("Shift");
}

/** The blocks from `first` to `last` selected, and the popover open on them. */
async function openPopover(page: Page, first = "Plan", last = "Two.") {
  await clickGrip(page, first);
  await page.keyboard.press("Escape");
  await clickGrip(page, last, true);
  await clickGrip(page, first);
  await page.getByRole("menuitem", { name: "Move to new note…" }).click();
  await expect(popover(page)).toBeVisible();
}

async function moveOut(page: Page) {
  await openPopover(page);
  await page.keyboard.press("Enter");
  await expect(popover(page)).toHaveCount(0);
}

const moved = async (h: AppHandle, name = "Plan", folder = "") => {
  expect(await waitForFile(h.vault.file("Source.md"), (t) => t.includes(`[[${name}]]`))).toBe(
    LEFT.replace("Plan", name),
  );
  return h.vault.read(`${folder}${name}.md`);
};

async function open(files: Record<string, string> = { "Source.md": SRC }) {
  const h = await launchApp(files);
  await expandAllFolders(h.page);
  await h.openNote("Source");
  return h;
}

test("moves, undoes and redoes, on screen and on disk, and is there after a restart", async () => {
  test.skip(process.platform === "linux", LINUX_TRASH);
  const h = await open();
  const { page, vault } = h;
  try {
    await openPopover(page);
    await expect(popover(page).getByRole("textbox")).toHaveValue("Plan");
    await page.keyboard.press("Enter");
    expect(await moved(h)).toBe(BODY);
    // Still in the source, its link in the blocks' place, the caret after it.
    expect(await noteText(page)).toBe("Intro.\nPlan\nEnd.");
    await page.keyboard.type(" and on");
    await waitForFile(vault.file("Source.md"), (t) => t.includes("[[Plan]] and on"));
    await page.keyboard.press(`${MOD}+z`);

    await page.keyboard.press(`${MOD}+z`);
    expect(await noteText(page)).toBe("Intro.\nPlan\nOne.\nTwo.\nEnd.");
    await expect.poll(() => mdFiles(vault)).toEqual(["Source.md"]);
    expect(vault.read("Source.md")).toBe(SRC);
    await expect(page.getByRole("treeitem", { name: /^Plan/ })).toHaveCount(0);

    await page.keyboard.press(`${MOD}+Shift+z`);
    expect(await moved(h)).toBe(BODY);
    await page.keyboard.press(`${MOD}+z`);
    await expect.poll(() => mdFiles(vault)).toEqual(["Source.md"]);
    await page.keyboard.press(`${MOD}+Shift+z`);
    expect(await moved(h)).toBe(BODY);

    // Nothing left waiting sends the note to the Trash again behind the redo.
    await sleep(SETTLE_MS);
    expect(mdFiles(vault)).toEqual(["Plan.md", "Source.md"]);
    await expect(toast(page)).toHaveCount(0);
    await h.restart();
    await h.openNote("Source");
    await h.page.locator("[data-editor] .wikilink, [data-editor] [data-wikilink]").first().click();
    await expect.poll(() => noteText(h.page)).toBe("One.\nTwo.");
    expect(mdFiles(vault)).toEqual(["Plan.md", "Source.md"]);
    expectNoTempFiles(vault);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("an undo at once, inside every debounce, leaves the source whole and no note", async () => {
  test.skip(process.platform === "linux", LINUX_TRASH);
  const h = await open();
  try {
    await moveOut(h.page);
    await h.page.keyboard.press(`${MOD}+z`);
    await h.page.keyboard.press(`${MOD}+Shift+z`);
    await h.page.keyboard.press(`${MOD}+z`);
    await sleep(SETTLE_MS);
    await expect.poll(() => mdFiles(h.vault)).toEqual(["Source.md"]);
    expect(h.vault.read("Source.md")).toBe(SRC);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("a file already there keeps its name and its bytes; the link names the new one", async () => {
  const h = await open({ "Source.md": SRC, "Plan.md": "Mine already.\n" });
  try {
    await moveOut(h.page);
    // The heading is not the name now, so it stays.
    expect(await moved(h, "Plan-2")).toBe(`## Plan\n\n${BODY}`);
    expect(h.vault.read("Plan.md")).toBe("Mine already.\n");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("a note edited since is kept by an undo, and a redo makes another", async () => {
  const h = await open();
  const { page, vault } = h;
  try {
    await moveOut(page);
    await moved(h);
    await h.openNote("Plan");
    await roots(page).first().click();
    await page.keyboard.press(END_OF_LINE);
    await page.keyboard.type(" Mine.");
    await waitForFile(vault.file("Plan.md"), (t) => t.includes("Mine."));
    await h.openNote("Source");
    await roots(page).last().click();
    await page.keyboard.press(`${MOD}+z`);
    await waitForFile(vault.file("Source.md"), (t) => t === SRC);
    await expect(toast(page)).toContainText("“Plan” was kept");
    expect(vault.read("Plan.md")).toBe("One. Mine.\n\nTwo.");

    await page.keyboard.press(`${MOD}+Shift+z`);
    expect(await moved(h, "Plan-2")).toBe(`## Plan\n\n${BODY}`);
    expect(vault.read("Plan.md")).toBe("One. Mine.\n\nTwo.");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

for (const [what, change] of [
  ["edited", (h: AppHandle) => h.vault.write("Plan.md", "Written outside.\n")],
  [
    "replaced by another file with the same text",
    (h: AppHandle) => {
      h.vault.write("tmp.txt", BODY);
      fs.renameSync(h.vault.file("tmp.txt"), h.vault.file("Plan.md"));
    },
  ],
] as const) {
  test(`a note ${what} outside, the app not yet told, is kept`, async () => {
    const h = await open();
    try {
      await moveOut(h.page);
      await moved(h);
      change(h);
      const now = h.vault.read("Plan.md");
      // Before the watcher has let the file settle.
      await h.page.keyboard.press(`${MOD}+z`);
      await waitForFile(h.vault.file("Source.md"), (t) => t === SRC);
      await expect(toast(h.page)).toContainText("“Plan” was kept");
      await sleep(SETTLE_MS);
      expect(h.vault.read("Plan.md")).toBe(now);
      expect(mdFiles(h.vault)).toEqual(["Plan.md", "Source.md"]);
      expect(h.pageErrors).toEqual([]);
    } finally {
      await h.close();
    }
  });
}

test("the source edited outside after a move: the undo never goes over it", async () => {
  const h = await open();
  try {
    await moveOut(h.page);
    await moved(h);
    await sleep(SETTLE_MS);
    const outside = LEFT.replace("End.", "End, outside.");
    h.vault.write("Source.md", outside);
    await h.page.keyboard.press(`${MOD}+z`);
    await sleep(SETTLE_MS * 2);
    // Whichever came first, the outside text is in a file, and so are the blocks.
    const all = mdFiles(h.vault).map((f) => h.vault.read(f));
    expect(all.some((t) => t === outside)).toBe(true);
    expect(all.some((t) => t.includes(BODY))).toBe(true);
    expect(h.vault.read("Plan.md")).toBe(BODY);
  } finally {
    await h.close();
  }
});

test("a new note that can't be written leaves the source as it was, and can be tried again", async () => {
  const h = await open({ "Work/Source.md": SRC });
  const { page, vault } = h;
  const dir = vault.file("Work");
  try {
    await openPopover(page);
    await expect(page.getByTestId("move-to-note-folder")).toHaveText("Work");
    fs.chmodSync(dir, 0o500);
    await page.keyboard.press("Enter");
    await expect(popover(page).getByRole("alert")).toContainText("nothing was moved");
    expect(await noteText(page)).toBe("Intro.\nPlan\nOne.\nTwo.\nEnd.");
    fs.chmodSync(dir, 0o755);
    expect(mdFiles(vault)).toEqual(["Work/Source.md"]);
    expect(vault.read("Work/Source.md")).toBe(SRC);

    await page.keyboard.press("Enter");
    await expect(popover(page)).toHaveCount(0);
    await waitForFile(vault.file("Work/Source.md"), (t) => t === LEFT);
    expect(vault.read("Work/Plan.md")).toBe(BODY);
  } finally {
    fs.chmodSync(dir, 0o755);
    await h.close();
  }
});

test("the source changed outside while the new note is being saved: nothing moves, nothing is lost", async () => {
  const h = await open();
  const { page, vault } = h;
  try {
    await openPopover(page);
    const release = await holdSaves(h);
    await page.keyboard.press("Enter");
    const outside = SRC.replace("One.", "One, outside.");
    vault.write("Source.md", outside);
    await expect.poll(() => noteText(page)).toContain("One, outside.");
    await release();
    await expect(popover(page).getByRole("alert")).toBeVisible();
    await sleep(SETTLE_MS);
    expect(vault.read("Source.md")).toBe(outside);
    expect(await noteText(page)).toBe("Intro.\nPlan\nOne, outside.\nTwo.\nEnd.");
  } finally {
    await h.close();
  }
});

test("an undo whose source can't be saved keeps the new note", async () => {
  const h = await open({ "Work/Source.md": SRC });
  const { page, vault } = h;
  const dir = vault.file("Work");
  try {
    await moveOut(page);
    await waitForFile(vault.file("Work/Source.md"), (t) => t === LEFT);
    await sleep(SETTLE_MS);
    fs.chmodSync(dir, 0o500);
    await page.keyboard.press(`${MOD}+z`);
    await expect(toast(page).filter({ hasText: "“Plan” was kept" })).toBeVisible();
    fs.chmodSync(dir, 0o755);
    expect(vault.read("Work/Plan.md")).toBe(BODY);
    // The app's own retry brings the source home.
    await waitForFile(vault.file("Work/Source.md"), (t) => t === SRC, { timeout: 9_000 });
  } finally {
    fs.chmodSync(dir, 0o755);
    await h.close();
  }
});
