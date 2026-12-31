import { expect, type Page, test } from "@playwright/test";
import { fakeDropbox, openPhone, PHONE } from "./phoneApp";

// A notice that waits for its × while the note is being written: it stands
// above the formatting bar, never on its buttons. The browser has no keyboard,
// so a shorter window stands in for it, which is how the app reads one.

test.use(PHONE);

const bar = (page: Page) => page.getByTestId("phone-key-bar");
const notice = (page: Page) => page.getByRole("alert").filter({ hasText: "Dropbox is full" });

/**
 * Opens a note on a phone whose Dropbox has no room, the caret in its last
 * line and the keyboard up. The function it gives lets the first send be refused.
 */
async function writeWithFullDropbox(page: Page, scale: number, text: string, up: number) {
  await page.addInitScript((s) => {
    localStorage.setItem("boojy-ui-scale-phone-rebased", "1");
    localStorage.setItem("boojy-ui-scale", String(s));
  }, scale);
  await fakeDropbox(page);
  let refuse = () => {};
  const writing = new Promise<void>((resolve) => (refuse = resolve));
  await page.route(/dropboxapi\.com\/2\/files\/upload/, async (route) => {
    await writing;
    await route.fulfill({
      status: 409,
      headers: { "access-control-allow-origin": "*" },
      json: { error_summary: "path/insufficient_space/..", error: { ".tag": "path" } },
    });
  });
  await openPhone(page, { "List.md": `${text}\n` }, [], {
    "state/binding.json": { folder: "Personal", accountId: "dbid:alex" },
    "state/dropbox.json": { refreshToken: "made-up", accountId: "dbid:alex" },
  });
  await page.locator('.sidebar-scroll [role="treeitem"]', { hasText: "List" }).tap();
  await page.locator("[data-block-id]").last().tap();
  await page.setViewportSize({ width: page.viewportSize()!.width, height: up });
  await expect(bar(page)).toBeVisible();
  return refuse;
}

for (const [width, height, up, scale] of [
  [412, 800, 480, 100],
  [412, 800, 480, 200],
  [360, 740, 440, 200],
]) {
  test.describe(`${width} wide at ${scale}%`, () => {
    test.use({ viewport: { width, height }, actionTimeout: 5_000 });

    test("a notice stands clear of the formatting bar, and can be put away", async ({ page }) => {
      const refuse = await writeWithFullDropbox(page, scale, "Milk and bread", up);
      refuse();
      await expect(notice(page)).toBeVisible({ timeout: 15_000 });
      const dismiss = notice(page).getByRole("button", { name: "Dismiss" });
      const clear = async () => {
        const [n, b] = [await notice(page).boundingBox(), await bar(page).boundingBox()];
        return n!.y >= 0 && n!.y + n!.height <= b!.y;
      };
      await expect.poll(clear).toBe(true);
      await expect(dismiss).toBeInViewport({ ratio: 1 });
      // The bar's buttons take the finger.
      await bar(page).getByRole("button", { name: "Lists" }).tap();
      await expect(bar(page).getByRole("button", { name: "Bullet list" })).toBeVisible();

      // The keyboard away, the notice goes back down to the foot of the note.
      await page.setViewportSize({ width, height });
      await expect(bar(page)).toHaveCount(0);
      const foot = async () => {
        const n = (await notice(page).boundingBox())!;
        return height - n.y - n.height;
      };
      await expect.poll(foot).toBeLessThan(24 * 1.1 * (scale / 100) + 1);
      expect(await foot()).toBeGreaterThan(0);
      await expect(dismiss).toBeInViewport({ ratio: 1 });
      await dismiss.tap();
      await expect(notice(page)).toHaveCount(0);
    });
  });
}
