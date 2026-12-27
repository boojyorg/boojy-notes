import { expect, type Page, test } from "@playwright/test";
import { finger, openPhone, PHONE, vaultFileOnPhone } from "./phoneApp";

// A folder's icon and colour on Android: from the held row's menu, a sheet at
// the screen's foot, kept in the vault's own file (the desktop's, by the same rules).

test.use(PHONE);

const FILES = { "Plan.md": "Plan.\n", "Work/Brief.md": "Brief.\n" };
const row = (page: Page, path: string) =>
  page.locator(`.sidebar-scroll [data-folder-path="${path}"]`);
const sheet = (page: Page) => page.getByTestId("folder-style-picker");
const styles = async (page: Page) =>
  JSON.parse((await vaultFileOnPhone(page, ".boojy/folders.json")) ?? "{}").folders;

async function openSheet(page: Page, path: string) {
  const f = finger(await page.context().newCDPSession(page));
  const b = (await row(page, path).boundingBox())!;
  await f.down(b.x + 90, b.y + b.height / 2);
  await page.waitForTimeout(500);
  await f.up();
  await page.getByRole("menuitem", { name: "Icon and colour" }).tap();
  await expect(sheet(page)).toBeVisible();
}

test("a held folder's menu opens a sheet; both choices are applied at once and kept", async ({
  page,
}) => {
  await openPhone(page, FILES, ["Plan.md"]);
  await openSheet(page, "Work");
  const box = (await sheet(page).boundingBox())!;
  expect(Math.round(box.x)).toBe(0);
  expect(Math.round(box.width)).toBe(412);
  expect(Math.round(box.y + box.height)).toBe(800);
  // The row it is about stays lit above it.
  await expect(row(page, "Work")).toHaveClass(/is-held/);
  await sheet(page).getByRole("radio", { name: "Green" }).tap();
  await sheet(page).getByRole("radio", { name: "Leaf" }).tap();
  await expect.poll(() => styles(page)).toEqual({ Work: { icon: "leaf", colour: "green" } });
  await expect(page.getByTestId("chrome-tooltip")).toHaveCount(0);
  await expect(row(page, "Work").locator("svg").first()).toHaveClass(/lucide-leaf/);

  // A tap above closes it, and opens nothing under the finger.
  await page.touchscreen.tap(200, 60);
  await expect(sheet(page)).toHaveCount(0);
  await expect(row(page, "Work")).not.toHaveClass(/is-held/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The folder still opens on a tap.
  await row(page, "Work").tap();
  await expect(row(page, "Work")).toHaveAttribute("aria-expanded", "true");
  expect(JSON.parse((await vaultFileOnPhone(page, ".boojy/pinned.json")) ?? "{}").pinned).toEqual([
    "Plan.md",
  ]);
});

test("Android's Back closes the sheet alone", async ({ page }) => {
  await openPhone(page, FILES);
  await openSheet(page, "Work");
  await page.evaluate(() =>
    (window as unknown as { __phone: { tell: (event: string) => void } }).__phone.tell(
      "backButton",
    ),
  );
  await expect(sheet(page)).toHaveCount(0);
  await expect(row(page, "Work")).toBeVisible();
});

// Eight across wherever that leaves a finger's room; the icons six to a row on
// a narrower screen or at a larger interface size. Nothing touches or is cut off.
for (const [width, scale, across] of [
  [412, 100, 8],
  [360, 100, 8],
  [320, 100, 6],
  [412, 150, 6],
  [360, 200, 6],
] as const) {
  test.describe(`${width} wide at ${scale}%`, () => {
    test.use({ viewport: { width, height: 800 } });
    test(`the icons are ${across} to a row, evenly spaced`, async ({ page }) => {
      await page.addInitScript((s) => {
        localStorage.setItem("boojy-ui-scale-phone-rebased", "1");
        localStorage.setItem("boojy-ui-scale", String(s));
      }, scale);
      await openPhone(page, FILES);
      await openSheet(page, "Work");
      const rects = (selector: string) =>
        sheet(page)
          .locator(selector)
          .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
      const cells = await rects("[role='radio']");
      const tiles = await rects(".folder-style-tile");
      const drawn = await rects(".folder-style-tile > *");
      expect(cells).toHaveLength(32);
      const gap = 4 * 1.1 * (scale / 100);
      for (const [i, c] of cells.entries()) {
        expect(c.left).toBeGreaterThanOrEqual(0);
        expect(c.right).toBeLessThanOrEqual(width);
        expect(c.height).toBeGreaterThanOrEqual(39.9);
        expect(c.width).toBeGreaterThanOrEqual(width === 320 ? 38 : 40);
        const t = tiles[i];
        expect(Math.abs(t.width - t.height)).toBeLessThan(1);
        // The glyph or the dot stays clear of its tile's edge.
        expect(drawn[i].width).toBeLessThan(t.width * 0.75);
        const [at, n] = i < 8 ? [i, 8] : [i - 8, across];
        if (at % n) expect(Math.abs(t.left - tiles[i - 1].right - gap)).toBeLessThan(1);
        if (at >= n) expect(Math.abs(t.top - tiles[i - n].bottom - gap)).toBeLessThan(1);
      }
      expect(new Set(cells.slice(8).map((c) => Math.round(c.top))).size).toBe(24 / across);
      const box = (await sheet(page).boundingBox())!;
      expect(box.y).toBeGreaterThan(0);
      expect(Math.round(box.y + box.height)).toBe(800);
    });
  });
}

test.describe("a phone on its side", () => {
  test.use({ viewport: { width: 800, height: 360 } });
  test("at a large interface size the sheet stays on the screen and scrolls to its last icon", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem("boojy-ui-scale-phone-rebased", "1");
      localStorage.setItem("boojy-ui-scale", "150");
    });
    await openPhone(page, FILES);
    await row(page, "Work").scrollIntoViewIfNeeded();
    await openSheet(page, "Work");
    const box = (await sheet(page).boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(Math.round(box.y + box.height)).toBe(360);
    await sheet(page).getByRole("radio", { name: "Gift" }).tap();
    await expect.poll(() => styles(page)).toEqual({ Work: { icon: "gift" } });
  });
});
