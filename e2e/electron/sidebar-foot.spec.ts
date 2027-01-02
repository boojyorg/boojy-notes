/**
 * The sidebar's foot is one row: Recently Deleted, and Settings as a gear under
 * the header's sidebar toggle. And the note's and the sidebar's scrollbar
 * thumbs keep a height that can be grabbed, however long the content. Needs
 * the real window: the boxes at the narrowest sidebar and the largest scale,
 * and the thumb as Chromium paints it, are what is being proved.
 */
import { expect, type Locator, test } from "@playwright/test";
import { HEADER_RIGHT_INSET, WINDOW_MIN_W } from "../../src/constants/layout";
import { type AppHandle, launchApp, settled, setWidth } from "./harness";

let h: AppHandle;
test.afterEach(async () => {
  await h?.close();
});

const SUBPIXEL = 0.5;
const bin = () => h.page.getByTestId("recently-deleted-row");
const gear = () => h.page.getByRole("button", { name: "Settings", exact: true });
const toggle = () => h.page.locator("[aria-label='Toggle sidebar']:not([inert] *)");
const box = async (of: Locator) => (await of.boundingBox())!;

/** At `percent`, in a window as narrow as that scale allows: the sidebar is at its minimum. */
async function narrowestAt(percent: number) {
  await h.page.evaluate((p) => localStorage.setItem("boojy-ui-scale", String(p)), percent);
  await h.page.reload();
  await expect(gear()).toBeVisible();
  await setWidth(h, Math.ceil(WINDOW_MIN_W * Math.max(1, percent / 100)));
  await settled(h.page);
}

test("Recently Deleted and Settings share one row, whole at the narrowest sidebar and every scale", async () => {
  h = await launchApp({ "Alpha.md": "Alpha.\n" });
  for (const percent of [100, 150, 200]) {
    await narrowestAt(percent);
    const zoom = percent / 100;
    const [b, g, t] = [await box(bin()), await box(gear()), await box(toggle())];
    const at = `at ${percent}%`;
    for (const size of [g.width, g.height, b.height])
      expect(Math.abs(size - 32 * zoom), at).toBeLessThan(SUBPIXEL);
    // Side by side on one line, neither over the other, the gear under the toggle.
    expect(Math.abs(b.y - g.y), at).toBeLessThan(SUBPIXEL);
    expect(b.x + b.width, at).toBeLessThanOrEqual(g.x);
    expect(Math.abs(g.x - t.x), at).toBeLessThan(SUBPIXEL);
    const foot = await box(h.page.getByTestId("sidebar-foot"));
    expect(
      Math.abs(foot.x + foot.width - (g.x + g.width) - HEADER_RIGHT_INSET * zoom),
      at,
    ).toBeLessThan(SUBPIXEL);
    expect(foot.y + foot.height, at).toBeLessThanOrEqual(
      (await h.page.evaluate(() => window.innerHeight)) + SUBPIXEL,
    );
    // The name is not cut.
    const label = bin().getByText("Recently Deleted");
    expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth), at).toBe(true);
  }
  expect(h.pageErrors).toEqual([]);
});

test("each button answers for itself: its own hover, chip, Tab stop and press", async () => {
  h = await launchApp({ "Alpha.md": "Alpha.\n" });
  const ground = (of: Locator) => of.evaluate((el) => getComputedStyle(el).backgroundColor);
  const CLEAR = "rgba(0, 0, 0, 0)";
  const chip = h.page.getByTestId("chrome-tooltip");

  await expect(async () => {
    await gear().hover();
    await expect(chip).toHaveText(/^Settings(⌘,|Ctrl\+,)$/, { timeout: 1200 });
  }).toPass({ timeout: 10_000 });
  await expect.poll(() => ground(gear())).not.toBe(CLEAR);
  expect(await ground(bin())).toBe(CLEAR);
  // Above the gear: below it there is no window left.
  const [c, g] = [await box(chip), await box(gear())];
  expect(c.y + c.height).toBeLessThan(g.y);
  await bin().hover();
  await expect.poll(() => ground(bin())).not.toBe(CLEAR);
  await expect.poll(() => ground(gear())).toBe(CLEAR);

  await bin().focus();
  await h.page.keyboard.press("Tab");
  await expect(gear()).toBeFocused();
  await h.page.keyboard.press("Enter");
  const settings = h.page.getByRole("dialog", { name: "Settings" });
  await expect(settings).toBeVisible();
  await h.page.keyboard.press("Escape");
  await expect(gear()).toBeFocused();
  await h.page.keyboard.press("Shift+Tab");
  await expect(bin()).toBeFocused();
  await h.page.keyboard.press("Enter");
  // The list stands past the sidebar, clear of the gear.
  const list = h.page.getByRole("dialog", { name: "Recently Deleted" });
  await expect(list).toBeVisible();
  expect((await box(list)).x).toBeGreaterThan(g.x + g.width);
  expect(h.pageErrors).toEqual([]);
});

/** The height, in CSS pixels, of the thumb painted down the middle of a scroller's lane. */
async function thumbHeight(scroller: Locator, zoom = 1) {
  await h.page.mouse.move(5, 5);
  const b = await box(scroller);
  const lane = await h.page.screenshot({
    clip: { x: b.x + b.width - 6 * zoom, y: b.y, width: 1, height: b.height },
  });
  return h.page.evaluate(
    async ({ png, height }) => {
      const img = await createImageBitmap(
        await (await fetch(`data:image/png;base64,${png}`)).blob(),
      );
      const canvas = new OffscreenCanvas(img.width, img.height);
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(img, 0, 0);
      const px = ctx.getImageData(0, 0, 1, img.height).data;
      // The ground is what the lane's foot shows: the scroller is at its top.
      const ground = px[(img.height - 2) * 4];
      let run = 0;
      let longest = 0;
      for (let y = 0; y < img.height; y++) {
        run = Math.abs(px[y * 4] - ground) > 8 ? run + 1 : 0;
        longest = Math.max(longest, run);
      }
      return (longest * height) / img.height;
    },
    { png: lane.toString("base64"), height: b.height },
  );
}

test("the note's and the sidebar's thumbs keep 40px on long content; another scroller's does not", async () => {
  const notes: Record<string, string> = {
    "0 Long.md": Array.from({ length: 1500 }, (_, i) => `Paragraph ${i} of it.\n`).join("\n"),
  };
  for (let i = 0; i < 700; i++) notes[`Note ${i}.md`] = "x\n";
  h = await launchApp(notes);
  const editor = h.page.locator(".editor-scroll");
  const sidebar = h.page.locator(".sidebar-scroll");
  // 40px to grab, less the clear 2.5px at each end that is part of it.
  const INK = 35;
  for (const zoom of [1, 2]) {
    await narrowestAt(zoom * 100);
    await h.openNote("0 Long");
    await expect(h.page.getByText("Paragraph 3 of it.")).toBeVisible();
    for (const scroller of [editor, sidebar]) {
      // By share of the track alone it would be far under the floor.
      const natural = await scroller.evaluate(
        (el) => (el.clientHeight * el.clientHeight) / el.scrollHeight,
      );
      expect(natural).toBeLessThan(30);
      await expect
        .poll(async () => Math.abs((await thumbHeight(scroller, zoom)) - INK * zoom))
        .toBeLessThan(2);
      expect(
        await scroller.evaluate((el) => (el as HTMLElement).offsetWidth - el.clientWidth),
      ).toBe(12);
    }
  }
  // Every other scroller keeps Chromium's own minimum.
  await narrowestAt(100);
  await h.page.evaluate(() => {
    const probe = document.createElement("div");
    probe.id = "probe";
    probe.style.cssText =
      "position:fixed;inset:100px auto auto 300px;width:100px;height:300px;overflow:auto;background:#fff;z-index:9999";
    probe.innerHTML = '<div style="height:30000px"></div>';
    document.body.append(probe);
  });
  const other = await thumbHeight(h.page.locator("#probe"));
  expect(other).toBeGreaterThan(0);
  expect(other).toBeLessThan(30);
  expect(h.pageErrors).toEqual([]);
});
