import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { dropboxServer } from "./dropboxServer";
import {
  type AppHandle,
  copyTitle,
  dropboxSays,
  END_OF_LINE,
  launchApp,
  MOD,
  SETTLE_MS,
  sleep,
} from "./harness";

/**
 * The desktop's own Dropbox sync, in the real app against a stand-in Dropbox:
 * sign-in through the browser's return address, and what arrives from another
 * device while someone is writing. Those tests connect by
 * `electronAPI.dropbox`; the screens that ask for it have their own, below.
 * One worker: the sign-in's address is one port.
 */
test.describe.configure({ mode: "serial" });

let server: Awaited<ReturnType<typeof dropboxServer>>;
let h: AppHandle;
test.beforeEach(async () => {
  server = await dropboxServer();
  process.env.BOOJY_TEST_DROPBOX = server.url;
});
test.afterEach(async () => {
  await h?.close();
  server.close();
  delete process.env.BOOJY_TEST_DROPBOX;
});

/** The person's browser: signs in at once and is sent back. */
const browserSignsIn = () =>
  h.app.evaluate(({ shell }) => {
    shell.openExternal = async (url: string) => {
      const asked = new URL(url).searchParams;
      const back = new URL(asked.get("redirect_uri") ?? "");
      back.searchParams.set("code", "code");
      back.searchParams.set("state", asked.get("state") ?? "");
      void fetch(back.href.replace("localhost", "127.0.0.1"));
    };
  });
const connect = async () => {
  await browserSignsIn();
  return h.page.evaluate(async () => {
    const sync = window.electronAPI!.dropbox!;
    const asked: unknown[] = [];
    const stop = sync.onQuestion((q) => {
      asked.push(q);
      void sync.answer(q.id, q.kind === "folder" ? "" : "connect");
    });
    const outcome = await sync.connect();
    stop();
    return { outcome, asked };
  });
};
const state = () =>
  h.page.evaluate(async () => (await window.electronAPI!.dropbox!.status()).state);
const synced = () => expect.poll(state, { timeout: 15_000 }).toBe("synced");

test("connects, merges both sides, and goes on after a restart", async () => {
  h = await launchApp({ "Mine.md": "from here\n", "Work/Deep.md": "deep\n" });
  await server.dropbox.macWrite("Theirs.md", "from there\n");
  const { outcome, asked } = await connect();
  expect(outcome).toEqual({ ok: true });
  expect(asked).toEqual([
    expect.objectContaining({ kind: "confirm", account: "tester@example.com", folder: "" }),
  ]);
  await synced();
  expect(h.vault.read("Theirs.md")).toBe("from there\n");
  expect(server.dropbox.paths()).toEqual(["Mine.md", "Theirs.md", "Work/Deep.md"]);
  await expect(h.page.getByRole("treeitem", { name: /Theirs/ })).toBeVisible();

  // The sign-in is nowhere to be read in the app's files.
  const kept = fs
    .readdirSync(path.join(h.userData, "sync"), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => fs.readFileSync(path.join(e.parentPath, e.name), "latin1"));
  expect(kept.length).toBeGreaterThan(1);
  expect(kept.some((body) => body.includes("refresh-secret"))).toBe(false);

  await h.restart();
  if (process.platform === "linux") {
    // The runner has no key store: the notes stay bound, and wait for a sign-in.
    await expect.poll(state).toBe("problem");
    return;
  }
  await synced();
  await server.dropbox.macWrite("Later.md", "later\n");
  await expect.poll(() => h.vault.exists("Later.md"), { timeout: 15_000 }).toBe(true);
});

test("a change that arrives for the open note shows, and the caret goes on where it was", async () => {
  h = await launchApp({ "Note.md": "first\n\nlast\n" });
  await connect();
  await synced();
  await h.openNote("Note");
  await h.page.getByText("last", { exact: true }).click();
  await h.page.keyboard.press(END_OF_LINE);
  await server.dropbox.macWrite("Note.md", "first, from the phone\n\nlast\n");
  await expect(h.page.getByText("first, from the phone")).toBeVisible({ timeout: 15_000 });
  await h.page.keyboard.type(" word");
  await expect
    .poll(() => server.dropbox.read("Note.md"), { timeout: 15_000 })
    .toBe("first, from the phone\n\nlast word\n");
  expect(h.vault.list()).toEqual(["Note.md"]);
});

test("typing while a change arrives loses neither text", async () => {
  h = await launchApp({ "Note.md": "start\n" });
  await connect();
  await synced();
  await h.openNote("Note");
  await h.page.getByText("start", { exact: true }).click();
  await h.page.keyboard.press(END_OF_LINE);
  const typed = " one two three four five six seven eight nine ten";
  const typing = h.page.keyboard.type(typed, { delay: 60 });
  await sleep(400);
  await server.dropbox.macWrite("Note.md", "written on the phone\n");
  await typing;
  await sleep(SETTLE_MS);
  await synced();
  const texts = () => server.dropbox.paths().map((p) => server.dropbox.read(p));
  await expect.poll(() => texts().join("|"), { timeout: 15_000 }).toContain(`start${typed}`);
  expect(texts().join("|")).toContain("written on the phone");
  // What Dropbox holds is what the disk holds.
  for (const p of h.vault.list()) expect(server.dropbox.read(p), p).toBe(h.vault.read(p));
  expect(h.vault.list()).toHaveLength(2);
  expect(h.vault.exists(`${copyTitle("Note")}.md`)).toBe(true);
});

test("a rename from another device is the same note, open and being typed in", async () => {
  h = await launchApp({ "Note.md": "start\n" });
  await connect();
  await synced();
  await h.openNote("Note");
  await h.page.getByText("start", { exact: true }).click();
  await h.page.keyboard.press(END_OF_LINE);
  server.dropbox.macMove("Note.md", "Trips/Renamed.md");
  await expect.poll(() => h.vault.exists("Trips/Renamed.md"), { timeout: 15_000 }).toBe(true);
  await h.page.keyboard.type(" and on");
  await expect
    .poll(() => server.dropbox.read("Trips/Renamed.md"), { timeout: 15_000 })
    .toBe("start and on\n");
  expect(h.vault.list()).toEqual(["Trips/Renamed.md"]);
  expect(server.dropbox.paths()).toEqual(["Trips/Renamed.md"]);
});

test("a first note, named and typed in at once, is one note in Dropbox and asks nothing", async () => {
  h = await launchApp();
  await connect();
  await synced();
  await h.page.keyboard.press(`${MOD}+n`);
  await h.page.keyboard.press("Enter");
  await h.page.keyboard.type("a");
  await expect.poll(() => server.dropbox.paths(), { timeout: 15_000 }).toEqual(["New note.md"]);
  const id = server.dropbox.files.get("new note.md")!.id;
  // Two names on disk and new text before the next pass.
  const title = h.page.locator("[data-title]");
  await title.click();
  await h.page.keyboard.type("Shop");
  await h.page.keyboard.press("Enter");
  await expect.poll(() => h.vault.list()).toEqual(["Shop.md"]);
  await title.click();
  await h.page.keyboard.press(`${MOD}+a`);
  await h.page.keyboard.type("Shopping list");
  await h.page.keyboard.press("Enter");
  await h.page.keyboard.type("milk ");
  await expect
    .poll(() => server.dropbox.paths().join(), { timeout: 15_000 })
    .toBe("Shopping list.md");
  await expect
    .poll(() => server.dropbox.read("Shopping list.md"), { timeout: 15_000 })
    .toContain("milk");
  await synced();
  expect(server.dropbox.files.get("shopping list.md")!.id).toBe(id);
  expect(h.vault.list()).toEqual(["Shopping list.md"]);
  await expect(h.page.getByText(/no longer has/)).toHaveCount(0);
});

test("a folder renamed and its notes typed in before the next sync are the same notes, and nothing is asked", async () => {
  h = await launchApp({ "Work/Plan.md": "plan\n", "Work/Deep/Log.md": "log\n" });
  await connect();
  await synced();
  const ids = ["work/plan.md", "work/deep/log.md"].map((p) => server.dropbox.files.get(p)!.id);
  const row = h.page.getByRole("treeitem", { name: /^Work/ });
  await row.click();
  await h.openNote("Plan");
  // No pass can finish until both notes have new text.
  server.online(false);
  await row.click({ button: "right" });
  await h.page.getByRole("menuitem", { name: "Rename" }).click();
  const field = h.page.getByRole("textbox", { name: "Rename folder" });
  await field.fill("Jobs");
  await field.press("Enter");
  await expect.poll(() => h.vault.exists("Jobs/Deep/Log.md")).toBe(true);
  await h.page.getByText("plan", { exact: true }).click();
  await h.page.keyboard.press(END_OF_LINE);
  await h.page.keyboard.type(" more");
  await expect.poll(() => h.vault.read("Jobs/Plan.md")).toBe("plan more\n");
  h.vault.write("Jobs/Deep/Log.md", "log more\n");
  await sleep(SETTLE_MS);
  server.online(true);
  await expect
    .poll(() => server.dropbox.paths().join(), { timeout: 30_000 })
    .toBe("Jobs/Deep/Log.md,Jobs/Plan.md");
  await synced();
  expect(server.dropbox.read("Jobs/Plan.md")).toBe("plan more\n");
  expect(server.dropbox.read("Jobs/Deep/Log.md")).toBe("log more\n");
  expect(["jobs/plan.md", "jobs/deep/log.md"].map((p) => server.dropbox.files.get(p)!.id)).toEqual(
    ids,
  );
  expect(h.vault.list().sort()).toEqual(["Jobs/Deep/Log.md", "Jobs/Plan.md"]);
  await expect(h.page.getByText(/no longer has|deleted outside/)).toHaveCount(0);
  expect(h.pageErrors).toEqual([]);
});

test("a note written here and renamed on another device is not taken for deleted", async () => {
  h = await launchApp({ "Stay.md": "stay\n" });
  await connect();
  await synced();
  await h.page.keyboard.press(`${MOD}+n`);
  await h.page.keyboard.type("Mine");
  await h.page.keyboard.press("Enter");
  await h.page.keyboard.type("written here");
  await expect
    .poll(() => server.dropbox.read("Mine.md"), { timeout: 15_000 })
    .toContain("written here");
  await synced();
  server.dropbox.macMove("Mine.md", "Theirs.md");
  await expect.poll(() => h.vault.list(), { timeout: 15_000 }).toEqual(["Stay.md", "Theirs.md"]);
  await expect(h.page.locator("[data-title]")).toHaveText("Theirs", { timeout: 10_000 });
  await expect(h.page.getByText(/deleted outside/)).toHaveCount(0);
  expect(await h.page.evaluate(() => window.electronAPI!.listDeletedNotes())).toEqual([]);
});

test("a note deleted on another device can be restored here, and goes back up", async () => {
  h = await launchApp({ "Gone.md": "keep me\n", "Stay.md": "stay\n" });
  await connect();
  await synced();
  server.dropbox.macDelete("Gone.md");
  await expect.poll(() => h.vault.exists("Gone.md"), { timeout: 15_000 }).toBe(false);
  const restore = () =>
    h.page.evaluate(async () => {
      const [note] = await window.electronAPI!.listDeletedNotes();
      return note ? !!(await window.electronAPI!.restoreDeletedNote(note.id)) : false;
    });
  await expect.poll(restore, { timeout: 10_000 }).toBe(true);
  await expect.poll(() => server.dropbox.read("Gone.md"), { timeout: 15_000 }).toBe("keep me\n");
  expect(h.vault.read("Gone.md")).toBe("keep me\n");
});

test("the last words before quitting are sent", async () => {
  h = await launchApp({ "Note.md": "start\n" });
  await connect();
  await synced();
  await h.openNote("Note");
  await h.page.getByText("start", { exact: true }).click();
  await h.page.keyboard.press(END_OF_LINE);
  await h.page.keyboard.type(" last words");
  await h.quit();
  expect(h.vault.read("Note.md")).toBe("start last words\n");
  expect(server.dropbox.read("Note.md")).toBe("start last words\n");
});

test("written offline, a note goes up once Dropbox is back", async () => {
  h = await launchApp({ "Note.md": "start\n" });
  await connect();
  await synced();
  server.online(false);
  h.vault.write("Offline.md", "written offline\n");
  await expect.poll(state, { timeout: 15_000 }).toBe("offline");
  server.online(true);
  await expect
    .poll(() => server.dropbox.read("Offline.md"), { timeout: 30_000 })
    .toBe("written offline\n");
  expect(h.pageErrors).toEqual([]);
});

test("a folder Dropbox's own app syncs is refused, and nothing is kept", async () => {
  h = await launchApp({ "Note.md": "a\n" }, { vaultDir: "Dropbox/Apps/Boojy Notes" });
  dropboxSays(h, { personal: path.join(h.root, "Dropbox") });
  expect((await connect()).outcome).toMatchObject({ ok: false, reason: "InsideDropboxError" });
  expect(await state()).toBe("off");
  expect(server.dropbox.paths()).toEqual([]);
});

test("another location is its own: opening it stops the first, which goes on when opened again", async () => {
  h = await launchApp({ "Mine.md": "mine\n" }, { otherVaults: { Other: { "Other.md": "o\n" } } });
  await connect();
  await synced();
  const open = (dir: string) => h.page.evaluate((d) => window.electronAPI!.openVault(d), dir);
  const other = path.join(h.root, "Other");
  await open(other);
  await expect.poll(state).toBe("off");
  await server.dropbox.macWrite("New.md", "new\n");
  fs.writeFileSync(path.join(other, "More.md"), "m\n");
  await sleep(3000);
  expect(h.vault.exists("New.md")).toBe(false);
  expect(fs.readdirSync(other).sort()).toEqual(["More.md", "Other.md"]);
  expect(server.dropbox.paths()).toEqual(["Mine.md", "New.md"]);
  await open(h.vault.dir);
  await expect.poll(() => h.vault.exists("New.md"), { timeout: 15_000 }).toBe(true);
});

/** The person's browser: open at Dropbox's page, which they have not answered. */
const browserWaits = () =>
  h.app.evaluate(({ shell }) => {
    const g = globalThis as unknown as { opened: number };
    g.opened = 0;
    shell.openExternal = async () => void g.opened++;
  });
const opened = () => h.app.evaluate(() => (globalThis as unknown as { opened: number }).opened);
const dialog = () => h.page.getByTestId("connect-dialog");
const press = (name: string | RegExp) => h.page.getByRole("button", { name }).click();
const welcome = () => h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" });
const SYNC = /^Sync with Dropbox/;

test.describe("the screens", () => {
  test("a first run signs in, is asked once, and has Dropbox's notes in a folder made only then", async () => {
    h = await launchApp({}, { firstRun: true });
    await server.dropbox.macWrite("Theirs.md", "from the phone\n");
    await browserWaits();
    await press(SYNC);
    await expect(dialog()).toContainText("Finish signing in in your browser.");
    await h.page.mouse.click(5, 5);
    await expect(welcome()).toHaveCount(0);
    await press("Open the page again");
    await expect.poll(opened).toBe(2);
    // Back is the welcome, with nothing begun; the next one signs in afresh.
    await h.page.keyboard.press("Escape");
    await expect(welcome()).toBeVisible();
    await expect(dialog()).toHaveCount(0);

    await browserSignsIn();
    await expect(welcome().getByRole("button", { name: SYNC })).toBeFocused();
    await h.page.keyboard.press("Enter");
    await expect(dialog()).toContainText("tester@example.com");
    await expect(dialog()).toContainText(/Boojy[\\/]Notes/);
    await expect(dialog()).toContainText("Apps/Boojy Notes");
    await expect(dialog()).toContainText("will be copied to this");
    await h.page.mouse.click(5, 5);
    // Nothing is made or kept until the person agrees.
    expect(fs.existsSync(h.vault.dir)).toBe(false);
    await press("Connect and sync");
    await expect(dialog()).toHaveCount(0);
    await expect(welcome()).toHaveCount(0);
    await synced();
    expect(h.vault.read("Theirs.md")).toBe("from the phone\n");
    await expect(h.page.getByRole("treeitem", { name: /Theirs/ })).toBeVisible();
    await expect(h.page.getByText("Connected to Dropbox and synced")).toBeVisible();
    await h.restart();
    await expect(welcome()).toHaveCount(0);
    expect(h.pageErrors).toEqual([]);
  });

  test("× while the browser waits starts on this computer alone", async () => {
    h = await launchApp({}, { firstRun: true });
    await browserWaits();
    await press(SYNC);
    await dialog().getByRole("button", { name: "Close" }).click();
    await expect(dialog()).toHaveCount(0);
    await expect(welcome()).toHaveCount(0);
    await expect.poll(() => fs.existsSync(h.vault.dir)).toBe(true);
    expect(await state()).toBe("off");
  });

  test("the folder Dropbox's own app has here is used in one press, and signs in to nothing", async () => {
    h = await launchApp({}, { firstRun: true });
    const root = path.join(h.root, "Dropbox");
    const boojy = path.join(root, "Apps", "Boojy Notes");
    fs.mkdirSync(boojy, { recursive: true });
    fs.writeFileSync(path.join(boojy, "Mine.md"), "mine\n");
    dropboxSays(h, { personal: root });
    await browserWaits();
    await press(SYNC);
    await press(/^Use your Dropbox folder/);
    await expect(welcome()).toHaveCount(0);
    await expect(h.page.getByRole("treeitem", { name: /Mine/ })).toBeVisible();
    expect(await opened()).toBe(0);
    expect(await state()).toBe("off");
    expect(fs.existsSync(h.vault.dir)).toBe(false);
  });

  test("from Settings: Back returns to it, a folder is chosen, and the row says how it stands", async () => {
    h = await launchApp({ "Mine.md": "mine\n" });
    await server.dropbox.createFolder("Work");
    await server.dropbox.macWrite("Work/Theirs.md", "theirs\n");
    await server.dropbox.macWrite("Home/Other.md", "other\n");
    await h.page.getByTestId("vault-label").click();
    await h.page.getByTestId("vault-menu-manage").click();
    const row = h.page.getByTestId("settings-location-row");
    const more = async (item: string) => {
      await row.getByRole("button", { name: /options$/ }).click();
      await h.page.getByTestId(item).click();
    };
    await browserWaits();
    await more("sync-connect");
    await expect(dialog()).toBeVisible();
    await dialog().getByRole("button", { name: "Back" }).click();
    await expect(row).toBeVisible();

    await browserSignsIn();
    await more("sync-connect");
    await expect(dialog()).toHaveAttribute("data-step", "folder");
    await h.page.mouse.click(5, 5);
    await dialog().getByText("Work", { exact: true }).click();
    await expect(dialog()).toContainText("Apps/Boojy Notes/Work");
    await expect(dialog()).toContainText("Both folders have notes.");
    await press("Connect and sync");
    await synced();
    await expect(row).toContainText("tester@example.com");
    await expect(row).toContainText("Last synced:");
    expect(h.vault.list()).toEqual(["Mine.md", "Theirs.md"]);
    expect(server.dropbox.paths()).toEqual(["Home/Other.md", "Work/Mine.md", "Work/Theirs.md"]);

    await more("location-details-open");
    await expect(h.page.getByTestId("location-details")).toContainText(
      "Dropbox/Apps/Boojy Notes/Work",
    );
    await h.page.keyboard.press("Escape");
    await more("sync-disconnect");
    await expect(row).not.toContainText("tester@example.com");
    await h.page.mouse.click(5, 5);
    await expect(row).toHaveCount(0);
    expect(h.vault.list()).toEqual(["Mine.md", "Theirs.md"]);
    expect(h.pageErrors).toEqual([]);
  });

  test("a sign-in Dropbox forgot marks the location's name, and signing in again clears it", async () => {
    h = await launchApp({ "Note.md": "a\n" });
    await connect();
    await synced();
    const label = h.page.getByTestId("vault-label");
    await label.click();
    await expect(h.page.getByRole("menu").getByText(/^Synced \d/)).toBeVisible();
    await h.page.keyboard.press("Escape");
    await expect(h.page.getByTestId("vault-sync-trouble")).toHaveCount(0);
    server.signOut();
    h.vault.write("Note.md", "b\n");
    await expect(h.page.getByTestId("vault-sync-trouble")).toBeVisible({ timeout: 20_000 });
    await expect(label).toHaveAccessibleName(/Sync needs attention/);
    await expect(h.page.getByText(/signed out of Dropbox/)).toBeVisible();
    await press("Sign in again");
    await synced();
    await expect(h.page.getByTestId("vault-sync-trouble")).toHaveCount(0);
    expect(server.dropbox.read("Note.md")).toBe("b\n");
  });

  test("the keyboard alone connects, choosing a folder", async () => {
    h = await launchApp({}, { firstRun: true });
    await server.dropbox.createFolder("Work");
    await server.dropbox.macWrite("Work/Theirs.md", "theirs\n");
    await browserSignsIn();
    // Tab walks the surface that is open and never leaves it.
    const reach = async (name: string | RegExp) => {
      const button = h.page.getByRole("dialog").getByRole("button", { name });
      await expect(button).toBeVisible();
      await expect(async () => {
        await h.page.keyboard.press("Tab");
        await expect(button).toBeFocused({ timeout: 50 });
      }).toPass({ timeout: 10_000 });
      await h.page.keyboard.press("Enter");
    };
    await reach(SYNC);
    await reach(/^Work/);
    await expect(dialog()).toContainText("Apps/Boojy Notes/Work");
    await reach("Connect and sync");
    await synced();
    expect(h.vault.read("Theirs.md")).toBe("theirs\n");
    // With the screens gone the keyboard is the note's.
    await expect(h.page.locator("[role=dialog]")).toHaveCount(0);
    expect(await h.page.evaluate(() => document.activeElement?.tagName)).not.toBe("BODY");
  });

  test("a location removed forgets its Dropbox; its notes stay on both sides", async () => {
    h = await launchApp({ "Mine.md": "mine\n" }, { otherVaults: { Other: { "Other.md": "o\n" } } });
    await connect();
    await synced();
    await h.page.getByTestId("vault-label").click();
    await h.page.getByTestId("vault-menu-manage").click();
    const kept = () => fs.readdirSync(path.join(h.userData, "sync"));
    expect(kept()).toHaveLength(1);
    const row = h.page.locator(`[data-location-path="${h.vault.dir.replaceAll("\\", "\\\\")}"]`);
    await row.getByRole("button", { name: /options$/ }).click();
    await h.page.getByTestId("location-remove").click();
    await expect(h.page.getByText("nothing in Dropbox changes", { exact: false })).toBeVisible();
    await press("Remove and switch");
    await expect(row).toHaveCount(0);
    await expect.poll(kept).toEqual([]);
    expect(h.vault.list()).toEqual(["Mine.md"]);
    expect(server.dropbox.paths()).toEqual(["Mine.md"]);
  });
});
