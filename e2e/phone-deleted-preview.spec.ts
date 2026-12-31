import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  finger,
  notesOnPhone,
  openPhone,
  PHONE,
  pickedFolder,
  pinsOnPhone,
  vaultFileOnPhone,
} from "./phoneApp";

// Looking at a deleted note (B) while another note (A) is still the open one
// behind it: nothing on the screen may act on A. The real Android app over a
// stand-in disk, so every outcome is read from its files.

test.use(PHONE);

/** Past HOLD_MS. */
const HOLD = 500;
/** Past the write debounce. */
const SETTLE = 1300;

const HOLIDAY = "Flights booked.\n\n- [ ] Pack\n";
// Spellings the app would not write itself: a restore moves the bytes.
const MARKET = "Market\n======\n\n*  eggs\n*  milk\n\n\n- [x] bread  \nlast line, no newline";
const FILES = {
  "Holiday.md": HOLIDAY,
  "Errands/Market list.md": MARKET,
  "Errands/Bank.md": "Bank.\n",
};

const row = (page: Page, title: string) =>
  page.locator(".sidebar-scroll [role='tree'] [data-note-id]").filter({ hasText: title });
const bin = (page: Page) => page.getByRole("dialog", { name: "Recently Deleted" });
const shown = (page: Page) => page.locator("[data-deleted-title]");
const bar = (page: Page) => page.getByRole("region", { name: "Deleted note" });
const restore = (page: Page) => bar(page).getByRole("button", { name: "Restore", exact: true });
const more = (page: Page) => page.getByRole("button", { name: "Deleted note actions" });
const back = (page: Page) => page.getByRole("button", { name: "Back to notes" });

/** A opened and left for Home, B deleted by a hold, then looked at from the bin. */
async function lookAtDeleted(page: Page) {
  await row(page, "Holiday").tap();
  await expect(page.locator("[data-title]").first()).toHaveText("Holiday");
  await back(page).tap();
  await page.locator('.sidebar-scroll [data-folder-path="Errands"]').tap();
  const b = (await row(page, "Market list").boundingBox())!;
  const f = finger(await page.context().newCDPSession(page));
  await f.down(b.x + 90, b.y + b.height / 2);
  await page.waitForTimeout(HOLD);
  await f.up();
  await page.getByRole("menuitem", { name: "Delete", exact: true }).tap();
  await expect.poll(() => notesOnPhone(page)).toEqual(["Errands/Bank.md", "Holiday.md"]);
  await openBin(page);
  // On the name: at a large size the row's middle is its Restore.
  await bin(page)
    .getByRole("option", { name: /Market list/ })
    .tap({ position: { x: 24, y: 20 } });
  await expect(shown(page)).toHaveText("Market list");
}

async function openBin(page: Page) {
  await page.getByTestId("home-more").tap();
  await page.getByRole("menuitem", { name: "Recently Deleted" }).tap();
}

async function holidayUntouched(page: Page) {
  await page.waitForTimeout(SETTLE);
  expect(await vaultFileOnPhone(page, "Holiday.md")).toBe(HOLIDAY);
  expect(await pinsOnPhone(page)).toEqual([]);
}

test("the preview says the note is deleted, and its ··· holds that note's actions alone", async ({
  page,
}) => {
  await openPhone(page, FILES);
  await lookAtDeleted(page);
  // The open note's own menu is not on the screen, whatever it is called.
  await expect(page.locator("button[aria-label='Note actions']")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "App options" })).toHaveCount(0);
  await expect(bar(page)).toContainText("This note is deleted");
  await expect(restore(page)).toBeVisible();
  await more(page).tap();
  await expect(page.getByRole("menuitem")).toHaveText([
    "Restore note",
    "Delete permanently",
    "Close",
  ]);
  await page.getByRole("menuitem", { name: "Close" }).tap();
  await expect(shown(page)).toHaveCount(0);
  await expect(bin(page)).toBeVisible();
  await holidayUntouched(page);
});

test("Restore puts the note back in its folder, byte for byte, and opens it", async ({ page }) => {
  await openPhone(page, FILES);
  await lookAtDeleted(page);
  await restore(page).tap();
  await expect(page.locator("[data-title]").first()).toHaveText("Market list");
  await expect(bar(page)).toHaveCount(0);
  // The menu is the restored note's own again.
  await expect(page.locator("button[aria-label='Note actions']")).toBeVisible();
  await holidayUntouched(page);
  expect(await vaultFileOnPhone(page, "Errands/Market list.md")).toBe(MARKET);
  expect(await notesOnPhone(page)).toEqual([
    "Errands/Bank.md",
    "Errands/Market list.md",
    "Holiday.md",
  ]);
});

test("commands sent while the preview is up reach no note", async ({ page }) => {
  await openPhone(page, FILES);
  // Something of Holiday's to undo.
  await row(page, "Holiday").tap();
  await page.locator("[data-editor] [data-block-id]").first().tap();
  await page.keyboard.type("Zed ");
  const typed = await expect
    .poll(() => vaultFileOnPhone(page, "Holiday.md"))
    .toContain("Zed ")
    .then(() => vaultFileOnPhone(page, "Holiday.md"));
  await back(page).tap();
  await lookAtDeleted(page);
  for (const key of ["Control+z", "Control+Shift+p", "Control+Shift+d", "Control+/"])
    await page.keyboard.press(key);
  await page.waitForTimeout(SETTLE);
  expect(await vaultFileOnPhone(page, "Holiday.md")).toBe(typed);
  expect(await pinsOnPhone(page)).toEqual([]);
  expect(await notesOnPhone(page)).toEqual(["Errands/Bank.md", "Holiday.md"]);
  await expect(shown(page)).toHaveText("Market list");
});

test("Delete permanently asks, and Cancel keeps the note", async ({ page }) => {
  await openPhone(page, FILES);
  await lookAtDeleted(page);
  const ask = page.getByRole("alertdialog");
  const purge = async () => {
    await more(page).tap();
    await page.getByRole("menuitem", { name: "Delete permanently" }).tap();
    await expect(ask).toContainText("Market list");
  };
  await purge();
  await ask.getByRole("button", { name: "Cancel" }).tap();
  await expect(shown(page)).toHaveText("Market list");
  await purge();
  await ask.getByRole("button", { name: "Delete", exact: true }).tap();
  await expect(shown(page)).toHaveCount(0);
  await expect(bin(page)).toBeVisible();
  await expect(bin(page).getByRole("option")).toHaveCount(0);
  await holidayUntouched(page);
});

test("‹ goes back to Home and the list, with nothing restored", async ({ page }) => {
  await openPhone(page, FILES);
  await lookAtDeleted(page);
  await back(page).tap();
  await expect(bin(page)).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
  await holidayUntouched(page);
  expect(await notesOnPhone(page)).toEqual(["Errands/Bank.md", "Holiday.md"]);
});

test("with no note opened first, Restore works from a folder the user picked too", async ({
  page,
}) => {
  await openPhone(page, {}, [], {}, { folder: { "Market list.md": MARKET } });
  const b = (await row(page, "Market list").boundingBox())!;
  const f = finger(await page.context().newCDPSession(page));
  await f.down(b.x + 90, b.y + b.height / 2);
  await page.waitForTimeout(HOLD);
  await f.up();
  await page.getByRole("menuitem", { name: "Delete", exact: true }).tap();
  await openBin(page);
  // On the name: at a large size the row's middle is its Restore.
  await bin(page)
    .getByRole("option", { name: /Market list/ })
    .tap({ position: { x: 24, y: 20 } });
  await expect(page.getByRole("button", { name: "App options" })).toHaveCount(0);
  await restore(page).tap();
  await expect(page.locator("[data-title]").first()).toHaveText("Market list");
  await page.waitForTimeout(SETTLE);
  expect(await pickedFolder(page)).toEqual({ "Market list.md": MARKET });
});

for (const [width, height, scale] of [
  [360, 740, 100],
  [360, 740, 200],
  [412, 800, 200],
]) {
  test.describe(`${width} wide at ${scale}%`, () => {
    test.use({ viewport: { width, height } });
    test("Restore and the ··· menu are whole, on the screen and clear of the notices", async ({
      page,
    }) => {
      await page.addInitScript((s) => {
        localStorage.setItem("boojy-ui-scale-phone-rebased", "1");
        localStorage.setItem("boojy-ui-scale", String(s));
      }, scale);
      await openPhone(page, FILES);
      await lookAtDeleted(page);
      const inside = async (at: Locator) => {
        const r = (await at.boundingBox())!;
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.x + r.width).toBeLessThanOrEqual(width + 0.5);
        expect(r.y + r.height).toBeLessThanOrEqual(height + 0.5);
        return r;
      };
      const button = await inside(restore(page));
      // The name ends before the ···, once the row has fitted it: a row just shown
      // is measured in its first frame, before that frame is painted.
      await expect(async () => {
        const name = await inside(shown(page));
        expect(name.width).toBeGreaterThan(0);
        expect(name.x + name.width).toBeLessThanOrEqual((await more(page).boundingBox())!.x + 1);
      }).toPass({ timeout: 2000 });
      expect(button.height).toBeGreaterThanOrEqual(40);
      const cut = await bar(page).evaluate((el) =>
        [el, ...el.querySelectorAll("*")].some(
          (n) => n.scrollWidth > n.clientWidth + 1 && n.clientWidth > 0,
        ),
      );
      expect(cut).toBe(false);
      // The deletion's own notice stands above the bar, not over its button.
      const toast = page.locator("[data-toast-kind]").first();
      if (await toast.isVisible()) {
        const t = await toast.boundingBox();
        if (t) expect(t.y + t.height).toBeLessThanOrEqual((await bar(page).boundingBox())!.y);
      }
      await more(page).tap();
      for (const item of await page.getByRole("menuitem").all()) {
        await inside(item);
        const whole = await item
          .locator("span:not([aria-hidden])")
          .evaluate((el) => el.scrollWidth <= el.clientWidth);
        expect(whole).toBe(true);
      }
      await page.keyboard.press("Escape");
      await restore(page).tap();
      await expect(page.locator("[data-title]").first()).toHaveText("Market list");
    });
  });
}
