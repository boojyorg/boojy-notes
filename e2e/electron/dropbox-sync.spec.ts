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
  SETTLE_MS,
  sleep,
} from "./harness";

/**
 * The desktop's own Dropbox sync, in the real app against a stand-in Dropbox:
 * sign-in through the browser's return address, and what arrives from another
 * device while someone is writing. No screen offers it yet, so a test
 * connects as the screen will, by `electronAPI.dropbox`. One worker: the sign-in's
 * address is one port.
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
    const sync = window.electronAPI!.dropbox;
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
const state = () => h.page.evaluate(async () => (await window.electronAPI!.dropbox.status()).state);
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
