import { expect, type Locator, type Page, test } from "@playwright/test";
import { notesOnPhone, openPhone, PHONE, vaultFileOnPhone } from "./phoneApp";

// The note's name on the phone: large at the top of the page, and in the row
// above it with the note's folders, the same whether the note is scrolled or
// not. One name, edited in either. What a browser cannot show is Gboard: its
// Next key, its suggestions, and the keyboard's own scrolling.

// Mobile for Android's own scrollbars, which take no room from the row.
test.use({ ...PHONE, isMobile: true });

const LONG = "Cornwall in June what to pack who is driving and where we are staying";
const TEXT = Array.from({ length: 60 }, (_, i) => `Paragraph ${i}`).join("\n\n");
const FILES = {
  "Family/Holidays/June.md": TEXT,
  [`Family/Holidays/${LONG}.md`]: TEXT,
  "Root.md": "Plain\n",
};

const title = (page: Page) => page.getByRole("textbox", { name: "Note title", exact: true });
const row = (page: Page) => page.getByRole("textbox", { name: "Name in toolbar", exact: true });
const band = (page: Page) => page.getByTestId("note-path-row");
const crumbs = (page: Page) => page.getByTestId("note-path-folder");
const body = (page: Page) => page.locator("[data-editor] [data-block-id]").first();
const back = (page: Page) => page.getByRole("button", { name: "Back to notes" });
const box = async (at: Locator) => (await at.boundingBox())!;
const newNote = (page: Page) => page.getByRole("button", { name: "New note", exact: true }).tap();
const scrollTo = (page: Page, y: number) =>
  page.locator(".editor-scroll").evaluate((el, top) => {
    el.scrollTop = top;
  }, y);
/** End scrolls the page on a Mac. */
const caretToEnd = (page: Page) =>
  page.evaluate(() => {
    getSelection()?.selectAllChildren(document.activeElement as HTMLElement);
    getSelection()?.collapseToEnd();
  });
const placeholder = (at: Locator) => at.evaluate((el) => getComputedStyle(el, "::before").content);

const atSize = (page: Page, scale: number) =>
  page.addInitScript((s) => {
    localStorage.setItem("boojy-ui-scale-phone-rebased", "1");
    localStorage.setItem("boojy-ui-scale", String(s));
  }, scale);

/** Opens a note from Home, its folders opened on the way. */
async function open(page: Page, name: string, folders: string[] = []) {
  for (const folder of folders)
    await page.getByRole("treeitem", { name: folder, exact: true }).tap();
  await page
    .locator(".sidebar-scroll [data-note-id]")
    .filter({ hasText: new RegExp(`^${name}$`) })
    .first()
    .tap();
  await expect(title(page)).toHaveText(name);
}

test("the row is the folders and the name, the same at the top and scrolled; the page's name goes", async ({
  page,
}) => {
  await openPhone(page, FILES);
  await open(page, "June", ["Family", "Holidays"]);
  const seen = async () => ({ text: await band(page).innerText(), at: await box(band(page)) });
  await expect(crumbs(page)).toHaveText(["Family", "Holidays"]);
  await expect(row(page)).toHaveText("June");
  await expect(page.locator("[data-title]")).toHaveCount(1);
  const top = await seen();
  const large = await box(title(page));
  expect(large.y).toBeGreaterThanOrEqual(top.at.y + top.at.height);
  expect(large.y + large.height).toBeLessThan((await box(body(page))).y);
  await scrollTo(page, 900);
  await expect(title(page)).not.toBeInViewport();
  expect(await seen()).toEqual(top);
  // Never the note's text.
  expect(await vaultFileOnPhone(page, "Family/Holidays/June.md")).toBe(TEXT);

  // A folder is a finger tall, and goes Home with the note's folders open.
  expect((await box(crumbs(page).last())).height).toBeGreaterThanOrEqual(44);
  await crumbs(page).last().tap();
  await expect(page.getByTestId("home-search")).toBeVisible();
  await expect(page.locator("[data-note-id]").filter({ hasText: "June" }).first()).toBeVisible();
});

test("the whole path stands on one line where a Pixel has room for it", async ({ page }) => {
  await openPhone(page, { "Family/Holidays/Cornwall in June.md": TEXT });
  await open(page, "Cornwall in June", ["Family", "Holidays"]);
  await expect(crumbs(page)).toHaveText(["Family", "Holidays"]);
  await expect(row(page)).toHaveText("Cornwall in June");
  // The least room first: the outer folder goes, never the name.
  await page.setViewportSize({ width: 380, height: 740 });
  await expect(crumbs(page)).toHaveText(["Holidays"]);
  await expect(page.getByTestId("note-path-ellipsis")).toHaveCount(1);
  expect(await row(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("typed in either, the other follows at once, and the file with it", async ({ page }) => {
  await openPhone(page, FILES);
  await open(page, "June", ["Family", "Holidays"]);
  await title(page).tap();
  await caretToEnd(page);
  await page.keyboard.type("bug");
  await expect(row(page)).toHaveText("Junebug", { timeout: 200 });
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-editor]")).toBeFocused();
  await expect.poll(() => notesOnPhone(page)).toContain("Family/Holidays/Junebug.md");

  // Scrolled, the row takes it where the reader is.
  await scrollTo(page, 900);
  const reading = page.locator("[data-editor] [data-block-id]").filter({ hasText: "Paragraph 30" });
  const line = (await box(reading)).y;
  await row(page).tap();
  await caretToEnd(page);
  await page.keyboard.type("s");
  await expect(title(page)).toHaveText("Junebugs", { timeout: 200 });
  expect(Math.abs((await box(reading)).y - line)).toBeLessThan(2);
  await expect.poll(() => notesOnPhone(page)).toContain("Family/Holidays/Junebugs.md");
  expect(await notesOnPhone(page)).not.toContain("Family/Holidays/June.md");
  expect(await vaultFileOnPhone(page, "Family/Holidays/Junebugs.md")).toBe(TEXT);
});

test("a taken name settles in both fields once the caret has left", async ({ page }) => {
  await openPhone(page, { "Alpha.md": "a\n", "Beta.md": "b\n" });
  await open(page, "Alpha");
  await title(page).tap();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Beta");
  await expect.poll(() => notesOnPhone(page)).toEqual(["Beta-2.md", "Beta.md"]);
  await expect(title(page)).toHaveText("Beta");
  await page.keyboard.press("Enter");
  await expect(title(page)).toHaveText("Beta-2");
  await expect(row(page)).toHaveText("Beta-2");
  expect(await vaultFileOnPhone(page, "Beta.md")).toBe("b\n");
});

test("a new note starts in the large name, Next goes to the text, and one left untouched is no file", async ({
  page,
}) => {
  await openPhone(page, { "Alpha.md": "a\n" });
  await newNote(page);
  await expect(title(page)).toBeFocused();
  await expect(title(page)).toHaveAttribute("enterkeyhint", "next");
  expect(await placeholder(title(page))).toBe('"New note"');
  expect(await placeholder(row(page))).toBe('"New note"');
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-editor]")).toBeFocused();
  await page.waitForTimeout(1200);
  await back(page).tap();
  await expect(page.getByTestId("home-search")).toBeVisible();
  expect(await notesOnPhone(page)).toEqual(["Alpha.md"]);

  await newNote(page);
  await expect(title(page)).toBeFocused();
  await page.keyboard.type("Trip");
  await expect(row(page)).toHaveText("Trip");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Pack");
  await expect.poll(() => vaultFileOnPhone(page, "Trip.md")).toBe("Pack");
  expect(await notesOnPhone(page)).toEqual(["Alpha.md", "Trip.md"]);
});

test("a tap in a new note's text keeps the caret there", async ({ page }) => {
  await openPhone(page, { "Alpha.md": "a\n" });
  // The tap lands before the name's own focus does.
  await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "New note" || b.getAttribute("aria-label") === "New note",
    );
    button?.click();
    setTimeout(() => {
      const text = document.querySelector("[data-editor] [data-block-id]") as HTMLElement;
      text.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      (document.querySelector("[data-editor]") as HTMLElement).focus();
      getSelection()?.collapse(text, 0);
    }, 20);
  });
  await page.waitForTimeout(300);
  await page.keyboard.type("Milk");
  await expect.poll(() => vaultFileOnPhone(page, "Untitled.md")).toBe("Milk");

  // And after it has.
  await back(page).tap();
  await newNote(page);
  await expect(title(page)).toBeFocused();
  await body(page).tap();
  await page.keyboard.type("Eggs");
  await expect.poll(() => vaultFileOnPhone(page, "Untitled-2.md")).toBe("Eggs");
});

test("the keyboard's own ways in: a word composed, then Next, and a clipboard of lines", async ({
  page,
}) => {
  await openPhone(page, { "Alpha.md": "a\n" });
  await newNote(page);
  await expect(title(page)).toBeFocused();
  const cdp = await page.context().newCDPSession(page);
  for (const text of ["C", "Co", "Corn"])
    await cdp.send("Input.imeSetComposition", {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
  // Still composing: the other field follows, and nothing has ended the word.
  await expect(row(page)).toHaveText("Corn");
  await cdp.send("Input.insertText", { text: "Cornwall" });
  await expect(title(page)).toHaveText("Cornwall");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Sea");
  await expect.poll(() => vaultFileOnPhone(page, "Cornwall.md")).toBe("Sea");

  // Gboard pastes its clipboard as one insertText, every line in it.
  await title(page).tap();
  await page.keyboard.press("ControlOrMeta+a");
  await cdp.send("Input.insertText", { text: "\nDevon\nand more" });
  await expect(title(page)).toHaveText("Devon");
  await expect(row(page)).toHaveText("Devon");
  await expect.poll(() => vaultFileOnPhone(page, "Devon.md")).toBe("Sea");
});

for (const [width, scale] of [
  [412, 100],
  [360, 100],
  [360, 130],
  [360, 200],
] as const) {
  test.describe(`${width} wide at ${scale}%`, () => {
    test.use({ viewport: { width, height: 740 } });
    test("a long name wraps whole on the page and is one line in the row, clear of its buttons", async ({
      page,
    }) => {
      await atSize(page, scale);
      await openPhone(page, FILES);
      await open(page, LONG, ["Family", "Holidays"]);
      const whole = await title(page).evaluate((el) => ({
        cut: el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight + 1,
        size: Number.parseFloat(getComputedStyle(el).fontSize),
      }));
      expect(whole.cut).toBe(false);
      const large = await box(title(page));
      expect(large.x).toBeGreaterThanOrEqual(0);
      expect(large.x + large.width).toBeLessThanOrEqual(width);
      // Larger type: at half the text's rate, and still over the text's size.
      if (scale === 100) expect(whole.size).toBe(28);
      else expect(whole.size).toBeLessThan(28);
      expect(whole.size).toBeGreaterThan(15);

      const one = await box(band(page));
      expect(one.height).toBeLessThanOrEqual((47 * 1.1 * scale) / 100 + 1);
      const path = await box(page.getByTestId("note-path"));
      const left = await box(back(page));
      const right = await box(page.getByRole("button", { name: "Note actions" }));
      expect(path.x).toBeGreaterThanOrEqual(left.x + left.width);
      expect(path.x + path.width).toBeLessThanOrEqual(right.x + 1);
      // The outer folders went first; the way to them stays while there is room.
      await expect(crumbs(page)).toHaveCount(0);
      const dots = page.getByTestId("note-path-ellipsis");
      await expect(dots).toHaveCount(scale === 200 ? 0 : 1);

      // Edited there, all of it can be reached.
      await row(page).tap();
      expect(await row(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await caretToEnd(page);
      await page.keyboard.type(" soon");
      await expect(title(page)).toHaveText(`${LONG} soon`);
      await page.keyboard.press("Enter");
      await expect.poll(async () => (await box(band(page))).height).toBeCloseTo(one.height, 0);
      await expect.poll(() => notesOnPhone(page)).toContain(`Family/Holidays/${LONG} soon.md`);

      if (scale === 200) return;
      await dots.tap();
      await expect(page.getByTestId("home-search")).toBeVisible();
    });
  });
}

// The bar comes with the caret into the text, after the caret's line was brought into view.
test.describe("a long name over the keyboard, at 200%", () => {
  test.use({ viewport: { width: 411, height: 868 } });
  const NAME = "Holiday ideas for our trip to the coast and countryside in June";
  const ROWS = Array.from({ length: 50 }, (_, i) => `${i + 1}. Row ${i + 1}`).join("\n");
  const bar = (page: Page) => page.getByTestId("phone-key-bar");
  const scrolled = (page: Page) => page.locator(".editor-scroll").evaluate((el) => el.scrollTop);

  test.beforeEach(async ({ page }) => {
    await atSize(page, 200);
    await openPhone(page, { [`${NAME}.md`]: `Pack towels\n\n${ROWS}\n` });
    await open(page, NAME);
    await title(page).tap({ position: { x: 60, y: 20 } });
    // Gboard, as Android gives it: a shorter window.
    await page.setViewportSize({ width: 411, height: 508 });
  });

  test("Next shows the first line above the bar, at once, the caret in it", async ({ page }) => {
    await expect(title(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await bar(page).waitFor();
    const at = await page.evaluate(() => {
      const rect = (s: string) => (document.querySelector(s) as Element).getBoundingClientRect();
      const line = rect("[data-editor] [data-block-id]");
      return {
        above: line.top - rect('[data-testid="note-path-row"]').bottom,
        below: rect('[data-testid="phone-key-bar"]').top - line.bottom,
      };
    });
    expect(at.above).toBeGreaterThanOrEqual(0);
    expect(at.below).toBeGreaterThanOrEqual(0);
    await expect(page.locator("[data-editor]")).toBeFocused();
    await page.keyboard.type("Cow");
    await expect(body(page)).toHaveText("CowPack towels");
  });

  test("the bar moves nothing when it does not cover the caret", async ({ page }) => {
    await page.keyboard.press("Enter");
    await bar(page).waitFor();
    // Keyboard away and the note read on: its return leaves the reader there.
    await page.setViewportSize({ width: 411, height: 868 });
    await expect(bar(page)).toHaveCount(0);
    await scrollTo(page, 900);
    await page.setViewportSize({ width: 411, height: 508 });
    await bar(page).waitFor();
    expect(await scrolled(page)).toBe(900);
  });
});
