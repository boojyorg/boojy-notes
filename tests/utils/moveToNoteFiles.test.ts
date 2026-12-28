import { describe, expect, it } from "vitest";
import type { Block, NoteData } from "../../src/types/notes";
import { attachmentRef, pickAttachment } from "../../src/utils/attachmentPath";
import { markdownToBlocks } from "../../src/utils/markdown";
import { filesStay } from "../../src/utils/moveToNoteFiles";

/** `locate-attachment` over a list of paths, by the app's own rule. */
const disk = (files: string[]) => async (src: string, folder: string | null, markdown?: boolean) =>
  pickAttachment(
    attachmentRef(src, markdown) ?? "",
    folder,
    (rel) => files.includes(rel),
    (name) => files.filter((f) => f.toLowerCase().split("/").pop() === name),
  );
const notes: NoteData = {
  other: { id: "other", title: "Other", folder: "Work", content: { title: "Other", blocks: [] } },
};
const stay = (
  md: string,
  files: string[],
  from: string | null = "Work",
  to: string | null = "Life",
) => filesStay(markdownToBlocks(md) as Block[], from, to, notes, disk(files));

describe("files named from another folder", () => {
  it.each([
    ["a picture found by its name", "![[a.png]]", ["attachments/a.png"]],
    ["a relative one only one file answers to", "![x](../img/a.png)", ["img/a.png"]],
    ["one missing before and after", "![[gone.png]]", []],
    ["a web picture", "![x](https://x.y/a.png)", []],
    ["a link to a file by its name", "See [x](a.pdf).", ["Work/a.pdf"]],
    ["a link from the root", "See [x](/Work/a.pdf).", ["Work/a.pdf"]],
    ["a link to a note, which is rewritten instead", "See [x](Other.md).", ["Work/Other.md"]],
    ["one in code", "See `[x](sub/a.pdf)`.", ["Work/sub/a.pdf"]],
  ])("%s stays the same", async (_what, md, files) => {
    expect(await stay(md, files)).toBe(true);
  });

  it.each([
    ["a namesake in the new folder", "![[a.png]]", ["Work/a.png", "Life/a.png"]],
    ["a Markdown picture's", "![x](a%20b.png)", ["Work/a b.png", "Life/a b.png"]],
    ["a file block's", "![[a.pdf]]", ["Work/a.pdf", "Life/a.pdf"]],
    ["a link only its folder finds", "See [x](sub/a.pdf).", ["Work/sub/a.pdf"]],
    ["one with a # in it", "See [x](sub/a%231.pdf).", ["Work/sub/a#1.pdf"]],
    ["one in a table", "| a |\n| --- |\n| [x](sub/a.pdf) |", ["Work/sub/a.pdf"]],
    ["a picture in a sentence", "See ![x](sub/a.png) there.", ["Work/sub/a.png"]],
  ])("%s does not", async (_what, md, files) => {
    expect(await stay(md, files)).toBe(false);
  });

  it("has nothing to ask where notes have no files", async () => {
    const blocks = markdownToBlocks("![[a.png]]") as Block[];
    expect(await filesStay(blocks, null, "Life", {}, undefined)).toBe(true);
  });
});
