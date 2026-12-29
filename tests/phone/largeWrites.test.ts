import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { capacitorFiles } from "../../src/phone/files";
import { folderFiles } from "../../src/phone/folderFiles";
import { JOURNAL } from "../../src/phone/journal";
import { scopedFiles } from "../../src/phone/locations";
import { fakeFolderAccess } from "./folderMemory";

/**
 * The app's private storage behind the real file plugin's calls, so a save is
 * followed the whole way: page → journal → picked folder. `crossed` is the
 * size of every call and answer, each of which Android builds as text in the
 * app's own memory. `fail` answers true for a call that is to fail; `dead`
 * fails every call after it too, as the app being killed does.
 */
const phone = vi.hoisted(() => ({
  store: new Map<string, Uint8Array | "dir">(),
  crossed: [] as number[],
  calls: [] as string[],
  fail: undefined as ((op: string, path: string) => boolean) | undefined,
  dies: false,
  dead: false,
  /** Bytes a part loses on its way to the disk, unsaid. */
  drops: 0,
}));

vi.mock("@capacitor/filesystem", () => {
  const { store } = phone;
  const missing = (path: string) =>
    Object.assign(new Error(`'${path}' does not exist`), { code: "OS-PLUG-FILE-0008" });
  const parent = (p: string) => p.split("/").slice(0, -1).join("/");
  const file = (path: string) => {
    const v = store.get(path);
    if (!v || v === "dir") throw missing(path);
    return v;
  };
  type Options = { path: string; from: string; to: string; data: string; length?: number };
  const call =
    <T>(op: string, run: (o: Options) => T) =>
    async (o: Options) => {
      phone.crossed.push(JSON.stringify(o).length);
      phone.calls.push(op);
      if (phone.dead) throw new Error("the app is dead");
      if (phone.fail?.(op, o.path ?? o.from)) {
        phone.fail = undefined;
        phone.dead = phone.dies;
        throw new Error(`failed at ${op}`);
      }
      const answer = run(o);
      phone.crossed.push(JSON.stringify(answer ?? null).length);
      return answer;
    };
  const decoded = (data: string) => new Uint8Array(Buffer.from(data, "base64"));
  return {
    Directory: { Data: "DATA" },
    Filesystem: {
      stat: call("stat", ({ path }) => {
        const v = store.get(path);
        if (!v) throw missing(path);
        return { type: v === "dir" ? "directory" : "file", mtime: 1, size: v.length };
      }),
      readdir: call("readdir", ({ path }) => {
        if (!store.has(path)) throw missing(path);
        const inside = [...store].filter(([p]) => parent(p) === path);
        return {
          files: inside.map(([p, v]) => ({
            name: p.split("/").pop(),
            type: v === "dir" ? "directory" : "file",
            mtime: 1,
            size: v.length,
          })),
        };
      }),
      readFile: call("readFile", ({ path, length }) => ({
        data: Buffer.from(file(path).subarray(0, length)).toString("base64"),
      })),
      writeFile: call("writeFile", ({ path, data }) => void store.set(path, decoded(data))),
      appendFile: call("appendFile", ({ path, data }) => {
        const [old, more] = [file(path), decoded(data)];
        const kept = more.subarray(0, more.length - phone.drops);
        const out = new Uint8Array(old.length + kept.length);
        out.set(old);
        out.set(kept, old.length);
        store.set(path, out);
      }),
      rename: call("rename", ({ from, to }) => {
        store.set(to, file(from));
        store.delete(from);
      }),
      deleteFile: call("deleteFile", ({ path }) => {
        file(path);
        store.delete(path);
      }),
      mkdir: call("mkdir", ({ path }) => {
        const parts = path.split("/");
        for (let i = 1; i <= parts.length; i++) store.set(parts.slice(0, i).join("/"), "dir");
      }),
      getUri: call("getUri", ({ path }) => ({ uri: `file:///${path}` })),
    },
  };
});

const PICKED = { tree: "tree", root: "root" };
const MIB = 1024 * 1024;
/** The most text one call may carry: a part of 1 MiB as base64, and the call around it. */
const CROSSING = 1.4 * MIB;
const PHOTO = "attachments/Photo.bin";

/** Bytes that differ from place to place and by seed, so a part lost, doubled or moved shows. */
const patterned = (length: number, seed: number) => {
  const words = new Uint32Array(Math.ceil(length / 4));
  for (let i = 0; i < words.length; i++) words[i] = Math.imul(i + seed * 7919, 2654435761);
  return new Uint8Array(words.buffer, 0, length);
};
const same = (a: Uint8Array | "dir" | null | undefined, b: Uint8Array) =>
  !!a && a !== "dir" && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

// jsdom's own are written in JavaScript, and take seconds over these sizes.
beforeAll(() => {
  vi.stubGlobal("atob", (data: string) => Buffer.from(data, "base64").toString("latin1"));
  vi.stubGlobal("btoa", (binary: string) => Buffer.from(binary, "latin1").toString("base64"));
});
afterAll(() => void vi.unstubAllGlobals());
beforeEach(() => {
  phone.store.clear();
  Object.assign(phone, { fail: undefined, dies: false, dead: false, drops: 0 });
  phone.crossed.length = 0;
  phone.calls.length = 0;
});

function setup(failOn?: (op: string, name: string) => boolean, prefix = "") {
  const fake = fakeFolderAccess({ failOn, priv: phone });
  for (const op of ["create", "write"] as const) {
    const real = fake.plugin[op] as (o: object) => Promise<never>;
    fake.plugin[op] = async (o: object) => {
      phone.crossed.push(JSON.stringify(o).length);
      if (phone.dead) throw new Error("the app is dead");
      return real(o);
    };
  }
  const open = () => folderFiles(PICKED, scopedFiles(capacitorFiles(), prefix), fake.plugin);
  const restart = async () => {
    phone.dead = false;
    phone.fail = undefined;
    const next = open();
    await next.recover("");
    return next;
  };
  const journalled = () => [...phone.store.keys()].filter((p) => p.includes(`${JOURNAL}/`));
  return { fake, files: open(), restart, journalled };
}
const largest = () => Math.max(...phone.crossed);

// A 32 MiB file in one call asked Android for a 75 MB string: the app ran out
// of memory, and the screen stood still for three seconds.
describe("saving a large file to a picked folder", () => {
  it("makes it, then writes over it, exactly and in small parts", async () => {
    const { files, fake, journalled } = setup();
    for (const [size, seed] of [
      [32 * MIB + 7, 1],
      [9 * MIB, 2],
      [MIB, 3],
      [MIB + 1, 4],
      [0, 5],
    ]) {
      const bytes = patterned(size, seed);
      await files.write(PHOTO, bytes);
      expect(same(fake.snapshot().get(PHOTO), bytes), `${size}`).toBe(true);
      expect(journalled()).toEqual([]);
    }
    expect(largest()).toBeLessThan(CROSSING);
    expect([...fake.snapshot().keys()]).toEqual(["attachments", PHOTO]);
  }, 20_000);

  it("does so in a storage location of its own", async () => {
    const { files, fake } = setup(undefined, "locations/two/");
    await files.write(PHOTO, patterned(3 * MIB, 1));
    expect(same(fake.snapshot().get(PHOTO), patterned(3 * MIB, 1))).toBe(true);
  });

  it.each([
    ["making it", false],
    ["writing over it", true],
  ])("cut short %s, is whole after the next start, in small parts", async (_, existed) => {
    let armed = false;
    const { files, fake, restart, journalled } = setup((op) => {
      if (!armed || op !== "write") return false;
      phone.dead = true;
      return true;
    });
    if (existed) await files.write(PHOTO, patterned(5 * MIB, 1));
    armed = true;
    // The app dies: nothing after it runs, so what was half-made stays.
    fake.plugin.remove = async () => {
      throw new Error("the app is dead");
    };
    await expect(files.write(PHOTO, patterned(8 * MIB, 2))).rejects.toThrow();
    expect(same(fake.snapshot().get(PHOTO), patterned(8 * MIB, 2))).toBe(false);
    phone.crossed.length = 0;
    await restart();
    expect(same(fake.snapshot().get(PHOTO), patterned(8 * MIB, 2))).toBe(true);
    expect(journalled()).toEqual([]);
    // The bytes are the phone's already: none of them come back to the page.
    expect(largest()).toBeLessThan(100_000);
  });

  it("killed part-way into the journal, leaves the file as it was and no part behind", async () => {
    const { files, fake, restart, journalled } = setup();
    await files.write(PHOTO, patterned(2 * MIB, 1));
    let parts = 0;
    phone.dies = true;
    phone.fail = (op) => op === "appendFile" && ++parts === 3;
    await expect(files.write(PHOTO, patterned(8 * MIB, 2))).rejects.toThrow();
    expect(journalled()).toHaveLength(1);
    await restart();
    expect(same(fake.snapshot().get(PHOTO), patterned(2 * MIB, 1))).toBe(true);
    expect(journalled()).toEqual([]);
  });

  it("with no room for a part, leaves the file as it was, no part behind, and saves later", async () => {
    const { files, fake, journalled } = setup();
    await files.write(PHOTO, patterned(2 * MIB, 1));
    let parts = 0;
    phone.fail = (op) => op === "appendFile" && ++parts === 3;
    await expect(files.write(PHOTO, patterned(8 * MIB, 2))).rejects.toThrow(/appendFile/);
    expect(journalled()).toEqual([]);
    expect(same(fake.snapshot().get(PHOTO), patterned(2 * MIB, 1))).toBe(true);
    await files.write(PHOTO, patterned(8 * MIB, 2));
    expect(same(fake.snapshot().get(PHOTO), patterned(8 * MIB, 2))).toBe(true);
  });

  it("never takes a journal that lost bytes for a whole one", async () => {
    const { files, fake, journalled } = setup();
    await files.write(PHOTO, patterned(2 * MIB, 1));
    phone.drops = 1;
    await expect(files.write(PHOTO, patterned(8 * MIB, 2))).rejects.toThrow(/whole/);
    expect(journalled()).toEqual([]);
    expect(same(fake.snapshot().get(PHOTO), patterned(2 * MIB, 1))).toBe(true);
  });

  // Left there, sync would send the half to Dropbox; and the name, taken by
  // the half itself, would refuse the next try and drop its only whole copy.
  it("failed as a new file, leaves no half of it, and can be saved again", async () => {
    const { files, fake, restart, journalled } = setup((op) => op === "write");
    await expect(files.write(PHOTO, patterned(4 * MIB, 1))).rejects.toThrow(/killed/);
    expect(fake.snapshot().has(PHOTO)).toBe(false);
    expect(await files.exists(PHOTO)).toBe(false);
    await files.write(PHOTO, patterned(4 * MIB, 2));
    await restart();
    expect(same(fake.snapshot().get(PHOTO), patterned(4 * MIB, 2))).toBe(true);
    expect(journalled()).toEqual([]);
  });

  it("failed as a new file whose half cannot be removed, is saved over it next time", async () => {
    const { files, fake } = setup((op) => op === "write");
    const remove = fake.plugin.remove;
    fake.plugin.remove = async () => {
      throw new Error("no answer");
    };
    await expect(files.write(PHOTO, patterned(4 * MIB, 1))).rejects.toThrow(/killed/);
    fake.plugin.remove = remove;
    await files.write(PHOTO, patterned(4 * MIB, 2));
    expect(same(fake.snapshot().get(PHOTO), patterned(4 * MIB, 2))).toBe(true);
    expect([...fake.snapshot().keys()]).toEqual(["attachments", PHOTO]);
  });

  it("finishes a save an earlier version of the app left, newest last", async () => {
    const { fake, restart, journalled } = setup();
    fake.outside.put(PHOTO, patterned(100, 9));
    phone.store.set(JOURNAL, "dir");
    for (const [name, seed] of [
      ["mabc-0", 1],
      ["mabc-1", 2],
    ] as const) {
      const head = Buffer.from(`${JSON.stringify({ op: "write", path: PHOTO })}\n`);
      const entry = Buffer.concat([head, patterned(5 * MIB, seed)]);
      phone.store.set(`${JOURNAL}/${name}`, new Uint8Array(entry));
    }
    await restart();
    expect(same(fake.snapshot().get(PHOTO), patterned(5 * MIB, 2))).toBe(true);
    expect(journalled()).toEqual([]);
    expect(largest()).toBeLessThan(100_000);
  });
});

describe("the app's own storage and large files", () => {
  const AT = "vault/Photo.bin";

  it("replaces a file in small parts, exactly", async () => {
    const files = capacitorFiles();
    await files.write(AT, patterned(5 * MIB + 1, 1));
    await files.write(AT, patterned(6 * MIB + 2, 2));
    expect(same(phone.store.get(AT), patterned(6 * MIB + 2, 2))).toBe(true);
    expect([...phone.store.keys()]).toEqual(["vault", AT]);
    expect(largest()).toBeLessThan(CROSSING);
  });

  it("never mixes the parts of two writes of one file", async () => {
    const files = capacitorFiles();
    await Promise.all([1, 2, 3].map((seed) => files.write(AT, patterned(3 * MIB + seed, seed))));
    expect(same(phone.store.get(AT), patterned(3 * MIB + 3, 3))).toBe(true);
  });

  // A backup says its temp is whole: a write must not start another temp beside one.
  it("killed part-way over a file whose last write never finished, keeps the last whole one", async () => {
    const files = capacitorFiles();
    phone.store.set("vault", "dir");
    phone.store.set("vault/.~Photo.bin.bak", patterned(10, 1));
    phone.store.set("vault/.~Photo.bin.tmp", patterned(20, 2));
    phone.dies = true;
    phone.fail = (op) => op === "appendFile";
    await expect(files.write(AT, patterned(3 * MIB, 3))).rejects.toThrow();
    phone.dead = false;
    await capacitorFiles().recover("vault");
    expect([...phone.store.keys()]).toEqual(["vault", AT]);
    expect(same(phone.store.get(AT), patterned(20, 2))).toBe(true);
  });

  it("reads a large file from the phone's own server, and never takes a part for the whole", async () => {
    const files = capacitorFiles();
    const name = "vault/50% #1/Photo é.bin";
    phone.store.set(name, patterned(5 * MIB, 1));
    let short = 1;
    const served = vi.fn(async (url: string) => {
      const bytes = phone.store.get(decodeURIComponent(url.replace("file:///", ""))) as Uint8Array;
      return new Response(Buffer.from(short-- > 0 ? bytes.subarray(0, MIB) : bytes));
    });
    vi.stubGlobal("fetch", served);
    expect(same(await files.read(name), patterned(5 * MIB, 1))).toBe(true);
    expect(served).toHaveBeenCalledTimes(2);
    expect(largest()).toBeLessThan(CROSSING);
    short = 100;
    await expect(files.read(name)).rejects.toThrow(/could not be read/);
  });
});
