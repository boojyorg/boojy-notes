/**
 * Move to new note: the text is in a file at every instant. The new note is on
 * disk before the source gives its blocks up; an undo writes the source back
 * before it takes the note away, and takes away only the file the app wrote,
 * with the bytes it wrote. Crosses the save debounce, IPC, the watcher, the
 * OS Trash and a restart, so proven in the real app.
 */
import fs from "node:fs";
import path from "node:path";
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
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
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

/**
 * Makes every save of `rel` fail, on every platform, until the returned
 * function is called: a directory stands where the save writes its temp file
 * (`tempPathFor`). A folder's permission bits stop no write on Windows.
 */
function refuseWrites(h: AppHandle, rel: string) {
  const at = h.vault.file(rel);
  const inTheWay = path.join(path.dirname(at), `.~${path.basename(at)}.tmp`);
  fs.mkdirSync(inTheWay);
  return () => fs.rmdirSync(inTheWay);
}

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
  try {
    await openPopover(page);
    await expect(page.getByTestId("move-to-note-folder")).toHaveText("Work");
    const allow = refuseWrites(h, "Work/Plan.md");
    await page.keyboard.press("Enter");
    await expect(popover(page).getByRole("alert")).toContainText("nothing was moved");
    expect(await noteText(page)).toBe("Intro.\nPlan\nOne.\nTwo.\nEnd.");
    allow();
    expect(mdFiles(vault)).toEqual(["Work/Source.md"]);
    expect(vault.read("Work/Source.md")).toBe(SRC);

    await page.keyboard.press("Enter");
    await expect(popover(page)).toHaveCount(0);
    await waitForFile(vault.file("Work/Source.md"), (t) => t === LEFT);
    expect(vault.read("Work/Plan.md")).toBe(BODY);
  } finally {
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
  try {
    await moveOut(page);
    await waitForFile(vault.file("Work/Source.md"), (t) => t === LEFT);
    await sleep(SETTLE_MS);
    const allow = refuseWrites(h, "Work/Source.md");
    await page.keyboard.press(`${MOD}+z`);
    await expect(toast(page).filter({ hasText: "“Plan” was kept" })).toBeVisible();
    // The save did fail: the file still holds the link, not the blocks.
    expect(vault.read("Work/Source.md")).toBe(LEFT);
    allow();
    expect(vault.read("Work/Plan.md")).toBe(BODY);
    // The app's own retry brings the source home.
    await waitForFile(vault.file("Work/Source.md"), (t) => t === SRC, { timeout: 9_000 });
  } finally {
    await h.close();
  }
});

/** Chooses `folder` in the popover's picker, as a click does. */
async function chooseFolder(page: Page, folder: string) {
  await page.getByTestId("move-to-note-folder").click();
  const picker = page.getByTestId("move-picker");
  await picker.locator(`[data-pick-folder="${folder}"]`).click();
  await expect(picker).toHaveCount(0);
  await expect(page.getByTestId("move-to-note-folder")).toHaveText(folder || "vault");
}

test("another folder: numbered there, its paths followed, undone, redone, and there after a restart", async () => {
  test.skip(process.platform === "linux", LINUX_TRASH);
  const md = "Intro.\n\n## Plan\n\nSee [other](Other.md) and ![[pic.png]].\n\nEnd.\n";
  const h = await open({
    "Work/Source.md": md,
    "Work/Other.md": "Work's.\n",
    "Life/Other.md": "Life's.\n",
    "Life/Plan.md": "Mine already.\n",
  });
  const { page, vault } = h;
  // `Other.md` from Life is Life's, so the path is written to mean Work's still.
  const text = "## Plan\n\nSee [other](../Work/Other.md) and ![[pic.png]].";
  const left = "Intro.\n\n[[Plan-2]]\n\nEnd.\n";
  const before = ["Life/Other.md", "Life/Plan.md", "Work/Other.md", "Work/Source.md"];
  try {
    await openPopover(page, "Plan", "See");
    await chooseFolder(page, "Life");
    await page.keyboard.press("Enter");
    await expect(popover(page)).toHaveCount(0);
    await waitForFile(vault.file("Work/Source.md"), (t) => t === left);
    expect(vault.read("Life/Plan-2.md")).toBe(text);
    expect(vault.read("Life/Plan.md")).toBe("Mine already.\n");

    await page.keyboard.press(`${MOD}+z`);
    await waitForFile(vault.file("Work/Source.md"), (t) => t === md);
    await expect.poll(() => mdFiles(vault).sort()).toEqual(before);
    await page.keyboard.press(`${MOD}+Shift+z`);
    await waitForFile(vault.file("Work/Source.md"), (t) => t === left);
    expect(vault.read("Life/Plan-2.md")).toBe(text);

    await sleep(SETTLE_MS);
    await h.restart();
    await expandAllFolders(h.page);
    await h.openNote("Source");
    await h.page.locator("[data-editor] .wikilink, [data-editor] [data-wikilink]").first().click();
    await expect.poll(() => noteText(h.page)).toContain("See other");
    expect(mdFiles(vault).sort()).toEqual([...before, "Life/Plan-2.md"].sort());
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("a chosen folder that goes, or can't be written, moves nothing; the root still can", async () => {
  const h = await open({ "Work/Source.md": SRC, "Life/Keep.md": "x", "Shut/Keep.md": "x" });
  const { page, vault } = h;
  try {
    await openPopover(page);
    await chooseFolder(page, "Shut");
    const allow = refuseWrites(h, "Shut/Plan.md");
    await page.keyboard.press("Enter");
    await expect(popover(page).getByRole("alert")).toContainText("nothing was moved");
    expect(fs.existsSync(vault.file("Shut/Plan.md"))).toBe(false);
    allow();

    await chooseFolder(page, "Life");
    await expect(popover(page).getByRole("alert")).toHaveCount(0);
    fs.rmSync(vault.file("Life"), { recursive: true });
    // Before the app is told that it went.
    await page.keyboard.press("Enter");
    await expect(popover(page).getByRole("alert")).toContainText("isn’t there any more");
    await sleep(SETTLE_MS);
    expect(fs.existsSync(vault.file("Life"))).toBe(false);
    expect(vault.read("Work/Source.md")).toBe(SRC);

    await chooseFolder(page, "");
    await page.keyboard.press("Enter");
    await expect(popover(page)).toHaveCount(0);
    await waitForFile(vault.file("Work/Source.md"), (t) => t === LEFT);
    expect(vault.read("Plan.md")).toBe(BODY);
  } finally {
    await h.close();
  }
});

test("a picture that would be another one from the chosen folder keeps its blocks where they are", async () => {
  const md = "Intro.\n\n![[a.png]]\n\nEnd.\n";
  const h = await open({ "Work/Source.md": md, "Life/Keep.md": "x" });
  const { page, vault } = h;
  try {
    fs.writeFileSync(vault.file("Work/a.png"), PNG);
    fs.writeFileSync(vault.file("Life/a.png"), PNG);
    await sleep(SETTLE_MS);
    const root = page.locator('[data-editor] > [data-block-type="image"]');
    const box = (await root.boundingBox())!;
    await page.mouse.move(box.x + 40, box.y + box.height / 2);
    await page.getByTestId("block-drag-handle").click();
    await page.getByRole("menuitem", { name: "Move to new note…" }).click();
    await page.keyboard.type("Shot");
    await chooseFolder(page, "Life");
    await page.keyboard.press("Enter");
    await expect(popover(page).getByRole("alert")).toContainText("wouldn’t work from that folder");
    await expect(popover(page).getByRole("textbox")).toHaveValue("Shot");
    expect(vault.read("Work/Source.md")).toBe(md);
    expect(fs.existsSync(vault.file("Life/Shot.md"))).toBe(false);
    await chooseFolder(page, "Work");
    await page.keyboard.press("Enter");
    await waitForFile(vault.file("Work/Shot.md"), (t) => t === "![[a.png]]");
  } finally {
    await h.close();
  }
});
