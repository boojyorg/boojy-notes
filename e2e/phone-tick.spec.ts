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
