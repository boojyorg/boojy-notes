import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FileOps } from "../../src/phone/files";
import { folderFiles } from "../../src/phone/folderFiles";
import { createPhoneVault } from "../../src/phone/phoneVault";
import { contentHash } from "../../src/sync/contentHash";
import { fakeFolderAccess, routedMemory } from "./folderMemory";
import { memoryFiles } from "./memoryFiles";

const PICKED = { tree: "tree", root: "root" };
const MIB = 1024 * 1024;

// jsdom's own are written in JavaScript, and take seconds over these sizes.
beforeAll(() => {
  vi.stubGlobal("atob", (data: string) => Buffer.from(data, "base64").toString("latin1"));
  vi.stubGlobal("btoa", (binary: string) => Buffer.from(binary, "latin1").toString("base64"));
});
afterAll(() => void vi.unstubAllGlobals());

const open = () => {
  const files = routedMemory(memoryFiles)();
  return { files, fake: files.fake, vault: createPhoneVault(files) };
};

/** Every file as `readEach` hands it over; a file handed over twice, or not at all, is an error. */
async function readAll(files: FileOps, paths: string[]) {
  const read = new Map<number, Uint8Array | null>();
  await files.readEach?.(paths, (b, at) => {
    if (read.has(at)) throw new Error(`${paths[at]} came twice`);
    read.set(at, b);
  });
  if (read.size !== paths.length) throw new Error(`${read.size} of ${paths.length} came`);
  return paths.map((_, at) => read.get(at) ?? null);
}

// Android builds an answer in the app's own memory: every file in one killed it.
describe("reading more than one answer holds", () => {
  const patterned = (length: number, seed: number) => {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) out[i] = i * 31 + (i >> 8) + seed;
    return out;
  };
  const picked = (options: Parameters<typeof fakeFolderAccess>[0] = {}) => {
    const fake = fakeFolderAccess(options);
    return { fake, files: folderFiles(PICKED, memoryFiles(), fake.plugin) };
  };
  const same = (a: Uint8Array | null, b: Uint8Array) =>
    a !== null && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

  it.each([
    ["as they are", undefined],
    ["as unknown", () => 0],
    ["far too small", () => 10],
    ["far too large", () => 90 * MIB],
  ])("gives every file whole and in its place, its sizes listed %s", async (_, listedSize) => {
    const { fake, files } = picked({ listedSize });
    const sizes = [300_000, 5 * MIB + 7, 0, 2 * MIB, 1_500_000, 900_000, 1];
    const paths = sizes.map((_size, i) => `f${i % 2}/${i}.bin`);
    for (const [i, path] of paths.entries()) fake.outside.put(path, patterned(sizes[i], i));
    await files.walk?.("");
    fake.outside.remove("f0/4.bin");
    const asked = [...paths, "No such.bin", "f1"];
    const read = await readAll(files, asked);
    expect(Math.max(...fake.answered)).toBeLessThanOrEqual(2 * MIB);
    for (const [i, size] of sizes.entries()) {
      if (i === 4) expect(read[i]).toBeNull();
      else expect(same(read[i], patterned(size, i)), paths[i]).toBe(true);
    }
    expect(read.slice(sizes.length)).toEqual([null, null]);
  });

  it("waits for each file to be taken before it asks for more", async () => {
    const { fake, files } = picked();
    for (let i = 0; i < 6; i++) fake.outside.put(`${i}.bin`, patterned(1_500_000, i));
    let taking = 0;
    const askedWhile: number[] = [];
    const readMany = fake.plugin.readMany;
    fake.plugin.readMany = (o) => {
      askedWhile.push(taking);
      return readMany(o);
    };
    const paths = [0, 1, 2, 3, 4, 5].map((i) => `${i}.bin`);
    await files.readEach?.(paths, async () => {
      taking++;
      await new Promise((done) => setTimeout(done));
      taking--;
    });
    expect(askedWhile).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it("starts a file again when another app writes it between two parts", async () => {
    const { fake, files } = picked();
    fake.outside.put("Big.bin", patterned(5 * MIB, 1));
    const next = patterned(4 * MIB, 2);
    const readMany = fake.plugin.readMany;
    let answers = 0;
    fake.plugin.readMany = async (o) => {
      const answer = await readMany(o);
      if (++answers === 1) fake.outside.put("Big.bin", next);
      return answer;
    };
    expect(same(await files.read("Big.bin"), next)).toBe(true);
  });

  it("gives up on a file that never holds still, and never says it is gone", async () => {
    const { fake, files } = picked();
    fake.outside.put("Big.bin", patterned(5 * MIB, 0));
    const readMany = fake.plugin.readMany;
    let answers = 0;
    fake.plugin.readMany = async (o) => {
      const answer = await readMany(o);
      fake.outside.put("Big.bin", patterned(5 * MIB, ++answers));
      return answer;
    };
    await expect(files.read("Big.bin")).rejects.toThrow(/kept changing/);
  });

  it("throws when a later answer fails, is short or makes no headway", async () => {
    let armed = false;
    const { fake, files } = picked({
      failOn: (op, name) => armed && op === "read" && name === "3",
    });
    for (let i = 0; i < 5; i++) fake.outside.put(`${i}`, patterned(1_500_000, i));
    const paths = ["0", "1", "2", "3", "4"];
    armed = true;
    const took: (Uint8Array | null)[] = [];
    const reading = files.readEach?.(paths, (b) => void took.push(b));
    await expect(reading).rejects.toThrow(/killed at read 3/);
    expect(took).toHaveLength(3);
    expect(took).not.toContain(null);
    fake.plugin.readMany = async () => ({ parts: [] });
    await expect(files.read("0")).rejects.toThrow(/not answered/);
    fake.plugin.readMany = async () => ({ parts: [{ data: "", end: false, stamp: "" }] });
    await expect(files.read("0")).rejects.toThrow(/could not be read/);
  });
});

describe("a sync listing of a large vault", () => {
  // Every file in one answer: 58 MB of them asked Android for a 151 MB string
  // to answer with, and the app was killed at the first sync's listing.
  it("hashes a 56 MiB vault without an answer that could fill the app's memory", async () => {
    const { fake, vault } = open();
    const sizes = [4_335_831, ...Array(12).fill(3 * MIB)];
    const left = 56 * MIB - sizes.reduce((a, b) => a + b, 0);
    while (sizes.length < 236) sizes.push(Math.floor(left / 223));
    const content = (i: number) => new Uint8Array(sizes[i]).fill(i);
    for (const i of sizes.keys()) fake.outside.put(`f${i % 9}/${i}.jpg`, content(i));

    const { files } = await vault.store.list();
    expect(files).toHaveLength(236);
    expect(Math.max(...fake.answered)).toBeLessThanOrEqual(2 * MIB);
    fake.answered.length = 0;
    for (const i of [0, 1, 100, 235])
      expect(await vault.store.hash?.(`f${i % 9}/${i}.jpg`)).toBe(await contentHash(content(i)));
    expect(fake.answered).toEqual([]);
  });

  it("fails a listing whose reading fails part-way, and keeps the hashes it had taken", async () => {
    const { files, fake, vault } = open();
    for (let i = 0; i < 4; i++) fake.outside.put(`${i}.jpg`, new Uint8Array(1_500_000).fill(i));
    const readMany = fake.plugin.readMany;
    let answers = 0;
    fake.plugin.readMany = async (o) => {
      if (++answers === 3) throw new Error("no memory");
      return readMany(o);
    };
    await expect(vault.store.list()).rejects.toThrow("no memory");
    fake.calls.length = 0;
    expect((await vault.store.list()).files).toHaveLength(4);
    // Two were hashed before it failed: only the others are read.
    expect(fake.calls.filter((c) => c.startsWith("readMany"))).toHaveLength(2);
    expect(await files.exists("vault/0.jpg")).toBe(true);
  });
});
