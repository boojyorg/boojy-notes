import { describe, expect, it } from "vitest";
import { isIgnored, syncPass } from "../../src/sync/engine";
import { LocalFileBlockedError } from "../../src/sync/types";
import { FakeDropbox, FakeLocal } from "./fakes";

/** A computer that has no names with `?`, and where a file can be held by another app. */
class Computer extends FakeLocal {
  locked = new Set<string>();
  canHold = (path: string) => !path.includes("?");
  private check(path: string) {
    if (this.locked.has(path)) throw new LocalFileBlockedError(path);
  }
  async read(path: string) {
    this.check(path);
    return super.read(path);
  }
  async rename(from: string, to: string) {
    this.check(from);
    if (!this.canHold(to)) throw new Error(`no such name: ${to}`);
    return super.rename(from, to);
  }
  async writeIfUnchanged(path: string, bytes: Uint8Array, expected: string | null) {
    if (!this.canHold(path)) throw new Error(`no such name: ${path}`);
    return super.writeIfUnchanged(path, bytes, expected);
  }
}
const setup = async (notes: Record<string, string>) => {
  const local = new Computer();
  const remote = new FakeDropbox();
  for (const [path, body] of Object.entries(notes)) local.type(path, body);
  const pass = () => syncPass({ local, remote, device: "Windows" });
  await pass();
  return { local, remote, pass };
};

describe("a file another app holds", () => {
  it("is never taken for deleted, and syncs once it is let go", async () => {
    const { local, remote, pass } = await setup({ "A.md": "a", "B.md": "b" });
    local.locked.add("A.md");
    local.type("B.md", "b2");
    const { attention } = await pass();
    expect(attention).toEqual([{ kind: "blocked", path: "A.md" }]);
    expect(remote.read("A.md")).toBe("a");
    expect(remote.read("B.md")).toBe("b2");
    local.locked.clear();
    local.type("A.md", "a2");
    expect((await pass()).attention).toEqual([]);
    expect(remote.read("A.md")).toBe("a2");
  });

  it("holds back its rename alone", async () => {
    const { local, remote, pass } = await setup({ "A.md": "a", "B.md": "b" });
    remote.macMove("A.md", "C.md");
    await remote.macWrite("B.md", "b2");
    const rename = local.rename.bind(local);
    local.rename = async () => {
      throw new LocalFileBlockedError("A.md");
    };
    expect((await pass()).attention).toEqual([{ kind: "blocked", path: "A.md" }]);
    expect(local.paths()).toEqual(["A.md", "B.md"]);
    expect(local.text("B.md")).toBe("b2");
    expect(remote.paths()).toEqual(["B.md", "C.md"]);
    local.rename = rename;
    await pass();
    expect(local.paths()).toEqual(["B.md", "C.md"]);
  });
});

describe("a name this device can't have", () => {
  it("stays in Dropbox and is said, without a download, while the rest syncs", async () => {
    const { local, remote, pass } = await setup({});
    await remote.macWrite("What next?.md", "w");
    await remote.macWrite("Why?/In it.md", "i");
    remote.folders.set("why?", "Why?");
    remote.log.push({ kind: "folder", path: "Why?" });
    await remote.macWrite("Fine.md", "f");
    remote.calls = [];
    for (let i = 0; i < 2; i++) {
      const { attention } = await pass();
      expect(attention).toEqual([
        { kind: "unholdable", path: "What next?.md" },
        { kind: "unholdable", path: "Why?/In it.md" },
      ]);
    }
    expect(remote.calls.filter((c) => c === "download")).toHaveLength(1);
    expect(local.paths()).toEqual(["Fine.md"]);
    expect(remote.paths()).toHaveLength(3);
    remote.macMove("What next?.md", "What next.md");
    remote.macMove("Why?/In it.md", "In it.md");
    expect((await pass()).attention).toEqual([]);
    expect(local.paths()).toEqual(["Fine.md", "In it.md", "What next.md"]);
  });

  it("given to a note that is here leaves the note here", async () => {
    const { local, remote, pass } = await setup({ "Plan.md": "p", "B.md": "b" });
    remote.macMove("Plan.md", "Plan?.md");
    expect((await pass()).attention).toEqual([{ kind: "unholdable", path: "Plan?.md" }]);
    await pass();
    expect(local.paths()).toEqual(["B.md", "Plan.md"]);
    expect(remote.paths()).toEqual(["B.md", "Plan?.md"]);
    remote.macMove("Plan?.md", "The plan.md");
    await pass();
    expect(local.paths()).toEqual(["B.md", "The plan.md"]);
  });
});

describe("an accent's two spellings", () => {
  const one = "Caf\u00e9.md";
  const two = "Cafe\u0301.md";

  it("are one note, whichever side wrote which", async () => {
    const { local, remote, pass } = await setup({ [two]: "c" });
    await remote.macWrite(one, "c2");
    // Dropbox answers in the one-character spelling.
    const stored = remote.files.get(one.toLowerCase());
    if (stored) stored.path = one;
    remote.log.push({ ...(stored as never as object), kind: "file", path: one } as never);
    expect((await pass()).attention).toEqual([]);
    expect(await pass()).toMatchObject({ again: false });
    expect(local.paths()).toEqual([two]);
    expect(local.text(two)).toBe("c2");
    expect(remote.paths()).toEqual([one]);
    expect(remote.calls).not.toContain("move");
  });

  it("are joined in a record written before they were", async () => {
    const { local, remote, pass } = await setup({ [one]: "c" });
    local.record = (local.record ?? "").replaceAll(
      `"${one.toLowerCase()}":`,
      `"${two.toLowerCase()}":`,
    );
    remote.calls = [];
    await pass();
    expect(remote.calls).toEqual(["listContinue"]);
    expect(local.paths()).toEqual([one]);
  });
});

it("the system's own files never sync", () => {
  for (const path of ["Icon\r", "Work/Desktop.ini", "Thumbs.db", ".DS_Store"])
    expect(isIgnored(path), path).toBe(true);
  expect(isIgnored("Icon.md")).toBe(false);
});
