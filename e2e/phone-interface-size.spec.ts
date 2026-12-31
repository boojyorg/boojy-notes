import { expect, type Locator, type Page, test } from "@playwright/test";
import { fakeDropbox, openPhone, PHONE } from "./phoneApp";

// Home's Search field and Settings at every interface size, on a common and a
// narrow phone: nothing is cut short, runs off the screen or moves from under
// the finger. The browser's own font stands in for Android's.

test.use(PHONE);

const FILES = { "Shopping list.md": "Milk\n", "Family/Birthdays.md": "Books and flowers\n" };
const WIDTHS = [
  [360, 740],
  [412, 800],
] as const;
const SCALES = [100, 150, 170, 200];

const settings = (page: Page) => page.getByTestId("phone-settings");
const stepper = (page: Page) => settings(page).getByRole("group", { name: "Interface size" });
const reset = (page: Page) => settings(page).getByRole("button", { name: "Reset" });
const box = async (at: Locator) => (await at.boundingBox())!;

const atSize = (page: Page, scale: number) =>
  page.addInitScript((s) => {
    localStorage.setItem("boojy-ui-scale-phone-rebased", "1");
    localStorage.setItem("boojy-ui-scale", String(s));
  }, scale);

async function openSettings(page: Page) {
  await page.getByTestId("home-more").tap();
  await page.getByRole("menuitem", { name: "Settings" }).tap();
  await expect(settings(page)).toBeVisible();
}

/** What the Search field shows: its word whole, cut short, or left out for the glass alone. */
const searchShows = (page: Page) =>
  page.getByTestId("home-search").evaluate((field) => {
    const shown = (el: Element | null) => !!el && el.getClientRects().length > 0;
    const edge = field.getBoundingClientRect();
    const inside = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.left >= edge.left && r.right <= edge.right;
    };
    const word = field.querySelector(".home-search-word") as HTMLElement;
    const parts = [...(field.querySelector(".home-search-in") as Element).children].filter(shown);
    return {
      word: shown(word) ? word.innerText : "",
      whole: !shown(word) || word.scrollWidth <= word.clientWidth,
      fits: parts.length > 0 && parts.every(inside),
    };
  });

for (const [width, height] of WIDTHS) {
  for (const scale of SCALES) {
    test.describe(`${width} wide at ${scale}%`, () => {
      test.use({ viewport: { width, height } });
      test.beforeEach(({ page }) => atSize(page, scale));

      test("Home's field says Search, whole, or shows its glass alone", async ({ page }) => {
        await openPhone(page, FILES);
        const field = page.getByRole("button", { name: "Search notes", exact: true });
        await expect(field).toBeVisible();
        // The narrowest phone at the largest size is the one place with no room for the word.
        const word = width === 360 && scale === 200 ? "" : "Search";
        expect(await searchShows(page)).toEqual({ word, whole: true, fits: true });
        const [f, more, mark] = [
          await box(field),
          await box(page.getByTestId("home-more")),
          await box(page.getByTestId("home-mark")),
        ];
        expect(f.x).toBeGreaterThan(mark.x + mark.width);
        expect(f.x + f.width).toBeLessThanOrEqual(more.x + 0.5);
        expect(more.x + more.width).toBeLessThanOrEqual(width);
      });

      test("the field keeps its word while sync turns at its end", async ({ page }) => {
        const dropbox = await fakeDropbox(page);
        const release = dropbox.hold("files/list_folder");
        await openPhone(page, FILES, [], {
          "state/binding.json": { folder: "Personal", accountId: "dbid:alex" },
          "state/dropbox.json": { refreshToken: "made-up", accountId: "dbid:alex" },
        });
        await expect(page.getByTestId("home-sync-turning")).toBeAttached({ timeout: 15_000 });
        expect(await searchShows(page)).toMatchObject({ whole: true, fits: true });
        release();
      });

      test("every control in Settings is whole and on the screen", async ({ page }) => {
        await openPhone(page, FILES);
        await openSettings(page);
        const page_ = settings(page);
        expect(await page_.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
        const controls = page_.locator("button, a, [role='group'], #interface-size-label");
        for (const at of await controls.all()) {
          const b = await box(at);
          expect(b.x).toBeGreaterThanOrEqual(0);
          expect(b.x + b.width).toBeLessThanOrEqual(width);
        }
        // A finger's size, each part of the stepper too, its figure whole.
        for (const at of await stepper(page).getByRole("button").all()) {
          const b = await box(at);
          expect(b.width).toBeGreaterThanOrEqual(32);
          expect(b.height).toBeGreaterThanOrEqual(36);
          expect(await at.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
        }
        // Reset stands clear of the stepper and of the label.
        if (scale !== 100) {
          const r = await box(reset(page));
          const s = await box(stepper(page));
          const l = await box(page.locator("#interface-size-label"));
          const clear = (a: typeof r, b: typeof r) =>
            a.x >= b.x + b.width ||
            b.x >= a.x + a.width ||
            a.y >= b.y + b.height ||
            b.y >= a.y + a.height;
          expect(clear(r, s)).toBe(true);
          expect(clear(r, l)).toBe(true);
        }
        // The foot scrolls into reach, and no line of it starts or ends on its dot.
        await page_.getByRole("link", { name: "Privacy" }).scrollIntoViewIfNeeded();
        await expect(page_.getByRole("link", { name: "Privacy" })).toBeInViewport({ ratio: 1 });
        const dot = await page_.locator(".settings-foot-dot").boundingBox();
        if (dot) {
          for (const link of await page_.getByRole("link").all())
            expect(Math.abs((await box(link)).y - dot.y)).toBeLessThan(1);
        }
      });

      test("Theme's choices open on the screen", async ({ page }) => {
        await openPhone(page, FILES);
        await openSettings(page);
        await page.getByTestId("theme-choice").tap();
        const menu = await box(page.getByRole("menu", { name: "Theme" }));
        expect(menu.x).toBeGreaterThanOrEqual(0);
        expect(menu.x + menu.width).toBeLessThanOrEqual(width);
        await page.getByRole("menuitemradio", { name: "Dark" }).tap();
        await expect(page.getByTestId("theme-choice")).toContainText("Dark");
      });

      test("the stepper holds still as the size changes and Reset comes and goes", async ({
        page,
      }) => {
        await openPhone(page, FILES);
        await openSettings(page);
        const before = await box(stepper(page));
        const still = async () => {
          const now = await box(stepper(page));
          for (const side of ["x", "y", "width", "height"] as const)
            expect(Math.abs(now[side] - before[side])).toBeLessThan(1);
        };
        const value = page.getByTestId("ui-scale-value");
        await stepper(page).getByRole("button", { name: "Smaller" }).tap();
        await expect(value).not.toHaveText(`${scale}%`);
        await expect(reset(page)).toBeVisible();
        await still();
        await reset(page).tap();
        await expect(value).toHaveText("100%");
        await expect(reset(page)).toHaveCount(0);
        await still();
        // The figure is typed in the same place.
        await value.tap();
        const field = page.getByTestId("ui-scale-input");
        await expect(field).toBeFocused();
        await still();
        await field.fill("170");
        await field.press("Enter");
        await expect(value).toHaveText("170%");
        await still();
      });
    });
  }
}

// The size a phone opens at is as it was: one line each, Reset or no Reset.
test("at 100% each row of Settings is one line", async ({ page }) => {
  await atSize(page, 100);
  await openPhone(page, FILES);
  await openSettings(page);
  const middle = (b: { y: number; height: number }) => b.y + b.height / 2;
  const label = await box(page.locator("#interface-size-label"));
  const s = await box(stepper(page));
  expect(Math.abs(middle(label) - middle(s))).toBeLessThan(1.5);
  expect(Math.round(s.x + s.width)).toBe(412 - 22);
  await stepper(page).getByRole("button", { name: "Larger" }).tap();
  const r = await box(reset(page));
  expect(Math.abs(middle(r) - middle(s))).toBeLessThan(1.5);
  expect(r.x + r.width).toBeLessThan(s.x);
});

for (const [width, height] of [
  [360, 740],
  [740, 360],
]) {
  test(`Home menu fits at 200% on a ${width} wide phone`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await atSize(page, 200);
    await openPhone(page, FILES);
    await page.getByTestId("home-more").tap();
    const menu = page.getByTestId("home-menu");
    await expect(menu).toBeVisible();
    const r = await box(menu);
    expect(r.x + r.width).toBeLessThanOrEqual(width);
    expect(r.y + r.height).toBeLessThanOrEqual(height);
    await menu.getByRole("menuitem", { name: "Settings" }).tap();
    await expect(settings(page)).toBeVisible();
  });
}
