/**
 * Dragging a row in the sidebar: only what is lit is a destination.
 *
 * A folder row means "into this folder" and the location row means the root;
 * the empty space under the tree lights the location row and means the root
 * too. A release anywhere else (another note, the editor) moves nothing, as
 * does Escape. A row is lit only if the drop would
 * move something. A rest on a closed folder opens it, and a cancel closes it
 * again. Every outcome is read from the files.
 *
 * Reproduces the implicit root: a release that lit nothing (on a note row)
 * moved the note to the root.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { expandAllFolders, launchApp, sleep, waitForFile } from "./harness";

const FILES = {
  "Plan.md": "Plan.\n",
  "Ideas.md": "Ideas.\n",
  "Home/List.md": "List.\n",
  "Work/Brief.md": "Brief.\n",
  "Work/Archive/Old.md": "Old.\n",
};

const tree = (page: Page) => page.locator(".sidebar-scroll");
const note = (page: Page, title: string) =>
  tree(page).locator("[data-note-id]").filter({ hasText: title }).first();
const folder = (page: Page, path: string) => tree(page).locator(`[data-folder-path="${path}"]`);
const rootRow = (page: Page) => page.locator("[data-drop-root]");
const lit = (page: Page) =>
  page
    .locator("[data-drop-target]")
    .evaluateAll((els) =>
      els.map(
        (el) => el.getAttribute("data-folder-path") ?? (el.matches("[data-drop-root]") ? "/" : "?"),
      ),
    );
const label = (page: Page) => page.locator(".sidebar-drag-label");
const centre = async (el: Locator) => {
  const box = await el.boundingBox();
  if (!box) throw new Error("row not visible");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** Press on `from` and carry it to a point, left held for the caller. */
async function carry(page: Page, from: Locator, to: { x: number; y: number }) {
  const a = await centre(from);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await sleep(80);
}
const carryOnto = async (page: Page, from: Locator, to: Locator) =>
  carry(page, from, await centre(to));

test("a drop on a lit folder or on the location row moves the file; the destination is a neutral fill", async () => {
  const h = await launchApp(FILES);
  try {
    await expandAllFolders(h.page);
    // The open note gives up its pill while anything is dragged (its ink
    // kept), so the one grey in the sidebar is the destination.
    await h.openNote("Brief");
    const openRow = note(h.page, "Brief");
    const look = () =>
      openRow.evaluate((el) => {
        const s = getComputedStyle(el);
        return [s.backgroundColor, s.color];
      });
    const atRest = await look();
    expect(atRest[0]).toBe("rgb(236, 236, 236)");
    await carryOnto(h.page, note(h.page, "Plan"), folder(h.page, "Home"));
    expect(await look()).toEqual(["rgba(0, 0, 0, 0)", atRest[1]]);
    await h.page.keyboard.press("Escape");
    await h.page.mouse.up();
    await sleep(300);
    expect(await look()).toEqual(atRest);
    // Escape ended a pointer gesture: the row pressed gains no focus ring.
    expect(await note(h.page, "Plan").evaluate((el) => getComputedStyle(el).outlineStyle)).toBe(
      "none",
    );

    // A note into a folder.
    await carryOnto(h.page, note(h.page, "Plan"), folder(h.page, "Home"));
    expect(await lit(h.page)).toEqual(["Home"]);
    await expect(label(h.page)).toHaveText("Plan");
    // The rows' own grey, no ring; the row lifted stays, dimmed,
    // and no row offers its actions.
    const paint = await folder(h.page, "Home").evaluate((el) => {
      const s = getComputedStyle(el);
      return { bg: s.backgroundColor, ring: s.boxShadow, ink: s.color };
    });
    expect(["rgb(236, 236, 236)", "rgb(45, 45, 45)"]).toContain(paint.bg);
    expect(paint.ring).toBe("none");
    expect(await note(h.page, "Plan").evaluate((el) => getComputedStyle(el).opacity)).toBe("0.4");
    expect(
      await folder(h.page, "Home")
        .locator(".sidebar-folder-actions")
        .evaluate((el) => getComputedStyle(el).opacity),
    ).toBe("0");
    await h.page.mouse.up();
    await waitForFile(h.vault.file("Home/Plan.md"), (c) => c.includes("Plan."));
    await expect.poll(() => h.vault.exists("Plan.md")).toBe(false);
    await expect(label(h.page)).toHaveCount(0);
    expect(await lit(h.page)).toEqual([]);

    // Back out to the root, by the location row.
    await carryOnto(h.page, note(h.page, "Plan"), rootRow(h.page));
    expect(await lit(h.page)).toEqual(["/"]);
    await h.page.mouse.up();
    await waitForFile(h.vault.file("Plan.md"), (c) => c.includes("Plan."));
    await expect.poll(() => h.vault.exists("Home/Plan.md")).toBe(false);

    // A folder into a folder, and out again.
    await carryOnto(h.page, folder(h.page, "Home"), folder(h.page, "Work"));
    expect(await lit(h.page)).toEqual(["Work"]);
    await h.page.mouse.up();
    await expect.poll(() => h.vault.exists("Work/Home/List.md"), { timeout: 5000 }).toBe(true);
    expect(h.vault.exists("Home")).toBe(false);
    await carryOnto(h.page, folder(h.page, "Work/Home"), rootRow(h.page));
    await h.page.mouse.up();
    await expect.poll(() => h.vault.exists("Home/List.md"), { timeout: 5000 }).toBe(true);
  } finally {
    await h.close();
  }
});

test("a release that lit nothing moves nothing: a note row, the editor, Escape", async () => {
  const h = await launchApp(FILES);
  try {
    await expandAllFolders(h.page);
    const before = h.vault.list().sort();
    const brief = note(h.page, "Brief");
    const box = (await tree(h.page).boundingBox())!;
    const editor = (await h.page.locator(".editor-scroll").boundingBox())!;

    for (const to of [
      await centre(note(h.page, "Ideas")), // a root note: once the implicit root
      { x: editor.x + 200, y: editor.y + 200 },
    ]) {
      await carry(h.page, brief, to);
      await expect(label(h.page)).toHaveCount(1);
      expect(await lit(h.page)).toEqual([]);
      await h.page.mouse.up();
      await expect(label(h.page)).toHaveCount(0);
    }

    // Under the tree a root note lights nothing; a note from a folder lights
    // the location row, and Escape there still moves nothing.
    const space = { x: box.x + 60, y: box.y + box.height - 12 };
    await carry(h.page, note(h.page, "Ideas"), space);
    expect(await lit(h.page)).toEqual([]);
    await h.page.mouse.up();
    await carry(h.page, brief, space);
    expect(await lit(h.page)).toEqual(["/"]);
    await h.page.keyboard.press("Escape");
    expect(await lit(h.page)).toEqual([]);
    await h.page.mouse.up();

    // Escape on a lit destination.
    await carryOnto(h.page, brief, folder(h.page, "Home"));
    expect(await lit(h.page)).toEqual(["Home"]);
    await h.page.keyboard.press("Escape");
    expect(await lit(h.page)).toEqual([]);
    await h.page.mouse.up();

    await sleep(600);
    expect(h.vault.list().sort()).toEqual(before);
    expect(await h.page.evaluate(() => document.body.className)).not.toContain("dragging");
    expect(await h.page.locator("[data-drag-origin]").count()).toBe(0);
    // The drag never opened a note, and an ordinary click still does.
    await brief.click();
    await expect(h.page.locator("[data-title]").first()).toHaveText("Brief");

    // Released in the space under the tree, a note from a folder goes to the root.
    await carry(h.page, brief, space);
    expect(await lit(h.page)).toEqual(["/"]);
    await h.page.mouse.up();
    await expect.poll(() => h.vault.exists("Brief.md"), { timeout: 5000 }).toBe(true);
    expect(h.vault.exists("Work/Brief.md")).toBe(false);
  } finally {
    await h.close();
  }
});

test("a row is lit only if the drop would move something", async () => {
  const h = await launchApp(FILES);
  try {
    await expandAllFolders(h.page);
    const before = h.vault.list().sort();
    // A note over the folder it is in, and a root note over the location row.
    await carryOnto(h.page, note(h.page, "Brief"), folder(h.page, "Work"));
    expect(await lit(h.page)).toEqual([]);
    await h.page.mouse.up();
    await carryOnto(h.page, note(h.page, "Ideas"), rootRow(h.page));
    expect(await lit(h.page)).toEqual([]);
    await h.page.mouse.up();
    // A folder over a folder inside it, and over its own parent.
    await carryOnto(h.page, folder(h.page, "Work"), folder(h.page, "Work/Archive"));
    expect(await lit(h.page)).toEqual([]);
    await h.page.mouse.up();
    await carryOnto(h.page, folder(h.page, "Work/Archive"), folder(h.page, "Work"));
    expect(await lit(h.page)).toEqual([]);
    await h.page.mouse.up();
    await sleep(600);
    expect(h.vault.list().sort()).toEqual(before);
  } finally {
    await h.close();
  }
});

test("a rest on a closed folder opens it; a cancel closes it; an immediate drop leaves it closed", async () => {
  const h = await launchApp(FILES);
  try {
    const work = folder(h.page, "Work");
    await expect(work).toHaveAttribute("aria-expanded", "false");

    // Other transitions still run mid-drag (the folder's own slide is one).
    await carryOnto(h.page, note(h.page, "Ideas"), work);
    expect(
      await h.page.evaluate(() => {
        const probe = document.createElement("div");
        probe.style.transition = "opacity 1s";
        document.body.append(probe);
        const d = getComputedStyle(probe).transitionDuration;
        probe.remove();
        return d;
      }),
    ).toBe("1s");
    await h.page.keyboard.press("Escape");
    await h.page.mouse.up();
    await sleep(300);

    // Passing over, then resting.
    await carryOnto(h.page, note(h.page, "Plan"), work);
    await sleep(250);
    await expect(work).toHaveAttribute("aria-expanded", "false");
    await expect(work).toHaveAttribute("aria-expanded", "true", { timeout: 1500 });
    // Deeper: the folder inside it is a destination now, and opens in turn.
    const archive = folder(h.page, "Work/Archive");
    await archive.waitFor();
    await sleep(300);
    const at = await centre(archive);
    await h.page.mouse.move(at.x, at.y, { steps: 4 });
    await expect(archive).toHaveAttribute("aria-expanded", "true", { timeout: 1500 });
    // Cancelled: both close again, and nothing moved.
    await h.page.keyboard.press("Escape");
    await h.page.mouse.up();
    await expect(work).toHaveAttribute("aria-expanded", "false");
    expect(h.vault.exists("Plan.md")).toBe(true);

    // An immediate drop goes in and leaves the folder closed.
    await carryOnto(h.page, note(h.page, "Plan"), work);
    await h.page.mouse.up();
    await waitForFile(h.vault.file("Work/Plan.md"), (c) => c.includes("Plan."));
    await sleep(800);
    await expect(work).toHaveAttribute("aria-expanded", "false");

    // Rested on and dropped into: it stays open, the note inside it.
    const home = folder(h.page, "Home");
    await carryOnto(h.page, note(h.page, "Ideas"), home);
    await expect(home).toHaveAttribute("aria-expanded", "true", { timeout: 1500 });
    await h.page.mouse.up();
    await waitForFile(h.vault.file("Home/Ideas.md"), (c) => c.includes("Ideas."));
    await expect(home).toHaveAttribute("aria-expanded", "true");
    await expect(note(h.page, "Ideas")).toBeVisible();
  } finally {
    await h.close();
  }
});

test("at the list's edge it scrolls, and the destination follows under a still pointer", async () => {
  // Folders come first, so the first row is on screen however long the list.
  const many: Record<string, string> = {};
  for (let i = 10; i < 70; i++) many[`Folder ${i}/Note ${i}.md`] = `${i}.\n`;
  const h = await launchApp(many);
  try {
    const list = tree(h.page);
    const box = (await list.boundingBox())!;
    expect(await list.evaluate((el) => el.scrollTop)).toBe(0);
    await carry(h.page, folder(h.page, "Folder 10"), {
      x: box.x + 80,
      y: box.y + box.height - 6,
    });
    const first = await lit(h.page);
    expect(first).toHaveLength(1);
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(200);
    // The pointer has not moved; what it would drop into has.
    const now = await lit(h.page);
    expect(now).not.toEqual(first);
    // Out of the band: the list holds still.
    await h.page.mouse.move(box.x + 80, box.y + box.height / 2, { steps: 4 });
    const held = await list.evaluate((el) => el.scrollTop);
    await sleep(300);
    expect(await list.evaluate((el) => el.scrollTop)).toBe(held);
    const [dest] = await lit(h.page);
    expect(dest).toMatch(/^Folder \d+$/);
    await h.page.mouse.up();
    await waitForFile(h.vault.file(`${dest}/Folder 10/Note 10.md`), (c) => c.includes("10."));
  } finally {
    await h.close();
  }
});

test("with motion on, a cancelled label flies home and the row is itself again", async () => {
  const h = await launchApp(FILES, { motion: true });
  try {
    const plan = note(h.page, "Plan");
    const box = (await tree(h.page).boundingBox())!;
    await carry(h.page, plan, { x: box.x + 60, y: box.y + box.height - 12 });
    await h.page.mouse.up();
    await expect(h.page.locator(".sidebar-drag-label.is-home")).toHaveCount(1);
    await expect(label(h.page)).toHaveCount(0);
    expect(await plan.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    expect(h.vault.exists("Plan.md")).toBe(true);
  } finally {
    await h.close();
  }
});
