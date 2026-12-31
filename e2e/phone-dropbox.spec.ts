import { expect, type Locator, type Page, test } from "@playwright/test";
import { contentHash } from "../src/sync/contentHash";
import { fakeDropbox, keptOnPhone, notesOnPhone, openPhone, PHONE } from "./phoneApp";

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
/** Settings, then its Locations page. */
async function openLocations(page: Page) {
  await openSettings(page);
  await page.getByTestId("settings-locations").click();
  await expect(main(page)).toBeVisible();
}
async function startConnect(page: Page) {
  await page.getByTestId("location-more-main").click();
  await page.getByRole("menuitem", { name: "Sync with Dropbox…" }).click();
}
/** From the folder's page: Android's screen is left (the stand-in's always is), then the app's own storage, asked twice. */
async function keepInApp(page: Page) {
  await page.getByRole("button", { name: "Use this folder" }).click();
  await page.getByRole("button", { name: "Keep notes inside the app instead" }).click();
  await page.getByRole("button", { name: "Keep inside app" }).click();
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
  await openLocations(page);
  await startConnect(page);
  await dropbox.signIn(ALEX);
  // No folder there to choose between: asked all the same.
  await expect(confirm(page)).toContainText(ALEX.email);
  await expect(confirm(page)).toContainText("Apps/Boojy Notes");
  expect(await kept(page)).toEqual([null, null, null, null]);
  expect(syncCalls(dropbox.calls)).toEqual([]);

  // Once it can be pressed it is in the page's own ink, no longer greyed.
  const connect = confirm(page).getByRole("button", { name: "Connect" });
  const ink = await confirm(page).evaluate((el) => getComputedStyle(el).color);
  await expect(connect).toHaveCSS("color", ink);
  await connect.click();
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
  await openLocations(page);
  await startConnect(page);
  expect((await dropbox.signIn(SAM)).searchParams.has("force_reauthentication")).toBe(false);
  await page.getByText("Personal", { exact: true }).click();
  await expect(confirm(page)).toContainText(SAM.email);

  await confirm(page).getByRole("button", { name: "Change Dropbox account" }).click();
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
  await openLocations(page);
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
  await openLocations(page);
  await expect(page.getByText(/Can't reach Dropbox/)).toBeVisible();
  await expect(main(page)).not.toContainText("@");
  dropbox.reach(true);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(main(page)).toContainText(ALEX.email);
  await expect(main(page)).toContainText("Last synced:");
});

test("an email verified after connecting is shown at the next sync, without a restart", async ({
  page,
}) => {
  const alex = { ...ALEX, verified: false };
  const dropbox = await fakeDropbox(page);
  await openPhone(page, FILES);
  await openLocations(page);
  await startConnect(page);
  await dropbox.signIn(alex);
  await expect(confirm(page)).toContainText("Email not verified yet.");
  await expect(confirm(page)).toContainText("Check your inbox for Dropbox's message.");
  await confirm(page).getByRole("button", { name: "Connect" }).click();
  await expect(main(page)).toContainText("Last synced:");
  await openDetails(page);
  await expect(details(page)).toContainText("Email not verified yet");

  alex.verified = true;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(details(page)).toContainText(ALEX.email);
  await expect(details(page)).not.toContainText("not verified");
});

test("a long email and folder are shown whole, wrapping inside the page", async ({ page }) => {
  const email = `${"a.very.long.name.that.goes.on".repeat(3)}@department.university.example.com`;
  const folder = "Lecture notes and reading for the whole of the final year";
  const dropbox = await fakeDropbox(page, [folder]);
  await openPhone(page, FILES);
  await openLocations(page);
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

/** Notes, from the first frame, whether Settings was ever drawn. */
const watchForSettings = (page: Page) =>
  page.addInitScript(() => {
    const seen = { settings: false };
    Object.assign(window, { __seen: seen });
    new MutationObserver(() => {
      if (document.querySelector('[data-testid="phone-settings"]')) seen.settings = true;
    }).observe(document, { childList: true, subtree: true });
  });
const sawSettings = (page: Page) =>
  page.evaluate(() => (window as unknown as { __seen: { settings: boolean } }).__seen.settings);
const browsed = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __phone: { browsed: string[] } }).__phone.browsed.length,
  );
const waiting = (page: Page) => page.getByRole("dialog", { name: "Waiting for Dropbox" });
const home = (page: Page) => page.getByRole("button", { name: "New note", exact: true });
/** First run, as far as Dropbox's sign-in. */
async function chooseDropbox(page: Page) {
  await watchForSettings(page);
  await openPhone(page, {}, [], {}, { firstRun: true });
  await page.getByRole("button", { name: "Sync with Dropbox" }).click();
  await keepInApp(page);
  await expect.poll(() => browsed(page)).toBe(1);
  expect(await sawSettings(page)).toBe(false);
  await expect(waiting(page)).toBeVisible();
}

test("a first run goes from Dropbox's sign-in to the question to Home, never by Settings, and syncs there", async ({
  page,
}) => {
  const dropbox = await fakeDropbox(page, ["Personal"], { "Personal/Hello.md": "Hello.\n" });
  await chooseDropbox(page);
  // Back from the browser, with Dropbox slow to say who it is.
  const release = dropbox.hold("users/get_current_account");
  await dropbox.signIn(ALEX);
  await expect.poll(() => dropbox.calls).toContain("users/get_current_account");
  await expect(waiting(page)).toBeVisible();
  release();
  await page.getByText("Personal", { exact: true }).click();
  await expect(confirm(page)).toContainText(/will be copied to this phone/);
  // Home waits for the binding, never for the notes.
  const arrive = dropbox.hold("files/download");
  await confirm(page).getByRole("button", { name: "Connect" }).click();
  await expect(confirm(page)).toHaveCount(0);
  await expect(waiting(page)).toHaveCount(0);
  await expect(home(page)).toBeInViewport();
  await expect(page.getByText("Connected to Dropbox. The first sync is under way.")).toBeVisible();
  arrive();
  await expect(page.getByText("Connected to Dropbox and synced")).toBeVisible();
  expect(await notesOnPhone(page)).toEqual(["Hello.md"]);
  expect(await sawSettings(page)).toBe(false);
  expect(await browsed(page)).toBe(1);
});

test("a first run's other account signs in again on the same pages, and Back leaves Home for local use", async ({
  page,
}) => {
  const dropbox = await fakeDropbox(page);
  await chooseDropbox(page);
  await dropbox.signIn(SAM);
  await confirm(page).getByRole("button", { name: "Change Dropbox account" }).click();
  await expect(waiting(page)).toBeVisible();
  await dropbox.signIn(ALEX, 2);
  await expect(confirm(page)).toContainText(ALEX.email);
  await page.keyboard.press("Escape"); // Android's Back
  await expect(confirm(page)).toHaveCount(0);
  await expect(waiting(page)).toHaveCount(0);
  await expect(home(page)).toBeInViewport();
  expect(await kept(page)).toEqual([null, null, null, null]);
  expect(await keptOnPhone(page, "state/storage.json")).toEqual({ kind: "app" });
  expect(syncCalls(dropbox.calls)).toEqual([]);
  expect(await sawSettings(page)).toBe(false);

  // Nothing begins by itself after; from Settings, a connect ends in Settings.
  await openLocations(page);
  await expect(main(page)).toContainText("On this phone only");
  expect(await browsed(page)).toBe(2);
  await startConnect(page);
  await dropbox.signIn(ALEX, 3);
  await confirm(page).getByRole("button", { name: "Connect" }).click();
  await expect(main(page)).toContainText(ALEX.email);
  await expect(settings(page)).toBeVisible();
});

test("a first run's wait for Dropbox can be left, and a late answer to it connects nothing", async ({
  page,
}) => {
  const dropbox = await fakeDropbox(page);
  await chooseDropbox(page);
  const release = dropbox.hold("users/get_current_account");
  await dropbox.signIn(ALEX);
  await expect.poll(() => dropbox.calls).toContain("users/get_current_account");
  await waiting(page).getByRole("button", { name: "Back" }).click();
  await expect(waiting(page)).toHaveCount(0);
  await expect(home(page)).toBeInViewport();
  release();
  await openLocations(page);
  await expect(confirm(page)).toHaveCount(0);
  await expect(main(page)).toContainText("On this phone only");
  expect(await kept(page)).toEqual([null, null, null, null]);
});

test("a first run whose sign-in fails says so on Home, and tries again only when asked", async ({
  page,
}) => {
  const dropbox = await fakeDropbox(page);
  await chooseDropbox(page);
  dropbox.reach(false);
  await dropbox.signIn(ALEX);
  await expect(page.getByText(/Couldn't connect to Dropbox/)).toBeVisible();
  await expect(waiting(page)).toHaveCount(0);
  await expect(home(page)).toBeInViewport();
  expect(await browsed(page)).toBe(1);
  dropbox.reach(true);
  await page.getByRole("button", { name: "Try again" }).click();
  await dropbox.signIn(ALEX, 2);
  await expect(confirm(page)).toContainText(ALEX.email);
  expect(await sawSettings(page)).toBe(false);
});

/** Settings → Locations → Add location → Dropbox: Android's screen gives a folder, and it opens there. */
async function addForDropbox(page: Page) {
  await openPhone(page, FILES, [], {}, { toPick: { "Trip.md": "Oslo.\n" } });
  await openLocations(page);
  await page.getByRole("button", { name: "Add location" }).click();
  await page.getByTestId("location-add-dropbox").click();
  await expect(waiting(page)).toBeVisible();
  await expect.poll(() => browsed(page)).toBe(1);
}
const added = (page: Page) =>
  page.getByTestId("phone-settings").getByRole("listitem", { name: /^Notes, .*open$/ });

test("a location added for Dropbox is opened, connects, and lands on Home", async ({ page }) => {
  const dropbox = await fakeDropbox(page, ["Work"], { "Work/Hello.md": "Hello.\n" });
  await addForDropbox(page);
  await dropbox.signIn(ALEX);
  await page.getByText("Work", { exact: true }).click();
  await confirm(page).getByRole("button", { name: "Connect" }).click();
  await expect(page.getByText("Connected to Dropbox and synced")).toBeVisible();
  await expect(home(page)).toBeInViewport();
  await expect(settings(page)).toHaveCount(0);
  await expect(page.getByTestId("recent-card").filter({ hasText: "Hello" })).toBeVisible();
  // The location it was added from is as it was, and connects nothing.
  expect(await kept(page)).toEqual([null, null, null, null]);
});

for (const [how, leave] of [
  [
    "left at the wait",
    async (page: Page) => waiting(page).getByRole("button", { name: "Back" }).click(),
  ],
  [
    "left at the question",
    async (page: Page, dropbox: Awaited<ReturnType<typeof fakeDropbox>>) => {
      await dropbox.signIn(ALEX);
      await expect(confirm(page)).toContainText(ALEX.email);
      await page.keyboard.press("Escape"); // Android's Back
    },
  ],
  [
    "cancelled in Dropbox",
    async (page: Page, dropbox: Awaited<ReturnType<typeof fakeDropbox>>) => {
      await dropbox.refuse();
      await expect(waiting(page)).toHaveCount(0);
      await expect(page.getByRole("alert")).toHaveCount(0);
    },
  ],
  [
    "failed",
    async (page: Page, dropbox: Awaited<ReturnType<typeof fakeDropbox>>) => {
      dropbox.reach(false);
      await dropbox.signIn(ALEX);
      await expect(page.getByText(/Couldn't connect to Dropbox/)).toBeVisible();
    },
  ],
] as const) {
  test(`a location added for Dropbox stays open on this phone alone when the connect is ${how}`, async ({
    page,
  }) => {
    const dropbox = await fakeDropbox(page);
    await addForDropbox(page);
    await leave(page, dropbox);
    await expect(waiting(page)).toHaveCount(0);
    await expect(added(page)).toContainText("On this phone only");
    await expect(page.getByRole("heading", { name: "Locations" })).toBeVisible();
    expect(syncCalls(dropbox.calls)).toEqual([]);
    // Another start asks nothing more.
    await page.reload();
    await expect(home(page)).toBeInViewport();
    expect(await browsed(page)).toBe(0);
  });
}

test("a folder added on this phone is opened, still at Locations", async ({ page }) => {
  await openPhone(page, FILES, [], {}, { toPick: { "Trip.md": "Oslo.\n" } });
  await openLocations(page);
  await page.getByRole("button", { name: "Add location" }).click();
  await page.getByTestId("location-add-here").click();
  await expect(added(page)).toContainText("On this phone only");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape"); // Android's Back, twice: the rows, then Home
  await expect(page.getByTestId("recent-card").filter({ hasText: "Trip" })).toBeVisible();
});

test("Settings and Locations fit a small phone at 100% and 150%, long names wrapped", async ({
  page,
}) => {
  const dropbox = await fakeDropbox(page);
  dropbox.reach(false);
  await page.setViewportSize({ width: 360, height: 640 });
  await openPhone(page, FILES, [], {
    ...CONNECTED,
    "state/binding.json": {
      folder: "Lecture notes and reading for the whole of the final year",
      accountId: ALEX.id,
    },
    "state/dropbox-about.json": {
      folder: "Lecture notes and reading for the whole of the final year",
      accountId: ALEX.id,
      email: `${"a.very.long.name".repeat(3)}@department.example.com`,
      lastSynced: 1,
    },
  });
  const cut = () =>
    settings(page).evaluate((el) =>
      [el, ...el.querySelectorAll<HTMLElement>("*")]
        .filter((e) => {
          const box = e.getBoundingClientRect();
          return (
            box.right > window.innerWidth + 1 ||
            box.left < -1 ||
            getComputedStyle(e).textOverflow === "ellipsis"
          );
        })
        .map((e) => e.outerHTML.slice(0, 120)),
    );
  for (const size of ["100%", "150%"]) {
    await openSettings(page);
    if (size === "150%") {
      for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "Larger" }).click();
      await page.keyboard.press("Escape");
      await openSettings(page);
    }
    await expect(page.getByTestId("ui-scale-value")).toHaveText(size);
    expect(await cut()).toEqual([]);
    await page.getByTestId("settings-locations").click();
    await expect(main(page)).toBeVisible();
    expect(await cut()).toEqual([]);
    // What stands under the name has the row's whole width, under the tick and the ···.
    const right = async (el: ReturnType<typeof main>) => {
      const box = (await el.boundingBox())!;
      return box.x + box.width;
    };
    const status = main(page)
      .getByText(/Can't reach Dropbox/)
      .last();
    const more = page.getByTestId("location-more-main");
    expect(await right(status)).toBeGreaterThan(
      (await right(more)) - (12 * Number.parseFloat(size)) / 100,
    );
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(settings(page)).toHaveCount(0);
  }
});

test("the choice of a Dropbox folder holds its words on a small phone at 200%", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.addInitScript(() => {
    localStorage.setItem("boojy-ui-scale-phone-rebased", "1");
    localStorage.setItem("boojy-ui-scale", "200");
  });
  const dropbox = await fakeDropbox(page, ["Trips", "Lecture notes for the whole of the year"]);
  await openPhone(page, FILES);
  await openLocations(page);
  await startConnect(page);
  await dropbox.signIn(ALEX);
  const everything = page.getByRole("button", { name: "Sync everything" });
  await expect(everything).toBeVisible();
  const spilt = await page.getByTestId("choose-sync-folder").evaluate((el) =>
    [...el.querySelectorAll("button")]
      .filter((b) => {
        const box = b.getBoundingClientRect();
        const words = document.createRange();
        words.selectNodeContents(b);
        // Clear of the border too, not just inside it.
        return [...words.getClientRects()].some(
          (r) => r.right > box.right - 8 || r.top < box.top || r.bottom > box.bottom,
        );
      })
      .map((b) => b.textContent),
  );
  expect(spilt).toEqual([]);
  await everything.click();
  await expect(confirm(page)).toContainText("Apps/Boojy Notes");
});

test("a first run on this phone never opens Dropbox", async ({ page }) => {
  await openPhone(page, {}, [], {}, { firstRun: true });
  await page.getByRole("button", { name: "Use on this phone" }).click();
  await keepInApp(page);
  await expect(page.getByText("No notes yet")).toBeVisible();
  await expect(settings(page)).toHaveCount(0);
  expect(await keptOnPhone(page, "state/storage.json")).toEqual({ kind: "app" });
});

test("a first run is dark from its first frame on a dark phone, and each page opens at its top", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(() => {
    const w = window as unknown as { modes: Set<string> };
    w.modes = new Set();
    new MutationObserver(() => {
      const src = document.querySelector<HTMLImageElement>("h1 img")?.src;
      if (src) w.modes.add(src);
    }).observe(document, { childList: true, subtree: true, attributes: true });
  });
  await page.setViewportSize({ width: 360, height: 420 });
  await openPhone(page, {}, [], {}, { firstRun: true });
  await expect(page.getByRole("img", { name: "Boojy Notes" })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { modes: Set<string> }).modes.size)).toBe(
    1,
  );
  await page.getByRole("button", { name: "Sync with Dropbox" }).click();
  await expect(page.getByTestId("step-mark")).toBeInViewport({ ratio: 1 });
  // The page's own ground, for the moment between setup and the app: never white.
  const ground = await page.evaluate(
    () => getComputedStyle(document.documentElement).backgroundColor,
  );
  expect(ground).toBe("rgb(33, 33, 33)");
});

const COMBINED = /both versions are kept\./;
const cases: [string, Record<string, string>, Record<string, string>, RegExp | null, string[]][] = [
  // A hidden file, and another folder's notes, are not what this folder holds.
  ["both empty", {}, { "Personal/.DS_Store": "x", "Work/Old.md": "Old.\n" }, null, []],
  [
    "notes on the phone alone, in a folder",
    { "Trips/Oslo.md": "Oslo.\n" },
    {},
    /on this phone.*will be copied to Dropbox/,
    ["files/upload"],
  ],
  [
    "notes in Dropbox alone, in a folder",
    {},
    { "Personal/Trips/Oslo.md": "Oslo.\n" },
    /in the Dropbox folder.*will be copied to this phone/,
    ["files/download"],
  ],
  [
    "notes in both",
    { "Plan.md": "Plan.\n" },
    { "Personal/Ideas.md": "Ideas.\n" },
    COMBINED,
    ["files/download", "files/upload"],
  ],
];
for (const [name, onPhone, inDropbox, says, does] of cases) {
  test(`a connect says what it will do and does that: ${name}`, async ({ page }) => {
    const dropbox = await fakeDropbox(page, ["Personal", "Work"], inDropbox);
    await openPhone(page, onPhone);
    await openLocations(page);
    await startConnect(page);
    await dropbox.signIn(ALEX);
    await page.getByText("Personal", { exact: true }).click();
    await expect(confirm(page).getByRole("button", { name: "Connect and sync" })).toBeEnabled();
    if (says) await expect(confirm(page)).toContainText(says);
    else await expect(confirm(page).getByRole("status")).toBeEmpty();
    if (says !== COMBINED) await expect(confirm(page)).not.toContainText("both versions");
    await expect(confirm(page)).toContainText("Changes and deletions sync both ways.");
    expect(dropbox.listed).toEqual(["/Personal"]);
    expect(await kept(page)).toEqual([null, null, null, null]);
    expect(syncCalls(dropbox.calls)).toEqual([]);

    await confirm(page).getByRole("button", { name: "Connect" }).click();
    await expect(page.getByText("Connected to Dropbox and synced")).toBeVisible();
    await expect(main(page)).toContainText("Last synced:");
    // A folder made on the other side is no note copied.
    const copied = syncCalls(dropbox.calls).filter((call) => !call.includes("create_folder"));
    expect(copied.sort()).toEqual(does);
    if (does.includes("files/download")) {
      const came = Object.keys(inDropbox).map((path) => path.replace("Personal/", ""));
      expect(await notesOnPhone(page)).toEqual(expect.arrayContaining(came));
    }
  });
}

test("a connect from Locations waits on a page of its own, which Back leaves, never on Locations", async ({
  page,
}) => {
  const dropbox = await fakeDropbox(page, ["Personal"]);
  await openPhone(page, FILES);
  await openLocations(page);
  await startConnect(page);
  // Back from the browser, with Dropbox slow to say who it is.
  const release = dropbox.hold("users/get_current_account");
  await dropbox.signIn(ALEX);
  await expect.poll(() => dropbox.calls).toContain("users/get_current_account");
  await expect(waiting(page)).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape"); // Android's Back
  await expect(waiting(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Locations" })).toBeVisible();
  await expect(main(page)).toContainText("On this phone only");
  release();

  // Begun again, the questions come over the wait, and the answer ends at Locations.
  await startConnect(page);
  await expect(waiting(page)).toBeVisible();
  await dropbox.signIn(ALEX, 2);
  await page.getByText("Personal", { exact: true }).click();
  await confirm(page).getByRole("button", { name: "Connect" }).click();
  await expect(waiting(page)).toHaveCount(0);
  await expect(main(page)).toContainText(ALEX.email);
});

test("a connect can be left while the folders are still being looked at", async ({ page }) => {
  const dropbox = await fakeDropbox(page);
  await openPhone(page, FILES);
  await openLocations(page);
  await startConnect(page);
  const release = dropbox.hold("files/list_folder");
  const signedIn = dropbox.signIn(ALEX);
  // The first listing is of the folders to choose from; only the look inside is held.
  await expect.poll(() => dropbox.calls.filter((c) => c === "files/list_folder").length).toBe(1);
  release();
  const releaseLook = dropbox.hold("files/list_folder");
  await signedIn;
  await expect(confirm(page)).toContainText("Checking what is in the two folders…");
  await expect(confirm(page).getByRole("button", { name: "Connect" })).toBeDisabled();
  await page.keyboard.press("Escape"); // Android's Back
  await expect(confirm(page)).toHaveCount(0);
  releaseLook();
  await expect(main(page)).toContainText("On this phone only");
  expect(await kept(page)).toEqual([null, null, null, null]);
  expect(syncCalls(dropbox.calls)).toEqual([]);
});

test("connected is said before the first sync is done, and synced only after", async ({ page }) => {
  const dropbox = await fakeDropbox(page);
  await openPhone(page, FILES);
  await openLocations(page);
  await startConnect(page);
  await dropbox.signIn(ALEX);
  const release = dropbox.hold("files/upload");
  await confirm(page).getByRole("button", { name: "Connect" }).click();
  await expect(page.getByText("Connected to Dropbox. The first sync is under way.")).toBeVisible();
  await expect(main(page)).toContainText("Syncing…");
  await expect(page.getByText("Connected to Dropbox and synced")).toHaveCount(0);
  await expect(main(page)).not.toContainText("Last synced:");
  release();
  await expect(page.getByText("Connected to Dropbox and synced")).toBeVisible();
  await expect(main(page)).toContainText("Last synced:");
});

test("a connection lost before the first sync is never called synced", async ({ page }) => {
  const dropbox = await fakeDropbox(page);
  await openPhone(page, FILES);
  await openLocations(page);
  await startConnect(page);
  await dropbox.signIn(ALEX);
  await expect(confirm(page).getByRole("button", { name: "Connect" })).toBeEnabled();
  dropbox.reach(false);
  await confirm(page).getByRole("button", { name: "Connect" }).click();
  await expect(page.getByText(/^Connected to Dropbox, but it can't be reached now/)).toBeVisible();
  await expect(main(page)).toContainText("Can't reach Dropbox");
  await expect(main(page)).not.toContainText("Last synced:");
});

test("setting up holds its heading, Back and button in place, and fits small and enlarged screens", async ({
  page,
}) => {
  const email = `${"a.very.long.name.that.goes.on".repeat(2)}@department.example.com`;
  const dropbox = await fakeDropbox(page);
  await openPhone(page, {}, [], {}, { firstRun: true });
  /** Nothing runs past the window's side. */
  const fits = async () => {
    const said = await page.evaluate(() => {
      const wide = [...document.querySelectorAll("#root *")].filter(
        (e) => e.getBoundingClientRect().right > window.innerWidth + 1,
      );
      return wide.map((e) => e.outerHTML.slice(0, 80));
    });
    expect(said).toEqual([]);
  };
  const place = async (button: string) => {
    const box = async (el: Locator) => (await el.boundingBox())!;
    const step = page.getByTestId("step-mark").locator("..");
    const go = step.getByRole("button", { name: button });
    const hint = step.locator("#step-hint");
    const [mark, heading, back, pressed, under] = await Promise.all([
      box(page.getByTestId("step-mark")),
      box(step.getByRole("heading")),
      box(page.getByRole("button", { name: "Back" }).last()),
      box(go),
      box(hint),
    ]);
    return {
      mark: mark.y,
      heading: heading.y,
      back,
      w: pressed.width,
      h: pressed.height,
      gap: under.y - pressed.y - pressed.height,
      hint: under.height,
      look: await hint.evaluate((el) => {
        const c = getComputedStyle(el);
        return [c.fontSize, c.fontWeight, c.lineHeight, c.color, c.textAlign];
      }),
    };
  };

  await fits();
  await page.getByRole("button", { name: "Sync with Dropbox" }).click();
  await fits();
  // Android's status bar moves Back below it, and the mark not at all.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 48, bottom: 24 } });
  const folder = await place("Use this folder");
  await keepInApp(page);
  await dropbox.signIn({ id: "dbid:long", email });
  await expect(confirm(page).getByRole("button", { name: "Connect and sync" })).toBeEnabled();
  await fits();
  const connect = await place("Connect and sync");
  expect(connect).toEqual(folder);
  // 22% of the window, and one line under the button, at the phone's drawn size.
  expect(folder.mark).toBeCloseTo(PHONE.viewport.height * 0.22, 0);
  expect(folder.back.y).toBeGreaterThanOrEqual(45);
  expect(folder.w / 1.1).toBeCloseTo(200, 0);
  expect(folder.h / 1.1).toBeCloseTo(52, 0);
  expect(folder.gap / 1.1).toBeCloseTo(14, 0);
  expect(folder.hint / 1.1).toBeCloseTo(20, 0);

  await page.setViewportSize({ width: 320, height: 480 });
  await fits();
  const back = confirm(page).getByRole("button", { name: "Back" });
  const before = await back.boundingBox();
  await confirm(page).evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(confirm(page).locator("#step-hint")).toBeInViewport({ ratio: 1 });
  expect(await back.boundingBox()).toEqual(before);
});

test("after a first sync, Home's cards are in the order the notes were edited", async ({
  page,
}) => {
  await fakeDropbox(
    page,
    ["Personal"],
    {
      "Personal/Apple.md": "a\n",
      "Personal/Bread.md": "b\n",
      "Personal/Cheese.md": "c\n",
      "Personal/Plan.md": "Plan.\n",
    },
    {
      "Personal/Apple.md": "2026-03-02T09:00:00Z",
      "Personal/Bread.md": "2026-03-03T09:00:00Z",
      "Personal/Cheese.md": "2026-03-01T09:00:00Z",
      "Personal/Plan.md": "2026-02-01T09:00:00Z",
    },
  );
  await openPhone(page, { "Plan.md": "Plan.\n" }, [], CONNECTED);
  const cards = page.getByTestId("recent-card");
  await expect(cards).toHaveCount(4);
  await expect(cards).toContainText(["Bread", "Apple", "Cheese", "Plan"]);
});

test("two versions of a note are kept with a word that says so, and both are found from it", async ({
  page,
}) => {
  await fakeDropbox(page, ["Personal"], { "Personal/Plan.md": "From the computer.\n" });
  await openPhone(page, { "Plan.md": "From the phone.\n", "Trip.md": "Oslo.\n" }, [], CONNECTED);
  const said = page.getByRole("alert").filter({ hasText: "Kept both versions of “Plan”" });
  await said.getByRole("button", { name: "Show both" }).click();
  const found = page.locator("[data-search-index]");
  await expect(found.filter({ hasText: "Plan" }).first()).toBeVisible();
  await expect(found.filter({ hasText: /^Plan \(Phone version\)/ })).toHaveCount(1);
  await expect(found.filter({ hasText: "Trip" })).toHaveCount(0);
  await found.filter({ hasText: /^Plan \(Phone version\)/ }).click();
  const editor = page.getByRole("region", { name: "Note editor" });
  await expect(editor.getByText("From the phone.")).toBeVisible();
  expect(await notesOnPhone(page)).toHaveLength(3);
});

test("two versions of a photo are told by their folder, with no search that would find nothing", async ({
  page,
}) => {
  await fakeDropbox(page, ["Personal"], { "Personal/attachments/Boat.png": "computer" });
  await openPhone(page, { "attachments/Boat.png": "phone", "Trip.md": "Oslo.\n" }, [], CONNECTED);
  const said = page.getByRole("alert").filter({ hasText: "both versions of “Boat.png”" });
  await expect(said).toContainText("in “attachments”");
  await expect(said).toContainText("The app doesn't list the files");
  await expect(said.getByRole("button")).toHaveCount(1); // its × alone
});

test("putting back what Dropbox lost answers the press at once, and counts to the end", async ({
  page,
}) => {
  const dropbox = await fakeDropbox(page, ["Personal"]);
  const synced: Record<string, unknown> = {};
  for (const [path, text] of Object.entries(FILES)) {
    const hash = await contentHash(new TextEncoder().encode(text));
    synced[path.toLowerCase()] = { path, id: `id:${path}`, rev: "1", hash };
  }
  await openPhone(page, FILES, [], {
    ...CONNECTED,
    "state/sync-record.json": {
      version: 1,
      cursor: "made-up",
      remote: {},
      remoteFolders: {},
      timed: true,
      synced,
      syncedFolders: {},
      plan: null,
    },
  });
  // The warning on Home leads to the place its answers are.
  const warning = page.getByRole("alert").filter({ hasText: "Dropbox no longer has 2 notes" });
  await expect(warning).toContainText("this location's ··· menu in Settings");
  await warning.getByRole("button", { name: "Open Settings" }).click();
  await expect(main(page)).toContainText("Dropbox no longer has 2 notes");

  // Offline, the answer moves nothing and the question stands, saying why.
  const putBack = async () => {
    await page.getByTestId("location-more-main").click();
    await page.getByRole("menuitem", { name: "Put back in Dropbox" }).click();
  };
  dropbox.reach(false);
  await putBack();
  await expect(main(page)).toContainText("Can't reach Dropbox at the moment.");
  await expect(main(page)).toContainText("Dropbox no longer has 2 notes");
  dropbox.reach(true);

  const release = dropbox.hold("files/upload");
  await putBack();
  await expect(main(page)).not.toContainText("Dropbox no longer has");
  await expect(main(page)).toContainText("Syncing… 0 of 2");
  release();
  await expect(page.getByText("Synced again")).toBeVisible();
  await expect(main(page)).toContainText("Last synced:");
  expect(await notesOnPhone(page)).toEqual(["Ideas.md", "Plan.md"]);
});
