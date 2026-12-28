import { expect, type Page, test } from "@playwright/test";
import { fakeDropbox, keptOnPhone, openPhone, PHONE } from "./phoneApp";

// Connecting Dropbox and reading whose it is, in the real Android app over a
// stand-in disk and a made-up Dropbox: every account here is fictional.

test.use(PHONE);

const ALEX = { id: "dbid:alex", email: "alex@example.com" };
const SAM = { id: "dbid:sam", email: "sam@example.com" };
const FILES = { "Plan.md": "Plan.\n", "Ideas.md": "Ideas.\n" };
const CONNECTED = {
  "state/binding.json": { folder: "Personal", accountId: ALEX.id },
  "state/dropbox.json": { refreshToken: "made-up", accountId: ALEX.id },
};

const settings = (page: Page) => page.getByTestId("phone-settings");
const main = (page: Page) => page.getByTestId("location-main");
const confirm = (page: Page) => page.getByRole("dialog", { name: "Connect to Dropbox" });

const details = (page: Page) => page.getByRole("dialog", { name: "Location details" });

async function openDetails(page: Page) {
  await page.getByTestId("location-more-main").click();
  await page.getByRole("menuitem", { name: "Location details" }).click();
}
async function openSettings(page: Page) {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await expect(settings(page)).toBeVisible();
}
async function startConnect(page: Page) {
  await page.getByTestId("location-more-main").click();
  await page.getByRole("menuitem", { name: "Sync with Dropbox…" }).click();
}
const kept = async (page: Page) =>
  Promise.all(
    ["binding", "dropbox", "dropbox-about", "sync-record"].map((name) =>
      keptOnPhone(page, `state/${name}.json`),
    ),
  );
const syncCalls = (calls: string[]) =>
  calls.filter((call) => /upload|download|move|delete|create_folder/.test(call));

test("a first connect shows whose Dropbox and waits for a yes, then says when it synced", async ({
  page,
}) => {
  const dropbox = await fakeDropbox(page);
  await openPhone(page, FILES);
  await openSettings(page);
  await startConnect(page);
  await dropbox.signIn(ALEX);
  // No folder there to choose between: asked all the same.
  await expect(confirm(page)).toContainText(ALEX.email);
  await expect(confirm(page)).toContainText("Dropbox/Apps/Boojy Notes");
  expect(await kept(page)).toEqual([null, null, null, null]);
  expect(syncCalls(dropbox.calls)).toEqual([]);

  await confirm(page).getByRole("button", { name: "Connect" }).click();
  await expect(main(page)).toContainText(ALEX.email);
  await expect(main(page)).toContainText("Last synced:");
  expect(syncCalls(dropbox.calls)).toEqual(["files/upload", "files/upload"]);
  await expect
    .poll(() => keptOnPhone(page, "state/dropbox-about.json"))
    .toMatchObject({ accountId: ALEX.id, email: ALEX.email, lastSynced: expect.any(Number) });
});

test("the wrong account is left for another, or for none, with nothing kept or sent", async ({
  page,
}) => {
  const dropbox = await fakeDropbox(page, ["Personal"]);
  await openPhone(page, FILES);
  await openSettings(page);
  await startConnect(page);
  expect((await dropbox.signIn(SAM)).searchParams.has("force_reauthentication")).toBe(false);
  await page.getByText("Personal", { exact: true }).click();
  await expect(confirm(page)).toContainText(SAM.email);

  await confirm(page).getByRole("button", { name: "Use a different account…" }).click();
  const again = await dropbox.signIn(ALEX, 2);
  expect(again.searchParams.get("force_reauthentication")).toBe("true");
  await page.getByText("Personal", { exact: true }).click();
  await expect(confirm(page)).toContainText(ALEX.email);
  await expect(confirm(page)).not.toContainText(SAM.email);

  await page.keyboard.press("Escape"); // Android's Back
  await expect(confirm(page)).toHaveCount(0);
  await expect(settings(page)).toBeVisible();
  await expect(main(page)).toContainText("On this phone only");
  expect(await kept(page)).toEqual([null, null, null, null]);
  expect(syncCalls(dropbox.calls)).toEqual([]);
});

test("offline, Settings still says whose Dropbox it is and when it last synced", async ({
  page,
}) => {
  const dropbox = await fakeDropbox(page);
  dropbox.reach(false);
  const lastSynced = Date.now() - 24 * 60 * 60_000;
  await openPhone(page, FILES, [], {
    ...CONNECTED,
    "state/dropbox-about.json": {
      folder: "Personal",
      accountId: ALEX.id,
      email: ALEX.email,
      lastSynced,
    },
  });
  await openSettings(page);
  await expect(page.getByText(/Can't reach Dropbox/)).toBeVisible();
  await expect(main(page)).toContainText(ALEX.email);
  await openDetails(page);
  await expect(details(page)).toContainText(ALEX.email);
  await expect(details(page)).toContainText("Dropbox/Apps/Boojy Notes/Personal");
  await expect(details(page)).toContainText(/Last synced\s*Yesterday/);
  await page.keyboard.press("Escape"); // Android's Back
  await expect(details(page)).toHaveCount(0);
  await expect(settings(page)).toBeVisible();
});

test("a connection from before learns its email while Settings is open", async ({ page }) => {
  const dropbox = await fakeDropbox(page);
  dropbox.reach(false);
  await openPhone(page, FILES, [], CONNECTED);
  await openSettings(page);
  await expect(page.getByText(/Can't reach Dropbox/)).toBeVisible();
  await expect(main(page)).not.toContainText("@");
  dropbox.reach(true);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(main(page)).toContainText(ALEX.email);
  await expect(main(page)).toContainText("Last synced:");
});

test("a long email and folder are shown whole, wrapping inside the page", async ({ page }) => {
  const email = `${"a.very.long.name.that.goes.on".repeat(3)}@department.university.example.com`;
  const folder = "Lecture notes and reading for the whole of the final year";
  const dropbox = await fakeDropbox(page, [folder]);
  await openPhone(page, FILES);
  await openSettings(page);
  const whole = (box: ReturnType<typeof main>) =>
    box.evaluate((el) =>
      [el, ...el.querySelectorAll("*")].every((e) => {
        const r = e.getBoundingClientRect();
        return (
          (e as HTMLElement).scrollWidth <= Math.ceil(r.width) + 1 &&
          r.right <= window.innerWidth &&
          getComputedStyle(e).textOverflow !== "ellipsis"
        );
      }),
    );
  await startConnect(page);
  await dropbox.signIn({ id: "dbid:long", email });
  await page.getByText(folder, { exact: true }).click();
  await expect(confirm(page)).toContainText(email);
  expect(await whole(confirm(page))).toBe(true);
  await confirm(page).getByRole("button", { name: "Connect" }).click();
  await expect(main(page)).toContainText(email);
  expect(await whole(main(page))).toBe(true);
  // The glyph, the tick and the ··· stay on the name's line, however tall the row.
  const middles = await Promise.all(
    [
      main(page).getByText(folder, { exact: true }),
      main(page).locator("svg").first(),
      page.getByTestId("location-tick"),
      page.getByTestId("location-more-main").locator("svg"),
    ].map(async (el) => {
      const b = (await el.boundingBox())!;
      return b.y + Math.min(b.height, 24) / 2;
    }),
  );
  expect(Math.max(...middles) - Math.min(...middles)).toBeLessThan(1.5);
  await openDetails(page);
  await expect(details(page)).toContainText(folder);
  expect(await whole(details(page))).toBe(true);
});

test("the page's name and Back stay at the top as Settings scrolls", async ({ page }) => {
  await fakeDropbox(page);
  await openPhone(page, FILES);
  await openSettings(page);
  await page.setViewportSize({ width: 412, height: 300 });
  const back = settings(page).getByRole("button", { name: "Back" });
  const before = await back.boundingBox();

  const scrolled = await settings(page).evaluate((el) => {
    el.scrollTop = el.scrollHeight;
    return el.scrollTop;
  });
  expect(scrolled).toBeGreaterThan(60);
  await expect(settings(page).getByRole("heading", { name: "Settings" })).toBeInViewport();
  expect(await back.boundingBox()).toEqual(before);
  await back.click();
  await expect(settings(page)).toHaveCount(0);
});

test("a first run that chose Dropbox signs in once, asks as Settings does, and can be left", async ({
  page,
}) => {
  const dropbox = await fakeDropbox(page);
  await openPhone(page, {}, [], {}, { firstRun: true });
  await page.getByRole("button", { name: "Sync with Dropbox" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  // Android's folder screen was left: the app's own storage, and what it costs.
  await page.getByRole("button", { name: /inside the app \(removed on uninstall\)/ }).click();

  await expect(settings(page)).toBeVisible();
  await dropbox.signIn(ALEX);
  await expect(confirm(page)).toContainText(ALEX.email);
  await page.keyboard.press("Escape"); // Android's Back
  await expect(confirm(page)).toHaveCount(0);
  await expect(main(page)).toContainText("On this phone only");
  expect(await kept(page)).toEqual([null, null, null, null]);
  expect(await keptOnPhone(page, "state/storage.json")).toEqual({ kind: "app" });
  expect(syncCalls(dropbox.calls)).toEqual([]);

  // Out of Settings and in again: no sign-in begins by itself.
  await page.keyboard.press("Escape");
  await openSettings(page);
  expect(
    await page.evaluate(
      () => (window as unknown as { __phone: { browsed: string[] } }).__phone.browsed.length,
    ),
  ).toBe(1);
});

test("a first run on this device never opens Dropbox", async ({ page }) => {
  await openPhone(page, {}, [], {}, { firstRun: true });
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: /inside the app/ }).click();
  await expect(page.getByText("No notes yet")).toBeVisible();
  await expect(settings(page)).toHaveCount(0);
  expect(await keptOnPhone(page, "state/storage.json")).toEqual({ kind: "app" });
});

test("after a first sync, Home's cards are in the order the notes were edited", async ({
  page,
}) => {
  const at = (path: string, text: string, edited: string) => ({
    path: `/Personal/${path}`,
    text,
    edited,
  });
  await fakeDropbox(
    page,
    ["Personal"],
    [
      at("Apple.md", "a\n", "2026-03-02T09:00:00Z"),
      at("Bread.md", "b\n", "2026-03-03T09:00:00Z"),
      at("Cheese.md", "c\n", "2026-03-01T09:00:00Z"),
      // Already on the phone word for word, its file stamped a minute ago.
      at("Plan.md", "Plan.\n", "2026-02-01T09:00:00Z"),
    ],
  );
  await openPhone(page, { "Plan.md": "Plan.\n" }, [], CONNECTED);
  const cards = page.getByTestId("recent-card");
  await expect(cards).toHaveCount(4);
  await expect(cards).toContainText(["Bread", "Apple", "Cheese", "Plan"]);
});
