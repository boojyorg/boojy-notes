/**
 * The sidebar's Notes wordmark starts a note: the caret in an empty draft's
 * name, one draft however often it is pressed, and no file until it is typed in.
 */
import { expect, test } from "@playwright/test";
import { SETTLE_MS, launchApp, sleep, waitForFile } from "./harness";

test("the wordmark opens one unwritten draft, its name ready; New note still makes a note", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha body\n" });
  try {
    const { page } = h;
    const mark = page.getByRole("button", { name: "Notes: new note" });
    const name = page.getByRole("textbox", { name: "Note title" });
    await h.openNote("Alpha");

    // Even over the letters after the N, only the mark lights up.
    const initialBackground = await mark.evaluate((el) => getComputedStyle(el).backgroundColor);
    await mark.hover({ position: { x: 40, y: 12 } });
    await expect(mark.locator(".wordmark-lit img")).toHaveCSS("filter", /saturate.*brightness/);
    await expect(mark.getByTestId("wordmark")).toHaveCSS("filter", "none");
    await expect(mark).toHaveCSS("background-color", initialBackground);
    await page.mouse.move(0, 0);
    await expect(mark.locator(".wordmark-lit img")).toHaveCSS("filter", "none");

    // By pointer, and again on the draft it made: the same one, still no file.
    await mark.click();
    await expect(name).toBeFocused();
    await expect(page.locator("[data-editor]")).not.toContainText("Alpha body");
    const draft = await page.locator("[data-block-id]").first().getAttribute("data-block-id");
    await page.locator("[data-editor] [data-block-type]").first().click();
    await mark.click();
    await expect(name).toBeFocused();
    expect(await page.locator("[data-block-id]").first().getAttribute("data-block-id")).toBe(draft);
    await sleep(SETTLE_MS);
    expect(h.vault.list()).toEqual(["Alpha.md"]);

    // Left empty, it leaves nothing behind.
    await h.openNote("Alpha");
    await sleep(SETTLE_MS);
    expect(h.vault.list()).toEqual(["Alpha.md"]);

    // By keyboard; the first letters are its name.
    await mark.focus();
    await page.keyboard.press("Enter");
    await expect(name).toBeFocused();
    await page.keyboard.type("Plans");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Hello");
    await waitForFile(h.vault.file("Plans.md"), (t) => t.includes("Hello"));

    // New note is as it was: a real note at once.
    await page.getByRole("button", { name: "New note", exact: true }).click();
    await expect.poll(() => h.vault.list()).toEqual(["Alpha.md", "New note.md", "Plans.md"]);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});
