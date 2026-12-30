import { expect, type Locator, type Page, test } from "@playwright/test";
import { finger, openPhone, PHONE, vaultFileOnPhone } from "./phoneApp";

// A to-do's box on the phone takes a tap from round it, as far as its own
// line goes: never its neighbour's, and never one meant for the words.

test.use(PHONE);

const NOTE = `- [ ] One
- [ ] Two
  - [ ] Nested
- [ ] A long one whose words run on past the end of the line and take a second and a third
- [ ] Last

After
`;
/** The screen's pixels to one of the app's, at 100%. */
const DRAWN = 1.1;

const rows = (page: Page) => page.locator('[data-editor] > [data-block-type="checkbox"]');
const box = async (at: Locator) => (await at.boundingBox())!;
const drawn = (page: Page, i: number) => box(rows(page).nth(i).locator(".checkbox-box"));
const words = (page: Page, i: number) => box(rows(page).nth(i).locator(".checkbox-hit + span"));
const ticked = (page: Page) =>
  rows(page)
    .getByRole("checkbox")
    .evaluateAll((els) => els.flatMap((el, i) => (el.ariaChecked === "true" ? [i] : [])));

async function openList(page: Page) {
  await openPhone(page, { "List.md": NOTE });
  await page.locator('.sidebar-scroll [role="treeitem"]', { hasText: "List" }).tap();
  await expect(rows(page)).toHaveCount(5);
}

// A fingertip's size matters: Chromium moves a tap to the target it covers most.
for (const [i, name] of [
  [0, "the first"],
  [1, "one between two"],
  [2, "a nested one"],
  [4, "the last"],
] as const) {
  for (const radius of [1, 16]) {
    test(`a tap near the edges round the box ticks ${name} alone (finger ${radius})`, async ({
      page,
    }) => {
      await openList(page);
      const cdp = await page.context().newCDPSession(page);
      const row = await box(rows(page).nth(i));
      const b = await drawn(page, i);
      const [top, bottom] = [row.y + 1.5, row.y + row.height - 1.5];
      const [left, middle] = [b.x - 18, b.x + b.width / 2];
      let on = false;
      for (const [x, y] of [
        [middle, top],
        [middle, bottom],
        [left, top],
        [left, b.y + b.height / 2],
        [left, bottom],
        [b.x + b.width + 3, b.y + b.height / 2],
      ]) {
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [{ x, y, radiusX: radius, radiusY: radius }],
        });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        on = !on;
        await expect.poll(() => ticked(page), `at ${x},${y}`).toEqual(on ? [i] : []);
        // Past a double-tap's time.
        await page.waitForTimeout(360);
      }
      // No words selected.
      expect(await page.evaluate(() => getSelection()?.toString())).toBe("");
    });
  }
}

test("a tick from beside the box is saved in the file", async ({ page }) => {
  await openList(page);
  const b = await drawn(page, 1);
  await page.touchscreen.tap(b.x - 10, b.y + 8);
  await expect
    .poll(() => vaultFileOnPhone(page, "List.md"))
    .toBe(NOTE.replace("- [ ] Two", "- [x] Two"));
});

test("a tap at the first letter puts the caret there and ticks nothing", async ({ page }) => {
  await openList(page);
  for (const i of [0, 1, 2]) {
    const w = await words(page, i);
    // On the letter's own edge, and in the air just before it.
    for (const x of [w.x + 1, w.x - 2]) {
      await page.touchscreen.tap(x, w.y + w.height / 2);
      await expect
        .poll(() =>
          page.evaluate(() => {
            const sel = getSelection();
            const at = sel?.anchorNode;
            const el = at instanceof Element ? at : at?.parentElement;
            return [
              el?.closest("[data-block-id]")?.textContent?.replaceAll("\u200B", ""),
              sel?.anchorOffset,
            ];
          }),
        )
        .toEqual([["One", "Two", "Nested"][i], 0]);
      await page.waitForTimeout(400);
    }
  }
  expect(await ticked(page)).toEqual([]);
});

test("a wrapped to-do takes the tap beside its first line only", async ({ page }) => {
  await openList(page);
  const w = await words(page, 3);
  const b = await drawn(page, 3);
  expect(w.height).toBeGreaterThan(24 * DRAWN * 1.9);
  await page.touchscreen.tap(b.x + b.width / 2, w.y + w.height - 6);
  await page.waitForTimeout(400);
  expect(await ticked(page)).toEqual([]);
  await page.touchscreen.tap(b.x - 15, b.y + 4);
  await expect.poll(() => ticked(page)).toEqual([3]);
});

test("a hold beside the box still grabs the block, and ticks nothing", async ({ page }) => {
  await openList(page);
  const f = finger(await page.context().newCDPSession(page));
  const b = await drawn(page, 1);
  await f.down(b.x - 12, b.y + b.height / 2);
  await page.waitForTimeout(500);
  await f.up();
  await expect(page.getByRole("menu", { name: "Block options" })).toBeVisible();
  expect(await ticked(page)).toEqual([]);
});

test("the box and the words stand where they did, and lines stay as close", async ({ page }) => {
  await openList(page);
  const [one, two, nested] = [await drawn(page, 0), await drawn(page, 1), await drawn(page, 2)];
  expect(one.width).toBeCloseTo(16 * DRAWN, 1);
  expect(two.y - one.y).toBeCloseTo(29 * DRAWN, 0);
  expect(one.x - (await box(rows(page).nth(0))).x).toBeCloseTo(0, 1);
  expect(nested.x - two.x).toBeCloseTo(24 * DRAWN, 1);
  expect((await words(page, 0)).x - one.x).toBeCloseTo(24 * DRAWN, 1);
});

// Android brings its keyboard up after any tap that ends with an editable
// focused, whoever focused it. The browser has no keyboard, so its two signs
// stand in: what holds focus, and the window's height (the app's own reading).

const STACK = "- [ ] Bread\n- [ ] Apples\n- [ ] Coffee\n- [ ] \n  - [ ] Nested\n";

const keyboard = (page: Page, up: boolean) =>
  page.setViewportSize({ width: PHONE.viewport.width, height: up ? 480 : 800 });
const noteFocused = (page: Page) =>
  page.evaluate(() => !!document.activeElement?.closest("[data-editor]"));
/** Everything that took focus in the note since `watchFocus`, even for a moment. */
const watchFocus = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __focused: number };
    w.__focused = 0;
    document.addEventListener("focusin", (e) => {
      if ((e.target as Element).closest("[data-editor]")) w.__focused++;
    });
  });
const timesFocused = (page: Page) =>
  page.evaluate(() => (window as unknown as { __focused: number }).__focused);
const keyBar = (page: Page) => page.getByRole("toolbar", { name: "Formatting" });
const openRow = (page: Page) =>
  page.locator('.sidebar-scroll [role="treeitem"]', { hasText: "Stack" }).tap();

async function openStack(page: Page) {
  await openPhone(page, { "Stack.md": STACK });
  await openRow(page);
  await expect(rows(page)).toHaveCount(5);
}

/** Ticks and unticks every row, on the box and near the screen's left edge. */
async function tickAll(page: Page) {
  for (const i of [2, 2, 0, 1, 3, 4, 0, 1, 3, 4]) {
    const was = await ticked(page);
    const b = await drawn(page, i);
    const x = was.includes(i) ? b.x - 18 : b.x + b.width / 2;
    await page.touchscreen.tap(x, b.y + b.height / 2);
    const now = was.includes(i) ? was.filter((n) => n !== i) : [...was, i].sort();
    await expect.poll(() => ticked(page)).toEqual(now);
    // The caret rescue ran a frame after the tap.
    await page.waitForTimeout(100);
    expect(await ticked(page)).toEqual(now);
    expect(await noteFocused(page), `row ${i}`).toBe(false);
  }
}

test("ticking while reading never focuses the note, whichever row", async ({ page }) => {
  await openStack(page);
  await watchFocus(page);
  await tickAll(page);
  expect(await timesFocused(page)).toBe(0);
  await expect(keyBar(page)).toHaveCount(0);
});

test("ticking after the keyboard was put away lets go of the note, here and reopened", async ({
  page,
}) => {
  await openStack(page);
  // Write in the empty to-do and empty it again, then Android's Back: the
  // keyboard goes and the note keeps its focus.
  const empty = await words(page, 3);
  await page.touchscreen.tap(empty.x + 4, empty.y + empty.height / 2);
  await keyboard(page, true);
  await page.keyboard.type("x");
  await page.keyboard.press("Backspace");
  await keyboard(page, false);
  expect(await noteFocused(page)).toBe(true);
  await tickAll(page);

  // Home by Android's Back, and in again.
  await page.evaluate(() =>
    (window as unknown as { __phone: { tell: (event: string) => void } }).__phone.tell(
      "backButton",
    ),
  );
  await openRow(page);
  await expect(rows(page)).toHaveCount(5);
  await tickAll(page);
});

test("ticking while writing keeps the caret and the keyboard, and undo and the file are right", async ({
  page,
}) => {
  await openStack(page);
  const w = await words(page, 1);
  await page.touchscreen.tap(w.x + w.width - 1, w.y + w.height / 2);
  await keyboard(page, true);
  await expect(keyBar(page)).toBeVisible();
  await page.keyboard.type(" red");

  await watchFocus(page);
  for (const i of [1, 2]) {
    const b = await drawn(page, i);
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    await expect.poll(() => ticked(page)).toEqual(i === 1 ? [1] : [1, 2]);
    await page.waitForTimeout(100);
    expect(await noteFocused(page)).toBe(true);
  }
  // Never let go and taken back: that would shut the keyboard and open it.
  expect(await timesFocused(page)).toBe(0);
  await expect(keyBar(page)).toBeVisible();
  await page.keyboard.type("!");
  await expect
    .poll(() => vaultFileOnPhone(page, "Stack.md"))
    .toBe(
      STACK.replace("- [ ] Apples", "- [x] Apples red!").replace("- [ ] Coffee", "- [x] Coffee"),
    );

  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => ticked(page)).toEqual([1]);
  await expect
    .poll(() => vaultFileOnPhone(page, "Stack.md"))
    .toBe(STACK.replace("- [ ] Apples", "- [x] Apples red"));
});

test("the words still take the caret after a tick closed the note's focus", async ({ page }) => {
  await openStack(page);
  const b = await drawn(page, 0);
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  await expect.poll(() => ticked(page)).toEqual([0]);
  expect(await noteFocused(page)).toBe(false);
  await page.waitForTimeout(400);
  const w = await words(page, 2);
  await page.touchscreen.tap(w.x + 1, w.y + w.height / 2);
  await expect.poll(() => noteFocused(page)).toBe(true);
  await page.keyboard.type("Hot ");
  await expect
    .poll(() => vaultFileOnPhone(page, "Stack.md"))
    .toBe(STACK.replace("- [ ] Bread", "- [x] Bread").replace("Coffee", "Hot Coffee"));
});

// The note's name is a field of its own, outside the editor. #609 draws two.
const LONG =
  "A shopping list whose name runs on over a good many lines of the phone's top row ".repeat(2);
for (const [name, what] of [
  ["Stack", "a short name"],
  [LONG.trim(), "a name that folds up as it loses focus"],
] as const) {
  test(`ticking after the keyboard was put away from ${what} lets go of it, one toggle a tap`, async ({
    page,
  }) => {
    await openPhone(page, { [`${name}.md`]: STACK });
    await page.locator('.sidebar-scroll [role="treeitem"]').first().tap();
    await expect(rows(page)).toHaveCount(5);
    const names = page.getByRole("textbox", { name: "Note title" });
    await expect(names.first()).toBeVisible();
    for (let n = 0; n < (await names.count()); n++) {
      for (const i of [0, 2]) {
        await names.nth(n).tap();
        await keyboard(page, true);
        await keyboard(page, false);
        await expect(names.nth(n)).toBeFocused();
        const was = await ticked(page);
        const b = await drawn(page, i);
        await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
        await page.waitForTimeout(400);
        expect(await ticked(page)).toEqual(
          was.includes(i) ? was.filter((t) => t !== i) : [...was, i].sort(),
        );
        expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("BODY");
      }
    }
  });
}

test("ticking while naming the note keeps the caret in the name", async ({ page }) => {
  await openStack(page);
  const name = page.getByRole("textbox", { name: "Note title" }).first();
  await name.tap();
  await keyboard(page, true);
  const b = await drawn(page, 1);
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  await expect.poll(() => ticked(page)).toEqual([1]);
  await page.waitForTimeout(100);
  await expect(name).toBeFocused();
});
