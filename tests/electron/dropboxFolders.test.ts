/**
 * Finding Dropbox's folder and Boojy's notes in it, from the `info.json`
 * Dropbox writes. Every folder here is a temporary one; the computer's own
 * Dropbox is never looked at.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { dropboxFoldersFrom, dropboxInfoFiles, dropboxRoots } from "../../electron/dropboxFolders";

let tmp: string;
const at = (...parts: string[]) => path.join(tmp, ...parts);

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "boojy-dropbox-"));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** A Dropbox folder, with `Apps/Boojy Notes` in it unless told otherwise. */
function dropbox(name: string, inside: string[] = ["Apps", "Boojy Notes"]) {
  fs.mkdirSync(at(name, ...inside), { recursive: true });
  return at(name);
}
const notesIn = (root: string) => path.join(root, "Apps", "Boojy Notes");

function infoFile(content: unknown, name = "info.json") {
  fs.writeFileSync(at(name), typeof content === "string" ? content : JSON.stringify(content));
  return at(name);
}

/** Everything under the temporary folder, to prove that looking changed nothing. */
const listing = () => fs.readdirSync(tmp, { recursive: true }).map(String).sort();

describe("dropboxInfoFiles", () => {
  it("looks in both of Windows' app data folders", () => {
    const env = {
      APPDATA: "C:\\Users\\Ana\\AppData\\Roaming",
      LOCALAPPDATA: "C:\\Users\\Ana\\AppData\\Local",
    };
    expect(dropboxInfoFiles({ platform: "win32", env, home: "C:\\Users\\Ana" })).toEqual([
      "C:\\Users\\Ana\\AppData\\Roaming\\Dropbox\\info.json",
      "C:\\Users\\Ana\\AppData\\Local\\Dropbox\\info.json",
    ]);
  });

  it("passes over a Windows variable that is unset, empty or relative", () => {
    const home = "C:\\Users\\Ana";
    expect(dropboxInfoFiles({ platform: "win32", env: {}, home })).toEqual([]);
    const env = { APPDATA: "", LOCALAPPDATA: "AppData\\Local" };
    expect(dropboxInfoFiles({ platform: "win32", env, home })).toEqual([]);
  });

  it.each(["darwin", "linux"])("looks in the home folder on %s", (platform) => {
    expect(dropboxInfoFiles({ platform, env: {}, home: "/home/ana" })).toEqual([
      "/home/ana/.dropbox/info.json",
    ]);
  });
});

describe("dropboxRoots", () => {
  const read = (p: unknown, platform: string) =>
    dropboxRoots(JSON.stringify({ personal: { path: p } }), platform);

  it("reads personal, then business, and no other key", () => {
    const text = JSON.stringify({
      business: { path: "/home/ana/Dropbox (Acme)", host: 2, is_team: true },
      personal: { path: "/home/ana/Dropbox", host: 1 },
      other: { path: "/home/ana/Elsewhere" },
    });
    expect(dropboxRoots(text, "linux")).toEqual(["/home/ana/Dropbox", "/home/ana/Dropbox (Acme)"]);
  });

  it("takes a Windows drive or network path, in either slash", () => {
    expect(read("D:\\Dropbox (Personal)", "win32")).toEqual(["D:\\Dropbox (Personal)"]);
    expect(read("d:/Files/Dropbox", "win32")).toEqual(["d:\\Files\\Dropbox"]);
    expect(read("\\\\nas\\home\\Dropbox", "win32")).toEqual(["\\\\nas\\home\\Dropbox"]);
  });

  it.each(["\\\\nas", "\\\\nas\\", "\\\\.\\pipe", "\\\\?\\C:\\Dropbox"])(
    "rejects an incomplete share or device path %j on Windows",
    (p) => expect(read(p, "win32")).toEqual([]),
  );

  it.each(["Dropbox", "..\\Dropbox", "C:Dropbox", "\\Dropbox", "/Users/ana/Dropbox"])(
    "refuses %s on Windows: it depends on the current folder or drive",
    (p) => expect(read(p, "win32")).toEqual([]),
  );

  it.each(["Dropbox", "./Dropbox", "~/Dropbox", "C:\\Dropbox", "", "/a\0b"])(
    "refuses %j elsewhere",
    (p) => expect(read(p, "darwin")).toEqual([]),
  );

  it.each([
    "",
    "{",
    "null",
    "[]",
    '"text"',
    "7",
    "{}",
    '{"personal":null,"business":"x"}',
    '{"personal":{}}',
    '{"personal":{"path":7}}',
    '{"personal":{"path":["/a"]}}',
  ])("finds nothing in %s", (text) => expect(dropboxRoots(text, "linux")).toEqual([]));

  it("keeps the good account beside a broken one, and reads past a BOM", () => {
    const text = '\uFEFF{"personal":{"path":7},"business":{"path":"/work"}}';
    expect(dropboxRoots(text, "linux")).toEqual(["/work"]);
  });
});

describe("dropboxFoldersFrom", () => {
  it("finds the notes in a Dropbox folder that was moved and renamed", async () => {
    const root = dropbox("Moved here/My Döcs");
    const info = infoFile({ personal: { path: root, host: 1, subscription_type: "Basic" } });
    const before = listing();
    // The whole answer: nothing about the account comes with it.
    expect(await dropboxFoldersFrom([info])).toEqual([{ root, notesDir: notesIn(root) }]);
    expect(listing()).toEqual(before);
  });

  it("gives every account's folder, chosen for nobody", async () => {
    const mine = dropbox("Dropbox (Personal)");
    const work = dropbox("Dropbox (Acme)");
    const info = infoFile({ personal: { path: mine }, business: { path: work } });
    expect(await dropboxFoldersFrom([info])).toEqual([
      { root: mine, notesDir: notesIn(mine) },
      { root: work, notesDir: notesIn(work) },
    ]);
  });

  it("tells a Dropbox without the notes folder from no Dropbox", async () => {
    const root = dropbox("Dropbox", ["Applications", "Boojy Notes"]);
    const info = infoFile({ personal: { path: root } });
    const before = listing();
    expect(await dropboxFoldersFrom([info])).toEqual([{ root, notesDir: null }]);
    expect(listing()).toEqual(before);
    expect(await dropboxFoldersFrom([at("missing.json")])).toEqual([]);
    expect(await dropboxFoldersFrom([])).toEqual([]);
  });

  it("offers one folder once, named by both files or through a link", async () => {
    const root = dropbox("Dropbox");
    fs.symlinkSync(root, at("Link"), "junction");
    const first = infoFile({ personal: { path: root } }, "roaming.json");
    const second = infoFile(
      { personal: { path: `${root}${path.sep}` }, business: { path: at("Link") } },
      "local.json",
    );
    expect(await dropboxFoldersFrom([first, second])).toEqual([{ root, notesDir: notesIn(root) }]);
  });

  it("passes over a root that is gone or is a file, and keeps the good one", async () => {
    const root = dropbox("Dropbox");
    fs.writeFileSync(at("a file"), "");
    const stale = infoFile(
      { personal: { path: at("unplugged") }, business: { path: at("a file") } },
      "stale.json",
    );
    const good = infoFile({ business: { path: root } });
    expect(await dropboxFoldersFrom([stale])).toEqual([]);
    expect(await dropboxFoldersFrom([stale, good])).toEqual([{ root, notesDir: notesIn(root) }]);
  });

  it("reads the next file when one is broken or cannot be read", async () => {
    const root = dropbox("Dropbox");
    fs.mkdirSync(at("folder.json"));
    const files = [at("folder.json"), infoFile("{ torn", "torn.json")];
    const good = infoFile({ personal: { path: root } });
    expect(await dropboxFoldersFrom([...files, good])).toHaveLength(1);
  });

  it("does not take a file, or a link out of Dropbox, for the notes folder", async () => {
    const withFile = dropbox("One", ["Apps"]);
    fs.writeFileSync(notesIn(withFile), "");
    const withLink = dropbox("Two", ["Apps"]);
    fs.mkdirSync(at("Outside"));
    fs.symlinkSync(at("Outside"), notesIn(withLink), "junction");
    const info = infoFile({ personal: { path: withFile }, business: { path: withLink } });
    expect(await dropboxFoldersFrom([info])).toEqual([
      { root: withFile, notesDir: null },
      { root: withLink, notesDir: null },
    ]);
  });

  // Windows has no such mode, and root reads everything.
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "keeps a Dropbox whose Apps folder it may not look in",
    async () => {
      const root = dropbox("Dropbox");
      const info = infoFile({ personal: { path: root } });
      fs.chmodSync(at("Dropbox", "Apps"), 0o000);
      try {
        expect(await dropboxFoldersFrom([info])).toEqual([{ root, notesDir: null }]);
      } finally {
        fs.chmodSync(at("Dropbox", "Apps"), 0o755);
      }
    },
  );
});
