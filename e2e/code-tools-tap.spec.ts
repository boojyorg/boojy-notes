import { expect, type Page, test } from "@playwright/test";

// A finger on a code block's toolbar (CodeBlock). It stands on the first
// line, hidden at rest and while you type, and a finger has no hover to show
// it first: a tap where it is hidden is the code's, and shows it; the next
// tap on a control is the control's.

test.use({ hasTouch: true, permissions: ["clipboard-read", "clipboard-write"] });

const LINE = "const total = basket.reduce((sum, item) => sum + item.price * item.count, 0); // all";

const tools = (page: Page) => page.locator(".code-tools");
const field = (page: Page) => page.locator(".code-textarea");
const languages = (page: Page) => page.getByRole("menu");
const caret = (page: Page) =>
  field(page).evaluate((el: HTMLTextAreaElement) => ({
    focused: document.activeElement === el,
    at: el.selectionStart,
    collapsed: el.selectionStart === el.selectionEnd,
  }));
const copied = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

/** A note with a code block whose first line runs under the toolbar; the caret in the paragraph above. */
async function codeNote(page: Page, url = "/") {
  await page.goto(url);
  await page.evaluate(() => navigator.clipboard.writeText("untouched"));
  await page.locator("[data-title]").first().click();
  await page.keyboard.type("Code");
  await page.locator('[data-editor] [data-block-type="p"]').first().click();
  await page.keyboard.type("Above");
  await page.keyboard.press("Enter");
  await page.keyboard.type("``` ");
  await page.keyboard.type(LINE);
}
async function leave(page: Page) {
  // The sidebar's empty ground: a tap in the corner is the wordmark's.
  await page.touchscreen.tap(60, 400);
  await page.locator('[data-editor] [data-block-type="p"]').first().tap();
  await expect(tools(page)).toHaveCSS("opacity", "0");
  expect((await caret(page)).focused).toBe(false);
}
const over = async (page: Page, control: string) => {
  const b = (await page.locator(control).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
/** Two taps this close together would be a double-tap. */
const settle = (page: Page) => page.waitForTimeout(500);

for (const url of ["/", "/?hold"]) {
  for (const [name, control] of [
    ["Copy", ".code-copy-btn"],
    ["the language", ".code-lang"],
  ]) {
    test(`a tap where ${name} is hidden puts the caret in the code and shows it (${url})`, async ({
      page,
    }) => {
      await codeNote(page, url);
      await leave(page);
      const at = await over(page, control);

      await page.touchscreen.tap(at.x, at.y);
      await expect(tools(page)).toHaveCSS("opacity", "1");
      const c = await caret(page);
      expect(c.focused).toBe(true);
      expect(c.collapsed).toBe(true);
      // Where the finger was: well along the line, not at its start.
      expect(c.at).toBeGreaterThan(20);
      await settle(page);
      expect(await copied(page)).toBe("untouched");
      await expect(languages(page)).toHaveCount(0);

      // Now it is there to be tapped.
      await page.touchscreen.tap(at.x, at.y);
      if (control === ".code-copy-btn") await expect.poll(() => copied(page)).toBe(LINE);
      else await expect(languages(page)).toBeVisible();
    });

    test(`so does one after typing has hidden ${name} again (${url})`, async ({ page }) => {
      await codeNote(page, url);
      await leave(page);
      const at = await over(page, control);
      await page.touchscreen.tap(at.x, at.y);
      await settle(page);
      for (let round = 0; round < 2; round++) {
        await page.keyboard.type("x");
        await expect(tools(page)).toHaveCSS("opacity", "0");
        await page.touchscreen.tap(at.x, at.y);
        await expect(tools(page)).toHaveCSS("opacity", "1");
        await settle(page);
        expect(await copied(page)).toBe("untouched");
        await expect(languages(page)).toHaveCount(0);
        expect((await caret(page)).focused).toBe(true);
      }
      await page.touchscreen.tap(at.x, at.y);
      if (control === ".code-copy-btn")
        await expect.poll(() => copied(page)).toContain("basket.reduce");
      else await expect(languages(page)).toBeVisible();
    });
  }
}

test("a mouse still uses a control in one press, also straight after typing", async ({ page }) => {
  await codeNote(page);
  await expect(tools(page)).toHaveCSS("opacity", "0"); // typing
  const at = await over(page, ".code-copy-btn");
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(() => copied(page)).toBe(LINE);
});

test("a mouse used after a finger's tap still takes one press", async ({ page }) => {
  await codeNote(page);
  await leave(page);
  const at = await over(page, ".code-lang");
  await page.touchscreen.tap(at.x, at.y);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.up();
  await expect(languages(page)).toBeVisible();
});

test("a scroll begun over the hidden toolbar shows it, and the next tap is the control's", async ({
  page,
}) => {
  await codeNote(page); // typing: hidden, the caret in the code
  const at = await over(page, ".code-copy-btn");
  const cdp = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: y === undefined ? [] : [{ x: at.x, y }],
    });
  await send("touchStart", at.y);
  for (let i = 1; i <= 6; i++) await send("touchMove", at.y + i * 15);
  await send("touchEnd");
  await settle(page);
  expect(await copied(page)).toBe("untouched");
  await expect(tools(page)).toHaveCSS("opacity", "1");
  const now = await over(page, ".code-copy-btn");
  await page.touchscreen.tap(now.x, now.y);
  await expect.poll(() => copied(page)).toBe(LINE);
});
