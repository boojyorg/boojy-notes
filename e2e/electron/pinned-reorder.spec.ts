/**
 * Pinned notes reorder by sliding (pinDrop, useSidebarDrag).
 *
 * A pin is carried as every row is, by its floating title; its own row,
 * faded, slides to the place it would take and its neighbours step aside.
 * It takes the place it is released in; above the first it holds that end,
 * and under the last, as far as Pinned's own air. Below that the tree begins:
 * the row slides home and the pin is its note, which a lit folder takes, still
 * pinned. A release on nothing lit, or Escape, changes nothing.
 */
import { expect, test, type Page } from "@playwright/test";
import { launchApp, MOD, sleep } from "./harness";

const FILES = {
  "Alpha.md": "Alpha.\n",
  "Beta.md": "Beta.\n",
  "Gamma.md": "Gamma.\n",
  "Work/Brief.md": "Brief.\n",
};

const pins = (page: Page) => page.locator("[data-pinned-id]");
const order = (page: Page) => pins(page).allInnerTexts();
const pin = (page: Page, title: string) => pins(page).filter({ hasText: title });

async function pinNotes(page: Page, titles: string[]) {
  for (const title of titles) {
    await page
      .locator("[data-note-id]")
      .filter({ hasText: title })
      .first()
      .click({ button: "right" });
    await page.getByRole("menuitem", { name: "Pin", exact: true }).click();
  }
  await expect(pins(page)).toHaveCount(titles.length);
}

/** Press on a pin and carry it `dy` down (negative: up) and `dx` across, left held. */
async function carry(page: Page, title: string, dy: number, dx = 0) {
  const box = (await pin(page, title).boundingBox())!;
  const x = box.x + 60;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 10 });
  await sleep(60);
}

test("a pinned row dragged past its neighbours takes the place it is released in", async () => {
  const h = await launchApp(FILES);
  try {
    await pinNotes(h.page, ["Alpha", "Beta", "Gamma"]);
    await h.openNote("Beta");
    const files = h.vault.list().sort();

    const first = (await pin(h.page, "Alpha").boundingBox())!;
    await carry(h.page, "Gamma", -60);
    // Previewed live, the DOM untouched until the release.
    expect(await order(h.page)).toEqual(["Alpha", "Beta", "Gamma"]);
    expect(await pin(h.page, "Alpha").evaluate((el) => el.style.transform)).toContain(
      "translateY(",
    );
    // Carried by the floating title; the row itself, faded, stands where it
    // would land, as itself: no fill, no shadow, no line.
    await expect(h.page.locator(".sidebar-drag-label")).toHaveText("Gamma");
    expect(await pin(h.page, "Gamma").boundingBox()).toEqual(first);
    expect(
      await pin(h.page, "Gamma").evaluate((el) => {
        const s = getComputedStyle(el);
        return [s.opacity, s.boxShadow, s.backgroundColor];
      }),
    ).toEqual(["0.4", "none", "rgba(0, 0, 0, 0)"]);
    await expect(h.page.locator(".pin-drop-line")).toHaveCount(0);
    await expect(h.page.locator("[data-drop-target]")).toHaveCount(0);
    if (process.env.PIN_SHOTS)
      await h.page.screenshot({
        path: `${process.env.PIN_SHOTS}/pin-reorder.png`,
        clip: { x: 0, y: 0, width: 300, height: 400 },
      });
    await h.page.mouse.up();
    await expect.poll(() => order(h.page)).toEqual(["Gamma", "Alpha", "Beta"]);
    await expect(h.page.locator(".sidebar-drag-label")).toHaveCount(0);
    expect(await pin(h.page, "Gamma").evaluate((el) => getComputedStyle(el).opacity)).toBe("1");

    // One place down: past the middle of the next row is enough.
    await carry(h.page, "Gamma", 18);
    await h.page.mouse.up();
    await expect.poll(() => order(h.page)).toEqual(["Alpha", "Gamma", "Beta"]);
    // Short of the middle: it settles back.
    await carry(h.page, "Alpha", 12);
    await h.page.mouse.up();
    await sleep(300);
    expect(await order(h.page)).toEqual(["Alpha", "Gamma", "Beta"]);

    // No drag opened a note, left a row displaced, or touched a file.
    await expect(h.page.locator("[data-title]").first()).toHaveText("Beta");
    expect(
      await pins(h.page).evaluateAll((els) => els.map((el) => (el as HTMLElement).style.transform)),
    ).toEqual(["", "", ""]);
    expect(await h.page.evaluate(() => document.body.className)).not.toContain("dragging");
    expect(h.vault.list().sort()).toEqual(files);
    // And a plain click still opens.
    await pin(h.page, "Gamma").click();
    await expect(h.page.locator("[data-title]").first()).toHaveText("Gamma");
  } finally {
    await h.close();
  }
});

test("past either end it holds that end; only well away does a release change nothing", async () => {
  const h = await launchApp(FILES);
  try {
    await pinNotes(h.page, ["Alpha", "Beta", "Gamma"]);

    // Over the Pinned heading and beyond: first.
    await carry(h.page, "Gamma", -110, 30);
    await h.page.mouse.up();
    await expect.poll(() => order(h.page)).toEqual(["Gamma", "Alpha", "Beta"]);
    // Under the last row, into Pinned's own air: last.
    {
      const last = (await pin(h.page, "Beta").boundingBox())!;
      const from = (await pin(h.page, "Gamma").boundingBox())!;
      await carry(h.page, "Gamma", last.y + last.height + 8 - (from.y + from.height / 2), -20);
    }
    await h.page.mouse.up();
    await expect.poll(() => order(h.page)).toEqual(["Alpha", "Beta", "Gamma"]);

    // Deep into the folder tree, out over the editor, and Escape: unchanged.
    await carry(h.page, "Alpha", 260);
    await h.page.mouse.up();
    await carry(h.page, "Alpha", 30, 500);
    await h.page.mouse.up();
    await carry(h.page, "Alpha", 60);
    await h.page.keyboard.press("Escape");
    await h.page.mouse.up();
    await sleep(300);
    expect(await order(h.page)).toEqual(["Alpha", "Beta", "Gamma"]);
    // Strayed and come back: the drag is taken up again.
    await carry(h.page, "Alpha", 260);
    const box = (await pin(h.page, "Gamma").boundingBox())!;
    await h.page.mouse.move(box.x + 60, box.y + 14, { steps: 6 });
    await h.page.mouse.up();
    await expect.poll(() => order(h.page)).toEqual(["Beta", "Gamma", "Alpha"]);

    expect(h.vault.exists("Alpha.md") && h.vault.exists("Work/Brief.md")).toBe(true);
    // The order is the vault's: the file holds it.
    await expect
      .poll(() => JSON.parse(h.vault.read(".boojy/pinned.json")).pinned)
      .toEqual(["Beta.md", "Gamma.md", "Alpha.md"]);
    // Carried out onto a folder, the pin is its note: the row is home, the
    // folder lit, and a release moves the file. It stays pinned, in its place.
    await sleep(300);
    const work = h.page.locator('[data-folder-path="Work"]');
    const to = (await work.boundingBox())!;
    const at = (await pin(h.page, "Gamma").boundingBox())!;
    await carry(h.page, "Gamma", to.y + to.height / 2 - (at.y + at.height / 2));
    await expect(work).toHaveAttribute("data-drop-target", "");
    expect(await pin(h.page, "Gamma").evaluate((el) => (el as HTMLElement).style.transform)).toBe(
      "",
    );
    await h.page.mouse.up();
    await expect.poll(() => h.vault.exists("Work/Gamma.md"), { timeout: 5000 }).toBe(true);
    expect(h.vault.exists("Gamma.md")).toBe(false);
    expect(await order(h.page)).toEqual(["Beta", "Gamma", "Alpha"]);
    // Let go just past the last pin, on the location's row: an overshoot,
    // never a move to the root. That row takes no pin and nothing changes.
    {
      await sleep(300);
      const head = h.page.locator("[data-drop-root]");
      const to = (await head.boundingBox())!;
      const at = (await pin(h.page, "Gamma").boundingBox())!;
      await carry(h.page, "Gamma", to.y + to.height / 2 - (at.y + at.height / 2));
      await expect(h.page.locator("[data-drop-target]")).toHaveCount(0);
      await h.page.mouse.up();
      await sleep(300);
      expect(await order(h.page)).toEqual(["Beta", "Gamma", "Alpha"]);
      expect(h.vault.exists("Work/Gamma.md") && !h.vault.exists("Gamma.md")).toBe(true);
    }

    // A new pin goes last, whatever the order above it.
    await sleep(300);
    if ((await work.getAttribute("aria-expanded")) !== "true") await work.click();
    await h.page
      .locator("[data-note-id]")
      .filter({ hasText: "Brief" })
      .first()
      .click({ button: "right" });
    await h.page.getByRole("menuitem", { name: "Pin", exact: true }).click();
    await expect.poll(() => order(h.page)).toEqual(["Beta", "Gamma", "Alpha", "Brief"]);
  } finally {
    await h.close();
  }
});

test("with motion on, the neighbours slide and the row settles into its place", async () => {
  const h = await launchApp(FILES, { motion: true });
  try {
    await pinNotes(h.page, ["Alpha", "Beta", "Gamma"]);
    await carry(h.page, "Alpha", 60);
    expect(
      await pin(h.page, "Beta").evaluate((el) => getComputedStyle(el).transitionDuration),
    ).toBe("0.15s");
    await h.page.mouse.up();
    await expect.poll(() => order(h.page)).toEqual(["Beta", "Gamma", "Alpha"]);
    await sleep(250);
    expect(
      await pins(h.page).evaluateAll((els) => els.map((el) => (el as HTMLElement).style.transform)),
    ).toEqual(["", "", ""]);
  } finally {
    await h.close();
  }
});

test("Pinned is one Tab stop: arrows walk the pins, ⌘⇧↑/↓ move the focused one, Shift+F10 is its menu", async () => {
  const h = await launchApp(FILES);
  try {
    await pinNotes(h.page, ["Alpha", "Beta", "Gamma"]);
    const focused = () =>
      h.page.evaluate(() => (document.activeElement as HTMLElement)?.dataset.pinnedId ?? null);
    const idOf = (title: string) => pin(h.page, title).getAttribute("data-pinned-id");
    expect(await h.page.locator('[data-pinned-id][tabindex="0"]').count()).toBe(1);

    await pin(h.page, "Alpha").focus();
    await h.page.keyboard.press("ArrowDown");
    expect(await focused()).toBe(await idOf("Beta"));
    await h.page.keyboard.press("ArrowDown");
    await h.page.keyboard.press("ArrowDown");
    expect(await focused()).toBe(await idOf("Gamma"));
    // The stop is where focus last was.
    await expect(pin(h.page, "Gamma")).toHaveAttribute("tabindex", "0");
    await expect(pin(h.page, "Alpha")).toHaveAttribute("tabindex", "-1");

    await h.page.keyboard.press(`${MOD}+Shift+ArrowUp`);
    await expect.poll(() => order(h.page)).toEqual(["Alpha", "Gamma", "Beta"]);
    expect(await focused()).toBe(await idOf("Gamma"));
    await h.page.keyboard.press(`${MOD}+Shift+ArrowUp`);
    await h.page.keyboard.press(`${MOD}+Shift+ArrowUp`);
    await expect.poll(() => order(h.page)).toEqual(["Gamma", "Alpha", "Beta"]);
    await h.page.keyboard.press(`${MOD}+Shift+ArrowDown`);
    await expect.poll(() => order(h.page)).toEqual(["Alpha", "Gamma", "Beta"]);
    await expect
      .poll(() => JSON.parse(h.vault.read(".boojy/pinned.json")).pinned)
      .toEqual(["Alpha.md", "Gamma.md", "Beta.md"]);

    // Enter opens it; Shift+F10 is the note's menu, where Unpin is.
    await h.page.keyboard.press("Enter");
    await expect(pin(h.page, "Gamma")).toHaveClass(/is-open/);
    await pin(h.page, "Gamma").focus();
    await h.page.keyboard.press("Shift+F10");
    await h.page.getByRole("menuitem", { name: "Unpin", exact: true }).click();
    await expect.poll(() => order(h.page)).toEqual(["Alpha", "Beta"]);
  } finally {
    await h.close();
  }
});
