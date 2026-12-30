/**
 * The note's name on the page (desktop): large, at the top of the column, the
 * same filename the chrome row shows and edits. A note made without a name gets
 * the app's own (`New note`, `New note 2`, … in each folder), faint on the page
 * until the user names it.
 */
import { expect, test } from "@playwright/test";
import {
  type AppHandle,
  MOD,
  SETTLE_MS,
  chooseTheme,
  closeSettings,
  expectTitlesMatchFiles,
  launchApp,
  mdFiles,
  sleep,
  waitForFile,
} from "./harness";

const page = (h: AppHandle) => h.page.locator('[data-note-name="page"]');
const row = (h: AppHandle) => h.page.locator('[data-note-name="path"]');
const treeRow = (h: AppHandle, name: string) =>
  h.page.locator("[data-note-id]").filter({ hasText: new RegExp(`^${name}$`) });
const newNote = async (h: AppHandle) => {
  await h.page.getByRole("button", { name: "New note", exact: true }).click();
  await expect(page(h)).toBeFocused();
};
const before = (h: AppHandle, selector: string) =>
  h.page.evaluate(
    (s) => getComputedStyle(document.querySelector(s) as Element, "::before").content,
    selector,
  );
/** The app's own name: a faint `New note` on the page whatever its number; the file's name, in any
 *  name's ink, in the row and the sidebar. */
async function expectAuto(h: AppHandle, name: string) {
  await expect(page(h)).toHaveText("");
  await expect.poll(() => before(h, '[data-note-name="page"]')).toBe('"New note"');
  await expect(row(h)).toHaveText(name);
  await expect(treeRow(h, name)).toHaveCount(1);
}
async function expectNamed(h: AppHandle, name: string) {
  await expect(page(h)).toHaveText(name);
  await expect(row(h)).toHaveText(name);
  expect(await before(h, '[data-note-name="page"]')).toBe("none");
}

test("new notes are numbered in each folder, past files already there, and stay faint through their text and a restart", async () => {
  const h = await launchApp({
    "New note.md": "Mine.\n",
    "New note 20.md": "Mine too.\n",
    "Work/Plan.md": "Plan.\n",
  });
  try {
    // A file that has the name already is the user's.
    await treeRow(h, "New note").click();
    await expectNamed(h, "New note");
    await treeRow(h, "New note 20").click();
    await expectNamed(h, "New note 20");

    await newNote(h);
    await expect.poll(() => h.vault.exists("New note 2.md")).toBe(true);
    await sleep(SETTLE_MS);
    await expectAuto(h, "New note 2");
    await newNote(h);
    await expect.poll(() => h.vault.exists("New note 3.md")).toBe(true);
    await expectAuto(h, "New note 3");

    // Text in the body leaves the name the app's.
    await h.page.keyboard.press("Enter");
    await h.page.keyboard.type("Some words");
    await waitForFile(h.vault.file("New note 3.md"), (t) => t === "Some words");
    await sleep(SETTLE_MS);
    await expectAuto(h, "New note 3");

    const folder = h.page.locator('[role="treeitem"]').filter({ hasText: "Work" }).first();
    await folder.hover();
    await folder.locator("[title='New note in Work']").click();
    await expect(page(h)).toBeFocused();
    await expect.poll(() => h.vault.exists("Work/New note.md")).toBe(true);
    await expect(row(h)).toHaveText("New note");
    expect(mdFiles(h.vault).sort()).toEqual([
      "New note 2.md",
      "New note 20.md",
      "New note 3.md",
      "New note.md",
      "Work/New note.md",
      "Work/Plan.md",
    ]);
    expect(h.vault.read("New note.md")).toBe("Mine.\n");

    await h.restart();
    await treeRow(h, "New note 3").click();
    await expectAuto(h, "New note 3");
    // Typing in the page replaces it.
    await page(h).click();
    await h.page.keyboard.type("Trip");
    await expect(row(h)).toHaveText("Trip");
    await waitForFile(h.vault.file("Trip.md"), (t) => t === "Some words");
    await sleep(SETTLE_MS);
    await expectTitlesMatchFiles(h.page, h.vault);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("a name of the user's own, from the page, the row or the sidebar, replaces the app's, even the same words", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  try {
    await h.openNote("Alpha");
    // The row: its name gives way to the caret, and comes back untouched.
    await newNote(h);
    await expect.poll(() => h.vault.exists("New note.md")).toBe(true);
    await row(h).click();
    await expect(row(h)).toHaveText("");
    expect(await before(h, '[data-note-name="path"]')).toBe('"New note"');
    await h.page.keyboard.press("Enter");
    await expectAuto(h, "New note");
    await row(h).click();
    await h.page.keyboard.type("From the row");
    await expectNamed(h, "From the row");
    await h.page.keyboard.press("Enter");
    await waitForFile(h.vault.file("From the row.md"), () => true);

    // The page, the same words, still the user's after a restart.
    await newNote(h);
    await h.page.keyboard.type("New note");
    await expectNamed(h, "New note");
    await waitForFile(h.vault.file("New note.md"), () => true);
    await sleep(SETTLE_MS);
    await h.restart();
    await treeRow(h, "New note").click();
    await expectNamed(h, "New note");

    // The sidebar.
    await newNote(h);
    await expect.poll(() => h.vault.exists("New note 2.md")).toBe(true);
    await treeRow(h, "New note 2").dblclick();
    const field = h.page.getByTestId("rename-field");
    await expect(field).toHaveValue("");
    await expect(field).toHaveAttribute("placeholder", "New note 2");
    await field.press("Enter");
    await expectAuto(h, "New note 2");
    await treeRow(h, "New note 2").dblclick();
    await h.page.keyboard.type("New note 2");
    await h.page.keyboard.press("Enter");
    await expectNamed(h, "New note 2");

    // Undo takes a typed name back to the app's, and the file with it.
    await newNote(h);
    await expect.poll(() => h.vault.exists("New note 3.md")).toBe(true);
    await h.page.keyboard.type("Plan");
    await waitForFile(h.vault.file("Plan.md"), () => true);
    await h.page.keyboard.press(`${MOD}+z`);
    await expectAuto(h, "New note 3");
    await expect.poll(() => h.vault.exists("New note 3.md")).toBe(true);
    await expect.poll(() => h.vault.exists("Plan.md")).toBe(false);

    // A name cleared is the app's again.
    await h.openNote("Alpha");
    await page(h).click();
    await h.page.keyboard.press(`${MOD}+a`);
    await h.page.keyboard.press("Backspace");
    await expect(row(h)).toHaveText("New note 4");
    await waitForFile(h.vault.file("New note 4.md"), (t) => t === "Alpha.\n");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("the app's name is never replaced by what was not typed in it", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  try {
    await h.openNote("Alpha");
    // A press in the body straight after New note keeps the caret there: the
    // name's own focus, on its way, took the rest of the line.
    await h.page.evaluate(() => {
      const button = [...document.querySelectorAll("button")].find(
        (b) => b.textContent?.trim() === "New note",
      );
      button?.click();
      setTimeout(() => {
        const body = document.querySelector("[data-editor] [data-block-id]") as HTMLElement;
        body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        (document.querySelector("[data-editor]") as HTMLElement).focus();
        getSelection()?.collapse(body, 0);
      }, 20);
    });
    await sleep(400);
    await h.page.keyboard.type("# This is a new note");
    await waitForFile(h.vault.file("New note.md"), (t) => t === "# This is a new note");
    await expectAuto(h, "New note");

    // The browser keeps one undo for every field, and the row's outlives its
    // note: Undo in the sidebar's rename put an edit of the last name in this one.
    await h.openNote("Alpha");
    await row(h).click();
    await h.page.keyboard.type("x");
    await h.page.keyboard.press("Enter");
    await newNote(h);
    await expect.poll(() => h.vault.exists("New note 2.md")).toBe(true);
    await treeRow(h, "New note 2").dblclick();
    await expect(h.page.getByTestId("rename-field")).toBeFocused();
    await h.page.keyboard.press(`${MOD}+z`);
    await sleep(SETTLE_MS);
    await h.page.keyboard.press("Escape");
    await expectAuto(h, "New note 2");
    expect(h.vault.exists("New note 2.md")).toBe(true);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("a file taking the name first is never written over", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  try {
    await h.openNote("Alpha");
    // On disk before the write, and before the window hears of it.
    h.vault.write("New note.md", "Theirs.\n");
    await newNote(h);
    await expect.poll(() => h.vault.exists("New note 2.md")).toBe(true);
    await expect(row(h)).toHaveText("New note 2");
    await expect.poll(() => before(h, '[data-note-name="page"]')).toBe('"New note"');
    expect(h.vault.read("New note.md")).toBe("Theirs.\n");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("the slash hint waits for the caret to reach the empty body", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  try {
    await h.openNote("Alpha");
    await newNote(h);
    const hint = () => before(h, "[data-editor] [data-block-id]");
    expect(await hint()).toBe("none");
    await h.page.keyboard.press("Enter");
    await expect.poll(hint).toBe('"Type / for blocks"');
    await h.page.keyboard.press("ArrowUp");
    await expect(page(h)).toBeFocused();
    expect(await hint()).toBe("none");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

/** Frames and timers asked for from here on wait for `releaseLater`, as they do on a slow machine. */
const holdLater = (h: AppHandle) =>
  h.page.evaluate(() => {
    const { requestAnimationFrame: frame, setTimeout: timer, clearTimeout: clear } = window;
    const held = new Map<number, () => void>();
    let id = 1e9;
    window.requestAnimationFrame = (run) => {
      held.set(++id, () => run(performance.now()));
      return id;
    };
    window.setTimeout = ((run: () => void) => {
      held.set(++id, run);
      return id;
    }) as unknown as typeof window.setTimeout;
    window.clearTimeout = (which) => {
      if (!held.delete(which as number)) clear(which);
    };
    (window as unknown as { releaseLater: () => number }).releaseLater = () => {
      Object.assign(window, { requestAnimationFrame: frame, setTimeout: timer });
      const count = held.size;
      for (const [key, run] of held) if (held.delete(key)) run();
      return count;
    };
  });
const releaseLater = (h: AppHandle) =>
  h.page.evaluate(() => (window as unknown as { releaseLater: () => number }).releaseLater());

test("nothing left over from Enter takes the caret back from ArrowUp", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  try {
    await h.openNote("Alpha");
    await newNote(h);
    await holdLater(h);
    await h.page.keyboard.press("Enter");
    await expect(h.page.locator("[data-editor]")).toBeFocused();
    await h.page.keyboard.press("ArrowUp");
    await expect(page(h)).toBeFocused();
    await releaseLater(h);
    await expect(page(h)).toBeFocused();
    expect(await before(h, "[data-editor] [data-block-id]")).toBe("none");
    await h.page.keyboard.type("Plan");
    await expectNamed(h, "Plan");
    await waitForFile(h.vault.file("Plan.md"), (t) => t === "");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("nothing left over from a new note takes the caret back from Enter", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  try {
    await h.openNote("Alpha");
    await page(h).click();
    await holdLater(h);
    // From a name, the new note's has the caret at once.
    await h.page.keyboard.press(`${MOD}+n`);
    await expect(page(h)).toHaveText("");
    await expect(page(h)).toBeFocused();
    await h.page.keyboard.press("Enter");
    await expect(h.page.locator("[data-editor]")).toBeFocused();
    expect(await releaseLater(h)).toBeGreaterThan(0);
    await expect(h.page.locator("[data-editor]")).toBeFocused();
    await h.page.keyboard.type("Words");
    await waitForFile(h.vault.file("New note.md"), (t) => t === "Words");
    await expectAuto(h, "New note");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

const REST = "\n\nParagraph\n\n## Sub\n\n- one\n- two\n";

test("the name stands in one place, at one size, with a gap set by what follows, at any width, theme or scale", async () => {
  const LONG = "Wrap this very long file name so that it takes more than one line in the column";
  const h = await launchApp({
    "Heading.md": `# Heading${REST}`,
    "Second level.md": `## Heading${REST}`,
    "Text.md": `Plain${REST}`,
    "List.md": `- a\n- b${REST}`,
    [`${LONG}.md`]: `# Heading${REST}`,
  });
  const measure = () =>
    h.page.evaluate(() => {
      const zoom = Number(getComputedStyle(document.documentElement).zoom) || 1;
      const name = document.querySelector('[data-note-name="page"]') as HTMLElement;
      const box = name.getBoundingClientRect();
      const s = getComputedStyle(name);
      const under = document.querySelector('[data-testid="note-path-row"]') as Element;
      const first = document.querySelector("[data-editor] [data-block-id]") as Element;
      const h1 = document.querySelector('[data-block-type="h1"]');
      const near = (n: number) => Math.round((n / zoom) * 10) / 10;
      return {
        above: near(box.top - under.getBoundingClientRect().bottom),
        height: near(box.height),
        gap: near(first.getBoundingClientRect().top - box.bottom),
        type: [s.fontSize, s.fontWeight, s.lineHeight],
        h1: h1 && [getComputedStyle(h1).fontSize, getComputedStyle(h1).fontWeight],
      };
    });
  const gaps: Record<string, number> = {
    Heading: 26.6,
    "Second level": 29.9,
    Text: 24,
    List: 22,
    [LONG]: 26.6,
  };
  try {
    for (const [name, gap] of Object.entries(gaps)) {
      await h.openNote(name);
      await expect(page(h)).toHaveText(name);
      const m = await measure();
      expect(m.type, name).toEqual(["36px", "700", "44px"]);
      expect(m.above, name).toBeCloseTo(41.5, 0);
      expect(Math.abs(m.gap - gap), `${name}: ${m.gap}`).toBeLessThan(0.3);
      expect(m.height >= 87, name).toBe(name === LONG);
      if (m.h1) expect(m.h1).toEqual(["28px", "700"]);
    }
    await h.openNote("Heading");
    const rest = await measure();
    const toggle = h.page.locator("[aria-label='Toggle sidebar']:not([inert] *)");
    await toggle.click();
    await sleep(500);
    expect(await measure()).toEqual(rest);
    await toggle.click();
    await sleep(500);

    await h.page.getByTestId("sidebar-settings-row").click();
    await chooseTheme(h.page, "Dark");
    await closeSettings(h.page);
    expect(await measure()).toEqual(rest);
    await h.page.keyboard.press(`${MOD}+=`);
    await h.page.keyboard.press(`${MOD}+=`);
    await sleep(500);
    const scaled = await measure();
    expect(scaled.type).toEqual(rest.type);
    expect(Math.abs(scaled.above - rest.above)).toBeLessThan(1);
    expect(Math.abs(scaled.gap - rest.gap)).toBeLessThan(1);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("scrolled away, the row still renames the note and Move to… still opens under it", async () => {
  const long = Array.from({ length: 80 }, (_, i) => `Paragraph ${i}`).join("\n\n");
  const h = await launchApp({ "Long.md": long, "Taken.md": "x\n", "Work/Plan.md": "Plan.\n" });
  try {
    await h.openNote("Long");
    const scroll = (top?: number) =>
      h.page.evaluate((y) => {
        const el = document.querySelector(".editor-scroll") as HTMLElement;
        if (y !== undefined) el.scrollTop = y;
        return el.scrollTop;
      }, top);
    await scroll(600);
    await row(h).click();
    await h.page.keyboard.press(`${MOD}+a`);
    await h.page.keyboard.type("Taken");
    await expect(page(h)).toHaveText("Taken", { timeout: 200 });
    await expect.poll(() => h.vault.exists("Taken-2.md")).toBe(true);
    // The answer waits for the caret, then both take it.
    await sleep(SETTLE_MS);
    await expect(row(h)).toHaveText("Taken");
    expect(await scroll()).toBe(600);
    await row(h).evaluate((el: HTMLElement) => el.blur());
    await expect(row(h)).toHaveText("Taken-2");
    await expect(page(h)).toHaveText("Taken-2");
    expect(h.vault.read("Taken-2.md")).toBe(long);
    expect(h.vault.read("Taken.md")).toBe("x\n");

    // The Markdown view holds the note's text alone: no name in it.
    await scroll(0);
    await h.page.keyboard.press(`${MOD}+/`);
    await expect(h.page.locator(".source-view")).toBeVisible();
    expect(await h.page.locator(".source-view").innerText()).not.toContain("Taken-2");
    await expect(page(h)).toHaveText("Taken-2");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});
