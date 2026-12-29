import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { folderFiles } from "../../src/phone/folderFiles";
import { scopedFiles } from "../../src/phone/locations";
import { createPhoneVault } from "../../src/phone/phoneVault";
import { setJournalAside } from "../../src/phone/journal";
import { routedFiles } from "../../src/phone/routedFiles";
import { conflictCopyTitle } from "../../src/utils/conflictCopy";
import { markdownToBlocks } from "../../src/utils/markdown";
import { fakeFolderAccess } from "./folderMemory";
import { memoryFiles } from "./memoryFiles";

/**
 * A save or rename cut short in one folder, and another folder chosen. The
 * journal names a path alone: finished there, it went over a file of the
 * same name that was never this app's (seen on an emulator: folder A renamed,
 * B chosen, B's Shopping.md gone without a word).
 */
const bytes = (text: string) => new TextEncoder().encode(text);
const COPY = `${conflictCopyTitle("Shopping")}.md`;
const PENDING = "Pending original\n";

function phone() {
  const priv = memoryFiles();
  const open = (tree: string, files: Record<string, string> = {}) => {
    const fake = fakeFolderAccess({ priv });
    for (const [path, text] of Object.entries(files)) fake.outside.put(path, bytes(text));
    return { tree, fake };
  };
  type Folder = ReturnType<typeof open>;
  const seed = (name: string, head: object, body = "") =>
    priv.write(`journal/${name}`, bytes(`${JSON.stringify(head)}\n${body}`));
  /** A start in `folder`; `lost`: asked for again first, as install.ts does it. */
  const start = async (folder: Folder, { lost = false } = {}) => {
    if (lost) await setJournalAside(priv);
    const files = routedFiles(
      priv,
      folderFiles({ tree: folder.tree, root: "root" }, priv, folder.fake.plugin),
      "vault",
    );
    await files.recover("vault");
    const vault = createPhoneVault(files, { place: folder.tree });
    return { vault, files, done: await vault.putBackUnsaved() };
  };
  const holds = ({ fake }: Folder) =>
    Object.fromEntries(
      [...fake.snapshot()]
        .filter(([, v]) => v !== "dir")
        .map(([path, v]) => [path, new TextDecoder().decode(v as Uint8Array)]),
    );
  const waiting = () =>
    [...priv.store].filter(([p, v]) => v !== "dir" && /^(journal|moves|stray|unsaved)/.test(p));
  return { priv, open, seed, start, holds, waiting };
}

describe("a save cut short in a folder that is no longer the one open", () => {
  beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));
  afterEach(() => vi.restoreAllMocks());

  // As the emulator had it: an entry from before entries named their folder.
  it("stands beside the other folder's file of that name, never over it", async () => {
    const p = phone();
    await p.seed("my925xyz-0", { op: "write", path: "Shopping.md" }, PENDING);
    const b = p.open("B", { "Shopping.md": "Independent\n" });
    const { done } = await p.start(b, { lost: true });
    expect(p.holds(b)).toEqual({ "Shopping.md": "Independent\n", [COPY]: PENDING });
    expect(done).toEqual({ back: [], copies: [COPY.slice(0, -3)], left: 0 });
    expect(p.waiting()).toEqual([]);
    // Once: nothing is left to do it again.
    await p.start(b);
    expect(Object.keys(p.holds(b))).toHaveLength(2);
  });

  it("does so though the folder chosen has the lost one's address", async () => {
    const p = phone();
    await p.seed("a-0", { op: "write", path: "Shopping.md", tree: "A" }, PENDING);
    const remade = p.open("A", { "Shopping.md": "Independent\n" });
    await p.start(remade, { lost: true });
    expect(p.holds(remade)).toEqual({ "Shopping.md": "Independent\n", [COPY]: PENDING });
  });

  it("is not finished in another folder even by a start that asked for none", async () => {
    const p = phone();
    await p.seed("a-0", { op: "write", path: "Shopping.md", tree: "A" }, PENDING);
    const b = p.open("B", { "Shopping.md": "Independent\n" });
    await p.start(b);
    expect(p.holds(b)).toEqual({ "Shopping.md": "Independent\n", [COPY]: PENDING });
  });

  it("goes back under its own name where nothing has it, pictures too", async () => {
    const p = phone();
    await p.seed("a-0", { op: "write", path: "Lists/Shopping.md" }, "older\n");
    await p.seed("a-1", { op: "write", path: "Lists/Shopping.md" }, PENDING);
    await p.seed("a-2", { op: "write", path: "attachments/cat.png" }, "\u0000png\n\n");
    const b = p.open("B");
    const { done } = await p.start(b, { lost: true });
    expect(p.holds(b)).toEqual({
      "Lists/Shopping.md": PENDING,
      "attachments/cat.png": "\u0000png\n\n",
    });
    expect(done.back).toEqual(["Shopping"]);
  });

  it("makes no copy of what the folder holds already", async () => {
    const p = phone();
    await p.seed("a-0", { op: "write", path: "Shopping.md" }, PENDING);
    const b = p.open("B", { "Shopping.md": PENDING });
    const { done } = await p.start(b, { lost: true });
    expect(p.holds(b)).toEqual({ "Shopping.md": PENDING });
    expect(done).toEqual({ back: [], copies: [], left: 0 });
  });

  // Half of a save and a short note of someone's own look the same, even at the lost folder's
  // address: another folder can be made there while the app is asking.
  it("leaves a shorter or empty file alone, though it could be the save's own first half", async () => {
    for (const tree of [undefined, "A"]) {
      for (const theirs of ["Pending", ""]) {
        const p = phone();
        await p.seed("a-0", { op: "write", path: "Shopping.md", tree }, PENDING);
        const a = p.open("A", { "Shopping.md": theirs });
        const { done } = await p.start(a, { lost: true });
        expect(p.holds(a)).toEqual({ "Shopping.md": theirs, [COPY]: PENDING });
        expect(done).toEqual({ back: [], copies: [COPY.slice(0, -3)], left: 0 });
        await p.start(a);
        expect(p.holds(a)).toEqual({ "Shopping.md": theirs, [COPY]: PENDING });
      }
    }
  });

  it("is still finished in place by an ordinary start in its own folder", async () => {
    for (const tree of [undefined, "A"]) {
      for (const before of ["Before\n", "Pending", ""]) {
        const p = phone();
        await p.seed("a-0", { op: "write", path: "Shopping.md", tree }, PENDING);
        const a = p.open("A", { "Shopping.md": before });
        await p.start(a);
        expect(p.holds(a)).toEqual({ "Shopping.md": PENDING });
      }
    }
  });

  it.each([
    ["B", "Independent\n"],
    ["A", "Pending"],
    ["A", ""],
  ])("gives way to newer typing of the same note, in %s beside %j", async (tree, theirs) => {
    const p = phone();
    const { vault } = await p.start(p.open("A"));
    const note = (text: string) => ({
      id: "note-1",
      title: "Shopping",
      folder: null,
      content: { title: "Shopping", blocks: markdownToBlocks(text) },
    });
    const write = p.priv.write;
    // The save reaches the journal, and the folder goes before its file does.
    p.priv.write = async (path, data) => {
      await write(path, data);
      if (path.startsWith("journal/")) throw new Error("folder gone");
    };
    await expect(vault.api.writeNote(note(PENDING))).rejects.toThrow();
    p.priv.write = write;
    await vault.api.keepUnsaved([{ note: note("Newer typing\n"), clash: false }]);
    const b = p.open(tree, { "Shopping.md": theirs });
    const { done } = await p.start(b, { lost: true });
    expect(p.holds(b)["Shopping.md"]).toBe(theirs);
    const others = Object.entries(p.holds(b)).filter(([path]) => path !== "Shopping.md");
    expect(others.map(([, text]) => text)).toEqual(["Newer typing\n"]);
    expect(done.left).toBe(0);
  });

  it("stays where it is, and is counted, if it can't be read; the rest go back", async () => {
    const p = phone();
    await p.priv.write("journal/a-0", bytes("no first line"));
    await p.priv.write("journal/.~a-2.tmp", bytes('{"op":"wri'));
    await p.seed("a-1", { op: "write", path: "Shopping.md" }, PENDING);
    const b = p.open("B");
    const { done } = await p.start(b, { lost: true });
    expect(p.holds(b)).toEqual({ "Shopping.md": PENDING });
    expect(done.left).toBe(1);
    expect(p.waiting().map(([path]) => path.split("/").pop())).toEqual(["a-0"]);
  });

  it("is one storage location's own: another's journal is not touched", async () => {
    const p = phone();
    const entry = bytes(`{"op":"write","path":"Shopping.md"}\n${PENDING}`);
    await p.seed("a-0", { op: "write", path: "Shopping.md" }, "The first location's\n");
    await p.priv.write("locations/two/journal/a-0", entry);
    const second = scopedFiles(p.priv, "locations/two/");
    await setJournalAside(second);
    const b = p.open("B", { "Shopping.md": "Independent\n" });
    const folder = folderFiles({ tree: "B", root: "root" }, second, b.fake.plugin);
    const files = routedFiles(second, folder, "vault");
    await files.recover("vault");
    await createPhoneVault(files, { place: "B" }).putBackUnsaved();
    expect(p.holds(b)).toEqual({ "Shopping.md": "Independent\n", [COPY]: PENDING });
    expect(p.waiting().map(([path]) => path)).toEqual(["journal/a-0"]);
  });

  /** Killed at every write, rename and removal in turn, then started again in the same folder. */
  it("keeps both texts, once each, wherever the start is killed", async () => {
    for (let at = 0; ; at++) {
      const p = phone();
      await p.seed("a-0", { op: "write", path: "Shopping.md" }, PENDING);
      const b = p.open("B", { "Shopping.md": "Independent\n" });
      let calls = 0;
      let killed = false;
      const real = { ...p.priv };
      const plugin = { ...b.fake.plugin };
      const dying =
        <A extends unknown[], R>(call: (...a: A) => Promise<R>) =>
        async (...a: A) => {
          if (killed || calls++ === at) {
            killed = true;
            throw new Error("killed");
          }
          return call(...a);
        };
      for (const op of ["write", "rename", "remove"] as const)
        Object.assign(p.priv, { [op]: dying(real[op] as never) });
      for (const op of ["create", "write", "remove"] as const)
        Object.assign(b.fake.plugin, { [op]: dying(plugin[op] as never) });
      await p.start(b, { lost: true }).catch(() => {});
      Object.assign(p.priv, real);
      Object.assign(b.fake.plugin, plugin);
      // Lost still if the choice was never kept; an ordinary start if it was.
      const asideDone = ![...p.priv.store.keys()].some((k) => k.startsWith("journal/a-0"));
      await p.start(b, { lost: !asideDone });
      expect([at, p.holds(b)]).toEqual([at, { "Shopping.md": "Independent\n", [COPY]: PENDING }]);
      expect(p.waiting()).toEqual([]);
      if (!killed) break;
    }
  });
});

describe("a rename cut short in a folder that is no longer the one open", () => {
  const RENAME = { op: "case", temp: ".~shopping.md.case", to: "shopping.md" };

  it("renames nothing in another folder", async () => {
    for (const tree of [undefined, "A"]) {
      const p = phone();
      await p.seed("a-0", { ...RENAME, tree, size: 3, mtime: 99 });
      const b = p.open("B", { ".~shopping.md.case": "Not ours\n" });
      await p.start(b, { lost: true });
      expect(p.holds(b)).toEqual({ ".~shopping.md.case": "Not ours\n" });
      expect(p.waiting()).toEqual([]);
    }
  });

  it("renames nothing it knows by size alone", async () => {
    const p = phone();
    const a = p.open("A", { ".~shopping.md.case": "Not ours\n" });
    const list = a.fake.plugin.list;
    a.fake.plugin.list = async (o) => ({
      entries: (await list(o)).entries.map((e) => ({ ...e, mtime: 0 })),
    });
    await p.seed("a-0", { ...RENAME, tree: "A", size: 9, mtime: 0 });
    await p.start(a, { lost: true });
    expect(p.holds(a)).toEqual({ ".~shopping.md.case": "Not ours\n" });
  });

  // Left there the note would be hidden from every list for good.
  it("is finished for the very file it was about, found again at a new address", async () => {
    const p = phone();
    const a = p.open("A", { "Shopping.md": "Milk\n" });
    const { files } = await p.start(a);
    const rename = a.fake.plugin.rename;
    let renames = 0;
    a.fake.plugin.rename = async (o) => {
      if (renames++) throw new Error("killed");
      return rename(o);
    };
    await expect(files.rename("vault/Shopping.md", "vault/shopping.md")).rejects.toThrow();
    a.fake.plugin.rename = rename;
    expect(Object.keys(p.holds(a))).toEqual([".~shopping.md.case"]);
    await p.start({ ...a, tree: "A moved" }, { lost: true });
    expect(p.holds(a)).toEqual({ "shopping.md": "Milk\n" });
  });
});

describe("a move to or from the bin cut short, and another folder chosen", () => {
  it("removes nothing from the other folder, and nothing from the bin", async () => {
    for (const lost of [true, false]) {
      const p = phone();
      await p.priv.write("deleted/then/Shopping.md", bytes("Deleted\n"));
      await p.priv.write("deleted/then/Back.md", bytes("Restored\n"));
      const note = (from: string, to: string) => bytes(JSON.stringify({ from, to }));
      await p.priv.write("moves/a-0", note("vault/Shopping.md", "deleted/then/Shopping.md"));
      await p.priv.write("moves/a-1", note("deleted/then/Back.md", "vault/Back.md"));
      const b = p.open("B", { "Shopping.md": "Independent\n", "Back.md": "Also independent\n" });
      await p.start(b, { lost });
      expect(p.holds(b)).toEqual({
        "Shopping.md": "Independent\n",
        "Back.md": "Also independent\n",
      });
      expect(p.priv.store.has("deleted/then/Shopping.md")).toBe(true);
      expect(p.priv.store.has("deleted/then/Back.md")).toBe(true);
      expect(p.waiting()).toEqual([]);
    }
  });

  // The same bytes prove nothing once the folder was lost: two empty notes are alike.
  it("after a loss, not even a file with the same text", async () => {
    for (const text of ["Alike\n", ""]) {
      const p = phone();
      await p.priv.write("deleted/then/Shopping.md", bytes(text));
      const note = { from: "vault/Shopping.md", to: "deleted/then/Shopping.md" };
      await p.priv.write("moves/a-0", bytes(JSON.stringify(note)));
      const remade = p.open("A", { "Shopping.md": text });
      await p.start(remade, { lost: true });
      expect(p.holds(remade)).toEqual({ "Shopping.md": text });
      expect(p.priv.store.has("deleted/then/Shopping.md")).toBe(true);
      expect(p.waiting()).toEqual([]);
    }
  });
});
