/**
 * Several sidebar rows, notes and folders, acted on together.
 *
 * Which rows a menu acts on (a group only from two up and only from a row in
 * it), and what each group action leaves on disk: a new folder around them, a
 * move that keeps every file and gives a clashing name a free one, a drag, a
 * delete that counts what the folders hold, and a move that half fails.
 */
import { expect, test, type Page } from "@playwright/test";
import { type AppHandle, expandAllFolders, launchApp, MOD, sleep, waitForFile } from "./harness";

const FILES = {
  "Archive/Old.md": "Old.\n",
  "Home/List.md": "List.\n",
  "Work/Brief.md": "Brief.\n",
  "Work/budget.txt": "not a note\n",
  "Work/Deep/Notes.md": "Deep.\n",
  "Ideas.md": "Ideas.\n",
  "Plan.md": "Plan.\n",
};

const note = (page: Page, title: string) =>
  page.locator(".sidebar-scroll [data-note-id]").filter({ hasText: title }).first();
const folder = (page: Page, path: string) =>
  page.locator(`.sidebar-scroll [data-folder-path="${path}"]`);
const held = (page: Page) =>
  page
    .locator('[role="tree"] .is-held')
    .evaluateAll((els) =>
      els.map((el) => el.getAttribute("data-folder-path") ?? el.textContent?.trim()),
    );
const items = (page: Page) => page.getByRole("menu").getByRole("menuitem");
const item = (page: Page, name: string) => page.getByRole("menuitem", { name, exact: true });
const add = { modifiers: [MOD] as ("Meta" | "Control")[] };
const menuOf = (page: Page, row: ReturnType<typeof note>) =>
  row.click({ button: "right" }).then(() => items(page));

const NOTE_MENU = ["Pin", "Rename", "Copy", "Duplicate", "Move to…", "Delete"];
const FOLDER_MENU = [
  "New note",
  "New folder",
  "Rename",
  "Icon and colour",
  "Duplicate folder",
  "Move to…",
  "Delete folder",
];
const GROUP_MENU = (n: string) => [`New folder with ${n}`, `Move ${n} to…`, `Delete ${n}…`];

/** Selects Work, Ideas and Plan: a folder and two root notes. */
async function selectThree(page: Page) {
  await folder(page, "Work").click(add);
  await note(page, "Ideas").click(add);
  await note(page, "Plan").click(add);
}

async function withApp(files: Record<string, string>, run: (h: AppHandle) => Promise<void>) {
  // Most recent first: Ideas above Plan.
  const h = await launchApp(files, {
    prepare: (vault) => files["Plan.md"] && vault.setMtime("Plan.md", Date.now() - 60_000),
  });
  try {
    await run(h);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
}

test("one selected row keeps its own menu; two or more share theirs; a row outside acts alone", async () => {
  await withApp(FILES, async (h) => {
    const { page } = h;
    // One, chosen with the key: its ordinary menu.
    await note(page, "Ideas").click(add);
    await expect(await menuOf(page, note(page, "Ideas"))).toHaveText(NOTE_MENU);
    await page.keyboard.press("Escape");
    expect(await held(page)).toEqual(["Ideas"]);
    await page.keyboard.press("Escape");
    expect(await held(page)).toEqual([]);
    await folder(page, "Work").click(add);
    await expect(folder(page, "Work")).toHaveAttribute("aria-expanded", "false");
    await expect(await menuOf(page, folder(page, "Work"))).toHaveText(FOLDER_MENU);
    await page.keyboard.press("Escape");

    // Three, a folder among them, from any row of the three.
    await note(page, "Ideas").click(add);
    await note(page, "Plan").click(add);
    await expect(await menuOf(page, note(page, "Plan"))).toHaveText(GROUP_MENU("3 items"));
    await page.keyboard.press("Escape");
    await folder(page, "Work").hover();
    await folder(page, "Work").getByRole("button", { name: "Folder actions" }).click();
    await expect(items(page)).toHaveText(GROUP_MENU("3 items"));
    await page.keyboard.press("Escape");
    await note(page, "Ideas").focus();
    await page.keyboard.press("Shift+F10");
    await expect(items(page)).toHaveText(GROUP_MENU("3 items"));
    await page.keyboard.press("Escape");
    expect(await held(page)).toEqual(["Work", "Ideas", "Plan"]);

    // A row outside it: that row alone.
    await expect(await menuOf(page, folder(page, "Home"))).toHaveText(FOLDER_MENU);
    await page.keyboard.press("Escape");
    expect(await held(page)).toEqual([]);

    // Folders alone say so, counted without what they hold.
    await folder(page, "Work").click(add);
    await folder(page, "Home").click(add);
    await expect(await menuOf(page, folder(page, "Work"))).toHaveText(GROUP_MENU("2 folders"));
    await item(page, "Delete 2 folders…").click();
    const dialog = page.getByRole("alertdialog", { name: "Delete 2 folders?" });
    await expect(dialog).toContainText("3 notes inside the selected folders");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await page.keyboard.press("Escape");
    expect(await held(page)).toEqual([]);

    // Notes alone say so, and can be pinned.
    await note(page, "Ideas").click(add);
    await note(page, "Plan").click(add);
    await expect(await menuOf(page, note(page, "Plan"))).toHaveText([
      "Pin",
      ...GROUP_MENU("2 notes"),
    ]);
  });
});

test("Shift takes the rows between, folders among them; the open note is grey only when selected; a click away or Escape lets go", async () => {
  await withApp(FILES, async (h) => {
    const { page } = h;
    await expandAllFolders(page);
    await note(page, "Ideas").click();
    const grey = (title: string) =>
      note(page, title).evaluate((el) => getComputedStyle(el).backgroundColor);
    const open = await grey("Ideas");
    await folder(page, "Home").click(add);
    await page.mouse.move(700, 400);
    expect(await grey("Ideas")).toBe("rgba(0, 0, 0, 0)");
    expect(await folder(page, "Home").evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
      open,
    );

    // Home and Work lie in the range with their open rows.
    await note(page, "Ideas").click({ modifiers: ["Shift"] });
    expect(await held(page)).toEqual([
      "Home",
      "List",
      "Work",
      "Work/Deep",
      "Notes",
      "Brief",
      "Ideas",
    ]);

    // Under the list, in the note, by Escape from the note, by opening a folder.
    const box = (await page.locator(".sidebar-scroll").boundingBox())!;
    const pick = async () => {
      await folder(page, "Archive").click(add);
      await note(page, "Plan").click(add);
      expect((await held(page)).length).toBeGreaterThan(1);
    };
    await page.mouse.click(box.x + 60, box.y + box.height - 10);
    expect(await held(page)).toEqual([]);
    await pick();
    await page.locator("[data-block-id]").first().click();
    expect(await held(page)).toEqual([]);
    await pick();
    await page.keyboard.press("Escape");
    expect(await held(page)).toEqual([]);
    await pick();
    await folder(page, "Work").click();
    await expect(folder(page, "Work")).toHaveAttribute("aria-expanded", "false");
    expect(await held(page)).toEqual([]);
  });
});

test("Shift takes the rows from the open note when the last click is forgotten", async () => {
  const files = { "Four/Five.md": "5\n", "One.md": "1\n", "Three.md": "3\n", "Two.md": "2\n" };
  const h = await launchApp(files, {
    prepare: (vault) => {
      vault.setMtime("Three.md", Date.now() - 60_000);
      vault.setMtime("Two.md", Date.now() - 120_000);
    },
  });
  try {
    const { page } = h;
    await expandAllFolders(page);
    const one = note(page, "One");
    const range = async (after: string) => {
      await note(page, "Two").click({ modifiers: ["Shift"] });
      expect(await held(page), after).toEqual(["One", "Three", "Two"]);
      await expect(one, after).toHaveClass(/is-open/);
      await one.click();
      expect(await held(page)).toEqual([]);
    };
    await one.click();
    await range("a click");

    // A click in the note.
    await page.locator("[data-block-id]").first().click();
    await range("a click in the note");

    // A press on the open row that slid far enough to be a drag to nowhere.
    const b = (await one.boundingBox())!;
    await page.mouse.move(b.x + 40, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + 47, b.y + b.height / 2, { steps: 3 });
    await page.mouse.up();
    await expect(page.locator(".sidebar-drag-label")).toHaveCount(0);
    await sleep(250); // past suppressNextClick
    await range("a slid click");

    // Its menu, opened and closed.
    await one.hover();
    await one.getByRole("button", { name: "Note actions" }).click();
    await expect(items(page).first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await range("its menu");

    // Another selection, let go.
    await folder(page, "Four").click(add);
    await page.keyboard.press("Escape");
    await range("a selection let go");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

const NESTED = {
  "Dest/Here.md": "Here.\n",
  "Four/Five.md": "Five.\n",
  "Four/Six.md": "Six.\n",
  "One.md": "One.\n",
};
const files = (h: AppHandle) => h.vault.list().filter((f) => !f.startsWith("."));
/** Four and Five, a folder and a note in it, both chosen. */
async function selectNested(page: Page) {
  await folder(page, "Four").click(add);
  await note(page, "Five").click(add);
  expect(await held(page)).toEqual(["Four", "Five"]);
}

test("an open folder and a note in it are both selected: by ⌘ in either order, by Shift from either end", async () => {
  await withApp(
    { "Four/Five.md": "Five.\n", "One.md": "One.\n", "Plan.md": "Plan.\n" },
    async (h) => {
      const { page } = h;
      await expandAllFolders(page);
      const four = folder(page, "Four");
      const five = note(page, "Five");
      await four.click(add);
      expect(await held(page)).toEqual(["Four"]);
      await five.click(add);
      expect(await held(page)).toEqual(["Four", "Five"]);
      // The menu is the pair's from either row; one left has its own again.
      for (const row of [four, five]) {
        await expect(await menuOf(page, row)).toHaveText(GROUP_MENU("2 items"));
        await page.keyboard.press("Escape");
      }
      await four.click(add);
      expect(await held(page)).toEqual(["Five"]);
      await expect(await menuOf(page, five)).toHaveText(NOTE_MENU);
      await page.keyboard.press("Escape");
      await four.click(add);
      expect(await held(page)).toEqual(["Four", "Five"]);
      await five.click(add);
      expect(await held(page)).toEqual(["Four"]);

      await page.keyboard.press("Escape");
      await four.click(add);
      await five.click({ modifiers: ["Shift"] });
      expect(await held(page)).toEqual(["Four", "Five"]);
      await five.click();
      await four.click({ modifiers: ["Shift"] });
      expect(await held(page)).toEqual(["Four", "Five"]);
      await expect(four).toHaveAttribute("aria-expanded", "true");

      // Folded away by key, Five is no longer selected, nor when it shows again.
      await four.focus();
      await page.keyboard.press("ArrowLeft");
      await expect(four).toHaveAttribute("aria-expanded", "false");
      await page.keyboard.press("ArrowRight");
      await expect(five).toBeVisible();
      expect(await held(page)).toEqual(["Four"]);
    },
  );
});

test("Move to…, a drag and New folder with: the folder goes whole, its selected note once inside it", async () => {
  await withApp(NESTED, async (h) => {
    const { page, vault } = h;
    await expandAllFolders(page);
    await selectNested(page);
    await menuOf(page, note(page, "Five"));
    await item(page, "Move 2 items to…").click();
    await page.getByTestId("move-picker").locator('[data-pick-folder="Dest"]').click();
    const inDest = ["Dest/Four/Five.md", "Dest/Four/Six.md", "Dest/Here.md", "One.md"];
    await expect.poll(() => files(h)).toEqual(inDest);

    // Dragged back out by the note.
    await expect(folder(page, "Dest/Four")).toBeVisible();
    if ((await folder(page, "Dest/Four").getAttribute("aria-expanded")) !== "true")
      await folder(page, "Dest/Four").click();
    await folder(page, "Dest/Four").click(add);
    await note(page, "Five").click(add);
    const five = (await note(page, "Five").boundingBox())!;
    const scroller = (await page.locator(".sidebar-scroll").boundingBox())!;
    await page.mouse.move(five.x + 40, five.y + five.height / 2);
    await page.mouse.down();
    await page.mouse.move(five.x + 60, five.y + five.height / 2, { steps: 4 });
    await expect(page.locator(".sidebar-drag-label")).toHaveText("2 items");
    await page.mouse.move(five.x + 60, scroller.y + scroller.height - 12, { steps: 8 });
    await page.mouse.up();
    const atRoot = ["Dest/Here.md", "Four/Five.md", "Four/Six.md", "One.md"];
    await expect.poll(() => files(h)).toEqual(atRoot);

    await expect(folder(page, "Four")).toBeVisible();
    if ((await folder(page, "Four").getAttribute("aria-expanded")) !== "true")
      await folder(page, "Four").click();
    await selectNested(page);
    await menuOf(page, folder(page, "Four"));
    await item(page, "New folder with 2 items").click();
    // Beside Four, where what moves is, not inside it.
    await expect(page.getByRole("dialog")).not.toContainText("In “");
    await page.getByLabel("Folder name").fill("Term");
    await page.keyboard.press("Enter");
    await expect
      .poll(() => files(h))
      .toEqual(["Dest/Here.md", "One.md", "Term/Four/Five.md", "Term/Four/Six.md"]);
    expect(vault.read("Term/Four/Five.md")).toBe("Five.\n");
  });
});

test("Delete of a folder and a note in it counts that note once", async () => {
  await withApp(NESTED, async (h) => {
    const { page } = h;
    await expandAllFolders(page);
    await selectNested(page);
    await note(page, "Five").focus();
    await page.keyboard.press("Delete");
    const dialog = page.getByRole("alertdialog", { name: "Delete 2 items?" });
    await expect(dialog).toContainText(
      "2 notes inside the selected folder will move to the system Trash.",
    );
    await dialog.getByRole("button", { name: "Cancel" }).click();
    expect(await held(page)).toEqual(["Four", "Five"]);
    if (process.platform === "linux") return; // Linux CI has no desktop Trash
    await menuOf(page, folder(page, "Four"));
    await item(page, "Delete 2 items…").click();
    await dialog.getByRole("button", { name: "Move to Trash" }).click();
    await expect.poll(() => files(h), { timeout: 15_000 }).toEqual(["Dest/Here.md", "One.md"]);
    await expect.poll(() => h.vault.exists("Four")).toBe(false);
    expect(await held(page)).toEqual([]);
  });
});

test("New folder with: a cancel makes nothing; a taken name gets a free one; files, pins and the last keystrokes go along", async () => {
  await withApp(FILES, async (h) => {
    const { page, vault } = h;
    const before = vault.list();
    await menuOf(page, note(page, "Plan"));
    await item(page, "Pin").click();
    await expect.poll(() => vault.exists(".boojy/pinned.json")).toBe(true);

    await selectThree(page);
    await menuOf(page, note(page, "Plan"));
    await item(page, "New folder with 3 items").click();
    const prompt = page.getByRole("dialog", { name: "New folder with 3 items" });
    await expect(prompt.getByLabel("Folder name")).toBeFocused();
    await expect(prompt.getByRole("button", { name: "Create" })).toBeDisabled();
    await page.keyboard.type("Term");
    await page.keyboard.press("Escape");
    await expect(prompt).toHaveCount(0);
    expect(await held(page)).toEqual(["Work", "Ideas", "Plan"]);
    expect(vault.list().filter((f) => !f.startsWith("."))).toEqual(before);

    // Typed and not yet on disk when the group moves.
    await note(page, "Ideas").click();
    await page.locator("[data-block-id]").first().click();
    await page.keyboard.press(process.platform === "darwin" ? "Meta+ArrowRight" : "End");
    await page.keyboard.type(" More.");
    await selectThree(page);
    await menuOf(page, folder(page, "Work"));
    await item(page, "New folder with 3 items").click();
    await prompt.getByLabel("Folder name").fill("Home");
    await page.keyboard.press("Enter");

    await waitForFile(vault.file("Home-2/Ideas.md"), (c) => c.includes("Ideas. More."));
    await waitForFile(vault.file("Home-2/Plan.md"), (c) => c.includes("Plan."));
    await expect
      .poll(() => vault.list().filter((f) => !f.startsWith(".")))
      .toEqual([
        "Archive/Old.md",
        "Home-2/Ideas.md",
        "Home-2/Plan.md",
        "Home-2/Work/Brief.md",
        "Home-2/Work/Deep/Notes.md",
        "Home-2/Work/budget.txt",
        "Home/List.md",
      ]);
    expect(JSON.parse(vault.read(".boojy/pinned.json")).pinned).toEqual(["Home-2/Plan.md"]);
    await expect(folder(page, "Home-2")).toHaveAttribute("aria-expanded", "true");
    expect(await held(page)).toEqual([]);
  });
});

test("selected inside one folder, the new folder is made there", async () => {
  await withApp(FILES, async (h) => {
    const { page, vault } = h;
    await folder(page, "Work").click();
    await folder(page, "Work/Deep").click(add);
    await note(page, "Brief").click(add);
    await menuOf(page, note(page, "Brief"));
    await item(page, "New folder with 2 items").click();
    await expect(page.getByRole("dialog")).toContainText("In “Work”");
    await page.getByLabel("Folder name").fill("Both");
    await page.getByRole("button", { name: "Create" }).click();
    await expect.poll(() => vault.exists("Work/Both/Brief.md")).toBe(true);
    await expect.poll(() => vault.exists("Work/Both/Deep/Notes.md")).toBe(true);
    expect(vault.exists("Work/Brief.md")).toBe(false);
    expect(vault.exists("Work/Deep")).toBe(false);
  });
});

test("Move to…: the selected folders take nothing, and what clashes there gets a free name", async () => {
  await withApp(
    { ...FILES, "Home/Work/Mine.md": "Mine.\n", "Home/Plan.md": "Home plan.\n" },
    async (h) => {
      const { page, vault } = h;
      await folder(page, "Work").click(add);
      await note(page, "Plan").click(add);
      await menuOf(page, folder(page, "Work"));
      await item(page, "Move 2 items to…").click();
      const picker = page.getByTestId("move-picker");
      await expect(picker).toHaveAttribute("aria-label", "Move 2 items to");
      await expect(picker.locator('[data-pick-folder="Work"]')).toHaveAttribute(
        "aria-disabled",
        "true",
      );
      await picker.locator('[data-pick-folder="Home"]').click();
      await expect.poll(() => vault.exists("Home/Plan-2.md")).toBe(true);
      await expect.poll(() => vault.exists("Home/Work-2/Brief.md")).toBe(true);
      await expect.poll(() => vault.exists("Plan.md")).toBe(false);
      expect(vault.read("Home/Plan.md")).toBe("Home plan.\n");
      expect(vault.read("Home/Plan-2.md")).toBe("Plan.\n");
      expect(vault.read("Home/Work/Mine.md")).toBe("Mine.\n");
      expect(vault.read("Home/Work-2/budget.txt")).toBe("not a note\n");
      expect(vault.exists("Work")).toBe(false);
    },
  );
});

test("a folder that cannot be moved stays, is named and stays selected; the rest arrive", async () => {
  const h = await launchApp(FILES);
  try {
    const { page, vault } = h;
    // Archive's rename fails, as for a folder another program holds.
    await h.app.evaluate(({ ipcMain }) => {
      type Handler = (e: unknown, from: string, to: string) => unknown;
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
        ._invokeHandlers;
      const rename = handlers.get("rename-folder")!;
      handlers.set("rename-folder", (e, from, to) => {
        if (from === "Archive") throw new Error("EBUSY");
        return rename(e, from, to);
      });
    });
    await folder(page, "Archive").click(add);
    await selectThree(page);
    await menuOf(page, note(page, "Plan"));
    await item(page, "Move 4 items to…").click();
    await page.getByTestId("move-picker").locator('[data-pick-folder="Home"]').click();
    await expect.poll(() => vault.exists("Home/Work/Brief.md")).toBe(true);
    await expect.poll(() => vault.exists("Home/Plan.md")).toBe(true);
    await expect.poll(() => vault.exists("Home/Ideas.md")).toBe(true);
    expect(vault.exists("Archive/Old.md")).toBe(true);
    await expect(page.getByText("“Archive” could not be moved or renamed on disk")).toBeVisible();
    await expect.poll(() => held(page)).toEqual(["Archive"]);
  } finally {
    await h.close();
  }
});

test("a drag's label is the name of one row, or how many of what for several", async () => {
  await withApp(FILES, async (h) => {
    const { page } = h;
    const label = page.locator(".sidebar-drag-label");
    /** Lifts `row`, reads the label, and lets go of nothing. */
    const labelOf = async (row: ReturnType<typeof note>, text: string) => {
      const b = (await row.boundingBox())!;
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width / 2 + 30, b.y + b.height / 2, { steps: 5 });
      await expect(label).toHaveText(text);
      await expect(label.locator("svg")).toHaveCount(0);
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await expect(label).toHaveCount(0);
    };
    await labelOf(note(page, "Ideas"), "Ideas");
    await labelOf(folder(page, "Work"), "Work");
    await note(page, "Ideas").click(add);
    await note(page, "Plan").click(add);
    await labelOf(note(page, "Ideas"), "2 notes");
    // The cancelled drag keeps the selection.
    await folder(page, "Work").click(add);
    await folder(page, "Home").click(add);
    await labelOf(folder(page, "Work"), "4 items");
    await note(page, "Ideas").click(add);
    await note(page, "Plan").click(add);
    await labelOf(folder(page, "Work"), "2 folders");
  });
});

test("a drag carries the selection, and a folder in it is no destination", async () => {
  await withApp(FILES, async (h) => {
    const { page, vault } = h;
    await selectThree(page);
    const centre = async (row: ReturnType<typeof note>) => {
      const b = (await row.boundingBox())!;
      return [b.x + b.width / 2, b.y + b.height / 2] as const;
    };
    await page.mouse.move(...(await centre(note(page, "Ideas"))));
    await page.mouse.down();
    await page.mouse.move(...(await centre(folder(page, "Work"))), { steps: 8 });
    await sleep(80);
    await expect(page.locator(".sidebar-drag-label")).toHaveText("3 items");
    await expect(page.locator("[data-drop-target]")).toHaveCount(0);
    await page.mouse.move(...(await centre(folder(page, "Home"))), { steps: 8 });
    await expect(folder(page, "Home")).toHaveAttribute("data-drop-target", "");
    await page.mouse.up();
    await expect.poll(() => vault.exists("Home/Ideas.md")).toBe(true);
    await expect.poll(() => vault.exists("Home/Plan.md")).toBe(true);
    await expect.poll(() => vault.exists("Home/Work/Deep/Notes.md")).toBe(true);
    expect(vault.exists("Work")).toBe(false);
    expect(await held(page)).toEqual([]);
  });
});

test("Delete counts what the folders hold, and a cancel keeps every file and the selection", async () => {
  await withApp(FILES, async (h) => {
    const { page, vault } = h;
    const before = vault.list();
    await selectThree(page);
    await menuOf(page, note(page, "Plan"));
    await item(page, "Delete 3 items…").click();
    const dialog = page.getByRole("alertdialog", { name: "Delete 3 items?" });
    await expect(dialog).toContainText(
      "4 notes will move to the system Trash, 2 of them inside the selected folder.",
    );
    await dialog.getByRole("button", { name: "Cancel" }).click();
    expect(await held(page)).toEqual(["Work", "Ideas", "Plan"]);
    // The key asks the same question.
    await note(page, "Plan").focus();
    await page.keyboard.press("Delete");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await sleep(600);
    expect(vault.list()).toEqual(before);
  });
});

test("Delete confirmed: the notes go, a file that is not one stays with its folder", async () => {
  test.skip(process.platform === "linux", "Linux CI has no desktop Trash");
  await withApp(FILES, async (h) => {
    const { page, vault } = h;
    await selectThree(page);
    await folder(page, "Home").click(add);
    await menuOf(page, note(page, "Plan"));
    await item(page, "Delete 4 items…").click();
    await page.getByRole("button", { name: "Move to Trash" }).click();
    await expect
      .poll(() => vault.list().filter((f) => !f.startsWith(".")), { timeout: 15_000 })
      .toEqual(["Archive/Old.md", "Work/budget.txt"]);
    await expect.poll(() => vault.exists("Home")).toBe(false);
    expect(await held(page)).toEqual([]);
  });
});
