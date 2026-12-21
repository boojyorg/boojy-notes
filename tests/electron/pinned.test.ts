import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const { changePinFile, forgetPin, onPinsChanged, pinsFollowIndex, readPins } = await import(
  "../../electron/pinned"
);

let dir: string;
const file = () => path.join(dir, ".boojy", "pinned.json");
const write = (text: string) => {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), text);
};
const told = vi.fn();

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "boojy-pinned-"));
  told.mockClear();
  onPinsChanged(told);
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("the pinned file", () => {
  it("comes with the first pin and stays, empty, after the last unpin", () => {
    expect(readPins(dir)).toEqual([]);
    expect(fs.existsSync(path.join(dir, ".boojy"))).toBe(false);
    expect(changePinFile(dir, { toggle: "a.md" })).toEqual(["a.md"]);
    expect(changePinFile(dir, { toggle: "a.md" })).toEqual([]);
    expect(JSON.parse(fs.readFileSync(file(), "utf-8"))).toEqual({ version: 1, pinned: [] });
    expect(told).toHaveBeenCalledTimes(2);
  });

  it("is not written, nor made, by a change that changes nothing", () => {
    changePinFile(dir, { removed: ["a.md"] });
    expect(fs.existsSync(path.join(dir, ".boojy"))).toBe(false);
    write('{"pinned":["a.md"]}');
    changePinFile(dir, { moved: [["b.md", "c.md"]] });
    expect(fs.readFileSync(file(), "utf-8")).toBe('{"pinned":["a.md"]}');
    expect(told).not.toHaveBeenCalled();
  });

  it("applies each change to the file as it is now, never to a list read earlier", () => {
    changePinFile(dir, { toggle: "a.md" });
    // Another device's list arrives through the sync folder.
    write('{"version":1,"pinned":["z.md","a.md"]}');
    expect(changePinFile(dir, { toggle: "b.md" })).toEqual(["z.md", "a.md", "b.md"]);
  });

  it("leaves no temp file behind", () => {
    changePinFile(dir, { toggle: "a.md" });
    expect(fs.readdirSync(path.join(dir, ".boojy"))).toEqual(["pinned.json"]);
  });

  it("a malformed file shows no pins and is left as it is until the user pins", () => {
    write("{ not json");
    expect(readPins(dir)).toEqual([]);
    pinsFollowIndex(dir, '{"1":"a.md"}', { 1: "b.md" });
    forgetPin(dir, "a.md");
    expect(fs.readFileSync(file(), "utf-8")).toBe("{ not json");
    expect(changePinFile(dir, { toggle: "a.md" })).toEqual(["a.md"]);
  });

  it("never makes a vault that has gone missing", () => {
    fs.rmSync(dir, { recursive: true });
    expect(() => changePinFile(dir, { toggle: "a.md" })).toThrow();
    expect(fs.existsSync(dir)).toBe(false);
  });
});

describe("pins follow the note index", () => {
  it("a renamed or moved note keeps its pin and its place", () => {
    write('{"pinned":["a.md","Work/b.md","c.md"]}');
    pinsFollowIndex(dir, JSON.stringify({ 1: "a.md", 2: path.join("Work", "b.md"), 3: "c.md" }), {
      1: "a.md",
      2: path.join("Jobs", "Deep", "b.md"),
      3: "c.md",
      4: "new.md",
    });
    expect(readPins(dir)).toEqual(["a.md", "Jobs/Deep/b.md", "c.md"]);
  });

  it("a note gone from the index keeps its entry: only the app's own delete unpins", () => {
    write('{"pinned":["a.md","b.md"]}');
    pinsFollowIndex(dir, '{"1":"a.md","2":"b.md"}', { 2: "b.md" });
    expect(readPins(dir)).toEqual(["a.md", "b.md"]);
    forgetPin(dir, "a.md");
    expect(readPins(dir)).toEqual(["b.md"]);
  });

  it("tells the window to look again when the index changes, since a waiting pin may now have its note", () => {
    write('{"pinned":["late.md"]}');
    pinsFollowIndex(dir, "{}", { 9: "late.md" });
    expect(told).toHaveBeenCalledTimes(1);
    expect(readPins(dir)).toEqual(["late.md"]);
  });

  it("does nothing in a vault that has never pinned", () => {
    pinsFollowIndex(dir, '{"1":"a.md"}', { 1: "b.md" });
    forgetPin(dir, "a.md");
    expect(told).not.toHaveBeenCalled();
    expect(fs.readdirSync(dir)).toEqual([]);
  });
});
