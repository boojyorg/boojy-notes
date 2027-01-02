import { describe, expect, it } from "vitest";
import {
  type Attention,
  clashCopyPath,
  type PassResult,
  SAVE_EVERY,
  syncPass,
} from "../../src/sync/engine";
import {
  RemoteFolderMissingError,
  RemoteFullError,
  RemoteNotFoundError,
} from "../../src/sync/types";
import {
  type FolderStyle,
  parseFolderStyles,
  serializeFolderStyles,
} from "../../src/utils/folderStyles";
import { parsePins, serializePins } from "../../src/utils/pinned";
import { Crash, FakeDropbox, FakeLocal } from "./fakes";

const COPY = "(Pixel 8a version)";

function setup() {
  const phone = new FakeLocal();
  const dropbox = new FakeDropbox();
  /** The set each question last showed, as Settings would hand it back with a removal. */
  const shown: Partial<Record<Attention["kind"], string>> = {};
  const pass = async (answers: Partial<Parameters<typeof syncPass>[0]>) => {
    const result = await syncPass({
      local: phone,
      remote: dropbox,
      device: "Pixel 8a",
      ...answers,
    });
    for (const a of result.attention) if ("set" in a) shown[a.kind] = a.set;
    return result;
  };
  const answer = (
    kind: "all-deleted" | "all-missing",
    say?: "keep" | "remove",
    set = shown[kind],
  ) => (say === "remove" ? { remove: set ?? "never shown" } : say);
  const sync = (say?: "keep" | "remove") => pass({ allDeleted: answer("all-deleted", say) });
  /** A pass with the answer about files the phone no longer has; a removal, for `set`. */
  const answerMissing = (say: "keep" | "remove", set?: string) =>
    pass({ allMissing: answer("all-missing", say, set) });
  /** Passes until one has nothing left to do, as the runner would. */
  const settle = async (): Promise<PassResult> => {
    for (let i = 0; i < 6; i++) {
      const result = await sync();
      if (!result.again) return result;
    }
    throw new Error("sync never settled");
  };
  /** The calls Dropbox received during `run`. */
  const callsDuring = async (run: () => Promise<unknown>) => {
    const from = dropbox.calls.length;
    await run();
    return dropbox.calls.slice(from);
  };
  return { phone, dropbox, pass, sync, shown, answerMissing, settle, callsDuring };
}

/** Both sides hold exactly these notes. */
function expectBoth(env: ReturnType<typeof setup>, notes: Record<string, string>) {
  const paths = Object.keys(notes).sort();
  expect(env.phone.paths()).toEqual(paths);
  expect(env.dropbox.paths()).toEqual(paths);
  for (const [path, content] of Object.entries(notes)) {
    expect(env.phone.text(path)).toBe(content);
    expect(env.dropbox.read(path)).toBe(content);
  }
}

async function started(notes: Record<string, string>) {
  const env = setup();
  for (const [path, content] of Object.entries(notes)) await env.dropbox.macWrite(path, content);
  await env.settle();
  return env;
}

describe("the sync engine: one row of the design's table each", () => {
  it("brings a new phone up to date, then has nothing to do", async () => {
    const env = await started({ "A.md": "alpha", "Ideas/B.md": "beta" });
    expectBoth(env, { "A.md": "alpha", "Ideas/B.md": "beta" });
    const calls = await env.callsDuring(env.sync);
    expect(calls).toEqual(["listContinue"]);
  });

  it("uploads a note edited on the phone, only over the revision it last saw", async () => {
    const env = await started({ "A.md": "alpha" });
    env.phone.type("A.md", "alpha, edited on the phone");
    await env.settle();
    expectBoth(env, { "A.md": "alpha, edited on the phone" });
  });

  it("downloads a note edited on the Mac", async () => {
    const env = await started({ "A.md": "alpha" });
    await env.dropbox.macWrite("A.md", "alpha, edited on the Mac");
    await env.settle();
    expectBoth(env, { "A.md": "alpha, edited on the Mac" });
  });

  it("moves nothing when both sides made the same edit", async () => {
    const env = await started({ "A.md": "alpha" });
    env.phone.type("A.md", "same");
    await env.dropbox.macWrite("A.md", "same");
    const calls = await env.callsDuring(env.settle);
    expect(calls).not.toContain("upload");
    expect(calls).not.toContain("download");
    expectBoth(env, { "A.md": "same" });
  });

  it("keeps both versions when both sides edited differently", async () => {
    const env = await started({ "A.md": "alpha" });
    env.phone.type("A.md", "phone's words");
    await env.dropbox.macWrite("A.md", "Mac's words");
    await env.settle();
    expectBoth(env, { "A.md": "Mac's words", [`A ${COPY}.md`]: "phone's words" });
  });

  it("deletes in Dropbox a note deleted on the phone", async () => {
    const env = await started({ "A.md": "alpha", "B.md": "beta" });
    env.phone.files.delete("A.md");
    await env.settle();
    expectBoth(env, { "B.md": "beta" });
  });

  it("brings back a note deleted on the phone but edited on the Mac", async () => {
    const env = await started({ "A.md": "alpha" });
    env.phone.files.delete("A.md");
    await env.dropbox.macWrite("A.md", "alpha, edited on the Mac");
    await env.settle();
    expectBoth(env, { "A.md": "alpha, edited on the Mac" });
  });

  it("sends back up a note edited on the phone but deleted on the Mac", async () => {
    const env = await started({ "A.md": "alpha" });
    env.phone.type("A.md", "alpha, edited on the phone");
    env.dropbox.macDelete("A.md");
    await env.settle();
    expectBoth(env, { "A.md": "alpha, edited on the phone" });
  });

  it("records, without sending, a note both sides created with the same words", async () => {
    const env = await started({});
    env.phone.type("New.md", "hello");
    await env.dropbox.macWrite("New.md", "hello");
    const calls = await env.callsDuring(env.settle);
    expect(calls).not.toContain("upload");
    expect(calls).not.toContain("download");
    expectBoth(env, { "New.md": "hello" });
  });

  it("keeps both when both sides created the same name with different words", async () => {
    const env = await started({});
    env.phone.type("New.md", "phone");
    await env.dropbox.macWrite("New.md", "Mac");
    await env.settle();
    expectBoth(env, { "New.md": "Mac", [`New ${COPY}.md`]: "phone" });
  });

  it("carries pictures both ways, byte for byte", async () => {
    const env = await started({});
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 255, 128, 7]);
    env.phone.files.set("attachments/one.png", png);
    await env.settle();
    expect(env.dropbox.files.get("attachments/one.png")?.bytes).toEqual(png);
    await env.dropbox.macWrite("attachments/two.png", "not really a png");
    await env.settle();
    expect(env.phone.text("attachments/two.png")).toBe("not really a png");
  });

  it("never syncs dot files", async () => {
    const env = await started({});
    env.phone.type(".DS_Store", "x");
    await env.dropbox.macWrite(".~A.md.tmp", "half a save");
    await env.settle();
    expect(env.dropbox.paths()).toEqual([".~A.md.tmp"]);
    expect(env.phone.paths()).toEqual([".DS_Store"]);
  });

  it("holds back two phone names that differ only in case", async () => {
    const env = await started({});
    env.phone.type("Note.md", "one");
    env.phone.type("note.md", "two");
    const result = await env.settle();
    expect(result.attention).toEqual([{ kind: "case", paths: ["Note.md", "note.md"] }]);
    expect(env.dropbox.paths()).toEqual([]);
  });

  it("never takes a note held back for case for one renamed on the phone", async () => {
    const env = await started({ "A.md": "alpha" });
    env.phone.type("a.md", "other");
    env.phone.type("B.md", "alpha"); // A's bytes under a new name
    const calls = await env.callsDuring(env.settle);
    expect(calls).not.toContain("move");
    expect(env.dropbox.read("A.md")).toBe("alpha");
    expect(env.dropbox.read("B.md")).toBe("alpha");
  });

  it("leaves a note held back for case where it is when the Mac renames it", async () => {
    const env = await started({ "A.md": "alpha" });
    env.phone.type("a.md", "other");
    env.dropbox.macMove("A.md", "C.md");
    await env.settle();
    expect(env.phone.text("A.md")).toBe("alpha");
    expect(env.phone.text("a.md")).toBe("other");
    expect(env.dropbox.read("C.md")).toBe("alpha");
  });

  it("holds back a file too big for Dropbox and syncs the rest", async () => {
    const env = await started({});
    env.dropbox.maxUpload = 10;
    env.phone.type("Big.pdf", "far more than ten bytes");
    env.phone.type("A.md", "alpha");
    const result = await env.settle();
    expect(result.attention).toEqual([{ kind: "too-large", path: "Big.pdf" }]);
    expect(env.dropbox.paths()).toEqual(["A.md"]);
  });

  it("holds back a conflicted copy too big for Dropbox and finishes the clash", async () => {
    const env = await started({ "A.md": "alpha" });
    env.dropbox.maxUpload = 10;
    env.phone.type("A.md", "phone's long version");
    await env.dropbox.macWrite("A.md", "mac's");
    const result = await env.settle();
    expect(result.attention).toEqual([{ kind: "too-large", path: `A ${COPY}.md` }]);
    expect(env.dropbox.read("A.md")).toBe("mac's");
    expect(env.phone.text(`A ${COPY}.md`)).toBe("phone's long version");
  });
});

describe("when Dropbox is full", () => {
  // The first upload refused used to end the pass, so nothing came down and no delete freed any space.
  it("sends nothing more, but still brings down, renames and deletes, then says it is full", async () => {
    const env = await started({ "Gone.md": "gone", "Old.md": "old", "Z.md": "z" });
    env.dropbox.full = true;
    env.phone.type("A.md", "new here");
    env.phone.type("B.md", "new here too");
    env.phone.files.delete("Gone.md");
    await env.dropbox.macWrite("Z.md", "z from the Mac");
    env.dropbox.macMove("Old.md", "New.md");
    const calls = await env.callsDuring(async () => {
      await expect(env.sync()).rejects.toBeInstanceOf(RemoteFullError);
    });
    expect(calls.filter((c) => c === "upload")).toHaveLength(1);
    expect(env.phone.text("Z.md")).toBe("z from the Mac");
    expect(env.phone.paths()).toEqual(["A.md", "B.md", "New.md", "Z.md"]);
    expect(env.dropbox.paths()).toEqual(["New.md", "Z.md"]);
    // Room again: what waited goes up.
    env.dropbox.full = false;
    await env.settle();
    expectBoth(env, {
      "A.md": "new here",
      "B.md": "new here too",
      "New.md": "old",
      "Z.md": "z from the Mac",
    });
  });

  it("keeps both versions of every clash on the phone, and sends the copies once there is room", async () => {
    const env = await started({ "A.md": "a", "B.md": "b" });
    env.dropbox.full = true;
    for (const path of ["A.md", "B.md"]) {
      env.phone.type(path, `phone's ${path}`);
      await env.dropbox.macWrite(path, `mac's ${path}`);
    }
    for (let i = 0; i < 2; i++) await expect(env.sync()).rejects.toBeInstanceOf(RemoteFullError);
    const both = {
      [`A ${COPY}.md`]: "phone's A.md",
      "A.md": "mac's A.md",
      [`B ${COPY}.md`]: "phone's B.md",
      "B.md": "mac's B.md",
    };
    for (const [path, content] of Object.entries(both)) expect(env.phone.text(path)).toBe(content);
    env.dropbox.full = false;
    await env.settle();
    expectBoth(env, both);
  });

  it("counts only what it has dealt with", async () => {
    const env = await started({ "Z.md": "z" });
    env.dropbox.full = true;
    env.phone.type("A.md", "new here");
    await env.dropbox.macWrite("Z.md", "z from the Mac");
    const said: number[] = [];
    await env.pass({ onProgress: (done) => said.push(done) }).catch(() => {});
    expect(said).toEqual([0, 1]);
  });
});

describe("what a pass says as it goes", () => {
  const clashed = async () => {
    const env = await started({ "A.md": "a" });
    env.phone.type("A.md", "phone's");
    await env.dropbox.macWrite("A.md", "mac's");
    const kept: string[][] = [];
    const pass = () => env.pass({ onKept: (path, copy) => kept.push([path, copy]) });
    return { env, kept, pass };
  };

  it("names both files when two versions of a note are kept, once", async () => {
    const { kept, pass } = await clashed();
    await pass();
    await pass();
    expect(kept).toEqual([["A.md", `A ${COPY}.md`]]);
  });

  // The phone's note has its new name by then: a failed upload must not leave that unsaid.
  it("names them though the copy could not be sent yet", async () => {
    const { env, kept, pass } = await clashed();
    env.dropbox.failAt("upload");
    await expect(pass()).rejects.toBeInstanceOf(Crash);
    expect(kept).toEqual([["A.md", `A ${COPY}.md`]]);
  });

  it("claims no second version when Dropbox's could not be had", async () => {
    const { env, kept, pass } = await clashed();
    env.dropbox.unavailable.add("a.md");
    await pass();
    expect(kept).toEqual([]);
  });

  // The warning stood until the last file was up: the press looked as if it did nothing.
  it("says an answer has been taken before it starts on the files", async () => {
    const env = await started({ "A.md": "a", "B.md": "b" });
    env.dropbox.macDelete("A.md");
    env.dropbox.macDelete("B.md");
    const said: unknown[] = [];
    const saying = {
      onQuestions: (asked: Attention[]) => said.push(asked.map((a) => a.kind)),
      onProgress: (done: number, total: number) => said.push(`${done} of ${total}`),
    };
    await env.pass(saying);
    expect(said).toEqual([["all-deleted"]]);
    said.length = 0;
    await env.pass({ allDeleted: "keep", ...saying });
    expect(said).toEqual([[], "0 of 2", "1 of 2", "2 of 2"]);
  });
});

describe("a first sync of many files", () => {
  // A picture early in the alphabet held up every note after it.
  it("brings the notes down before the files that are not notes", async () => {
    const env = setup();
    for (const path of ["a.png", "B.md", "m.pdf", "Z/c.md"]) await env.dropbox.macWrite(path, path);
    const { log } = await env.sync();
    expect(log.filter((line) => line.startsWith("downloaded"))).toEqual([
      "downloaded: B.md",
      "downloaded: Z/c.md",
      "downloaded: a.png",
      "downloaded: m.pdf",
    ]);
  });

  it("says how far it is through the files that differ, and nothing when none do", async () => {
    const env = await started({ "A.md": "alpha" });
    const said: [number, number][] = [];
    const onProgress = (done: number, total: number) => said.push([done, total]);
    const pass = () => syncPass({ local: env.phone, remote: env.dropbox, onProgress });
    await pass();
    expect(said).toEqual([]);
    await env.dropbox.macWrite("B.md", "beta");
    await env.dropbox.macWrite("C.md", "gamma");
    env.phone.type("D.md", "delta");
    await pass();
    expect(said).toEqual([
      [0, 3],
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
  });

  /** The record's saves during `run`. */
  const savesDuring = async (env: ReturnType<typeof setup>, run: () => Promise<unknown>) => {
    let saves = 0;
    const save = env.phone.saveRecord.bind(env.phone);
    env.phone.saveRecord = (text) => {
      saves++;
      return save(text);
    };
    await run();
    env.phone.saveRecord = save;
    return saves;
  };
  const many = (n: number) =>
    Object.fromEntries(
      Array.from({ length: n }, (_, i) => [`Note ${String(i).padStart(3, "0")}.md`, `text ${i}`]),
    );

  // The record lists every file, and was written whole after each one.
  it("saves the record once per batch of downloads, and at the end", async () => {
    const env = setup();
    const notes = many(SAVE_EVERY * 2 + 3);
    for (const [path, content] of Object.entries(notes)) await env.dropbox.macWrite(path, content);
    // The listing, two full batches, the rest.
    expect(await savesDuring(env, env.sync)).toBe(4);
    expectBoth(env, notes);
    expect(await env.callsDuring(env.sync)).toEqual(["listContinue"]);
  });

  it("downloads nothing twice when killed with downloads not yet recorded", async () => {
    const env = setup();
    const notes = many(SAVE_EVERY + 5);
    for (const [path, content] of Object.entries(notes)) await env.dropbox.macWrite(path, content);
    // The listing's save, the first batch's, then killed at the last.
    env.phone.failAt("saveRecord", "before", { skip: 2 });
    await expect(env.sync()).rejects.toBeInstanceOf(Crash);
    const calls = await env.callsDuring(env.settle);
    expect(calls).not.toContain("download");
    expectBoth(env, notes);
  });

  it("records a phone that already holds the same notes in batches too", async () => {
    const env = setup();
    const notes = many(SAVE_EVERY + 1);
    for (const [path, content] of Object.entries(notes)) {
      await env.dropbox.macWrite(path, content);
      env.phone.type(path, content);
    }
    expect(await savesDuring(env, env.sync)).toBe(3);
    expect(await env.callsDuring(env.sync)).toEqual(["listContinue"]);
  });
});

describe("renames", () => {
  it("follows a rename made on the Mac without downloading the note again", async () => {
    const env = await started({ "A.md": "alpha" });
    env.dropbox.macMove("A.md", "Renamed.md");
    const calls = await env.callsDuring(env.settle);
    expect(calls).not.toContain("download");
    expectBoth(env, { "Renamed.md": "alpha" });
  });

  it("sends a phone rename as a move, so the note keeps its Dropbox id", async () => {
    const env = await started({ "A.md": "alpha" });
    const id = env.dropbox.files.get("a.md")?.id;
    env.phone.files.set("Renamed.md", env.phone.files.get("A.md") as Uint8Array);
    env.phone.files.delete("A.md");
    await env.settle();
    expectBoth(env, { "Renamed.md": "alpha" });
    expect(env.dropbox.files.get("renamed.md")?.id).toBe(id);
  });

  it("carries the phone's offline edit to the name the Mac gave the note", async () => {
    const env = await started({ "A.md": "alpha" });
    env.phone.type("A.md", "alpha, edited offline");
    env.dropbox.macMove("A.md", "Renamed.md");
    await env.settle();
    expectBoth(env, { "Renamed.md": "alpha, edited offline" });
  });

  it("keeps one note under Dropbox's name when both sides renamed it differently", async () => {
    const env = await started({ "A.md": "alpha" });
    env.phone.files.set("Phone name.md", env.phone.files.get("A.md") as Uint8Array);
    env.phone.files.delete("A.md");
    env.dropbox.macMove("A.md", "Mac name.md");
    await env.settle();
    expectBoth(env, { "Mac name.md": "alpha" });
  });

  it("handles a phone rename followed by a new note at the old name", async () => {
    const env = await started({ "A.md": "alpha" });
    env.phone.files.set("Moved.md", env.phone.files.get("A.md") as Uint8Array);
    env.phone.type("A.md", "a new note");
    await env.settle();
    expectBoth(env, { "A.md": "a new note", "Moved.md": "alpha" });
  });

  it("handles a Mac rename followed by a new note at the old name", async () => {
    const env = await started({ "A.md": "alpha" });
    env.dropbox.macMove("A.md", "Moved.md");
    await env.dropbox.macWrite("A.md", "a new note");
    await env.settle();
    expectBoth(env, { "A.md": "a new note", "Moved.md": "alpha" });
  });

  it("moves the renamed note itself, not a new note the Mac just put at its old name", async () => {
    const env = await started({ "A.md": "alpha" });
    env.phone.files.set("B.md", env.phone.files.get("A.md") as Uint8Array);
    env.phone.files.delete("A.md");
    // After the phone's listing, before its move: the Mac renames A and makes a new A.
    env.dropbox.before("move", async () => {
      env.dropbox.macMove("A.md", "C.md");
      await env.dropbox.macWrite("A.md", "a new note");
    });
    await env.settle();
    await env.settle(); // the pass Dropbox's long-poll asks for after the Mac's change
    expectBoth(env, { "A.md": "a new note", "B.md": "alpha" });
  });

  it("never overwrites a conflicted copy: a second clash gets -2", async () => {
    const env = await started({ "A.md": "alpha" });
    env.phone.type("A.md", "phone 1");
    await env.dropbox.macWrite("A.md", "Mac 1");
    await env.settle();
    env.phone.type("A.md", "phone 2");
    await env.dropbox.macWrite("A.md", "Mac 2");
    await env.settle();
    expectBoth(env, {
      "A.md": "Mac 2",
      [`A ${COPY}.md`]: "phone 1",
      [`A ${COPY}-2.md`]: "phone 2",
    });
  });

  it("counts on, rather than naming the device twice, when the copy itself clashes", async () => {
    const env = await started({ [`A ${COPY}.md`]: "alpha" });
    env.phone.type(`A ${COPY}.md`, "phone");
    await env.dropbox.macWrite(`A ${COPY}.md`, "Mac");
    await env.settle();
    expectBoth(env, { [`A ${COPY}.md`]: "Mac", [`A ${COPY}-2.md`]: "phone" });
  });

  it("passes over a name only the phone holds, in a file sync has set aside", async () => {
    const env = await started({ "A.md": "alpha" });
    // Two names Dropbox takes for one: left alone until a person acts.
    env.phone.type(`A ${COPY}.md`, "older");
    env.phone.type(`a ${COPY}.md`, "other");
    env.phone.type("A.md", "phone");
    await env.dropbox.macWrite("A.md", "Mac");
    await env.settle();
    expect(env.phone.text("A.md")).toBe("Mac");
    expect(env.phone.text(`A ${COPY}.md`)).toBe("older");
    expect(env.phone.text(`A ${COPY}-2.md`)).toBe("phone");
    expect(env.dropbox.read(`A ${COPY}-2.md`)).toBe("phone");
  });
});

describe("interruptions: the app killed at each point", () => {
  it("re-sends an upload cut off before it reached Dropbox", async () => {
    const env = await started({ "A.md": "alpha" });
    env.phone.type("A.md", "edited");
    env.dropbox.failAt("upload", "before");
    await expect(env.sync()).rejects.toBeInstanceOf(Crash);
    await env.settle();
    expectBoth(env, { "A.md": "edited" });
  });

  it("recognises an upload that reached Dropbox before the record was saved", async () => {
    const env = await started({ "A.md": "alpha" });
    env.phone.type("A.md", "edited");
    env.dropbox.failAt("upload", "after");
    await expect(env.sync()).rejects.toBeInstanceOf(Crash);
    const calls = await env.callsDuring(env.settle);
    expect(calls).not.toContain("upload");
    expectBoth(env, { "A.md": "edited" });
  });

  it("finishes a download cut off before it was written", async () => {
    const env = await started({ "A.md": "alpha" });
    await env.dropbox.macWrite("A.md", "from the Mac");
    env.phone.failAt("write", "before");
    await expect(env.sync()).rejects.toBeInstanceOf(Crash);
    await env.settle();
    expectBoth(env, { "A.md": "from the Mac" });
  });

  it("recognises a download written before the record was saved", async () => {
    const env = await started({ "A.md": "alpha" });
    await env.dropbox.macWrite("A.md", "from the Mac");
    env.phone.failAt("write", "after");
    await expect(env.sync()).rejects.toBeInstanceOf(Crash);
    await env.settle();
    expectBoth(env, { "A.md": "from the Mac" });
  });

  describe("a clash cut off at each step", () => {
    const clashing = async () => {
      const env = await started({ "A.md": "alpha" });
      env.phone.type("A.md", "phone's words");
      await env.dropbox.macWrite("A.md", "Mac's words");
      return env;
    };
    const kept = { "A.md": "Mac's words", [`A ${COPY}.md`]: "phone's words" };

    it("before the phone's version is renamed", async () => {
      const env = await clashing();
      env.phone.failAt("rename", "before");
      await expect(env.sync()).rejects.toBeInstanceOf(Crash);
      await env.settle();
      expectBoth(env, kept);
    });

    it("between the rename and its tick in the record", async () => {
      const env = await clashing();
      env.phone.failAt("rename", "after");
      await expect(env.sync()).rejects.toBeInstanceOf(Crash);
      await env.settle();
      expectBoth(env, kept);
    });

    it("between the download and its tick", async () => {
      const env = await clashing();
      env.phone.failAt("write", "after");
      await expect(env.sync()).rejects.toBeInstanceOf(Crash);
      await env.settle();
      expectBoth(env, kept);
    });

    it("after the copy reached Dropbox but before the plan was cleared", async () => {
      const env = await clashing();
      env.dropbox.failAt("upload", "after");
      await expect(env.sync()).rejects.toBeInstanceOf(Crash);
      await env.settle();
      expectBoth(env, kept);
    });
  });

  it("keeps both when an upload landed, the Mac edited again, and the phone restarted on its old record", async () => {
    const env = await started({ "A.md": "alpha" });
    env.phone.type("A.md", "phone's edit");
    env.dropbox.failAt("upload", "after");
    await expect(env.sync()).rejects.toBeInstanceOf(Crash);
    await env.dropbox.macWrite("A.md", "Mac's later edit");
    await env.settle();
    expectBoth(env, { "A.md": "Mac's later edit", [`A ${COPY}.md`]: "phone's edit" });
  });

  it("never deletes anything after an interrupted first sync", async () => {
    const env = setup();
    for (const n of [1, 2, 3, 4, 5]) await env.dropbox.macWrite(`N${n}.md`, `note ${n}`);
    env.phone.type("Local.md", "written before the first sync");
    // The third download fails: two notes arrived, the rest did not.
    env.dropbox.failAt("download", "before", { skip: 2 });
    await expect(env.sync()).rejects.toBeInstanceOf(Crash);
    await env.settle();
    expect(env.dropbox.paths()).toEqual(["Local.md", "N1.md", "N2.md", "N3.md", "N4.md", "N5.md"]);
    expect(env.phone.paths()).toEqual(env.dropbox.paths());
  });

  // A reconnect starts from no record (syncWorker.ts): everything is kept,
  // and a note deleted while disconnected comes back, by design.
  it("merges from no record, losing nothing: a note deleted meanwhile comes back", async () => {
    const env = await started({ "A.md": "alpha", "B.md": "beta" });
    env.phone.record = null;
    env.phone.files.delete("A.md");
    env.phone.type("B.md", "beta, edited on the phone");
    env.phone.type("C.md", "new on the phone");
    await env.dropbox.macWrite("D.md", "new on the Mac");
    await env.settle();
    expectBoth(env, {
      "A.md": "alpha",
      "B.md": "beta",
      [`B ${COPY}.md`]: "beta, edited on the phone",
      "C.md": "new on the phone",
      "D.md": "new on the Mac",
    });
  });

  it("makes the vault's folder in Dropbox on the first sync when it isn't there", async () => {
    const env = setup();
    env.dropbox.rootExists = false;
    env.phone.type("Hello.md", "from the phone");
    await env.settle();
    expect(env.dropbox.rootExists).toBe(true);
    expectBoth(env, { "Hello.md": "from the phone" });
  });

  it("stops, deleting nothing, when a synced vault's folder has gone from Dropbox", async () => {
    const env = await started({ "A.md": "a", "B.md": "b" });
    env.dropbox.rootExists = false;
    env.dropbox.expireCursors();
    await expect(env.sync()).rejects.toBeInstanceOf(RemoteFolderMissingError);
    expect(env.dropbox.rootExists).toBe(false);
    expect(env.phone.paths()).toEqual(["A.md", "B.md"]);
  });

  it("says the same when Dropbox's change feed is what can't find the folder", async () => {
    const env = await started({ "A.md": "a" });
    env.dropbox.before("listContinue", () => {
      throw new RemoteNotFoundError("path/not_found/..");
    });
    await expect(env.sync()).rejects.toBeInstanceOf(RemoteFolderMissingError);
    expect(env.phone.paths()).toEqual(["A.md"]);
    // Back in Dropbox, it syncs on as before.
    await env.settle();
    expectBoth(env, { "A.md": "a" });
  });

  describe("when Dropbox has none of the synced files any more", () => {
    const NOTES = { "A.md": "a", "Ideas/B.md": "b", "Ideas/C.md": "c" };
    const emptied = async () => {
      const env = await started(NOTES);
      env.dropbox.macDelete("A.md");
      env.dropbox.macDeleteFolder("Ideas");
      return env;
    };

    it("asks, removing nothing from the phone", async () => {
      const env = await emptied();
      const result = await env.settle();
      expect(result.attention).toMatchObject([{ kind: "all-deleted", count: 3 }]);
      expect(env.phone.paths()).toEqual(Object.keys(NOTES));
      expect(env.dropbox.paths()).toEqual([]);
      // And goes on asking: the question is the record's, not one pass's.
      expect((await env.settle()).attention).toMatchObject([{ kind: "all-deleted", count: 3 }]);
      expect(env.phone.paths()).toEqual(Object.keys(NOTES));
    });

    it("syncs the rest meanwhile", async () => {
      const env = await emptied();
      env.phone.type("New.md", "typed while it asks");
      const result = await env.settle();
      expect(result.attention).toMatchObject([{ kind: "all-deleted", count: 3 }]);
      expect(env.dropbox.paths()).toEqual(["New.md"]);
      // Dropbox is no longer empty, by the phone's own upload: the question still stands.
      expect((await env.settle()).attention).toMatchObject([{ kind: "all-deleted", count: 3 }]);
      expect(env.phone.paths()).toEqual(["A.md", "Ideas/B.md", "Ideas/C.md", "New.md"]);
    });

    it("goes on asking when a held note is edited: that one goes up, the rest wait", async () => {
      const env = await emptied();
      await env.settle();
      env.phone.type("A.md", "edited while it asks");
      const result = await env.settle();
      expect(result.attention).toMatchObject([{ kind: "all-deleted", count: 2 }]);
      expect(env.dropbox.paths()).toEqual(["A.md"]);
      expect((await env.settle()).attention).toMatchObject([{ kind: "all-deleted", count: 2 }]);
      expect(env.phone.paths()).toEqual(Object.keys(NOTES));
    });

    it("takes an answer only for the files it asked about", async () => {
      const env = await emptied();
      // Never asked: an answer left over from another time removes nothing.
      const result = await env.sync("remove");
      expect(result.attention).toMatchObject([{ kind: "all-deleted", count: 3 }]);
      expect(env.phone.paths()).toEqual(Object.keys(NOTES));
    });

    it("removes nothing from the phone on a confirmation for a set that has changed since", async () => {
      const env = await emptied();
      await env.settle();
      const confirming = env.shown["all-deleted"] ?? "";
      env.phone.type("New.md", "typed while it asks");
      await env.settle();
      env.dropbox.macDelete("New.md");
      const joined = [{ kind: "all-deleted", count: 4, notes: 4, set: expect.any(String) }];
      expect((await env.settle()).attention).toEqual(joined);
      expect((await env.pass({ allDeleted: { remove: confirming } })).attention).toEqual(joined);
      expect(env.phone.paths()).toEqual(["A.md", "Ideas/B.md", "Ideas/C.md", "New.md"]);
    });

    it("stops asking once Dropbox has the files again", async () => {
      const env = await emptied();
      await env.settle();
      for (const [path, content] of Object.entries(NOTES))
        await env.dropbox.macWrite(path, content);
      const result = await env.settle();
      expect(result.attention).toEqual([]);
      expectBoth(env, NOTES);
    });

    it("syncs folders that hold none of the waiting files", async () => {
      const env = await emptied();
      await env.settle();
      await env.phone.makeFolder("Trips");
      await env.settle();
      expect(env.dropbox.folderPaths()).toEqual(["Trips"]);
    });

    describe("the folders with nothing in them", () => {
      const withEmpty = async () => {
        const env = await started(NOTES);
        await env.dropbox.createFolder("Ideas");
        await env.dropbox.createFolder("Plans");
        await env.dropbox.createFolder("Plans/Later");
        await env.settle();
        env.dropbox.macDelete("A.md");
        for (const folder of ["Ideas", "Plans"]) env.dropbox.macDeleteFolder(folder);
        await env.settle();
        return env;
      };
      const EMPTY = ["Plans", "Plans/Later"];

      it("wait on the phone with the notes", async () => {
        const env = await withEmpty();
        await env.settle();
        expect([...env.phone.folders]).toEqual(expect.arrayContaining(EMPTY));
      });

      it("go back to Dropbox with them, even when cut off part-way", async () => {
        const env = await withEmpty();
        env.dropbox.failAt("upload");
        await expect(env.sync("keep")).rejects.toBeInstanceOf(Crash);
        await env.settle();
        expect([...env.phone.folders]).toEqual(expect.arrayContaining(EMPTY));
        expect(env.dropbox.folderPaths()).toEqual(expect.arrayContaining(EMPTY));
        expectBoth(env, NOTES);
      });

      it("go from the phone with them", async () => {
        const env = await withEmpty();
        await env.sync("remove");
        await env.settle();
        expect(env.phone.paths()).toEqual([]);
        expect([...env.phone.folders]).toEqual([]);
      });
    });

    it("puts them back in Dropbox when told to keep them", async () => {
      const env = await emptied();
      await env.settle();
      await env.sync("keep");
      const result = await env.settle();
      expect(result.attention).toEqual([]);
      expectBoth(env, NOTES);
    });

    it("removes them from the phone when told to", async () => {
      const env = await emptied();
      await env.settle();
      await env.sync("remove");
      const result = await env.settle();
      expect(result.attention).toEqual([]);
      expect(env.phone.paths()).toEqual([]);
    });

    it("removes, unasked, notes deleted on the Mac while others remain", async () => {
      const env = await started(NOTES);
      env.dropbox.macDeleteFolder("Ideas");
      const result = await env.settle();
      expect(result.attention).toEqual([]);
      expectBoth(env, { "A.md": "a" });
    });

    it("removes, unasked, the only synced note", async () => {
      const env = await started({ "A.md": "a" });
      env.dropbox.macDelete("A.md");
      const result = await env.settle();
      expect(result.attention).toEqual([]);
      expect(env.phone.paths()).toEqual([]);
    });
  });

  describe("when the phone has none of the synced notes any more", () => {
    const NOTES = { "A.md": "a", "Ideas/B.md": "b", "Ideas/C.md": "c" };
    const PATHS = Object.keys(NOTES);
    const asking = (count: number) => [
      { kind: "all-missing", count, notes: count, set: expect.any(String) },
    ];
    /** Every file deleted in the Files app; the folder itself still stands. */
    const emptied = async (notes: Record<string, string> = NOTES) => {
      const env = await started(notes);
      env.phone.files.clear();
      return env;
    };
    /** The folder removed and made again under its old name: nothing in it, no folders either. */
    const recreated = async () => {
      const env = await emptied();
      env.phone.folders.clear();
      return env;
    };

    for (const [how, make] of [
      ["emptied", emptied],
      ["removed and made again", recreated],
    ] as const) {
      it(`its folder ${how}: asks, deleting nothing in Dropbox, however often it syncs`, async () => {
        const env = await make();
        const calls = await env.callsDuring(async () => {
          expect((await env.settle()).attention).toEqual(asking(3));
          expect((await env.settle()).attention).toEqual(asking(3));
        });
        expect(calls).not.toContain("remove");
        expect(env.dropbox.paths()).toEqual(PATHS);
        expect(env.phone.paths()).toEqual([]);
      });

      it(`its folder ${how}: brings the notes back when told to keep them`, async () => {
        const env = await make();
        await env.settle();
        const calls = await env.callsDuring(async () => {
          await env.answerMissing("keep");
          expect((await env.settle()).attention).toEqual([]);
        });
        expect(calls).not.toContain("remove");
        expectBoth(env, NOTES);
      });
    }

    it("deletes them in Dropbox only when told to", async () => {
      const env = await emptied();
      await env.settle();
      await env.answerMissing("remove");
      expect((await env.settle()).attention).toEqual([]);
      expect(env.dropbox.paths()).toEqual([]);
    });

    it("takes an answer only for files it asked about, and only for its own question", async () => {
      const env = await emptied();
      // Never asked: a stray answer deletes nothing.
      expect((await env.answerMissing("remove")).attention).toEqual(asking(3));
      // The other question's answer is no answer to this one.
      expect((await env.sync("remove")).attention).toEqual(asking(3));
      expect(env.dropbox.paths()).toEqual(PATHS);
    });

    it("syncs what is written meanwhile, and goes on asking though the phone is no longer empty", async () => {
      const env = await emptied();
      env.phone.type("New.md", "typed while it asks");
      expect((await env.settle()).attention).toEqual(asking(3));
      expect((await env.settle()).attention).toEqual(asking(3));
      expect(env.dropbox.paths()).toEqual([...PATHS, "New.md"]);
    });

    it("holds the notes synced since as well, when the folder is emptied again before an answer", async () => {
      const env = await emptied();
      env.phone.type("New.md", "one");
      env.phone.type("Newer.md", "two");
      await env.settle();
      env.phone.files.clear();
      expect((await env.settle()).attention).toEqual(asking(5));
      expect(env.dropbox.paths()).toEqual([...PATHS, "New.md", "Newer.md"]);
    });

    it("goes on holding a note renamed in Dropbox while it asks", async () => {
      const env = await emptied();
      env.phone.type("New.md", "typed while it asks");
      await env.settle();
      env.dropbox.macMove("A.md", "Renamed.md");
      expect((await env.settle()).attention).toEqual(asking(3));
      expect(env.dropbox.paths()).toContain("Renamed.md");
      await env.answerMissing("keep");
      await env.settle();
      expect(env.phone.text("Renamed.md")).toBe("a");
    });

    it("takes a note edited in Dropbox meanwhile; the rest wait", async () => {
      const env = await emptied();
      await env.settle();
      await env.dropbox.macWrite("A.md", "a, edited on the Mac");
      expect((await env.settle()).attention).toEqual(asking(2));
      expect(env.phone.text("A.md")).toBe("a, edited on the Mac");
      expect(env.dropbox.paths()).toEqual(PATHS);
    });

    it("stops asking once the notes are on the phone again", async () => {
      const env = await emptied();
      await env.settle();
      for (const [path, content] of Object.entries(NOTES)) env.phone.type(path, content);
      expect((await env.settle()).attention).toEqual([]);
      expectBoth(env, NOTES);
    });

    it("still asks when only pictures are left on the phone", async () => {
      const env = await started({ ...NOTES, "attachments/cat.png": "png" });
      for (const path of PATHS) env.phone.files.delete(path);
      expect((await env.settle()).attention).toEqual(asking(3));
      expect(env.dropbox.paths()).toEqual([...PATHS, "attachments/cat.png"].sort());
    });

    it("cut off while bringing them back, never deletes one: the next passes bring the rest", async () => {
      const env = await emptied();
      await env.settle();
      env.dropbox.failAt("download", "before", { skip: 1 });
      await expect(env.answerMissing("keep")).rejects.toBeInstanceOf(Crash);
      expect((await env.settle()).attention).toEqual([]);
      expectBoth(env, NOTES);
    });

    it("cut off while deleting them, asks again about the rest", async () => {
      const env = await emptied();
      await env.settle();
      env.dropbox.failAt("remove");
      await expect(env.answerMissing("remove")).rejects.toBeInstanceOf(Crash);
      expect((await env.settle()).attention).toEqual(asking(3));
      expect(env.dropbox.paths()).toEqual(PATHS);
    });

    it("deletes, unasked, a folder of notes deleted on the phone while others remain", async () => {
      const env = await started(NOTES);
      env.phone.files.delete("Ideas/B.md");
      env.phone.files.delete("Ideas/C.md");
      expect((await env.settle()).attention).toEqual([]);
      expectBoth(env, { "A.md": "a" });
    });

    // A new vault may hold one note: the phone losing it is the phone losing everything.
    it("asks about the only synced note too, and deletes it when told to", async () => {
      const env = await emptied({ "A.md": "a" });
      expect((await env.settle()).attention).toEqual(asking(1));
      expect(env.dropbox.paths()).toEqual(["A.md"]);
      await env.answerMissing("remove");
      expect((await env.settle()).attention).toEqual([]);
      expect(env.dropbox.paths()).toEqual([]);
    });

    // A first note goes up as an empty "New note", then is named and typed in at once.
    it("takes the only synced note, renamed and typed in, for that note", async () => {
      const env = await started({ "New note.md": "" });
      const { id } = env.dropbox.files.get("new note.md")!;
      env.phone.renameNote("New note.md", "Shop.md");
      env.phone.renameNote("Shop.md", "Shopping list.md");
      env.phone.type("Shopping list.md", "milk");
      expect((await env.settle()).attention).toEqual([]);
      expectBoth(env, { "Shopping list.md": "milk" });
      expect(env.dropbox.files.get("shopping list.md")!.id).toBe(id);
      expect(env.phone.moves).toEqual([]);
    });

    it("asks still when the only synced note is gone and another was written", async () => {
      const env = await emptied({ "A.md": "a" });
      env.phone.type("B.md", "b");
      expect((await env.settle()).attention).toEqual(asking(1));
      expect(env.dropbox.paths()).toEqual(["A.md", "B.md"]);
    });

    it("still asks about the only synced note when two new ones stand in its place", async () => {
      const env = await emptied({ "A.md": "a" });
      env.phone.type("B.md", "b");
      env.phone.type("C.md", "c");
      expect((await env.settle()).attention).toEqual(asking(1));
      expect(env.dropbox.paths()).toEqual(["A.md", "B.md", "C.md"]);
    });

    it("still asks about several synced notes when one new one stands in their place", async () => {
      const env = await emptied();
      env.phone.type("New.md", "new");
      expect((await env.settle()).attention).toEqual(asking(3));
      expect(env.dropbox.paths()).toEqual([...PATHS, "New.md"].sort());
    });

    describe("a note renamed in the app and typed in before the next pass", () => {
      const renamed = async () => {
        const env = await started({ "A.md": "a", "B.md": "b" });
        env.phone.renameNote("A.md", "C.md");
        env.phone.type("C.md", "a, more");
        return env;
      };

      for (const when of ["before", "after"] as const) {
        for (const op of ["move", "upload"] as const) {
          it(`is one note after the app is killed ${when} the ${op}`, async () => {
            const env = await renamed();
            env.dropbox.failAt(op, when);
            await expect(env.settle()).rejects.toThrow();
            await env.settle();
            expectBoth(env, { "B.md": "b", "C.md": "a, more" });
          });
        }
        it(`is one note after the app is killed ${when} the record says so`, async () => {
          for (const skip of [0, 1, 2]) {
            const env = await renamed();
            env.phone.failAt("saveRecord", when, { skip });
            await env.settle().catch(() => {});
            await env.settle();
            expectBoth(env, { "B.md": "b", "C.md": "a, more" });
          }
        });
      }

      it("keeps both texts when Dropbox's was edited meanwhile", async () => {
        const env = await renamed();
        await env.dropbox.macWrite("A.md", "a, on the Mac");
        await env.settle();
        expectBoth(env, {
          "B.md": "b",
          "C.md": "a, on the Mac",
          [`C ${COPY}.md`]: "a, more",
        });
      });

      it("takes Dropbox's name when it was renamed there too, and loses no text", async () => {
        const env = await renamed();
        env.dropbox.macMove("A.md", "D.md");
        await env.settle();
        expectBoth(env, { "B.md": "b", "D.md": "a, more" });
      });

      it("is deleted when it was renamed and then deleted", async () => {
        const env = await renamed();
        env.phone.files.delete("C.md");
        await env.settle();
        expectBoth(env, { "B.md": "b" });
      });

      it("leaves a new note under its old name a note of its own", async () => {
        const env = await renamed();
        env.phone.type("A.md", "new here");
        await env.settle();
        expectBoth(env, { "A.md": "new here", "B.md": "b", "C.md": "a, more" });
      });
    });

    describe("a folder renamed in the app and a note in it typed in before the next pass", () => {
      const WAS = { "Work/A.md": "a", "Work/Deep/B.md": "b", "Work/Deep/C.md": "c" };
      const renamed = async () => {
        const env = await started(WAS);
        env.phone.renameFolder("Work", "Jobs/Old");
        env.phone.type("Jobs/Old/A.md", "a, more");
        env.phone.type("Jobs/Old/Deep/B.md", "b, more");
        return env;
      };
      const NOW = {
        "Jobs/Old/A.md": "a, more",
        "Jobs/Old/Deep/B.md": "b, more",
        "Jobs/Old/Deep/C.md": "c",
      };

      it("is the same notes, nested ones too, and asks nothing", async () => {
        const env = await renamed();
        const id = env.dropbox.files.get("work/deep/b.md")!.id;
        expect((await env.settle()).attention).toEqual([]);
        expectBoth(env, NOW);
        expect(env.dropbox.files.get("jobs/old/deep/b.md")!.id).toBe(id);
        expect(env.phone.moves).toEqual([]);
      });

      it("asks nothing when every note in it was typed in", async () => {
        const env = await renamed();
        env.phone.type("Jobs/Old/Deep/C.md", "c, more");
        expect((await env.settle()).attention).toEqual([]);
        expectBoth(env, { ...NOW, "Jobs/Old/Deep/C.md": "c, more" });
      });

      it("follows a note renamed before or after its folder, and a folder renamed twice", async () => {
        const env = await started(WAS);
        const id = env.dropbox.files.get("work/deep/b.md")!.id;
        env.phone.renameNote("Work/Deep/B.md", "Work/Deep/Bee.md");
        env.phone.renameFolder("Work/Deep", "Work/Deeper");
        env.phone.renameFolder("Work", "Jobs");
        env.phone.renameNote("Jobs/Deeper/Bee.md", "Jobs/Deeper/Hive.md");
        env.phone.type("Jobs/Deeper/Hive.md", "b, more");
        expect((await env.settle()).attention).toEqual([]);
        expectBoth(env, {
          "Jobs/A.md": "a",
          "Jobs/Deeper/C.md": "c",
          "Jobs/Deeper/Hive.md": "b, more",
        });
        expect(env.dropbox.files.get("jobs/deeper/hive.md")!.id).toBe(id);
      });

      it("leaves a folder whose name only begins the same where it is", async () => {
        const env = await started({ "Work/A.md": "a", "Work 2/A.md": "other" });
        env.phone.renameFolder("Work", "Jobs");
        env.phone.type("Jobs/A.md", "a, more");
        await env.settle();
        expectBoth(env, { "Jobs/A.md": "a, more", "Work 2/A.md": "other" });
      });

      it("still deletes a note deleted from it", async () => {
        const env = await renamed();
        env.phone.files.delete("Jobs/Old/Deep/B.md");
        expect((await env.settle()).attention).toEqual([]);
        expectBoth(env, { "Jobs/Old/A.md": "a, more", "Jobs/Old/Deep/C.md": "c" });
      });

      it("still asks when every note in it has gone", async () => {
        const env = await renamed();
        env.phone.files.clear();
        expect((await env.settle()).attention).toEqual(asking(3));
        expect(env.dropbox.paths()).toEqual(Object.keys(WAS));
      });

      it("keeps both texts when Dropbox's was edited meanwhile", async () => {
        const env = await renamed();
        await env.dropbox.macWrite("Work/A.md", "a, on the Mac");
        await env.settle();
        expectBoth(env, {
          ...NOW,
          "Jobs/Old/A.md": "a, on the Mac",
          [`Jobs/Old/A ${COPY}.md`]: "a, more",
        });
      });

      it("keeps the edit when Dropbox's was deleted meanwhile", async () => {
        const env = await renamed();
        env.dropbox.macDelete("Work/A.md");
        await env.settle();
        expectBoth(env, NOW);
      });

      it("leaves a new note under its old path a note of its own", async () => {
        const env = await renamed();
        env.phone.type("Work/A.md", "new here");
        await env.settle();
        expect(env.phone.text("Work/A.md")).toBe("new here");
        expect(env.dropbox.read("Work/A.md")).toBe("new here");
        expect(env.dropbox.read("Jobs/Old/A.md")).toBe("a, more");
      });

      for (const when of ["before", "after"] as const)
        it(`loses and doubles nothing after the app is killed ${when} any move or save of the record`, async () => {
          for (const skip of [0, 1, 2]) {
            const moving = await renamed();
            moving.dropbox.failAt("move", when, { skip });
            await expect(moving.settle()).rejects.toThrow();
            expect((await moving.settle()).attention).toEqual([]);
            expectBoth(moving, NOW);
            const saving = await renamed();
            saving.phone.failAt("saveRecord", when, { skip });
            await saving.settle().catch(() => {});
            expect((await saving.settle()).attention).toEqual([]);
            expectBoth(saving, NOW);
          }
        });
    });

    it("asks about one note left to delete when the other was edited in Dropbox meanwhile", async () => {
      const env = await emptied({ "A.md": "a", "B.md": "b" });
      await env.dropbox.macWrite("A.md", "a, edited on the Mac");
      expect((await env.settle()).attention).toEqual(asking(1));
      expect(env.phone.text("A.md")).toBe("a, edited on the Mac");
      expect(env.dropbox.paths()).toEqual(["A.md", "B.md"]);
    });

    // The confirmation says "Delete 2 files"; a pass behind it may have found more, or others.
    describe("a deletion confirmed for a set that has changed since", () => {
      it("deletes nothing when another file has joined it, and asks again about them all", async () => {
        const env = await emptied({ "A.md": "a", "B.md": "b" });
        await env.settle();
        const confirming = env.shown["all-missing"];
        env.phone.type("C.md", "c");
        await env.settle();
        env.phone.files.delete("C.md");
        expect((await env.settle()).attention).toEqual(asking(3));
        expect((await env.answerMissing("remove", confirming)).attention).toEqual(asking(3));
        expect(env.dropbox.paths()).toEqual(["A.md", "B.md", "C.md"]);
        // Confirmed for what is shown now, it goes through.
        await env.answerMissing("remove");
        expect(env.dropbox.paths()).toEqual([]);
      });

      it("deletes nothing when one file has taken another's place, the count the same", async () => {
        const env = await emptied({ "A.md": "a", "B.md": "b" });
        await env.settle();
        const confirming = env.shown["all-missing"];
        env.phone.type("C.md", "c");
        await env.settle();
        env.dropbox.macDelete("A.md");
        env.phone.files.delete("C.md");
        expect((await env.settle()).attention).toEqual(asking(2));
        expect((await env.answerMissing("remove", confirming)).attention).toEqual(asking(2));
        expect(env.dropbox.paths()).toEqual(["B.md", "C.md"]);
      });

      it("deletes nothing when a file has the same name and newer words", async () => {
        const env = await emptied({ "A.md": "a", "B.md": "b" });
        await env.settle();
        const confirming = env.shown["all-missing"];
        await env.dropbox.macWrite("A.md", "a, edited on the Mac");
        await env.settle();
        env.phone.files.clear();
        expect((await env.settle()).attention).toEqual(asking(2));
        expect((await env.answerMissing("remove", confirming)).attention).toEqual(asking(2));
        expect(env.dropbox.read("A.md")).toBe("a, edited on the Mac");
      });

      it("leaves out a file found by the very pass that takes the answer", async () => {
        const env = await emptied({ "A.md": "a", "B.md": "b" });
        env.phone.type("C.md", "c");
        await env.settle();
        env.phone.files.delete("C.md");
        expect((await env.answerMissing("remove")).attention).toEqual(asking(1));
        expect(env.dropbox.paths()).toEqual(["C.md"]);
      });

      it("is the same set, pass after pass, while nothing changes", async () => {
        const env = await emptied({ "A.md": "a", "B.md": "b" });
        await env.settle();
        const first = env.shown["all-missing"];
        await env.settle();
        expect(env.shown["all-missing"]).toBe(first);
      });
    });

    it("takes every note renamed on the phone for renames, not a phone emptied", async () => {
      const env = await started(NOTES);
      for (const [path, content] of Object.entries(NOTES)) {
        env.phone.files.delete(path);
        env.phone.type(`Moved/${path}`, content);
      }
      expect((await env.settle()).attention).toEqual([]);
      expect(env.dropbox.paths()).toEqual(PATHS.map((path) => `Moved/${path}`));
    });
  });

  describe("when more than half the synced notes would go, and at least ten", () => {
    const many = (n: number) =>
      Object.fromEntries(
        Array.from({ length: n }, (_, i) => [`N${String(i).padStart(2, "0")}.md`, `text ${i}`]),
      );
    const PATHS = Object.keys(many(20));
    const [KEPT, GONE] = [PATHS.slice(0, 8), PATHS.slice(8)];
    type Env = ReturnType<typeof setup>;
    /** The same from each side: who loses the notes, who still holds them, and the answers. */
    const SIDES = [
      {
        name: "deleted in Dropbox",
        kind: "all-deleted",
        lose: (env: Env, path: string) => env.dropbox.macDelete(path),
        holds: (env: Env) => env.phone.paths(),
        lost: (env: Env) => env.dropbox.paths(),
        answer: (env: Env, say: "keep" | "remove") => env.sync(say),
      },
      {
        name: "gone from the phone",
        kind: "all-missing",
        lose: (env: Env, path: string) => void env.phone.files.delete(path),
        holds: (env: Env) => env.dropbox.paths(),
        lost: (env: Env) => env.phone.paths(),
        answer: (env: Env, say: "keep" | "remove") => env.answerMissing(say),
      },
    ] as const;

    for (const side of SIDES)
      describe(side.name, () => {
        const lost = async (paths = GONE, notes = many(20)) => {
          const env = await started(notes);
          for (const path of paths) side.lose(env, path);
          return env;
        };

        it("asks, deleting nothing however often it syncs, while the rest syncs", async () => {
          const env = await lost();
          for (let i = 0; i < 3; i++) {
            expect((await env.settle()).attention).toMatchObject([
              { kind: side.kind, count: 12, notes: 12 },
            ]);
          }
          expect(side.holds(env)).toEqual(PATHS);
          env.phone.type("New.md", "written while it asks");
          await env.dropbox.macWrite(KEPT[0], "edited on the PC");
          expect((await env.settle()).attention).toMatchObject([{ kind: side.kind, count: 12 }]);
          expect(env.dropbox.read("New.md")).toBe("written while it asks");
          expect(env.phone.text(KEPT[0])).toBe("edited on the PC");
          expect(side.holds(env)).toEqual([...PATHS, "New.md"].sort());
        });

        it("lets them go when told to, and doesn't ask again", async () => {
          const env = await lost();
          await env.settle();
          await side.answer(env, "remove");
          expect((await env.settle()).attention).toEqual([]);
          expect(env.phone.paths()).toEqual(KEPT);
          expect(env.dropbox.paths()).toEqual(KEPT);
        });

        it("copies them back when told to, and doesn't ask again", async () => {
          const env = await lost();
          await env.settle();
          await side.answer(env, "keep");
          for (let i = 0; i < 2; i++) expect((await env.settle()).attention).toEqual([]);
          expectBoth(env, many(20));
        });

        it("goes on asking though it is no longer more than half", async () => {
          const env = await lost();
          await env.settle();
          for (let i = 0; i < 10; i++) env.phone.type(`New ${i}.md`, `new ${i}`);
          expect((await env.settle()).attention).toMatchObject([{ kind: side.kind, count: 12 }]);
          expect(side.holds(env)).toEqual(expect.arrayContaining(GONE));
        });

        it("takes in a note deleted while it asks", async () => {
          const env = await lost();
          await env.settle();
          side.lose(env, KEPT[0]);
          expect((await env.settle()).attention).toMatchObject([{ kind: side.kind, count: 13 }]);
          expect(side.holds(env)).toEqual(PATHS);
        });

        it("deletes unasked exactly half, and nine of ten", async () => {
          const half = await lost(PATHS.slice(10));
          expect((await half.settle()).attention).toEqual([]);
          expect(side.holds(half)).toEqual(PATHS.slice(0, 10));
          const nine = await lost(PATHS.slice(1, 10), many(10));
          expect((await nine.settle()).attention).toEqual([]);
          expect(side.holds(nine)).toEqual(PATHS.slice(0, 1));
        });

        it("counts notes alone, not pictures", async () => {
          const pictures = Array.from({ length: 12 }, (_, i) => `attachments/p${i}.png`);
          const env = await lost(pictures, {
            ...many(3),
            ...Object.fromEntries(pictures.map((p) => [p, p])),
          });
          expect((await env.settle()).attention).toEqual([]);
          expect(side.holds(env)).toEqual(Object.keys(many(3)));
        });

        it("holds the pictures deleted with the notes, and says how many are notes", async () => {
          const env = await lost([...GONE, "attachments/p.png"], {
            ...many(20),
            "attachments/p.png": "p",
          });
          expect((await env.settle()).attention).toMatchObject([
            { kind: side.kind, count: 13, notes: 12 },
          ]);
          expect(side.holds(env)).toContain("attachments/p.png");
        });
      });

    describe("a move is no delete", () => {
      const moved = [...KEPT, ...GONE.map((p) => `Archive/${p}`)].sort();

      it("made on the PC, or on the phone", async () => {
        const pc = await started(many(20));
        for (const path of GONE) pc.dropbox.macMove(path, `Archive/${path}`);
        expect((await pc.settle()).attention).toEqual([]);
        expect(pc.phone.paths()).toEqual(moved);
        const phone = await started(many(20));
        for (const path of GONE) await phone.phone.rename(path, `Archive/${path}`);
        expect((await phone.settle()).attention).toEqual([]);
        expect(phone.dropbox.paths()).toEqual(moved);
      });

      it("told by Dropbox as a delete and a new file", async () => {
        const env = await started(many(20));
        for (const path of GONE) {
          env.dropbox.macDelete(path);
          await env.dropbox.macWrite(`Archive/${path}`, many(20)[path]);
        }
        expect((await env.settle()).attention).toEqual([]);
        expect(env.phone.paths()).toEqual(moved);
        expect(env.dropbox.paths()).toEqual(moved);
      });

      it("of notes that all hold the same words, moved on the phone", async () => {
        const same = Object.fromEntries(PATHS.map((p) => [p, ""]));
        const env = await started(same);
        for (const path of PATHS) await env.phone.rename(path, `Archive/${path}`);
        expect((await env.settle()).attention).toEqual([]);
        expect(env.dropbox.paths()).toEqual(PATHS.map((p) => `Archive/${p}`));
      });

      it("but one copy left stands for one note, not for all with its words", async () => {
        const same = Object.fromEntries(PATHS.map((p) => [p, ""]));
        const env = await started(same);
        for (const path of GONE) env.phone.files.delete(path);
        env.phone.type("Copy.md", "");
        expect((await env.settle()).attention).toMatchObject([{ kind: "all-missing", count: 11 }]);
      });
    });
  });

  it("never treats an unfinished listing as deletions", async () => {
    const env = await started({ "A.md": "a", "B.md": "b", "C.md": "c", "D.md": "d" });
    env.dropbox.pageSize = 2;
    env.dropbox.expireCursors();
    env.dropbox.failAt("listContinue", "after");
    await expect(env.sync()).rejects.toBeInstanceOf(Crash);
    expect(env.phone.paths()).toEqual(["A.md", "B.md", "C.md", "D.md"]);
    await env.settle();
    expectBoth(env, { "A.md": "a", "B.md": "b", "C.md": "c", "D.md": "d" });
  });

  it("recovers from an expired cursor, cut off partway through the fresh listing", async () => {
    const env = await started({ "A.md": "a", "B.md": "b", "C.md": "c" });
    env.dropbox.pageSize = 1;
    await env.dropbox.macWrite("B.md", "b, edited");
    env.dropbox.macDelete("C.md");
    env.dropbox.expireCursors();
    // The old cursor is refused; the fresh listing is cut off after its first page.
    env.dropbox.failAt("listContinue", "before", { skip: 1 });
    await expect(env.sync()).rejects.toBeInstanceOf(Crash);
    await env.settle();
    expectBoth(env, { "A.md": "a", "B.md": "b, edited" });
  });

  it("reads every page of a listing that spans several", async () => {
    const env = setup();
    env.dropbox.pageSize = 3;
    const notes: Record<string, string> = {};
    for (let n = 0; n < 10; n++) notes[`Note ${n}.md`] = `words ${n}`;
    for (const [path, content] of Object.entries(notes)) await env.dropbox.macWrite(path, content);
    await env.settle();
    expectBoth(env, notes);
    // The change feed pages too.
    for (let n = 0; n < 10; n++) notes[`Note ${n}.md`] = `edited ${n}`;
    for (const [path, content] of Object.entries(notes)) await env.dropbox.macWrite(path, content);
    await env.settle();
    expectBoth(env, notes);
  });
});

describe("edits made while a transfer runs", () => {
  it("keeps what the person typed during a download, and both versions after", async () => {
    const env = await started({ "A.md": "alpha" });
    await env.dropbox.macWrite("A.md", "from the Mac");
    env.dropbox.before("download", () => env.phone.type("A.md", "typed during the download"));
    await env.settle();
    expectBoth(env, { "A.md": "from the Mac", [`A ${COPY}.md`]: "typed during the download" });
  });

  it("marks as synced only the bytes an upload sent", async () => {
    const env = await started({ "A.md": "alpha" });
    env.phone.type("A.md", "first edit");
    env.dropbox.before("upload", () => env.phone.type("A.md", "typed during the upload"));
    const first = await env.sync();
    expect(first.log).toContain("uploaded: A.md");
    expect(env.dropbox.read("A.md")).toBe("first edit");
    await env.settle();
    expectBoth(env, { "A.md": "typed during the upload" });
  });

  it("takes a Mac edit that lands between the listing and the upload as a clash, never an overwrite", async () => {
    const env = await started({ "A.md": "alpha" });
    env.phone.type("A.md", "phone's edit");
    env.dropbox.before("upload", async () => {
      await env.dropbox.macWrite("A.md", "Mac's edit");
    });
    await env.settle();
    expectBoth(env, { "A.md": "Mac's edit", [`A ${COPY}.md`]: "phone's edit" });
  });
});

describe("folders", () => {
  it("makes empty folders on both sides", async () => {
    const env = await started({});
    await env.dropbox.createFolder("From the Mac");
    env.phone.folders.add("From the phone");
    await env.settle();
    expect([...env.phone.folders].sort()).toEqual(["From the Mac", "From the phone"]);
    expect([...env.dropbox.folders.values()].sort()).toEqual(["From the Mac", "From the phone"]);
  });

  it("follows a folder the Mac deleted, once its notes are gone", async () => {
    const env = await started({ "Old/A.md": "alpha" });
    await env.dropbox.createFolder("Old");
    await env.settle();
    env.dropbox.macDeleteFolder("Old");
    await env.settle();
    expect(env.phone.paths()).toEqual([]);
    expect(env.phone.folders.has("Old")).toBe(false);
  });

  it("never deletes a folder in Dropbox, and doesn't bring it back to the phone", async () => {
    const env = await started({});
    await env.dropbox.createFolder("Keep");
    await env.settle();
    env.phone.folders.delete("Keep");
    await env.settle();
    expect(env.dropbox.folders.has("keep")).toBe(true);
    expect(env.phone.folders.has("Keep")).toBe(false);
  });
});

describe("clashCopyPath", () => {
  it("names the copy beside the note, keeping the extension", () => {
    expect(clashCopyPath("Ideas/Plan.md", "Pixel 8a", () => false)).toBe(
      "Ideas/Plan (Pixel 8a version).md",
    );
    expect(clashCopyPath("No extension", "Pixel 8a", () => false)).toBe(
      "No extension (Pixel 8a version)",
    );
    expect(clashCopyPath("v1.2/notes", "Pixel 8a", () => false)).toBe(
      "v1.2/notes (Pixel 8a version)",
    );
  });

  it("counts up past every name taken on either side", () => {
    const taken = new Set(["a (pixel 8a version).md", "a (pixel 8a version)-2.md"]);
    expect(clashCopyPath("A.md", "Pixel 8a", (k) => taken.has(k))).toBe(
      "A (Pixel 8a version)-3.md",
    );
  });
});

describe("a rename that changes only capitals", () => {
  it("is sent from the phone by way of a hidden name, keeping the Dropbox id", async () => {
    const env = await started({ "meeting.md": "notes" });
    const id = env.dropbox.files.get("meeting.md")?.id;
    await env.phone.rename("meeting.md", "Meeting.md");
    await env.settle();
    expectBoth(env, { "Meeting.md": "notes" });
    expect(env.dropbox.files.get("meeting.md")?.id).toBe(id);
    // Settled means settled: the next pass moves nothing.
    expect(await env.callsDuring(env.sync)).not.toContain("move");
  });

  it("is followed on the phone when made on the Mac", async () => {
    const env = await started({ "meeting.md": "notes" });
    env.dropbox.macMove("meeting.md", "Meeting.md");
    const calls = await env.callsDuring(env.settle);
    expect(calls).not.toContain("download");
    expectBoth(env, { "Meeting.md": "notes" });
  });

  it("takes Dropbox's capitals when both sides changed them", async () => {
    const env = await started({ "meeting.md": "notes" });
    await env.phone.rename("meeting.md", "MEETING.md");
    env.dropbox.macMove("meeting.md", "Meeting.md");
    await env.settle();
    expectBoth(env, { "Meeting.md": "notes" });
  });

  it("finishes after the app is killed between its two moves, never taking the hidden name", async () => {
    const env = await started({ "meeting.md": "notes" });
    await env.phone.rename("meeting.md", "Meeting.md");
    env.dropbox.failAt("move", "before", { skip: 1 });
    await expect(env.sync()).rejects.toBeInstanceOf(Crash);
    expect(env.dropbox.paths()).toEqual([".~Meeting.md.case"]);
    await env.settle();
    expectBoth(env, { "Meeting.md": "notes" });
  });

  it("keeps both, nothing hidden, when another device takes the name between the two moves", async () => {
    const env = await started({ "meeting.md": "notes" });
    await env.phone.rename("meeting.md", "Meeting.md");
    env.dropbox.before("move", () => {}); // the first move, to the hidden name
    env.dropbox.before("move", async () => {
      await env.dropbox.macWrite("meeting.md", "theirs");
    });
    await env.settle();
    await env.settle(); // the pass Dropbox's long-poll asks for after the Mac's write
    expectBoth(env, { [`Meeting ${COPY}.md`]: "notes", "meeting.md": "theirs" });
  });

  it("finishes when Dropbox answers the hidden name's folder in other capitals", async () => {
    const env = await started({});
    env.dropbox.lowerFolders = true;
    env.phone.folders.add("Work");
    env.phone.type("Work/meeting.md", "notes");
    await env.settle();
    await env.phone.rename("Work/meeting.md", "Work/Meeting.md");
    await env.settle();
    expect(env.phone.paths()).toEqual(["Work/Meeting.md"]);
    expect(env.dropbox.paths()).toEqual(["Work/Meeting.md"]);
    expect(await env.callsDuring(env.sync)).not.toContain("move");
  });

  it("follows a Mac rename of the name alone when Dropbox answers its folder in other capitals", async () => {
    const env = await started({});
    env.dropbox.lowerFolders = true;
    env.phone.folders.add("Work");
    env.phone.type("Work/meeting.md", "notes");
    await env.settle();
    env.dropbox.macMove("Work/meeting.md", "Work/Meeting.md");
    await env.settle();
    expect(env.phone.paths()).toEqual(["Work/Meeting.md"]);
  });

  it("carries an edit made with it", async () => {
    const env = await started({ "meeting.md": "notes" });
    await env.phone.rename("meeting.md", "Meeting.md");
    env.phone.type("Meeting.md", "notes, edited");
    await env.settle();
    expectBoth(env, { "Meeting.md": "notes, edited" });
  });
});

describe("a name Dropbox won't take", () => {
  it("holds that file back, says so, and syncs everything else", async () => {
    const env = await started({ "A.md": "alpha" });
    env.dropbox.refused.add("bad:name.md");
    env.phone.type("bad:name.md", "held");
    env.phone.type("B.md", "beta");
    env.phone.type("A.md", "alpha, edited");
    const result = await env.settle();
    expect(result.attention).toEqual([{ kind: "refused", path: "bad:name.md" }]);
    expect(env.dropbox.paths()).toEqual(["A.md", "B.md"]);
    expect(env.dropbox.read("A.md")).toBe("alpha, edited");
    expect(env.phone.text("bad:name.md")).toBe("held");
  });

  it("holds back a phone rename to such a name, leaving the note in Dropbox as it was", async () => {
    const env = await started({ "A.md": "alpha", "B.md": "beta" });
    env.dropbox.refused.add("bad:name.md");
    await env.phone.rename("A.md", "bad:name.md");
    env.phone.type("B.md", "beta, edited");
    const result = await env.sync();
    expect(result.attention).toContainEqual({ kind: "refused", path: "bad:name.md" });
    expect(env.dropbox.read("A.md")).toBe("alpha");
    expect(env.dropbox.read("B.md")).toBe("beta, edited");
  });

  it("holds back such a folder and makes the others", async () => {
    const env = await started({});
    env.dropbox.refused.add("bad:folder");
    env.phone.folders.add("bad:folder");
    env.phone.folders.add("Good");
    const result = await env.settle();
    expect(result.attention).toEqual([{ kind: "refused", path: "bad:folder" }]);
    expect([...env.dropbox.folders.values()]).toEqual(["Good"]);
  });
});

describe("a file Dropbox won't hand over", () => {
  const COPY_OF_B = `B ${COPY}.md`;
  const held = [{ kind: "unavailable", path: "B.md" }];

  it("holds that file back, says so, and syncs everything after it both ways", async () => {
    const env = setup();
    for (const n of ["A.md", "B.md", "C.md", "Pic.png"]) await env.dropbox.macWrite(n, n);
    env.dropbox.unavailable.add("b.md");
    env.phone.type("Mine.md", "written on the phone");
    const result = await env.settle();
    expect(result.attention).toEqual(held);
    expect(env.phone.paths()).toEqual(["A.md", "C.md", "Mine.md", "Pic.png"]);
    expect(env.dropbox.paths()).toEqual(["A.md", "B.md", "C.md", "Mine.md", "Pic.png"]);
  });

  it("asks for it again each pass, and fetches it once Dropbox lets it go", async () => {
    const env = setup();
    await env.dropbox.macWrite("B.md", "beta");
    env.dropbox.unavailable.add("b.md");
    await env.settle();
    expect((await env.sync()).attention).toEqual(held);
    env.dropbox.unavailable.clear();
    expect((await env.settle()).attention).toEqual([]);
    expectBoth(env, { "B.md": "beta" });
  });

  it("leaves the older version on the phone alone", async () => {
    const env = await started({ "A.md": "alpha", "B.md": "old" });
    await env.dropbox.macWrite("B.md", "new on the Mac");
    env.dropbox.unavailable.add("b.md");
    for (let i = 0; i < 3; i++) expect((await env.sync()).attention).toEqual(held);
    expect(env.phone.text("B.md")).toBe("old");
    expect(env.dropbox.read("B.md")).toBe("new on the Mac");
  });

  describe("when both sides changed it", () => {
    const clashing = async () => {
      const env = await started({ "A.md": "alpha", "B.md": "beta", "C.md": "gamma" });
      env.phone.type("B.md", "phone's words");
      await env.dropbox.macWrite("B.md", "Mac's words");
      await env.dropbox.macWrite("C.md", "gamma, edited");
      env.dropbox.unavailable.add("b.md");
      return env;
    };
    /** Both edits are in Dropbox, the phone's under the copy's name, and nothing was deleted. */
    const expectKept = (env: Awaited<ReturnType<typeof clashing>>) => {
      expect(env.dropbox.read("B.md")).toBe("Mac's words");
      expect(env.dropbox.read(COPY_OF_B)).toBe("phone's words");
      expect(env.phone.text(COPY_OF_B)).toBe("phone's words");
      expect(env.dropbox.paths()).toEqual(["A.md", COPY_OF_B, "B.md", "C.md"].sort());
    };
    const everything = {
      "A.md": "alpha",
      "B.md": "Mac's words",
      [COPY_OF_B]: "phone's words",
      "C.md": "gamma, edited",
    };

    it("sends the phone's as the copy, once, and goes on with the rest", async () => {
      const env = await clashing();
      for (let i = 0; i < 3; i++) expect((await env.sync()).attention).toEqual(held);
      expectKept(env);
      expect(env.phone.text("C.md")).toBe("gamma, edited");
      expect(env.dropbox.calls).not.toContain("remove");
      env.dropbox.unavailable.clear();
      await env.settle();
      expectBoth(env, everything);
    });

    // The name is gone from the phone, moved to the copy: never a delete to pass on,
    // not even when Dropbox's file is back at the version last synced.
    it("never takes the moved note for one deleted on the phone", async () => {
      const env = await clashing();
      await env.sync();
      await env.dropbox.macWrite("B.md", "beta");
      for (let i = 0; i < 3; i++) await env.sync();
      expect(env.dropbox.read("B.md")).toBe("beta");
      env.dropbox.unavailable.clear();
      await env.settle();
      expectBoth(env, { ...everything, "B.md": "beta" });
    });

    for (const [when, fail] of [
      ["after the rename", (e) => e.phone.failAt("rename", "after")],
      ["before the copy is sent", (e) => e.dropbox.failAt("upload", "before")],
      ["after the copy is sent", (e) => e.dropbox.failAt("upload", "after")],
    ] as [string, (env: Awaited<ReturnType<typeof clashing>>) => void][]) {
      it(`cut off ${when}, finishes on the next pass with no second copy`, async () => {
        const env = await clashing();
        fail(env);
        await expect(env.sync()).rejects.toBeInstanceOf(Crash);
        expect((await env.settle()).attention).toEqual(held);
        expectKept(env);
        env.dropbox.unavailable.clear();
        await env.settle();
        expectBoth(env, everything);
      });
    }
  });

  it("holds back the pinned notes the same way, keeping the phone's", async () => {
    const env = await started({ "A.md": "alpha" });
    env.phone.type(".boojy/pinned.json", serializePins(["A.md"]));
    await env.dropbox.macWrite(".boojy/pinned.json", serializePins([]));
    env.dropbox.unavailable.add(".boojy/pinned.json");
    const result = await env.settle();
    expect(result.attention).toEqual([{ kind: "unavailable", path: ".boojy/pinned.json" }]);
    expect(env.phone.text(".boojy/pinned.json")).toBe(serializePins(["A.md"]));
  });

  // Not known to be about one file: carrying on could be against a Dropbox that is failing.
  it("still stops for a failure that may be about everything", async () => {
    const env = setup();
    for (const n of ["A.md", "B.md", "C.md"]) await env.dropbox.macWrite(n, n);
    env.dropbox.failAt("download", "before", { skip: 1 });
    await expect(env.sync()).rejects.toBeInstanceOf(Crash);
    expect(env.phone.paths()).toEqual(["A.md"]);
  });
});

describe("a note put back from Recently Deleted", () => {
  it("goes back up even when the app is killed before the pass records it", async () => {
    const env = await started({ "A.md": "alpha", "B.md": "beta" });
    // A pass binned A in Dropbox and died before recording it…
    env.phone.files.delete("A.md");
    env.dropbox.failAt("remove", "after");
    await expect(env.sync()).rejects.toBeInstanceOf(Crash);
    // …the note is restored on the phone…
    env.phone.type("A.md", "alpha");
    env.phone.restoredPaths = ["A.md"];
    // …and the next pass dies too, just after taking the restore in.
    env.phone.failAt("saveRecord", "before", { skip: 1 });
    await expect(env.sync()).rejects.toBeInstanceOf(Crash);
    await env.settle();
    expectBoth(env, { "A.md": "alpha", "B.md": "beta" });
    expect(env.phone.restoredPaths).toEqual([]);
  });
});

describe("capitals Dropbox reports differently", () => {
  it("never moves a note because Dropbox spells its folder in other capitals", async () => {
    const env = await started({ "Work/A.md": "alpha" });
    // Dropbox's listing says `work/`, the phone's folder is `Work/`.
    env.dropbox.macMove("Work/A.md", "work/A.md");
    const calls = await env.callsDuring(env.settle);
    expect(calls).not.toContain("move");
    expect(env.phone.paths()).toEqual(["Work/A.md"]);
  });
});

describe("folders Dropbox answers in other capitals than the phone's", () => {
  async function workOnPhone() {
    const env = await started({});
    env.phone.folders.add("Work");
    env.phone.type("Work/A.md", "alpha");
    await env.settle();
    env.dropbox.lowerFolders = true; // Dropbox now answers `work/…`
    return env;
  }

  it("downloads a new note into the phone's own folder, never a second one", async () => {
    const env = await workOnPhone();
    await env.dropbox.macWrite("Work/B.md", "beta");
    await env.settle();
    expect(env.phone.paths()).toEqual(["Work/A.md", "Work/B.md"]);
  });

  it("follows a Mac rename into the phone's own folder", async () => {
    const env = await workOnPhone();
    env.dropbox.macMove("Work/A.md", "Work/C.md");
    await env.settle();
    expect(env.phone.paths()).toEqual(["Work/C.md"]);
  });

  it("puts a new folder's first note in it, by the folder's own spelling, never a second one", async () => {
    const env = await workOnPhone();
    // The folder's listing spells it `Sub`; the note's own path says `sub`.
    env.dropbox.folders.set("work/sub", "work/Sub");
    env.dropbox.log.push({ kind: "folder", path: "work/Sub" });
    await env.dropbox.macWrite("work/sub/N.md", "new");
    await env.settle();
    expect(env.phone.paths()).toEqual(["Work/A.md", "Work/Sub/N.md"]);
    expect([...env.phone.folders].sort()).toEqual(["Work", "Work/Sub"]);
  });

  it("makes a new folder from the Mac inside the phone's own folder", async () => {
    const env = await workOnPhone();
    env.dropbox.folders.set("work/sub", "work/Sub");
    env.dropbox.log.push({ kind: "folder", path: "work/Sub" });
    await env.settle();
    expect([...env.phone.folders].sort()).toEqual(["Work", "Work/Sub"]);
  });
});

describe("what the person does while Dropbox answers (the phone's files are read first)", () => {
  /**
   * Runs `act` once the pass has read the phone's files and while its question
   * to Dropbox is still out: the moment the scan is at its oldest.
   */
  function whileDropboxAnswers(env: ReturnType<typeof setup>, act: () => void) {
    env.dropbox.before("listContinue", async () => {
      for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
      act();
    });
  }
  /**
   * The pass under way, then the one more the runner gives a change made
   * during a pass: a save, a rename, a delete and a restore each ask for one.
   */
  async function settleAfterChange(env: ReturnType<typeof setup>) {
    await env.settle();
    return env.settle();
  }

  it("reads the phone's files before Dropbox has answered", async () => {
    const env = await started({ "A.md": "alpha" });
    await env.dropbox.macWrite("A.md", "from the Mac");
    // Typed after the scan: the pass takes the note for unchanged, and the write refuses.
    whileDropboxAnswers(env, () => env.phone.type("A.md", "typed meanwhile"));
    const first = await env.sync();
    expect(first.again).toBe(true);
    expect(first.log).toEqual([]);
    expect(env.phone.text("A.md")).toBe("typed meanwhile");
  });

  it("never overwrites an edit made meanwhile with a download: both versions are kept", async () => {
    const env = await started({ "A.md": "alpha" });
    await env.dropbox.macWrite("A.md", "from the Mac");
    whileDropboxAnswers(env, () => env.phone.type("A.md", "typed meanwhile"));
    await settleAfterChange(env);
    expectBoth(env, { "A.md": "from the Mac", [`A ${COPY}.md`]: "typed meanwhile" });
  });

  it("uploads an edit made meanwhile to a note Dropbox left alone", async () => {
    const env = await started({ "A.md": "alpha", "B.md": "beta" });
    whileDropboxAnswers(env, () => env.phone.type("A.md", "typed meanwhile"));
    const calls = await env.callsDuring(env.sync);
    expect(calls).toEqual(["listContinue"]);
    await settleAfterChange(env);
    expectBoth(env, { "A.md": "typed meanwhile", "B.md": "beta" });
  });

  it("never removes a note edited meanwhile, though the Mac deleted it: the edit goes back up", async () => {
    const env = await started({ "A.md": "alpha", "B.md": "beta" });
    env.dropbox.macDelete("A.md");
    whileDropboxAnswers(env, () => env.phone.type("A.md", "typed meanwhile"));
    const first = await env.sync();
    expect(first.again).toBe(true);
    expect(env.phone.text("A.md")).toBe("typed meanwhile");
    await settleAfterChange(env);
    expectBoth(env, { "A.md": "typed meanwhile", "B.md": "beta" });
  });

  it("brings back a note deleted meanwhile that the Mac had edited: an edit beats a delete", async () => {
    const env = await started({ "A.md": "alpha", "B.md": "beta" });
    await env.dropbox.macWrite("A.md", "from the Mac");
    whileDropboxAnswers(env, () => env.phone.files.delete("A.md"));
    await settleAfterChange(env);
    expectBoth(env, { "A.md": "from the Mac", "B.md": "beta" });
  });

  it("deletes in Dropbox, a pass later, a note deleted meanwhile", async () => {
    const env = await started({ "A.md": "alpha", "B.md": "beta" });
    whileDropboxAnswers(env, () => env.phone.files.delete("A.md"));
    const calls = await env.callsDuring(env.sync);
    expect(calls).toEqual(["listContinue"]);
    await settleAfterChange(env);
    expectBoth(env, { "B.md": "beta" });
  });

  it("settles a note deleted on both sides meanwhile", async () => {
    const env = await started({ "A.md": "alpha", "B.md": "beta" });
    env.dropbox.macDelete("A.md");
    whileDropboxAnswers(env, () => env.phone.files.delete("A.md"));
    await settleAfterChange(env);
    expectBoth(env, { "B.md": "beta" });
  });

  it("moves in Dropbox, a pass later, a note renamed meanwhile", async () => {
    const env = await started({ "A.md": "alpha", "B.md": "beta" });
    whileDropboxAnswers(env, () => {
      env.phone.files.delete("A.md");
      env.phone.type("Renamed.md", "alpha");
    });
    const calls = await env.callsDuring(() => settleAfterChange(env));
    expect(calls).toContain("move");
    expect(calls).not.toContain("remove");
    expectBoth(env, { "Renamed.md": "alpha", "B.md": "beta" });
  });

  it("follows a rename made meanwhile and then takes the Mac's edit, as for any rename", async () => {
    const env = await started({ "A.md": "alpha", "B.md": "beta" });
    await env.dropbox.macWrite("A.md", "from the Mac");
    whileDropboxAnswers(env, () => {
      env.phone.files.delete("A.md");
      env.phone.type("Renamed.md", "alpha");
    });
    await settleAfterChange(env);
    expectBoth(env, { "Renamed.md": "from the Mac", "B.md": "beta" });
  });

  it("follows a Mac rename a pass later when the note was edited meanwhile", async () => {
    const env = await started({ "A.md": "alpha", "B.md": "beta" });
    env.dropbox.macMove("A.md", "Moved.md");
    whileDropboxAnswers(env, () => env.phone.type("A.md", "typed meanwhile"));
    await settleAfterChange(env);
    expect(env.phone.paths()).toEqual(env.dropbox.paths());
    const texts = env.phone.paths().map((p) => env.phone.text(p));
    expect(texts).toContain("typed meanwhile");
    expect(texts).toContain("beta");
  });

  it("uploads a note written meanwhile", async () => {
    const env = await started({ "A.md": "alpha" });
    whileDropboxAnswers(env, () => env.phone.type("New.md", "written meanwhile"));
    await settleAfterChange(env);
    expectBoth(env, { "A.md": "alpha", "New.md": "written meanwhile" });
  });

  it("keeps both when a note written meanwhile takes a name Dropbox is about to deliver", async () => {
    const env = await started({ "A.md": "alpha" });
    await env.dropbox.macWrite("New.md", "from the Mac");
    whileDropboxAnswers(env, () => env.phone.type("New.md", "written meanwhile"));
    const first = await env.sync();
    expect(env.phone.text("New.md")).toBe("written meanwhile");
    expect(first.again).toBe(true);
    await settleAfterChange(env);
    expectBoth(env, {
      "A.md": "alpha",
      "New.md": "from the Mac",
      [`New ${COPY}.md`]: "written meanwhile",
    });
  });

  describe("a note put back from Recently Deleted", () => {
    /** A pass binned A in Dropbox and died before recording it. */
    async function binnedUnrecorded() {
      const env = await started({ "A.md": "alpha", "B.md": "beta" });
      env.phone.files.delete("A.md");
      env.dropbox.failAt("remove", "after");
      await expect(env.sync()).rejects.toBeInstanceOf(Crash);
      return env;
    }

    it("goes back up when it is put back meanwhile, and is never binned again", async () => {
      const env = await binnedUnrecorded();
      whileDropboxAnswers(env, () => {
        env.phone.type("A.md", "alpha");
        env.phone.restoredPaths = ["A.md"];
      });
      const first = await env.sync();
      expect(env.phone.text("A.md")).toBe("alpha");
      expect(first.log).toEqual([]);
      await settleAfterChange(env);
      expectBoth(env, { "A.md": "alpha", "B.md": "beta" });
      expect(env.phone.restoredPaths).toEqual([]);
    });

    it("goes back up in the same pass when it was put back before", async () => {
      const env = await binnedUnrecorded();
      env.phone.type("A.md", "alpha");
      env.phone.restoredPaths = ["A.md"];
      const first = await env.sync();
      expect(first.log).toEqual(["uploaded: A.md"]);
      expectBoth(env, { "A.md": "alpha", "B.md": "beta" });
    });

    it("stays when one the Mac deleted is put back meanwhile", async () => {
      const env = await started({ "A.md": "alpha", "B.md": "beta" });
      env.dropbox.macDelete("A.md");
      await env.settle();
      expect(env.phone.paths()).toEqual(["B.md"]);
      whileDropboxAnswers(env, () => {
        env.phone.type("A.md", "alpha");
        env.phone.restoredPaths = ["A.md"];
      });
      await settleAfterChange(env);
      expectBoth(env, { "A.md": "alpha", "B.md": "beta" });
    });
  });

  it("asks before removing every synced note, as before, when Dropbox's folder was emptied", async () => {
    const env = await started({ "A.md": "alpha", "B.md": "beta" });
    env.dropbox.macDelete("A.md");
    env.dropbox.macDelete("B.md");
    whileDropboxAnswers(env, () => env.phone.type("C.md", "written meanwhile"));
    const first = await env.sync();
    expect(first.attention).toMatchObject([{ kind: "all-deleted", count: 2 }]);
    expect(env.phone.paths()).toEqual(["A.md", "B.md", "C.md"]);
  });

  it("finishes a clash left half done in the old order: its files are moved before they are read", async () => {
    const env = await started({ "A.md": "alpha" });
    env.phone.type("A.md", "phone's edit");
    await env.dropbox.macWrite("A.md", "from the Mac");
    // Killed after the phone's version was renamed to its copy, before the record said so.
    env.phone.failAt("rename", "after");
    await expect(env.sync()).rejects.toBeInstanceOf(Crash);
    let scannedDuringListing = false;
    const list = env.phone.list.bind(env.phone);
    let listed = false;
    env.phone.list = async () => {
      listed = true;
      return list();
    };
    whileDropboxAnswers(env, () => {
      scannedDuringListing = listed;
    });
    await env.settle();
    expect(scannedDuringListing).toBe(false);
    expectBoth(env, { "A.md": "from the Mac", [`A ${COPY}.md`]: "phone's edit" });
  });
});

describe("the account check, made while Dropbox is asked what changed", () => {
  const wrongAccount = new Error("other account");
  const refused = () => {
    const allowed = Promise.reject(wrongAccount);
    allowed.catch(() => {});
    return allowed;
  };
  const pass = (env: ReturnType<typeof setup>, allowed: Promise<void>) =>
    syncPass({ local: env.phone, remote: env.dropbox, allowed });

  it("keeps and does nothing from a sign-in that is another account's", async () => {
    const env = await started({ "A.md": "alpha", "B.md": "beta" });
    await env.dropbox.macWrite("A.md", "another account's text");
    env.dropbox.macDelete("B.md");
    await env.dropbox.macWrite("C.md", "another account's note");
    env.phone.type("D.md", "the phone's own");
    const record = env.phone.record;
    const calls = await env.callsDuring(() =>
      expect(pass(env, refused())).rejects.toBe(wrongAccount),
    );
    expect(calls).toEqual(["listContinue"]);
    expect(env.phone.record).toBe(record);
    expect(env.phone.paths()).toEqual(["A.md", "B.md", "D.md"]);
    expect(env.phone.text("A.md")).toBe("alpha");
    expect(env.dropbox.paths()).toEqual(["A.md", "C.md"]);
  });

  it("does the same on the pass after: nothing is remembered from the refused one", async () => {
    const env = await started({ "A.md": "alpha" });
    await env.dropbox.macWrite("A.md", "another account's text");
    const record = env.phone.record;
    await expect(pass(env, refused())).rejects.toBe(wrongAccount);
    await expect(pass(env, refused())).rejects.toBe(wrongAccount);
    expect(env.phone.record).toBe(record);
    expect(env.phone.text("A.md")).toBe("alpha");
    // The right account, later, takes the change as if nothing had been asked.
    await env.settle();
    expectBoth(env, { "A.md": "another account's text" });
  });

  it("tells the account's refusal even when the listing failed first", async () => {
    const env = await started({ "A.md": "alpha" });
    env.dropbox.failAt("listContinue");
    await expect(pass(env, refused())).rejects.toBe(wrongAccount);
  });

  it("tells the account's refusal when the record cannot be read", async () => {
    const env = await started({ "A.md": "alpha" });
    env.phone.record = JSON.stringify({ version: 99 });
    await expect(pass(env, refused())).rejects.toBe(wrongAccount);
  });

  it("waits for the check before a first sync, which may make the folder in Dropbox", async () => {
    const env = setup();
    env.dropbox.rootExists = false;
    env.phone.type("A.md", "alpha");
    const calls = await env.callsDuring(() =>
      expect(pass(env, refused())).rejects.toBe(wrongAccount),
    );
    expect(calls).toEqual([]);
    expect(env.dropbox.rootExists).toBe(false);
  });

  it("waits for a slow check after Dropbox has answered, then syncs", async () => {
    const env = await started({ "A.md": "alpha" });
    await env.dropbox.macWrite("A.md", "from the Mac");
    let allow = () => {};
    const allowed = new Promise<void>((resolve) => {
      allow = resolve;
    });
    const running = pass(env, allowed);
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
    expect(env.dropbox.calls.at(-1)).toBe("listContinue");
    expect(env.phone.text("A.md")).toBe("alpha");
    allow();
    await running;
    expectBoth(env, { "A.md": "from the Mac" });
  });
});

describe("the pinned notes: a hidden file that syncs, merged when both sides change it", () => {
  const PINS = ".boojy/pinned.json";
  const pins = (...paths: string[]) => serializePins(paths);
  const NOTES = { "A.md": "a", "B.md": "b", "C.md": "c", "D.md": "d" };
  const bothHold = (env: ReturnType<typeof setup>, ...paths: string[]) => {
    expect(parsePins(env.phone.text(PINS))).toEqual(paths);
    expect(parsePins(env.dropbox.read(PINS))).toEqual(paths);
  };
  const withPins = async (...paths: string[]) => {
    const env = await started({ ...NOTES, [PINS]: pins(...paths) });
    bothHold(env, ...paths);
    return env;
  };

  it("comes down from Dropbox and goes up from the phone; a hidden file that is not the app's own does not", async () => {
    const env = await started({ ...NOTES, [PINS]: pins("A.md"), ".boojy/other.json": "{}" });
    expect(env.phone.paths()).toEqual([PINS, ...Object.keys(NOTES)]);
    env.phone.type(PINS, pins("A.md", "B.md"));
    env.phone.type(".boojy/mine.json", "{}");
    env.phone.type(".~A.md.tmp", "half a save");
    await env.settle();
    bothHold(env, "A.md", "B.md");
    expect(env.dropbox.paths()).toEqual([".boojy/other.json", PINS, ...Object.keys(NOTES)]);
    // And then there is nothing to do.
    expect(await env.callsDuring(env.sync)).toEqual(["listContinue"]);
  });

  it("keeps what each side pinned and unpinned apart", async () => {
    const env = await withPins("A.md", "B.md");
    env.phone.type(PINS, pins("B.md", "C.md")); // unpinned A, pinned C
    await env.dropbox.macWrite(PINS, pins("A.md", "B.md", "D.md")); // pinned D
    await env.settle();
    bothHold(env, "B.md", "C.md", "D.md");
    // No conflicted copy of a file no one can read.
    expect(env.dropbox.paths()).toEqual([PINS, ...Object.keys(NOTES)]);
  });

  it("takes the order of the side that reordered; Dropbox's when both did, the phone's new pins after", async () => {
    const env = await withPins("A.md", "B.md", "C.md");
    env.phone.type(PINS, pins("C.md", "A.md", "B.md"));
    await env.dropbox.macWrite(PINS, pins("A.md", "B.md", "C.md", "D.md"));
    await env.settle();
    bothHold(env, "C.md", "A.md", "B.md", "D.md");

    env.phone.type(PINS, pins("A.md", "C.md", "B.md", "D.md"));
    await env.dropbox.macWrite(PINS, pins("D.md", "C.md", "A.md", "B.md"));
    await env.settle();
    bothHold(env, "D.md", "C.md", "A.md", "B.md");

    env.phone.type(PINS, pins("B.md", "A.md", "C.md", "D.md", "New.md"));
    await env.dropbox.macWrite(PINS, pins("A.md", "B.md", "C.md", "D.md"));
    await env.settle();
    bothHold(env, "A.md", "B.md", "C.md", "D.md", "New.md");
  });

  it("joins two lists that never met: Dropbox's, then the phone's own", async () => {
    const env = setup();
    for (const [path, content] of Object.entries(NOTES)) await env.dropbox.macWrite(path, content);
    await env.dropbox.macWrite(PINS, pins("A.md", "B.md"));
    env.phone.type(PINS, pins("C.md", "A.md"));
    await env.settle();
    bothHold(env, "A.md", "B.md", "C.md");
  });

  it("an explicit unpin stays unpinned, and an empty list is still a file", async () => {
    const env = await withPins("A.md");
    env.phone.type(PINS, pins());
    await env.dropbox.macWrite(PINS, pins("A.md", "B.md"));
    await env.settle();
    bothHold(env, "B.md");
    await env.dropbox.macWrite(PINS, pins());
    await env.settle();
    bothHold(env);
    expect(env.dropbox.paths()).toContain(PINS);
  });

  it("is never deleted by a sync: a side without it is given the other's", async () => {
    const env = await withPins("A.md");
    env.dropbox.macDelete(PINS);
    await env.settle();
    bothHold(env, "A.md");
    env.phone.files.delete(PINS);
    await env.settle();
    bothHold(env, "A.md");
  });

  it("a file that cannot be read has no say when both changed", async () => {
    const env = await withPins("A.md");
    env.phone.type(PINS, pins("A.md", "B.md"));
    await env.dropbox.macWrite(PINS, "{ not json");
    await env.settle();
    bothHold(env, "A.md", "B.md");
    env.phone.type(PINS, "garbage");
    await env.dropbox.macWrite(PINS, pins("C.md"));
    await env.settle();
    bothHold(env, "C.md");
  });

  describe("a merge cut short comes to the same list", () => {
    const clashed = async () => {
      const env = await withPins("A.md", "B.md");
      env.phone.type(PINS, pins("B.md", "C.md"));
      await env.dropbox.macWrite(PINS, pins("A.md", "B.md", "D.md"));
      return env;
    };
    const finished = async (env: ReturnType<typeof setup>) => {
      await env.settle();
      bothHold(env, "B.md", "C.md", "D.md");
      expect(env.dropbox.paths()).toEqual([PINS, ...Object.keys(NOTES)]);
      expect(await env.callsDuring(env.sync)).toEqual(["listContinue"]);
    };

    it("killed after the phone's file is written", async () => {
      const env = await clashed();
      env.dropbox.failAt("upload");
      await expect(env.sync()).rejects.toBeInstanceOf(Crash);
      expect(parsePins(env.phone.text(PINS))).toEqual(["B.md", "C.md", "D.md"]);
      await finished(env);
    });

    it("killed after the upload, its answer lost", async () => {
      const env = await clashed();
      env.dropbox.failAt("upload", "after");
      await expect(env.sync()).rejects.toBeInstanceOf(Crash);
      await finished(env);
    });

    it("killed before the record is saved", async () => {
      const env = await clashed();
      // The saves before the merge: the listing's, then none for the notes.
      env.phone.failAt("saveRecord", "before", { skip: 1 });
      await expect(env.sync()).rejects.toBeInstanceOf(Crash);
      await finished(env);
    });

    it("the Mac changes it again mid-merge: merged again, nothing lost", async () => {
      const env = await clashed();
      env.dropbox.before("upload", () =>
        env.dropbox.macWrite(PINS, pins("A.md", "B.md", "D.md", "A2.md")),
      );
      await env.settle();
      bothHold(env, "B.md", "C.md", "D.md", "A2.md");
    });

    it("the phone changes it again mid-merge: left for the next pass", async () => {
      const env = await clashed();
      env.dropbox.before("download", () => env.phone.type(PINS, pins("C.md")));
      await env.settle();
      bothHold(env, "C.md", "D.md");
    });
  });

  describe("and the question asked when Dropbox holds none of the synced files", () => {
    it("is still asked when only the pinned notes are left in Dropbox", async () => {
      const env = await withPins("A.md");
      for (const path of Object.keys(NOTES)) env.dropbox.macDelete(path);
      const result = await env.settle();
      expect(result.attention).toMatchObject([{ kind: "all-deleted", count: 4 }]);
      expect(env.phone.paths()).toEqual([PINS, ...Object.keys(NOTES)]);
      expect(env.dropbox.paths()).toEqual([PINS]);
      expect((await env.settle()).attention).toMatchObject([{ kind: "all-deleted", count: 4 }]);
    });

    it("is not asked about the pinned notes themselves, nor are they removed with the notes", async () => {
      const env = await withPins("A.md");
      for (const path of [PINS, ...Object.keys(NOTES)]) env.dropbox.macDelete(path);
      const first = await env.settle();
      expect(first.attention).toMatchObject([{ kind: "all-deleted", count: 4 }]);
      expect(env.dropbox.paths()).toEqual([]);
      await env.sync("remove");
      await env.settle();
      expect(env.phone.paths()).toEqual([PINS]);
    });

    it("a phone emptied keeps the pins in Dropbox, and one pinned meanwhile joins them", async () => {
      const env = await withPins("A.md");
      env.phone.files.clear();
      expect((await env.settle()).attention).toMatchObject([{ kind: "all-missing", count: 4 }]);
      // Pinned while it asks, in a file made new: not a list the person emptied.
      env.phone.type("New.md", "new");
      env.phone.type(PINS, pins("New.md"));
      await env.settle();
      expect(env.dropbox.read(PINS)).toBe(pins("A.md"));
      await env.answerMissing("keep");
      await env.settle();
      expect(parsePins(env.dropbox.read(PINS) ?? "").sort()).toEqual(["A.md", "New.md"]);
      expect(env.phone.text(PINS)).toBe(env.dropbox.read(PINS));
    });

    it("one note deleted beside the pinned notes is no emptied vault", async () => {
      const env = await started({ "A.md": "a", [PINS]: pins("A.md") });
      env.dropbox.macDelete("A.md");
      expect((await env.settle()).attention).toEqual([]);
      expect(env.phone.paths()).toEqual([PINS]);
    });
  });
});

describe("folders' icons and colours sync as the pins do, in a file of their own", () => {
  const STYLES = ".boojy/folders.json";
  const PINS = ".boojy/pinned.json";
  const styles = (folders: Record<string, FolderStyle>) =>
    serializeFolderStyles(new Map(Object.entries(folders)));
  const bothHold = (env: ReturnType<typeof setup>, folders: Record<string, FolderStyle>) => {
    expect(Object.fromEntries(parseFolderStyles(env.phone.text(STYLES)))).toEqual(folders);
    expect(env.dropbox.read(STYLES)).toBe(env.phone.text(STYLES));
  };
  const WORK = { Work: { icon: "star", colour: "blue" } };
  const begun = () =>
    started({ "Work/A.md": "a", [STYLES]: styles(WORK), [PINS]: serializePins(["Work/A.md"]) });

  it("goes across whichever side changed it, and then there is nothing to do", async () => {
    const env = await begun();
    bothHold(env, WORK);
    env.phone.type(STYLES, styles({ Work: { icon: "house" } }));
    await env.settle();
    bothHold(env, { Work: { icon: "house" } });
    await env.dropbox.macWrite(STYLES, styles({ Work: { icon: "car" } }));
    await env.settle();
    bothHold(env, { Work: { icon: "car" } });
    expect(await env.callsDuring(env.sync)).toEqual(["listContinue"]);
  });

  it("an icon changed on the phone and a colour on the Mac are both kept, with no conflicted copy", async () => {
    const env = await begun();
    env.phone.type(STYLES, styles({ Work: { icon: "house", colour: "blue" } }));
    await env.dropbox.macWrite(STYLES, styles({ Work: { icon: "star" }, New: { colour: "red" } }));
    await env.settle();
    bothHold(env, { Work: { icon: "house" }, New: { colour: "red" } });
    expect(env.dropbox.paths()).toEqual([STYLES, PINS, "Work/A.md"]);
    expect(parsePins(env.phone.text(PINS))).toEqual(["Work/A.md"]);
  });

  it("a merge cut short comes to the same", async () => {
    const env = await begun();
    env.phone.type(STYLES, styles({ Work: { icon: "house", colour: "blue" } }));
    await env.dropbox.macWrite(STYLES, styles({ Work: { icon: "star", colour: "pink" } }));
    env.dropbox.failAt("upload");
    await expect(env.sync()).rejects.toBeInstanceOf(Crash);
    await env.settle();
    bothHold(env, { Work: { icon: "house", colour: "pink" } });
  });

  it("is never deleted by a sync, and an unreadable one has no say", async () => {
    const env = await begun();
    env.dropbox.macDelete(STYLES);
    await env.settle();
    bothHold(env, WORK);
    env.phone.type(STYLES, styles({ Work: { colour: "green" } }));
    await env.dropbox.macWrite(STYLES, "{ not json");
    await env.settle();
    bothHold(env, { Work: { colour: "green" } });
  });

  it("a phone that synced before the app knew the file takes it, and still merges its pins", async () => {
    const env = await begun();
    // The record as the version before wrote it: no bases, the pins' own, the file never synced.
    const record = JSON.parse(env.phone.record ?? "{}");
    record.pins = { hash: record.bases[PINS].hash, pinned: ["Work/A.md"] };
    delete record.bases;
    delete record.synced[STYLES];
    env.phone.record = JSON.stringify(record);
    env.phone.files.delete(STYLES);
    env.phone.type(PINS, serializePins([]));
    await env.dropbox.macWrite(PINS, serializePins(["Work/A.md", "B.md"]));
    await env.settle();
    bothHold(env, WORK);
    expect(parsePins(env.dropbox.read(PINS))).toEqual(["B.md"]);
  });
});
