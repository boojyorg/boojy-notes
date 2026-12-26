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
  await expect(main(page)).toContainText("Inside the app");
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
  await expect(main(page)).toContainText("Dropbox/Apps/Boojy Notes/Personal");
  await expect(main(page)).toContainText("Last synced: Yesterday");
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
});
