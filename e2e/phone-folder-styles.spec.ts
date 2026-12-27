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
  // Every choice is a finger's size, eight and six to a row, none cut off.
  const cells = await sheet(page)
    .getByRole("radio")
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
  expect(cells).toHaveLength(32);
  for (const c of cells) {
    expect(c.height).toBeGreaterThanOrEqual(40);
    expect(c.width).toBeGreaterThanOrEqual(40);
    expect(c.right).toBeLessThanOrEqual(412);
  }
  expect(new Set(cells.slice(0, 8).map((c) => c.top)).size).toBe(1);
  expect(new Set(cells.slice(8).map((c) => c.top)).size).toBe(4);

  // The row it is about stays lit above it.
  await expect(row(page, "Work")).toHaveClass(/is-held/);
  // What shows a choice's state is a square, whatever its cell's shape.
  const squares = await sheet(page)
    .locator(".folder-style-tile")
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
  for (const s of squares) expect([Math.round(s.width), Math.round(s.height)]).toEqual([44, 44]);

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
