/**
 * First-run setup (2026-09-17). A launch with no config and no default folder
 * shows one dialog over the empty app; every way out saves the choice on
 * screen, never shows it again, and lands in the draft note the app already
 * opened, with nothing written until the first keystroke. The default folder
 * is only named until setup ends, so a user who picks another folder is not
 * left with an empty one in Documents. An existing user, config or not, never
 * sees it: the flag is written silently on that launch.
 */
import fs from "node:fs";
import path from "node:path";
import { expect, type Page, test } from "@playwright/test";
import {
  SETTLE_MS,
  type AppHandle,
  answerPicker,
  appGround,
  dropboxSays,
  launchApp,
  pickerStarts,
  sleep,
  waitForFile,
} from "./harness";

/** The welcome's two ways on; each button also says what it takes. */
const LOCAL = /^Use on this (Mac|computer)/;
const DROPBOX = /^Sync with Dropbox/;

const config = (userData: string) =>
  JSON.parse(fs.readFileSync(path.join(userData, "config.json"), "utf-8"));

/** Polled: the caret is placed a frame after the dialog closes. */
const caretInBody = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate(() => {
        const node = window.getSelection()?.anchorNode;
        const el =
          node?.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element | null);
        return el?.closest("[data-block-type]")
          ? "body"
          : document.activeElement?.getAttribute("aria-label");
      }),
    )
    .toBe("body");

test("a fresh install shows setup; Use on this Mac or computer makes the default folder and puts the caret in the name", async () => {
  const h = await launchApp({}, { firstRun: true });
  try {
    const dialog = h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" });
    await expect(dialog).toBeVisible();
    // Named, not made: nothing under Documents yet.
    expect(fs.existsSync(path.join(h.documents, "Boojy"))).toBe(false);
    await expect(dialog.getByTestId("notes-folder-path")).toHaveText(/Boojy[\\/]Notes$/);
    // A folder that does not exist yet is not a control.
    await expect(dialog.getByRole("button", { name: /Show in Finder|Show in folder/ })).toHaveCount(
      0,
    );
    await expect(dialog.getByRole("radio")).toHaveCount(0);

    await dialog.getByRole("button", { name: LOCAL }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => fs.existsSync(h.vault.dir)).toBe(true);
    expect(config(h.userData).setupDone).toBe(true);
    // Nothing written by ending setup: the draft waits for a keystroke.
    expect(fs.readdirSync(h.vault.dir).filter((f) => f.endsWith(".md"))).toEqual([]);

    // The caret is in the note's name; Enter is into its text.
    await expect(h.page.getByRole("textbox", { name: "Note title" })).toBeFocused();
    await h.page.keyboard.press("Enter");
    await caretInBody(h.page);
    await h.page.keyboard.type("Hello");
    await waitForFile(h.vault.file("New note.md"), (t) => t.includes("Hello"));
    await sleep(SETTLE_MS);
    // A one-block note is written without a trailing newline, as every note is.
    expect(h.vault.read("New note.md")).toMatch(/^Hello\n?$/);

    // Never again.
    await h.restart();
    await expect(h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" })).toHaveCount(0);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

for (const way of ["escape", "close", "outside"] as const) {
  test(`Dismiss setup (${way}): accept defaults, create no file and leave the caret in the name`, async () => {
    const h = await launchApp({}, { firstRun: true });
    try {
      const dialog = h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" });
      await expect(dialog).toBeVisible();
      if (way === "escape") await h.page.keyboard.press("Escape");
      else if (way === "close") await dialog.getByRole("button", { name: "Close" }).click();
      else await h.page.getByTestId("setup-scrim").click({ position: { x: 5, y: 5 } });
      await expect(dialog).toHaveCount(0);

      await expect.poll(() => fs.existsSync(h.vault.dir)).toBe(true);
      expect(config(h.userData).setupDone).toBe(true);
      await sleep(SETTLE_MS);
      expect(fs.readdirSync(h.vault.dir).filter((f) => f.endsWith(".md"))).toEqual([]);
      await expect(h.page.getByRole("textbox", { name: "Note title" })).toBeFocused();

      await h.restart();
      await expect(h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" })).toHaveCount(0);
      expect(h.pageErrors).toEqual([]);
    } finally {
      await h.close();
    }
  });
}

test("choosing an existing Markdown folder in setup switches to it live and leaves Documents alone", async () => {
  const h = await launchApp({}, { firstRun: true });
  try {
    const chosen = path.join(h.documents, "..", "Existing");
    fs.mkdirSync(chosen, { recursive: true });
    fs.writeFileSync(path.join(chosen, "Old note.md"), "From before.\n");
    // The folder picker is the OS's; answer it from the main process.
    await h.app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
    }, chosen);

    const dialog = h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" });
    await dialog.getByRole("button", { name: "Change notes folder" }).click();
    await expect(dialog.getByTestId("notes-folder-path")).toHaveText(/Existing$/);
    // The app behind the scrim already shows the folder's notes, and the
    // path is a control now that the folder exists.
    await expect(h.page.getByRole("treeitem").filter({ hasText: "Old note" })).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: /Show in Finder|Show in folder/ }),
    ).toBeVisible();

    await dialog.getByRole("button", { name: LOCAL }).click();
    await expect(dialog).toHaveCount(0);
    await sleep(SETTLE_MS);
    expect(fs.existsSync(path.join(h.documents, "Boojy"))).toBe(false);
    // The default folder was never made, so it is not a vault to list.
    expect(config(h.userData)).toEqual({ notesDir: chosen, setupDone: true, vaults: [chosen] });
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("cancelling the picker in setup changes nothing", async () => {
  const h = await launchApp({}, { firstRun: true });
  try {
    await h.app.evaluate(({ dialog }) => {
      dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
    });
    const dialog = h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" });
    await dialog.getByRole("button", { name: "Change notes folder" }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("notes-folder-path")).toHaveText(/Boojy[\\/]Notes$/);
    // Still only named: a path that isn't there is no control.
    await expect(dialog.getByRole("button", { name: /Show in Finder|Show in folder/ })).toHaveCount(
      0,
    );
    expect(fs.existsSync(path.join(h.documents, "Boojy"))).toBe(false);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

/** A Dropbox folder beside Documents, with the folder the phone syncs unless told otherwise. */
function dropboxFolder(h: AppHandle, name: string, inside = ["Apps", "Boojy Notes"]) {
  const dir = path.join(h.root, name, ...inside);
  fs.mkdirSync(dir, { recursive: true });
  return { root: path.join(h.root, name), dir };
}

const dropboxStep = async (h: AppHandle) => {
  await h.page.getByRole("button", { name: DROPBOX }).click();
  return h.page.getByRole("dialog", { name: "Sync with Dropbox" });
};
const configFile = (h: AppHandle) => path.join(h.userData, "config.json");

test("Sync with Dropbox shows each account's folder; only the picker chooses, and a folder inside can be it", async () => {
  const h = await launchApp({}, { firstRun: true });
  try {
    const mine = dropboxFolder(h, "Dropbox (Personal)");
    const work = dropboxFolder(h, "Dropbox (Acme)");
    const inside = path.join(mine.dir, "Phone");
    fs.mkdirSync(inside);
    fs.writeFileSync(path.join(inside, "From the phone.md"), "Hello from the phone.\n");
    dropboxSays(h, { personal: mine.root, business: work.root });

    const guide = await dropboxStep(h);
    const rows = guide.getByRole("list", { name: "Dropbox folders" }).getByRole("listitem");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText(mine.dir);
    await expect(rows.nth(1)).toContainText(work.dir);

    // Found, shown, and a picker left: nothing is chosen, saved or made.
    await answerPicker(h, null);
    await rows.nth(0).getByRole("button").click();
    await expect.poll(() => pickerStarts(h)).toEqual([mine.dir]);
    await sleep(SETTLE_MS);
    await expect(guide).toBeVisible();
    expect(fs.existsSync(configFile(h))).toBe(false);
    expect(fs.existsSync(path.join(h.documents, "Boojy"))).toBe(false);

    // Back, and in again: it looks again and still chooses nothing.
    await guide.getByRole("button", { name: "Back" }).click();
    const welcome = h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" });
    await expect(welcome.getByTestId("notes-folder-path")).toHaveText(/Boojy[\\/]Notes$/);
    await dropboxStep(h);

    await answerPicker(h, inside);
    await rows.nth(0).getByRole("button").click();
    await expect(guide).toHaveCount(0);
    await expect(h.page.getByRole("treeitem").filter({ hasText: "From the phone" })).toBeVisible();
    await expect(h.page.getByRole("textbox", { name: "Note title" })).toBeFocused();
    expect(fs.existsSync(path.join(h.documents, "Boojy"))).toBe(false);
    expect(config(h.userData)).toEqual({ notesDir: inside, setupDone: true, vaults: [inside] });
    expect(fs.readdirSync(inside).filter((f) => f.endsWith(".md"))).toEqual(["From the phone.md"]);
    expect(fs.readdirSync(work.dir)).toEqual([]);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("on a slow machine the caret waits for the chosen folder's draft, and typing starts it", async () => {
  const h = await launchApp({}, { firstRun: true });
  try {
    const { root, dir } = dropboxFolder(h, "Dropbox");
    fs.writeFileSync(path.join(dir, "From the phone.md"), "Hello from the phone.\n");
    dropboxSays(h, { personal: root });
    const guide = await dropboxStep(h);
    await expect(guide.getByRole("status")).toContainText(dir);
    await answerPicker(h, dir);
    // Slowed, setup ends before the draft that replaces the empty app's is drawn.
    const cdp = await h.page.context().newCDPSession(h.page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 20 });
    await guide.getByRole("button", { name: "Choose folder" }).click();
    await expect(guide).toHaveCount(0);
    await expect(h.page.getByRole("textbox", { name: "Note title" })).toBeFocused();
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });

    await h.page.keyboard.press("Enter");
    await h.page.keyboard.type("Hello");
    await waitForFile(path.join(dir, "New note.md"), (t) => t.includes("Hello"));
    expect(fs.readFileSync(path.join(dir, "From the phone.md"), "utf-8")).toBe(
      "Hello from the phone.\n",
    );
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

for (const how of ["start", "dismiss"] as const) {
  test(`a place taken while setup is being saved is kept (${how})`, async () => {
    const h = await launchApp({}, { firstRun: true });
    try {
      // Saving is held until `release`, so the user acts in the middle of it.
      await h.app.evaluate(({ ipcMain }) => {
        type Handler = (...args: unknown[]) => unknown;
        const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
          ._invokeHandlers;
        const save = handlers.get("complete-setup") as Handler;
        handlers.set("complete-setup", async (...args) => {
          await new Promise<void>((release) => {
            (globalThis as unknown as { release: () => void }).release = release;
          });
          return save(...args);
        });
      });
      const dialog = h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" });
      await expect(dialog).toBeVisible();
      if (how === "start") await dialog.getByRole("button", { name: LOCAL }).click();
      else await h.page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);

      // The other place each time: the name after a choice, the body after a dismissal.
      const name = h.page.getByRole("textbox", { name: "Note title" });
      const body = h.page.locator("[data-editor] [data-block-type]").first();
      await (how === "start" ? name : body).click();
      await h.app.evaluate(() => (globalThis as unknown as { release: () => void }).release());
      await expect.poll(() => fs.existsSync(h.vault.dir)).toBe(true);
      // The answer, then the frame the caret would have been moved in.
      await h.page.evaluate(async () => {
        await window.electronAPI?.getSetupState();
        for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
      });
      if (how === "start") await expect(name).toBeFocused();
      else await caretInBody(h.page);
      expect(h.pageErrors).toEqual([]);
    } finally {
      await h.close();
    }
  });
}

test("Escape on the Dropbox step is Back: setup goes on, and the choice has the focus", async () => {
  const h = await launchApp({}, { firstRun: true });
  try {
    const guide = await dropboxStep(h);
    await expect(guide.getByRole("button", { name: "Choose folder" })).toBeFocused();
    await h.page.keyboard.press("Escape");
    await expect(guide).toHaveCount(0);
    await expect(h.page.getByRole("button", { name: DROPBOX })).toBeFocused();
    expect(fs.existsSync(configFile(h))).toBe(false);

    // The keyboard alone: in again, and out to the picker.
    await h.page.keyboard.press("Enter");
    await expect(guide.getByRole("status")).toContainText(/No Dropbox folder found/);
    await answerPicker(h, null);
    await h.page.keyboard.press("Enter");
    // Nothing was found, so it starts where any choice does.
    await expect.poll(() => pickerStarts(h)).toEqual([path.join(h.documents, "Boojy")]);
    await expect(guide).toBeVisible();
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("with no Dropbox, a stale one or no notes folder in it, the picker still chooses", async () => {
  const h = await launchApp({}, { firstRun: true });
  try {
    const none = /No Dropbox folder found/;
    const guide = await dropboxStep(h);
    await expect(guide.getByRole("status")).toContainText(none);
    await guide.getByRole("button", { name: "Back" }).click();

    dropboxSays(h, { personal: path.join(h.root, "Gone") });
    await dropboxStep(h);
    await expect(guide.getByRole("status")).toContainText(none);
    await guide.getByRole("button", { name: "Back" }).click();

    // Apps in another language: Dropbox's own folder is where the picker opens.
    const translated = dropboxFolder(h, "Dropbox", ["Anwendungen", "Boojy Notes"]);
    dropboxSays(h, { personal: translated.root });
    await dropboxStep(h);
    await expect(guide.getByRole("status")).toContainText("No Boojy Notes folder seen in Apps");
    await answerPicker(h, null);
    const choose = guide.getByRole("button", { name: "Choose folder" });
    await choose.click();
    await expect.poll(() => pickerStarts(h)).toEqual([translated.root]);
    expect(fs.existsSync(path.join(translated.root, "Apps"))).toBe(false);

    await answerPicker(h, translated.dir);
    await choose.click();
    await expect(guide).toHaveCount(0);
    await expect.poll(() => config(h.userData).notesDir).toBe(translated.dir);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("a Dropbox on the computer changes nothing until it is asked for, at any start", async () => {
  const h = await launchApp({}, { firstRun: true });
  try {
    const { root } = dropboxFolder(h, "Dropbox");
    dropboxSays(h, { personal: root });
    await h.page.getByRole("button", { name: LOCAL }).click();
    await expect.poll(() => fs.existsSync(h.vault.dir)).toBe(true);
    await h.restart();
    await sleep(SETTLE_MS);
    expect(config(h.userData)).toEqual({ setupDone: true });
    await expect(h.page.getByTestId("vault-label")).toHaveText("Notes");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("× on the Dropbox step starts on this device, in the default folder", async () => {
  const h = await launchApp({}, { firstRun: true });
  try {
    await h.page.getByRole("button", { name: DROPBOX }).click();
    const guide = h.page.getByRole("dialog", { name: "Sync with Dropbox" });
    await guide.getByRole("button", { name: "Close" }).click();
    await expect(guide).toHaveCount(0);
    await expect.poll(() => fs.existsSync(h.vault.dir)).toBe(true);
    expect(config(h.userData)).toEqual({ setupDone: true });
    await expect(h.page.getByRole("textbox", { name: "Note title" })).toBeFocused();
  } finally {
    await h.close();
  }
});

test("a fresh install follows the system's appearance, and still does after a restart", async () => {
  const h = await launchApp({}, { firstRun: true });
  try {
    const follows = async () => {
      await h.page.emulateMedia({ colorScheme: "dark" });
      await expect.poll(() => appGround(h.page)).toBe("rgb(28, 28, 28)");
      await h.page.emulateMedia({ colorScheme: "light" });
      await expect.poll(() => appGround(h.page)).toBe("rgb(252, 252, 252)");
    };
    await h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" }).waitFor();
    await follows();
    await h.page.keyboard.press("Escape");
    await h.restart();
    await follows();
  } finally {
    await h.close();
  }
});

test("an existing user who never chose a folder is settled silently and keeps Light", async () => {
  const h = await launchApp(
    { "Mine.md": "Kept.\n" },
    { firstRun: true, defaultFolderExists: true },
  );
  try {
    await expect(h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" })).toHaveCount(0);
    await expect(h.page.getByRole("treeitem").filter({ hasText: "Mine" })).toBeVisible();
    expect(config(h.userData)).toEqual({ setupDone: true });
    expect(await appGround(h.page)).toBe("rgb(252, 252, 252)");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("a configured user never sees setup and keeps every setting", async () => {
  const h = await launchApp(
    { "Mine.md": "Kept.\n" },
    {
      prepare: () => {},
    },
  );
  try {
    // The harness writes a config with the vault, as every existing user has.
    await expect(h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" })).toHaveCount(0);
    expect(config(h.userData)).toEqual({ notesDir: h.vault.dir, setupDone: true });
    await expect(h.page.getByRole("treeitem").filter({ hasText: "Mine" })).toBeVisible();
  } finally {
    await h.close();
  }
});
