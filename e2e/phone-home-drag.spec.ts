import { expect, type Locator, type Page, test } from "@playwright/test";
import { finger, holdsFelt, notesOnPhone, openPhone, PHONE, pinsOnPhone } from "./phoneApp";

// Dragging Home's rows with a finger (useRowHold, useSidebarDrag): the real
// Android app over a stand-in disk, so every outcome is read from its files.

test.use(PHONE);

/** Past HOLD_MS. */
const HOLD = 500;
/** Past SPRING_OPEN_MS. */
const REST = 700;

const FILES = {
  "Plan.md": "Plan.\n",
  "Ideas.md": "Ideas.\n",
  "Home/List.md": "List.\n",
  "Work/Brief.md": "Brief.\n",
  "Work/Archive/Old.md": "Old.\n",
};

const list = (page: Page) => page.locator(".sidebar-scroll");
const note = (page: Page, title: string) =>
  list(page).locator("[data-note-id]").filter({ hasText: title });
const folder = (page: Page, path: string) => list(page).locator(`[data-folder-path="${path}"]`);
const pins = (page: Page) => page.locator("[data-pinned-id]");
const pin = (page: Page, title: string) => pins(page).filter({ hasText: title });
const lifted = (page: Page) => page.locator(".sidebar-drag-label");
const bar = (page: Page) => page.getByTestId("root-drop-bar");
const lit = (page: Page) => page.locator("[data-drop-target]");
const menu = (page: Page) => page.getByRole("menu");
const scrollTop = (page: Page) => list(page).evaluate((el) => el.scrollTop);

const middle = async (row: Locator) => {
  const b = (await row.boundingBox())!;
  return { x: b.x + 90, y: b.y + b.height / 2 };
};
const touch = async (page: Page) => finger(await page.context().newCDPSession(page));
type Finger = Awaited<ReturnType<typeof touch>>;

/** Hold `row` till it lifts, at its middle or `x`; the finger stays down. */
async function hold(page: Page, f: Finger, row: Locator, x?: number) {
  const mid = await middle(row);
  const at = { x: x ?? mid.x, y: mid.y };
  await f.down(at.x, at.y);
  await page.waitForTimeout(HOLD);
  await expect(lifted(page)).toBeVisible();
  return at;
}
async function carry(f: Finger, from: { x: number; y: number }, to: { x: number; y: number }) {
  for (let i = 1; i <= 8; i++)
    await f.move(from.x + ((to.x - from.x) * i) / 8, from.y + ((to.y - from.y) * i) / 8);
}
async function dragOnto(page: Page, f: Finger, row: Locator, to: Locator) {
  const from = await hold(page, f, row);
  await carry(f, from, await middle(to));
}

/** The carried row's box, once its arrival has played. */
async function carried(page: Page) {
  await lifted(page).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const b = (await lifted(page).boundingBox())!;
  return { ...b, centre: b.x + b.width / 2, right: b.x + b.width, bottom: b.y + b.height };
}

test("a tap opens the note, and a swipe that begins on a row scrolls and lifts nothing", async ({
  page,
}) => {
  const many = Object.fromEntries(
    Array.from({ length: 40 }, (_, i) => [`Note ${String(i).padStart(2, "0")}.md`, "x\n"]),
  );
  await openPhone(page, many);
  const f = await touch(page);
  const at = { x: 120, y: 600 };
  await f.down(at.x, at.y);
  await carry(f, at, { x: at.x, y: 250 });
  // Held still at the end of the swipe: it stays a scroll, however long.
  await page.waitForTimeout(HOLD);
  await expect(lifted(page)).toHaveCount(0);
  await f.up();
  expect(await scrollTop(page)).toBeGreaterThan(200);
  expect(await holdsFelt(page)).toBe(0);
  await expect(menu(page)).toHaveCount(0);

  await page.waitForTimeout(400); // the fling
  const row = note(page, "Note 30");
  await row.scrollIntoViewIfNeeded();
  await row.tap();
  await expect(page.locator("[data-title]").first()).toHaveText("Note 30");
});

test("a hold is felt once and lifts the row; let go, it is the row's menu and nothing moved", async ({
  page,
}) => {
  await openPhone(page, FILES);
  const f = await touch(page);
  await hold(page, f, note(page, "Plan"));
  expect(await holdsFelt(page)).toBe(1);
  await expect(lifted(page)).toHaveText("Plan");
  // Over the finger, whole, where it can be seen.
  const row = (await note(page, "Plan").boundingBox())!;
  const up = await carried(page);
  expect(up.bottom).toBeLessThan(row.y + row.height / 2);
  await expect(note(page, "Plan")).toHaveCSS("opacity", "0.4");
  await expect(menu(page)).toHaveCount(0);
  await f.up();
  await expect(menu(page)).toBeVisible();
  await expect(menu(page).getByRole("menuitem", { name: /Move to/ })).toBeVisible();
  await expect(lifted(page)).toHaveCount(0);
  // Not opened: the release was no tap.
  await expect(list(page)).toBeVisible();
  expect(await notesOnPhone(page)).toEqual(Object.keys(FILES).sort());
});

test("a folder's hold is its menu, and leaves it as it was, open or closed", async ({ page }) => {
  await openPhone(page, FILES);
  const f = await touch(page);
  await hold(page, f, folder(page, "Work"));
  // The glyph goes with the name.
  await expect(lifted(page).locator("svg")).toHaveCount(1);
  await expect(lifted(page)).toHaveText("Work");
  await f.up();
  await expect(menu(page).getByRole("menuitem", { name: /Rename/ })).toBeVisible();
  await expect(folder(page, "Work")).toHaveAttribute("aria-expanded", "false");
});

test("a note goes into the folder that is lit", async ({ page }) => {
  await openPhone(page, FILES);
  const f = await touch(page);
  await dragOnto(page, f, note(page, "Plan"), folder(page, "Home"));
  await expect(lit(page)).toHaveCount(1);
  await expect(folder(page, "Home")).toHaveAttribute("data-drop-target", "");
  // Already at the top: no way out of a folder is offered.
  await expect(bar(page)).toBeHidden();
  await f.up();
  await expect
    .poll(() => notesOnPhone(page))
    .toEqual(["Home/List.md", "Home/Plan.md", "Ideas.md", "Work/Archive/Old.md", "Work/Brief.md"]);
  await expect(menu(page)).toHaveCount(0);
  await expect(lifted(page)).toHaveCount(0);
});

test("a rest opens a closed folder, and the drop goes into the one inside", async ({ page }) => {
  await openPhone(page, FILES);
  const f = await touch(page);
  const from = await hold(page, f, note(page, "Ideas"));
  const work = await middle(folder(page, "Work"));
  await carry(f, from, work);
  await page.waitForTimeout(REST);
  await expect(folder(page, "Work")).toHaveAttribute("aria-expanded", "true");
  await carry(f, work, await middle(folder(page, "Work/Archive")));
  await expect(folder(page, "Work/Archive")).toHaveAttribute("data-drop-target", "");
  await f.up();
  await expect.poll(() => notesOnPhone(page)).toContain("Work/Archive/Ideas.md");
});

test("a folder goes into another with all it holds, never into itself or its own", async ({
  page,
}) => {
  await openPhone(page, FILES);
  await folder(page, "Work").tap();
  const f = await touch(page);
  // Onto its own child: nothing lit, nothing moved.
  await dragOnto(page, f, folder(page, "Work"), folder(page, "Work/Archive"));
  await expect(lit(page)).toHaveCount(0);
  await f.up();
  await expect(lifted(page)).toHaveCount(0);
  expect(await notesOnPhone(page)).toEqual(Object.keys(FILES).sort());

  await dragOnto(page, f, folder(page, "Work"), folder(page, "Home"));
  await f.up();
  await expect
    .poll(() => notesOnPhone(page))
    .toEqual([
      "Home/List.md",
      "Home/Work/Archive/Old.md",
      "Home/Work/Brief.md",
      "Ideas.md",
      "Plan.md",
    ]);
});

test("the bar at the top takes a note or a folder out to the location itself", async ({ page }) => {
  await openPhone(page, FILES);
  await folder(page, "Work").tap();
  const f = await touch(page);
  const from = await hold(page, f, note(page, "Brief"));
  await expect(bar(page)).toBeHidden(); // not for a hold that may only want the menu
  await carry(f, from, { x: from.x, y: from.y - 30 });
  await expect(bar(page)).toBeVisible();
  await expect(bar(page)).toContainText("Move to");
  await carry(f, { x: from.x, y: from.y - 30 }, await middle(bar(page)));
  await expect(bar(page)).toHaveAttribute("data-drop-target", "");
  await f.up();
  await expect.poll(() => notesOnPhone(page)).toContain("Brief.md");
  await expect(bar(page)).toBeHidden();

  const next = await hold(page, f, folder(page, "Work/Archive"));
  await carry(f, next, { x: next.x, y: next.y - 30 });
  await carry(f, { x: next.x, y: next.y - 30 }, await middle(bar(page)));
  await f.up();
  await expect.poll(() => notesOnPhone(page)).toContain("Archive/Old.md");
});

test("near an edge the list scrolls under the finger, but not under a hold that has not moved", async ({
  page,
}) => {
  const many = Object.fromEntries(
    Array.from({ length: 30 }, (_, i) => [`F${String(i).padStart(2, "0")}/n.md`, "x\n"]),
  );
  await openPhone(page, { ...many, "Loose.md": "x\n" });
  const f = await touch(page);
  const rows = list(page).locator("[data-folder-path]");
  const edge = await rows.evaluateAll(
    (els) => els.findIndex((el) => el.getBoundingClientRect().bottom > window.innerHeight - 20) - 1,
  );
  const from = await hold(page, f, rows.nth(edge));
  await page.waitForTimeout(400);
  expect(await scrollTop(page)).toBe(0);
  const low = { x: from.x, y: 790 };
  await carry(f, from, { x: from.x, y: from.y - 40 });
  await carry(f, { x: from.x, y: from.y - 40 }, low);
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(150);
  // Back over the middle: it stops there.
  await carry(f, low, { x: from.x, y: 400 });
  const there = await scrollTop(page);
  await page.waitForTimeout(200);
  expect(await scrollTop(page)).toBe(there);
  await f.cancel();
});

test("Back, a second finger, and the system taking the touch: nothing moves by accident", async ({
  page,
}) => {
  await openPhone(page, FILES);
  const f = await touch(page);
  const before = Object.keys(FILES).sort();

  // Android's Back is an Escape to the app (usePhoneScreens).
  await dragOnto(page, f, note(page, "Plan"), folder(page, "Work"));
  await page.waitForTimeout(REST);
  await expect(folder(page, "Work")).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(lit(page)).toHaveCount(0);
  await expect(folder(page, "Work")).toHaveAttribute("aria-expanded", "false");
  await f.up();
  await expect(menu(page)).toHaveCount(0);

  await dragOnto(page, f, note(page, "Plan"), folder(page, "Work"));
  await f.cancel();
  await expect(lifted(page)).toHaveCount(0);
  await expect(lit(page)).toHaveCount(0);

  // The app sent to the background mid-drag.
  await dragOnto(page, f, note(page, "Plan"), folder(page, "Work"));
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(lifted(page)).toHaveCount(0);
  await f.up();

  // Let go over another note: no destination.
  await dragOnto(page, f, note(page, "Plan"), note(page, "Ideas"));
  await expect(lit(page)).toHaveCount(0);
  await f.up();
  await expect(menu(page)).toHaveCount(0);

  // And the list still answers a tap.
  expect(await notesOnPhone(page)).toEqual(before);
  await folder(page, "Work").tap();
  await expect(folder(page, "Work")).toHaveAttribute("aria-expanded", "true");
});

test("a second finger beside a held row leaves the drag to the first", async ({ page }) => {
  await openPhone(page, FILES);
  const cdp = await page.context().newCDPSession(page);
  const f = finger(cdp);
  const from = await hold(page, f, note(page, "Plan"));
  const home = await middle(folder(page, "Home"));
  await carry(f, from, home);
  const both = (type: "touchStart" | "touchMove") =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: [
        { ...home, id: 0 },
        { x: 300, y: 700, id: 1 },
      ],
    });
  await both("touchStart");
  await both("touchMove");
  await expect(folder(page, "Home")).toHaveAttribute("data-drop-target", "");
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(() => notesOnPhone(page)).toContain("Home/Plan.md");
});

test("a pin is put in a new place, and its file stays where it is", async ({ page }) => {
  const order = ["Plan.md", "Ideas.md", "Work/Brief.md"];
  await openPhone(page, FILES, order);
  await expect(pins(page)).toHaveText(["Plan", "Ideas", "Brief"]);
  const f = await touch(page);
  const from = await hold(page, f, pin(page, "Brief"));
  const top = await middle(pin(page, "Plan"));
  await carry(f, from, { x: top.x, y: top.y - 5 });
  await expect(bar(page)).toBeHidden();
  await f.up();
  await expect(pins(page)).toHaveText(["Brief", "Plan", "Ideas"]);
  await expect.poll(() => pinsOnPhone(page)).toEqual(["Work/Brief.md", "Plan.md", "Ideas.md"]);
  expect(await notesOnPhone(page)).toEqual(Object.keys(FILES).sort());
});

test("a note carried to Pinned is pinned where the line shows, and a folder is not", async ({
  page,
}) => {
  await openPhone(page, FILES, ["Plan.md", "Home/List.md"]);
  await expect(pins(page)).toHaveCount(2);
  const f = await touch(page);
  const from = await hold(page, f, note(page, "Ideas"));
  const second = (await pin(page, "List").boundingBox())!;
  await carry(f, from, { x: 120, y: second.y + 6 });
  await expect(page.locator(".pin-drop-line")).toHaveCount(1);
  await expect(lit(page)).toHaveCount(0);
  await f.up();
  await expect.poll(() => pinsOnPhone(page)).toEqual(["Plan.md", "Ideas.md", "Home/List.md"]);
  expect(await notesOnPhone(page)).toEqual(Object.keys(FILES).sort());

  const folderFrom = await hold(page, f, folder(page, "Work"));
  await carry(f, folderFrom, { x: 120, y: second.y + 6 });
  await expect(page.locator(".pin-drop-line")).toHaveCount(0);
  await f.up();
  expect(await pinsOnPhone(page)).toHaveLength(3);
});

test("a folded Pinned opens on a rest, and folds again if nothing was pinned", async ({ page }) => {
  await openPhone(page, FILES, ["Plan.md"]);
  const toggle = page.getByTestId("home-pinned-toggle");
  await toggle.tap();
  await expect(pins(page)).toHaveCount(0);
  const f = await touch(page);
  await dragOnto(page, f, note(page, "Ideas"), toggle);
  await page.waitForTimeout(REST);
  await expect(pins(page)).toHaveCount(1);
  await f.cancel();
  await expect(pins(page)).toHaveCount(0);
  expect(await pinsOnPhone(page)).toEqual(["Plan.md"]);
});

test("a pinned note carried onto a folder moves there and stays pinned; past the pins, nothing", async ({
  page,
}) => {
  await openPhone(page, FILES, ["Plan.md", "Work/Brief.md"]);
  const f = await touch(page);
  // An overshoot onto the location's name, right under the pins.
  await dragOnto(page, f, pin(page, "Brief"), page.getByTestId("home-location-name"));
  await expect(lit(page)).toHaveCount(0);
  await f.up();
  expect(await notesOnPhone(page)).toEqual(Object.keys(FILES).sort());

  await dragOnto(page, f, pin(page, "Plan"), folder(page, "Home"));
  await expect(folder(page, "Home")).toHaveAttribute("data-drop-target", "");
  await f.up();
  await expect.poll(() => notesOnPhone(page)).toContain("Home/Plan.md");
  await expect.poll(() => pinsOnPhone(page)).toEqual(["Home/Plan.md", "Work/Brief.md"]);
  await expect(pins(page)).toHaveText(["Plan", "Brief"]);
});

test("a recent card is not picked up: its row still swipes", async ({ page }) => {
  await openPhone(page, FILES);
  const f = await touch(page);
  const at = await middle(page.getByTestId("recent-card").first());
  await f.down(at.x, at.y);
  await page.waitForTimeout(HOLD);
  await expect(lifted(page)).toHaveCount(0);
  await f.cancel();
});

test("a pin let go in the empty space under the list moves nothing, its heading in view or not", async ({
  page,
}) => {
  const many = Object.fromEntries(
    Array.from({ length: 14 }, (_, i) => [`N${String(i).padStart(2, "0")}.md`, "x\n"]),
  );
  const files = { ...many, "Work/Brief.md": "Brief.\n" };
  await openPhone(page, files, ["Work/Brief.md"]);
  const f = await touch(page);
  const heading = page.getByTestId("home-location-name");
  const under = { x: 120, y: 780 };
  const emptyThere = () =>
    page.evaluate(({ x, y }) => {
      const at = document.elementFromPoint(x, y);
      return !!at?.closest(".sidebar-scroll") && !at.closest("[data-note-id], [data-folder-path]");
    }, under);

  // Carried down until the list has scrolled its heading away under the finger.
  const from = await hold(page, f, pin(page, "Brief"));
  await carry(f, from, under);
  await expect.poll(async () => (await heading.boundingBox())!.y).toBeLessThan(0);
  await expect.poll(emptyThere).toBe(true);
  await expect(lit(page)).toHaveCount(0);
  await f.up();
  await expect(lifted(page)).toHaveCount(0);
  await page.waitForTimeout(400); // past the save debounce
  expect(await notesOnPhone(page)).toEqual(Object.keys(files).sort());
  expect(await pinsOnPhone(page)).toEqual(["Work/Brief.md"]);
});

test("pins longer than the screen: the list scrolls under one being ordered, both ways", async ({
  page,
}) => {
  const names = Array.from({ length: 30 }, (_, i) => `P${String(i).padStart(2, "0")}`);
  const paths = names.map((n) => `${n}.md`);
  await openPhone(page, Object.fromEntries(paths.map((p) => [p, "x\n"])), paths);
  const f = await touch(page);

  // The first, carried to the bottom edge and held there, then set down
  // where the finger is: under a pin that was off screen when it was lifted.
  const from = await hold(page, f, pin(page, "P00"));
  await carry(f, from, { x: from.x, y: 785 });
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(300);
  await carry(f, { x: from.x, y: 785 }, { x: from.x, y: 400 });
  await page.waitForTimeout(200);
  // Its own row has slid to the place under the finger.
  const own = (await pin(page, "P00").boundingBox())!;
  expect(Math.abs(own.y + own.height / 2 - 400)).toBeLessThan(own.height);
  await expect(lit(page)).toHaveCount(0);
  await f.up();
  await expect.poll(async () => (await pinsOnPhone(page)).indexOf("P00.md")).toBeGreaterThan(8);
  const order = await pinsOnPhone(page);
  const at = order.indexOf("P00.md");
  expect(order.filter((p) => p !== "P00.md")).toEqual(paths.slice(1));
  await expect(pins(page)).toHaveText(order.map((p) => p.replace(".md", "")));

  // And back up to the top.
  await page.waitForTimeout(300);
  const again = await hold(page, f, pin(page, "P00"));
  await carry(f, again, { x: again.x, y: 60 });
  await expect.poll(() => scrollTop(page)).toBe(0);
  await carry(f, { x: again.x, y: 60 }, { x: again.x, y: from.y });
  await f.up();
  await expect.poll(() => pinsOnPhone(page)).toEqual(paths);
  expect(at).toBeGreaterThan(8);
  expect(await notesOnPhone(page)).toEqual(paths);
});

test("a row picked up by its right side stands centred over the finger, and stays so as it moves", async ({
  page,
}) => {
  await openPhone(page, FILES);
  const f = await touch(page);
  const row = folder(page, "Work");
  const box = (await row.boundingBox())!;
  const from = await hold(page, f, row, box.x + box.width - 60);
  const up = await carried(page);
  expect(Math.abs(up.centre - from.x)).toBeLessThan(1);
  expect(from.y - up.bottom).toBeGreaterThanOrEqual(27.5);
  expect(from.y - up.bottom).toBeLessThanOrEqual(36);
  // The glyph and the name travel as one.
  const glyph = (await lifted(page).locator("svg").boundingBox())!;
  const name = (await lifted(page).locator("span").boundingBox())!;
  expect(glyph.x).toBeGreaterThan(up.x);
  expect(name.x).toBeGreaterThan(glyph.x + glyph.width);
  expect(name.x + name.width).toBeLessThan(up.right);

  for (const at of [
    { x: from.x - 40, y: from.y + 25 },
    { x: 150, y: 420 },
    { x: 240, y: 300 },
  ]) {
    await f.move(at.x, at.y);
    const now = (await lifted(page).boundingBox())!;
    expect(Math.abs(now.x + now.width / 2 - at.x)).toBeLessThan(1);
    expect(Math.abs(now.y + now.height - (at.y - (from.y - up.bottom)))).toBeLessThan(1);
  }

  // What takes it is under the finger, not under the row in the air.
  await carry(f, { x: 240, y: 300 }, { x: from.x, y: (await middle(folder(page, "Home"))).y });
  await expect(folder(page, "Home")).toHaveAttribute("data-drop-target", "");
  await f.up();
  await expect.poll(() => notesOnPhone(page)).toContain("Home/Work/Brief.md");
});

test("a carried row stops at the screen's edges, long name or short, whole at any size", async ({
  page,
}) => {
  const long = "A note whose name is a good deal longer than the phone is wide, twice over";
  await openPhone(page, { ...FILES, [`${long}.md`]: "x\n" });
  const wide = page.viewportSize()!.width;
  const f = await touch(page);
  for (const zoom of ["", "1.6"]) {
    // The interface size, as the app draws it.
    if (zoom) await page.evaluate((z) => document.body.style.setProperty("zoom", z), zoom);
    for (const title of ["Plan", long]) {
      const from = await hold(page, f, note(page, title));
      await f.move(2, from.y - 40);
      const left = await carried(page);
      expect(left.x).toBeGreaterThanOrEqual(7.5);
      expect(left.x).toBeLessThan(9);
      await f.move(wide - 2, from.y - 40);
      const right = await carried(page);
      expect(right.right).toBeLessThanOrEqual(wide - 7.5);
      expect(right.right).toBeGreaterThan(wide - 9);
      expect(right.x).toBeGreaterThanOrEqual(7.5);
      await f.cancel();
      await expect(lifted(page)).toHaveCount(0);
    }
  }
});

test("a row rises from its own place, and the finger never waits for it", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await openPhone(page, FILES);
  // Slow enough to be stopped at its first frame.
  await page.addStyleTag({ content: ":root { --motion-enter: 60s !important; }" });
  const f = await touch(page);
  const row = folder(page, "Work");
  const words = (await row.locator("svg").first().boundingBox())!;
  const box = (await row.boundingBox())!;
  const from = await hold(page, f, row, box.x + box.width - 60);
  const travels = await lifted(page).evaluate((el) => {
    const all = el.getAnimations();
    for (const a of all) {
      a.pause();
      a.currentTime = 0;
    }
    return all.length;
  });
  expect(travels).toBe(1);
  // Its glyph over the row's own.
  const start = (await lifted(page).boundingBox())!;
  const glyph = (await lifted(page).locator("svg").boundingBox())!;
  expect(Math.abs(glyph.x - words.x)).toBeLessThan(2);
  expect(Math.abs(start.y - box.y)).toBeLessThan(2);
  // Moved mid-rise, it goes as far as the finger goes, at once.
  await f.move(from.x - 60, from.y + 35);
  const moved = (await lifted(page).boundingBox())!;
  expect(moved.x - start.x).toBeCloseTo(-60, 0);
  expect(moved.y - start.y).toBeCloseTo(35, 0);
  await f.cancel();
});

test("with reduced motion it is over the finger from the first frame", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openPhone(page, FILES);
  await page.addStyleTag({ content: ":root { --motion-enter: 60s !important; }" });
  const f = await touch(page);
  const row = note(page, "Plan");
  const box = (await row.boundingBox())!;
  const from = await hold(page, f, row, box.x + box.width - 60);
  expect(await lifted(page).evaluate((el) => el.getAnimations().length)).toBe(0);
  const up = (await lifted(page).boundingBox())!;
  expect(Math.abs(up.x + up.width / 2 - from.x)).toBeLessThan(1);
  await f.cancel();
  await expect(lifted(page)).toHaveCount(0);
});
