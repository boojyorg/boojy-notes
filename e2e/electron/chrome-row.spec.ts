/**
 * The chrome row's controls and the note's name share one line, and the name
 * stays clear of all of them — whatever the window width, and in either
 * sidebar state. Review H12 found the reserve measured from the web inset, so
 * on macOS the toggle was drawn over the first letters at 1,200px and at 700px
 * alike; since 2026-09-12 there are up to five controls in front of the name
 * rather than one, and since 2026-09-15 the name sits centred in a band that
 * must clear all of them by `PATH_AIR`. This spec is a real guard on macOS and
 * a plain layout check elsewhere; `note-path.spec.ts` covers the path itself.
 */
import { expect, type Page, test } from "@playwright/test";
import { PATH_AIR } from "../../src/components/EditorChrome";
import { MOD, launchApp, settled, setWidth } from "./harness";
import {
  EDITOR_FLOOR_W,
  HEADER_AIR,
  HEADER_RIGHT_INSET,
  MAC_TRAFFIC_INSET,
  SIDEBAR_HANDLE_W,
  SIDEBAR_MIN_W,
  WINDOW_MIN_W,
} from "../../src/constants/layout";

/** A transitioned margin can settle a hundredth of a pixel short of its target. */
const SUBPIXEL = 0.5;

/** Back and Forward: left of the note's name in both sidebar states. */
const HISTORY_CONTROLS = ["Back", "Forward"];
/** The chrome buttons left of the note's name while the sidebar is away, in DOM order. */
const LEFT_CONTROLS = ["Toggle sidebar", "New note", "Search notes", ...HISTORY_CONTROLS];

/**
 * The name's box once the layout has settled: the path's, whose edges are the
 * text's (the name's own box reaches 5px further each side for its hover pill,
 * which is not ink). The sidebar collapses and the row's inset eases on the
 * panel's clock, and a window resize inside that window measures a row in
 * flux. Assertions on the name therefore poll.
 */
async function titleBox(page: Page) {
  const b = await page.getByTestId("note-path").boundingBox();
  expect(b, "path box").not.toBeNull();
  return { x: b!.x, right: b!.x + b!.width, y: b!.y, height: b!.height };
}

/** The right edge of the rightmost chrome control on the title's row. */
async function controlsRight(page: Page, titles: string[]) {
  let right = 0;
  let mid = 0;
  for (const title of titles) {
    const box = await page.locator(`[aria-label='${title}']:not([inert] *)`).boundingBox();
    expect(box, `${title} box`).not.toBeNull();
    if (box!.x + box!.width > right) {
      right = box!.x + box!.width;
      mid = box!.y + box!.height / 2;
    }
  }
  return { right, mid };
}

test("the chrome row's controls never overlap the note's name, wide or narrow", async () => {
  // WINDOW_MIN_W is the window's minimum (electron/main.js).
  const h = await launchApp({ "Link end.md": "Alpha.\n" });
  try {
    await h.openNote("Link end");

    // Expanded: only Back and Forward stand in front of the name, so it starts
    // past them and the band's air, at every width, since the sidebar stays in
    // the layout at the minimum too.
    for (const width of [1200, WINDOW_MIN_W]) {
      await setWidth(h, width);
      const { right } = await controlsRight(h.page, HISTORY_CONTROLS);
      const more = await h.page.locator("button[aria-label='Note actions']").boundingBox();
      const mid = more!.y + more!.height / 2;
      await expect
        .poll(async () => (await titleBox(h.page)).x, {
          message: `title left, expanded at ${width}`,
        })
        .toBeGreaterThanOrEqual(right + PATH_AIR - SUBPIXEL);
      // The name still has room to read in, and stays clear of the ··· .
      await expect
        .poll(async () => (await titleBox(h.page)).right, {
          message: `title right, expanded at ${width}`,
        })
        .toBeLessThanOrEqual(more!.x - PATH_AIR + SUBPIXEL);
      const n = await titleBox(h.page);
      expect(mid).toBeGreaterThan(n.y);
      expect(mid).toBeLessThan(n.y + n.height);
    }
    await setWidth(h, 1200);

    await h.page.locator("[aria-label='Toggle sidebar']:not([inert] *)").click();
    await settled(h.page);
    await expect(h.page.locator("[aria-label='Toggle sidebar']:not([inert] *)")).toBeVisible();

    // Collapsed: five controls, and the name still starts past the last.
    for (const width of [1200, 700, WINDOW_MIN_W]) {
      await setWidth(h, width);
      const { right, mid } = await controlsRight(h.page, LEFT_CONTROLS);
      const more = await h.page.locator("button[aria-label='Note actions']").boundingBox();
      await expect
        .poll(async () => (await titleBox(h.page)).x, {
          message: `title left at ${width}, collapsed`,
        })
        .toBeGreaterThanOrEqual(right + PATH_AIR - SUBPIXEL);
      // The name still has room to read in, and stays clear of the ··· .
      await expect
        .poll(async () => (await titleBox(h.page)).right, { message: `title right at ${width}` })
        .toBeLessThanOrEqual(more!.x - PATH_AIR + SUBPIXEL);
      // Same row: the controls' centre falls within the label's line box, and
      // nothing has wrapped to a second line.
      const n = await titleBox(h.page);
      expect(mid).toBeGreaterThan(n.y);
      expect(mid).toBeLessThan(n.y + n.height);
    }
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("a very long name yields to the controls rather than covering them", async () => {
  const long = "A note with a deliberately and extravagantly long file name for this test";
  const h = await launchApp({ [`${long}.md`]: "Alpha.\n" });
  try {
    await h.openNote(long);
    await h.page.locator("[aria-label='Toggle sidebar']:not([inert] *)").click();
    await settled(h.page);
    await setWidth(h, WINDOW_MIN_W);
    const { right } = await controlsRight(h.page, LEFT_CONTROLS);
    const more = await h.page.locator("button[aria-label='Note actions']").boundingBox();
    await expect
      .poll(async () => (await titleBox(h.page)).x)
      .toBeGreaterThanOrEqual(right + PATH_AIR - SUBPIXEL);
    await expect
      .poll(async () => (await titleBox(h.page)).right)
      .toBeLessThanOrEqual(more!.x - PATH_AIR + SUBPIXEL);
    // Truncated, not wrapped: the name's own box is one line (the path's box
    // is the chrome button's 32px for a root note, since 2026-09-16).
    const name = await h.page.getByRole("textbox", { name: "Name in toolbar" }).boundingBox();
    expect(name!.height).toBeLessThan(30);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

/**
 * macOS full screen hides the traffic lights, so the inset that clears them
 * (86px in front of the wordmark expanded, and of the whole left group
 * collapsed) was dead space there, and the note's name sat a long way right
 * for nothing (2026-09-14). Both fall back to the ordinary inset while full
 * screen is on and return when it ends. Only macOS has the lights, so this is
 * a macOS-only guard; elsewhere the inset never applies.
 */
test("full screen drops the traffic-light inset and leaving it brings it back", async () => {
  test.skip(process.platform !== "darwin", "the traffic lights are macOS's");
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  const setFullScreen = (on: boolean) =>
    h.app.evaluate(({ BrowserWindow }, v) => {
      BrowserWindow.getAllWindows()[0].setFullScreen(v);
    }, on);
  const leftOf = async (name: string) =>
    (await h.page.locator(`[aria-label='${name}']:not([inert] *)`).boundingBox())!.x;
  const wordmarkLeft = async () => (await h.page.getByTestId("sidebar-wordmark").boundingBox())!.x;
  try {
    await h.openNote("Alpha");
    await setWidth(h, 1200);
    const wordmark = h.page.getByTestId("sidebar-wordmark");
    const atRest = (await wordmark.boundingBox())!.x;
    expect(atRest).toBe(MAC_TRAFFIC_INSET);

    // Expanded: the wordmark moves back to the header's own inset...
    await setFullScreen(true);
    await expect.poll(() => wordmarkLeft(), { timeout: 10000 }).toBeLessThan(40);
    // ...and collapsed, the group starts at the web inset with the name past it.
    await h.page.locator("[aria-label='Toggle sidebar']:not([inert] *)").click();
    await settled(h.page);
    await expect.poll(() => leftOf("Toggle sidebar")).toBe(10);
    await settled(h.page);
    const { right } = await controlsRight(h.page, LEFT_CONTROLS);
    const n = await titleBox(h.page);
    expect(n.x).toBeGreaterThanOrEqual(right + PATH_AIR - SUBPIXEL);

    // Leaving full screen restores the inset in both states.
    await setFullScreen(false);
    await expect.poll(() => leftOf("Toggle sidebar"), { timeout: 10000 }).toBe(MAC_TRAFFIC_INSET);
    await h.page.locator("[aria-label='Toggle sidebar']:not([inert] *)").click();
    await settled(h.page);
    await expect.poll(() => wordmarkLeft()).toBe(atRest);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await setFullScreen(false).catch(() => {});
    await h.close();
  }
});

// The sidebar yields before the note does (2026-09-14). A sidebar dragged
// wide keeps that width as a preference, but in a narrow window it is drawn
// no wider than leaves the editor its floor, down to the sidebar's own
// minimum at the window's; widening the window gives the dragged width back.
test("a wide sidebar yields to the editor in a narrow window, and comes back", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  try {
    await h.openNote("Alpha");
    await setWidth(h, 1200);
    const row = h.page.locator("[data-note-id]").first();
    const sidebarWidth = async () => {
      // Read it off the divider's left edge, which sits exactly at the
      // sidebar's right edge. (On Windows and Linux its top piece in the
      // window strip is a second match; take the main one.)
      const handle = await h.page
        .locator("#main-content")
        .getByTestId("sidebar-divider")
        .boundingBox();
      expect(handle, "drag handle").not.toBeNull();
      return Math.round(handle!.x);
    };
    // Drag the divider out to 380px.
    const start = await sidebarWidth();
    // Pressed 3px into the grab area, beside the line: the divider keeps
    // that offset rather than jumping to the pointer.
    await h.page.mouse.move(start + 3, 400);
    await h.page.mouse.down();
    await h.page.mouse.move(383, 400, { steps: 8 });
    await h.page.mouse.up();
    await expect.poll(sidebarWidth).toBe(380);

    await setWidth(h, 600);
    await expect.poll(sidebarWidth).toBe(600 - SIDEBAR_HANDLE_W - EDITOR_FLOOR_W);
    // The note has its floor beside it: the row is visible and the title
    // starts past the sidebar and its handle.
    await expect(row).toBeVisible();
    const title = await titleBox(h.page);
    expect(title.x).toBeGreaterThanOrEqual(600 - EDITOR_FLOOR_W);

    await setWidth(h, WINDOW_MIN_W);
    await expect.poll(sidebarWidth).toBe(SIDEBAR_MIN_W);
    // The header row is whole at the minimum: the toggle ends inside the panel
    // and the wordmark keeps its air before Search (2026-09-16; at a bare 200
    // the toggle lost 26px past the divider once Search joined the row).
    const toggle = (await h.page
      .locator("[aria-label='Toggle sidebar']:not([inert] *)")
      .boundingBox())!;
    expect(toggle.x + toggle.width).toBeLessThanOrEqual(
      SIDEBAR_MIN_W - HEADER_RIGHT_INSET + SUBPIXEL,
    );
    const wordmark = (await h.page.getByTestId("sidebar-wordmark").boundingBox())!;
    const search = (await h.page
      .getByRole("button", { name: "Search notes", exact: true })
      .boundingBox())!;
    expect(search.x - (wordmark.x + wordmark.width)).toBeGreaterThanOrEqual(HEADER_AIR - SUBPIXEL);

    await setWidth(h, 1200);
    await expect.poll(sidebarWidth).toBe(380);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("the divider keeps its line after a hover and a drag, and a drag lights nothing else", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  try {
    await h.openNote("Alpha");
    await setWidth(h, 1100);
    const line = h.page.locator("#main-content").getByTestId("sidebar-divider");
    const paint = () => line.evaluate((el) => getComputedStyle(el).backgroundColor);
    const rest = await paint();
    expect(rest).not.toBe("rgba(0, 0, 0, 0)");
    const box = (await line.boundingBox())!;
    await h.page.mouse.move(box.x + 2, 400);
    await expect.poll(paint).not.toBe(rest);
    // Hovered, the line is 2px, centred: shadows each side, the layout unmoved.
    const shadow = await line.evaluate((el) => getComputedStyle(el).boxShadow);
    expect(shadow).toContain("-0.5px 0px 0px");
    expect(shadow).toContain(" 0.5px 0px 0px");
    expect((await line.boundingBox())!.width).toBe(box.width);
    await h.page.mouse.down();
    await h.page.mouse.move(box.x + 40, 400, { steps: 5 });
    // Mid-drag, nothing under the pointer answers it: a row passed over
    // would otherwise light up.
    for (const x of [box.x - 120, box.x + 300]) {
      expect(
        await h.page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.tagName, [x, 400]),
      ).toBe("BODY");
    }
    await h.page.mouse.up();
    await h.page.mouse.move(box.x + 300, 400);
    await expect.poll(paint).toBe(rest);
  } finally {
    await h.close();
  }
});

test("a divider drag ends when the window loses focus", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  try {
    await h.openNote("Alpha");
    await setWidth(h, 1100);
    const line = h.page.locator("#main-content").getByTestId("sidebar-divider");
    const box = (await line.boundingBox())!;
    await h.page.mouse.move(box.x + 2, 400);
    await h.page.mouse.down();
    await h.page.mouse.move(box.x + 40, 400, { steps: 5 });
    // Released in another app: the window only hears that it lost focus.
    await h.page.evaluate(() => window.dispatchEvent(new Event("blur")));
    const width = (await line.boundingBox())!.x;
    expect(
      await h.page.evaluate(() => document.documentElement.classList.contains("sidebar-dragging")),
    ).toBe(false);
    expect(
      await h.page.evaluate(
        ([px, py]) => document.elementFromPoint(px, py)?.tagName,
        [box.x + 300, 400],
      ),
    ).not.toBe("BODY");
    // Moving on no longer resizes.
    await h.page.mouse.move(box.x + 120, 400, { steps: 5 });
    expect((await line.boundingBox())!.x).toBe(width);
    await h.page.mouse.up();
  } finally {
    await h.close();
  }
});

test("no window-drag rectangle lies under a chrome button, in either sidebar state", async () => {
  test.skip(process.platform !== "darwin", "drag regions are macOS's");
  const h = await launchApp({ "University/Archive/Todd's Note.md": "Alpha.\n" });
  try {
    await h.page.locator('[role="treeitem"]').filter({ hasText: "University" }).click();
    await h.page.locator('[role="treeitem"]').filter({ hasText: "Archive" }).click();
    await h.openNote("Todd's Note");
    // Chromium applies app-region rectangles in DOM order, a later `drag`
    // unioning back over an earlier `no-drag`. A button inside or after the
    // drag element (the sidebar header's own wordmark and toggle) is
    // subtracted correctly; one that comes before it (the editor's chrome,
    // rendered ahead of the sidebar and the editor) is overridden, so no drag
    // rectangle may overlap a button that precedes it.
    const check = async (state: string) => {
      const overlaps = await h.page.evaluate(() => {
        const rect = (el: Element) => el.getBoundingClientRect();
        const drags = [...document.querySelectorAll<HTMLElement>('[style*="app-region: drag"]')];
        const buttons = [...document.querySelectorAll<HTMLElement>("button[aria-label]")].filter(
          (b) => !b.closest("[inert]") && rect(b).width > 0,
        );
        const hits: string[] = [];
        for (const d of drags) {
          const r = rect(d);
          if (r.width === 0 || r.right < 0) continue;
          for (const b of buttons) {
            const q = rect(b);
            const precedes = d.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_PRECEDING;
            if (
              precedes &&
              q.left < r.right &&
              q.right > r.left &&
              q.top < r.bottom &&
              q.bottom > r.top
            )
              hits.push(`${d.dataset.testid ?? d.className} over ${b.getAttribute("aria-label")}`);
          }
        }
        return { drags: drags.length, hits };
      });
      expect(overlaps.drags, `${state}: drag rectangles present`).toBeGreaterThan(0);
      expect(overlaps.hits, state).toEqual([]);
    };
    await check("expanded");
    // While the path's popup is open every drag region stands down, so a
    // press on the empty top row reaches the page and closes the popup.
    const regionModes = () =>
      h.page.evaluate(() =>
        [...document.querySelectorAll("[data-drag-region]")].map((el) =>
          getComputedStyle(el).getPropertyValue("app-region"),
        ),
      );
    expect(await regionModes()).toEqual(["drag", "drag"]);
    await h.page.getByTestId("note-path-folder").filter({ hasText: "Archive" }).click();
    await h.page.getByTestId("path-tree").waitFor();
    expect(await regionModes()).toEqual(["no-drag", "no-drag"]);
    await h.page.keyboard.press("Escape");
    await expect(h.page.getByTestId("path-tree")).toHaveCount(0);
    expect(await regionModes()).toEqual(["drag", "drag"]);
    await h.page.locator("[aria-label='Toggle sidebar']:not([inert] *)").click();
    await h.page.locator("[aria-label='Toggle sidebar']:not([inert] *)").waitFor();
    await settled(h.page);
    await check("collapsed");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("the selection toolbar over the top row opts out of the window drag", async () => {
  test.skip(process.platform !== "darwin", "drag regions are macOS's");
  const h = await launchApp({
    "Top.md": `# A heading on the first line\n\nBody.\n${"\n\nMore.".repeat(40)}\n`,
  });
  try {
    await h.openNote("Top");
    // Select part of a line just under the chrome row (the name scrolled
    // away): the toolbar stands above it, in the row, where only its bottom edge took a click (2026-09-29).
    const heading = h.page.locator("h1").first();
    await h.page.evaluate(() => {
      const scroller = document.querySelector(".editor-scroll") as HTMLElement;
      scroller.scrollTop = 70;
    });
    const b = (await heading.boundingBox())!;
    await h.page.mouse.move(b.x + 4, b.y + b.height / 2);
    await h.page.mouse.down();
    await h.page.mouse.move(b.x + 150, b.y + b.height / 2, { steps: 5 });
    await h.page.mouse.up();
    const bar = h.page.getByRole("toolbar", { name: "Text formatting" });
    await bar.waitFor();
    const found = await h.page.evaluate(() => {
      const bar = document.querySelector('[role="toolbar"][aria-label="Text formatting"]')!;
      const drag = document.querySelector('[data-testid="note-path-drag"]')!;
      const q = bar.getBoundingClientRect();
      const r = drag.getBoundingClientRect();
      return {
        overlaps: q.top < r.bottom && q.bottom > r.top && q.left < r.right && q.right > r.left,
        // A later no-drag subtracts from an earlier drag; an earlier one is overridden.
        after: !!(drag.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING),
        region: getComputedStyle(bar).getPropertyValue("app-region"),
      };
    });
    expect(found).toEqual({ overlaps: true, after: true, region: "no-drag" });
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

/*
 * The traffic lights are the system's: one size, wherever the window says.
 * The row they share is drawn at the interface size, so at any scale but 100%
 * the wordmark stood under them (small) or far below and right of them
 * (large). They now follow the row's middle, and the room the inset leaves
 * them is one distance on screen, with the app's own air after it. Needs the real window: the lights are placed by
 * the main process, told the scale over IPC.
 */
test("the traffic lights and the wordmark stay in line at every interface size", async () => {
  test.skip(process.platform !== "darwin", "the traffic lights are macOS's");
  const h = await launchApp({ "Alpha.md": "Alpha.\n" });
  const zoom = () => h.page.evaluate(() => document.documentElement.style.zoom);
  const lights = () =>
    h.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].getWindowButtonPosition(),
    );
  const box = async (selector: string) => (await h.page.locator(selector).boundingBox())!;
  /** The lights' middle and the wordmark's, from the window's top, in screen pixels. */
  const inLine = async (scale: number) => {
    await expect.poll(lights).toEqual({ x: 14, y: Math.round(25 * scale - 7) });
    const wordmark = await box("[data-testid='sidebar-wordmark']");
    // Clear of the lights (they end at 75px), by air that grows with the
    // interface and is never less than 100%'s.
    const air = (MAC_TRAFFIC_INSET - 75) * Math.max(1, scale);
    expect(Math.abs(wordmark.x - (75 + air))).toBeLessThan(1);
    // Level with them. At 100% the lights sit 1.5px under the wordmark's middle,
    // by eye; that grows with the scale and no further (a pixel for rounding).
    const lightsMiddle = (await lights())!.y + 7;
    const apart = Math.abs(wordmark.y + wordmark.height / 2 - lightsMiddle);
    expect(apart).toBeLessThanOrEqual(1.5 * scale + 1);
  };
  try {
    await h.openNote("Alpha");
    await setWidth(h, 1200);
    await inLine(1);

    for (let i = 0; i < 12; i++) await h.page.keyboard.press(`${MOD}+=`);
    await expect.poll(zoom).toBe("200%");
    await settled(h.page);
    await inLine(2);

    for (let i = 0; i < 16; i++) await h.page.keyboard.press(`${MOD}+-`);
    await expect.poll(zoom).toBe("50%");
    await settled(h.page);
    await inLine(0.5);
    // The inset takes more of the header here, and the row still holds its toggle.
    const toggle = await box("[aria-label='Toggle sidebar']:not([inert] *)");
    const editor = await box(".editor-scroll");
    expect(toggle.x + toggle.width).toBeLessThanOrEqual(editor.x + SUBPIXEL);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});
