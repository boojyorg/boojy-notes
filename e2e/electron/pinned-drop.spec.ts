/**
 * A note dragged from the tree into Pinned is pinned where the line
 * shows (pinDrop, useSidebarDrag).
 *
 * The floating title is what is carried, always; a grey fill means "into
 * this"; a teal line with a dot means "between these". Never both, the pins
 * hold still, and a drag has one outcome. Pinning is a shortcut: no file is
 * moved, renamed or changed by it. Closed, Pinned opens on a rest and takes
 * no drop until it has.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { chooseTheme, expandAllFolders, isMac, launchApp, sleep, waitForFile } from "./harness";

const FILES = {
  "Alpha.md": "Alpha.\n",
  "Beta.md": "Beta.\n",
  "Gamma.md": "Gamma.\n",
  "Delta.md": "Delta.\n",
  "Work/Brief.md": "Brief.\n",
};
const SHOTS = process.env.PIN_SHOTS;

const pins = (page: Page) => page.locator("[data-pinned-id]");
const order = (page: Page) => pins(page).allInnerTexts();
const pinRow = (page: Page, title: string) => pins(page).filter({ hasText: title });
const treeNote = (page: Page, title: string) =>
  page.locator("[data-note-id]").filter({ hasText: title }).first();
const line = (page: Page) => page.locator(".pin-drop-line");
const label = (page: Page) => page.locator(".sidebar-drag-label");
const root = (page: Page) => page.locator("[data-drop-root]");
/** ACCENT.primary: the one teal, the same in Light and Dark. */
const TEAL = "rgb(143, 193, 198)";
const lit = (page: Page) => page.locator("[data-drop-target]");
const toggle = (page: Page) => page.getByTestId("pinned-toggle");
const snapshot = (h: { vault: { list(): string[]; read(rel: string): string } }) =>
  h.vault
    .list()
    .sort()
    .map((f) => (f.endsWith(".md") ? `${f}:${h.vault.read(f)}` : f));

async function pinNotes(page: Page, titles: string[]) {
  for (const title of titles) {
    await treeNote(page, title).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Pin", exact: true }).click();
  }
  await expect(pins(page)).toHaveCount(titles.length);
}

/** Press on a tree row and carry it to a point, left held. */
async function carry(page: Page, from: Locator, to: { x: number; y: number }) {
  const a = (await from.boundingBox())!;
  await page.mouse.move(a.x + 50, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await sleep(80);
}
const box = async (el: Locator) => (await el.boundingBox())!;
/** The gap just above a pin, the gap just under it, or its middle. */
const above = async (el: Locator) => {
  const b = await box(el);
  return { x: b.x + 70, y: b.y + 3 };
};
const below = async (el: Locator) => {
  const b = await box(el);
  return { x: b.x + 70, y: b.y + b.height - 3 };
};

test("a note is pinned where the line shows: before the first, between, after the last; no file changes", async () => {
  const h = await launchApp(FILES);
  try {
    await expandAllFolders(h.page);
    await pinNotes(h.page, ["Alpha", "Beta"]);
    // A pinned note is the open one: its pill stands down while anything is
    // dragged, its ink kept, so the only grey in the sidebar is a destination.
    await h.openNote("Alpha");
    const files = snapshot(h);
    const a0 = await box(pinRow(h.page, "Alpha"));
    const b0 = await box(pinRow(h.page, "Beta"));
    const rootAt = (await box(root(h.page))).y;
    await expect
      .poll(() => pinRow(h.page, "Alpha").evaluate((e) => getComputedStyle(e).backgroundColor))
      .toBe("rgb(236, 236, 236)");

    // Between the two.
    await carry(h.page, treeNote(h.page, "Gamma"), await above(pinRow(h.page, "Beta")));
    await expect(line(h.page)).toHaveCount(1);
    await expect(lit(h.page)).toHaveCount(0);
    // What is carried looks as it always does; nothing in Pinned has moved
    // or been filled, and the tree under it has not moved either.
    await expect(label(h.page)).toBeVisible();
    await expect(label(h.page)).toHaveText("Gamma");
    const a = await box(pinRow(h.page, "Alpha"));
    const b = await box(pinRow(h.page, "Beta"));
    expect([a, b]).toEqual([a0, b0]);
    expect((await box(root(h.page))).y).toBe(rootAt);
    await expect(pins(h.page)).toHaveCount(2);
    await expect
      .poll(() => pinRow(h.page, "Alpha").evaluate((e) => getComputedStyle(e).backgroundColor))
      .toBe("rgba(0, 0, 0, 0)");
    expect(await pinRow(h.page, "Alpha").evaluate((e) => getComputedStyle(e).color)).toBe(
      "rgb(20, 17, 15)",
    );
    // The line: 2px of solid teal in the gap between the rows, inset from
    // their ends, a 6px dot centred on its left end.
    const mark = await box(line(h.page));
    expect(mark.height).toBe(2);
    expect(mark.y + 1).toBeGreaterThan(a.y + a.height - 1);
    expect(mark.y + 1).toBeLessThan(b.y + 1);
    expect(mark.x - a.x).toBe(13);
    expect(a.x + a.width - (mark.x + mark.width)).toBe(13);
    const paint = await line(h.page).evaluate((e) => {
      const dot = getComputedStyle(e, "::before");
      return {
        line: getComputedStyle(e).backgroundColor,
        dot: dot.backgroundColor,
        size: [dot.width, dot.height, dot.left, dot.top, dot.borderRadius],
      };
    });
    expect(paint.line).toBe(TEAL);
    expect(paint.dot).toBe(paint.line);
    expect(paint.size).toEqual(["6px", "6px", "-3px", "-2px", "50%"]);
    if (SHOTS)
      await h.page.screenshot({
        path: `${SHOTS}/pin-line-light.png`,
        clip: { x: 0, y: 0, width: 300, height: 400 },
      });
    await h.page.mouse.up();
    await expect.poll(() => order(h.page)).toEqual(["Alpha", "Gamma", "Beta"]);
    await expect(line(h.page)).toHaveCount(0);

    // Over the heading: before the first.
    const head = await box(toggle(h.page));
    await carry(h.page, treeNote(h.page, "Brief"), { x: head.x + 40, y: head.y + head.height / 2 });
    await expect(line(h.page)).toHaveCount(1);
    await h.page.mouse.up();
    await expect.poll(() => order(h.page)).toEqual(["Brief", "Alpha", "Gamma", "Beta"]);

    // After the last: its lower half, and all the air under it down to the
    // location's row, which is the root and nothing else.
    const last = await box(pinRow(h.page, "Beta"));
    await carry(h.page, treeNote(h.page, "Delta"), { x: last.x + 70, y: last.y + last.height - 6 });
    const end = await box(line(h.page));
    expect(end.y).toBeGreaterThan(last.y + last.height);
    for (const dy of [4, 10, 15]) {
      await h.page.mouse.move(last.x + 70, last.y + last.height + dy);
      await expect(line(h.page)).toHaveCount(1);
      expect((await box(line(h.page))).y).toBe(end.y);
    }
    const rb = await box(root(h.page));
    await h.page.mouse.move(rb.x + 70, rb.y + rb.height / 2);
    await expect(line(h.page)).toHaveCount(0);
    await h.page.mouse.move(last.x + 70, last.y + last.height + 10);
    await expect(line(h.page)).toHaveCount(1);
    await h.page.mouse.up();
    await expect.poll(() => order(h.page)).toEqual(["Brief", "Alpha", "Gamma", "Beta", "Delta"]);

    // Shortcuts only: every file is where it was, with what it held, and no
    // note was opened by a drop.
    await sleep(600);
    expect(snapshot(h)).toEqual(files);
  } finally {
    await h.close();
  }
});

test("an already pinned note is repositioned, never duplicated; beside itself there is no line", async () => {
  const h = await launchApp(FILES);
  try {
    await pinNotes(h.page, ["Alpha", "Beta", "Gamma"]);
    await carry(h.page, treeNote(h.page, "Alpha"), await below(pinRow(h.page, "Gamma")));
    await expect(line(h.page)).toHaveCount(1);
    await h.page.mouse.up();
    await expect.poll(() => order(h.page)).toEqual(["Beta", "Gamma", "Alpha"]);

    // Either side of its own pin changes nothing, so nothing is offered.
    for (const at of [await above(pinRow(h.page, "Gamma")), await below(pinRow(h.page, "Gamma"))]) {
      await carry(h.page, treeNote(h.page, "Gamma"), at);
      await expect(line(h.page)).toHaveCount(0);
      await h.page.mouse.up();
    }
    await sleep(300);
    expect(await order(h.page)).toEqual(["Beta", "Gamma", "Alpha"]);
  } finally {
    await h.close();
  }
});

test("line or fill, never both: crossing between Pinned and the tree, fast too, Escape, and a folder drop that pins nothing", async () => {
  const h = await launchApp(FILES);
  try {
    await pinNotes(h.page, ["Alpha", "Beta"]);
    const files = snapshot(h);
    const work = h.page.locator('[data-folder-path="Work"]');
    const wb = await box(work);
    const onWork = { x: wb.x + 70, y: wb.y + wb.height / 2 };
    const inPins = await above(pinRow(h.page, "Beta"));

    await carry(h.page, treeNote(h.page, "Gamma"), inPins);
    await expect(line(h.page)).toHaveCount(1);
    await expect(lit(h.page)).toHaveCount(0);
    await h.page.mouse.move(onWork.x, onWork.y, { steps: 6 });
    await expect(line(h.page)).toHaveCount(0);
    await expect(lit(h.page)).toHaveCount(1);
    await h.page.mouse.move(inPins.x, inPins.y, { steps: 6 });
    await expect(line(h.page)).toHaveCount(1);
    await expect(lit(h.page)).toHaveCount(0);
    // Back and forth, fast: one outcome showing at every stop, the title carried throughout.
    for (let i = 0; i < 6; i++) {
      await h.page.mouse.move(onWork.x, onWork.y, { steps: 2 });
      await h.page.mouse.move(inPins.x, inPins.y, { steps: 2 });
    }
    await expect(line(h.page)).toHaveCount(1);
    await expect(lit(h.page)).toHaveCount(0);
    await h.page.mouse.move(onWork.x, onWork.y, { steps: 2 });
    await expect(line(h.page)).toHaveCount(0);
    await expect(lit(h.page)).toHaveCount(1);
    await expect(label(h.page)).toBeVisible();
    await h.page.mouse.move(inPins.x, inPins.y, { steps: 2 });
    await h.page.keyboard.press("Escape");
    await expect(line(h.page)).toHaveCount(0);
    await h.page.mouse.up();
    await sleep(400);
    expect(await order(h.page)).toEqual(["Alpha", "Beta"]);
    expect(snapshot(h)).toEqual(files);

    // A folder is never pinned.
    await carry(h.page, work, inPins);
    await expect(line(h.page)).toHaveCount(0);
    await h.page.mouse.up();

    // Through Pinned and on to a folder: the file moves, nothing is pinned.
    await carry(h.page, treeNote(h.page, "Gamma"), inPins);
    await h.page.mouse.move(onWork.x, onWork.y, { steps: 6 });
    await h.page.mouse.up();
    await waitForFile(h.vault.file("Work/Gamma.md"), (c) => c.includes("Gamma."));
    expect(await order(h.page)).toEqual(["Alpha", "Beta"]);
    expect(h.vault.exists("Gamma.md")).toBe(false);
  } finally {
    await h.close();
  }
});

test("closed, Pinned takes no drop; a rest opens it, a cancel closes it again, a pin leaves it open", async () => {
  const h = await launchApp(FILES);
  try {
    await pinNotes(h.page, ["Alpha", "Beta"]);
    await toggle(h.page).click();
    await expect(pins(h.page)).toHaveCount(0);
    const head = await box(toggle(h.page));
    const onHead = { x: head.x + 40, y: head.y + head.height / 2 };

    // An immediate release on the closed heading pins nothing.
    await carry(h.page, treeNote(h.page, "Gamma"), onHead);
    await expect(line(h.page)).toHaveCount(0);
    await h.page.mouse.up();
    await expect(toggle(h.page)).toHaveAttribute("aria-expanded", "false");

    // A rest opens it; Escape closes it again.
    await carry(h.page, treeNote(h.page, "Gamma"), onHead);
    await sleep(250);
    await expect(toggle(h.page)).toHaveAttribute("aria-expanded", "false");
    await expect(toggle(h.page)).toHaveAttribute("aria-expanded", "true", { timeout: 1500 });
    await expect(line(h.page)).toHaveCount(1);
    await h.page.keyboard.press("Escape");
    await h.page.mouse.up();
    await expect(toggle(h.page)).toHaveAttribute("aria-expanded", "false");

    // Rested on, then pinned: it stays open, the pin in it.
    await carry(h.page, treeNote(h.page, "Gamma"), onHead);
    await expect(toggle(h.page)).toHaveAttribute("aria-expanded", "true", { timeout: 1500 });
    await expect(line(h.page)).toHaveCount(1);
    await h.page.mouse.up();
    await expect.poll(() => order(h.page)).toEqual(["Gamma", "Alpha", "Beta"]);
    await expect(toggle(h.page)).toHaveAttribute("aria-expanded", "true");
  } finally {
    await h.close();
  }
});

test("at a larger interface size the line still lies in the gap, in Dark too", async () => {
  const h = await launchApp(FILES);
  try {
    await pinNotes(h.page, ["Alpha", "Beta"]);
    await h.page.keyboard.press(isMac ? "Meta+," : "Control+,");
    await chooseTheme(h.page, "Dark");
    await h.page.keyboard.press("Escape");
    await expect(h.page.getByTestId("theme-choice")).toHaveCount(0);
    for (let i = 0; i < 2; i++) await h.page.keyboard.press(isMac ? "Meta+=" : "Control+=");
    await expect
      .poll(() => h.page.evaluate(() => (document.documentElement as any).currentCSSZoom))
      .toBeGreaterThan(1.1);
    await sleep(400);
    await carry(h.page, treeNote(h.page, "Gamma"), await above(pinRow(h.page, "Beta")));
    const zoom = await h.page.evaluate(() => (document.documentElement as any).currentCSSZoom);
    const mark = await box(line(h.page));
    const a = await box(pinRow(h.page, "Alpha"));
    const b = await box(pinRow(h.page, "Beta"));
    expect(mark.y + mark.height / 2).toBeGreaterThan(a.y + a.height - 1);
    expect(mark.y + mark.height / 2).toBeLessThan(b.y + 1);
    expect(Math.abs(mark.x - a.x - 13 * zoom)).toBeLessThan(1);
    expect(Math.abs(a.x + a.width - (mark.x + mark.width) - 13 * zoom)).toBeLessThan(1);
    expect(await line(h.page).evaluate((e) => getComputedStyle(e).backgroundColor)).toBe(TEAL);
    // The label is at the pointer, not adrift of it.
    const carried = await box(label(h.page));
    const at = await above(pinRow(h.page, "Beta"));
    expect(carried.x - at.x).toBeGreaterThan(5);
    expect(carried.x - at.x).toBeLessThan(40);
    if (SHOTS)
      await h.page.screenshot({
        path: `${SHOTS}/pin-line-dark-scaled.png`,
        clip: { x: 0, y: 0, width: 380, height: 460 },
      });
    await h.page.mouse.up();
    await expect.poll(() => order(h.page)).toEqual(["Alpha", "Gamma", "Beta"]);
  } finally {
    await h.close();
  }
});

/**
 * A settle is over in 150 ms, less than a slow machine takes to answer after
 * the release, so each is recorded as it starts: the pin that moves, and where
 * every pin is drawn at that moment.
 */
type Settle = { pin: string; tops: Record<string, number> };

async function recordSettles(page: Page) {
  await page.evaluate(() => {
    const seen: Settle[] = [];
    Object.assign(window, { __settles: seen });
    const nameOf = (el: Element) => (el as HTMLElement).innerText.trim();
    const real = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      const animation = real.call(this, frames, options);
      if (this.matches("[data-pinned-id]")) {
        const all = [...document.querySelectorAll("[data-pinned-id]")];
        const tops = all.map((el) => [nameOf(el), el.getBoundingClientRect().y]);
        seen.push({ pin: nameOf(this), tops: Object.fromEntries(tops) });
      }
      return animation;
    };
  });
}
/** The settles started since last asked. */
const settles = (page: Page) =>
  page.evaluate(() => (window as unknown as { __settles: Settle[] }).__settles.splice(0));

test("with motion on, a new pin opens its own room and the rows settle; nothing moved before the release", async () => {
  const h = await launchApp(FILES, { motion: true });
  try {
    await pinNotes(h.page, ["Alpha", "Beta"]);
    const rootAt = (await box(root(h.page))).y;
    const b = await box(pinRow(h.page, "Beta"));
    const a = await box(pinRow(h.page, "Alpha"));
    const pitch = b.y - a.y;
    await recordSettles(h.page);
    await carry(h.page, treeNote(h.page, "Gamma"), await above(pinRow(h.page, "Beta")));
    await sleep(250);
    expect((await box(root(h.page))).y).toBe(rootAt);
    expect((await box(pinRow(h.page, "Beta"))).y).toBe(b.y);
    expect(await settles(h.page)).toEqual([]);
    await h.page.mouse.up();
    // The new row alone moves, growing from nothing: Beta starts from its old place.
    const [grown, ...others] = await settles(h.page);
    expect(others).toEqual([]);
    expect(grown.pin).toBe("Gamma");
    expect(Math.abs(grown.tops.Beta - b.y)).toBeLessThan(1);
    await expect.poll(async () => (await box(pinRow(h.page, "Beta"))).y).toBe(b.y + pitch);
    await expect.poll(async () => (await box(root(h.page))).y).toBe(rootAt + pitch);
    expect(await order(h.page)).toEqual(["Alpha", "Gamma", "Beta"]);

    // An existing pin moved from the tree: the rows travel, none is made.
    await carry(h.page, treeNote(h.page, "Beta"), await above(pinRow(h.page, "Alpha")));
    await h.page.mouse.up();
    expect(await order(h.page)).toEqual(["Beta", "Alpha", "Gamma"]);
    const travelled = await settles(h.page);
    expect(travelled.map((s) => s.pin)).toEqual(["Beta", "Alpha", "Gamma"]);
    // Each starts from where it was: Alpha, Gamma, Beta, a row apart.
    const was = { Alpha: a.y, Gamma: b.y, Beta: b.y + pitch };
    for (const { pin, tops } of travelled)
      expect(Math.abs(tops[pin] - was[pin as keyof typeof was])).toBeLessThan(1);
    await expect.poll(async () => (await box(root(h.page))).y).toBe(rootAt + pitch);
  } finally {
    await h.close();
  }
});
