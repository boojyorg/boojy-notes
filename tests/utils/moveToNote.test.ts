import { describe, expect, it } from "vitest";
import type { Block, NoteData } from "../../src/types/notes";
import { blocksToMarkdown, markdownToBlocks } from "../../src/utils/markdown";
import { fileText, planMove, suggestedTitle } from "../../src/utils/moveToNote";

const parse = (md: string) => markdownToBlocks(md) as Block[];

const world = (md: string, others: Record<string, string> = {}, folder: string | null = null) => {
  const data: NoteData = {
    src: { id: "src", title: "Source", folder, content: { title: "Source", blocks: parse(md) } },
  };
  for (const [path, text] of Object.entries(others)) {
    const cut = path.lastIndexOf("/");
    const title = path.slice(cut + 1);
    data[path] = {
      id: path,
      title,
      folder: cut < 0 ? null : path.slice(0, cut),
      content: { title, blocks: parse(text) },
    };
  }
  return data;
};

/** Moves the blocks from the one starting `first` to the one starting `last`. */
function move(
  noteData: NoteData,
  title: string,
  first: string,
  last = first,
  otherFiles: { path: string; attachment: boolean }[] = [],
) {
  const blocks = noteData.src.content.blocks;
  const at = (t: string) =>
    blocks.findIndex((b) => (b.text ?? "").startsWith(t) || (b.type as string) === t);
  const ids = blocks.slice(at(first), at(last) + 1).map((b) => b.id);
  expect(ids.length).toBeGreaterThan(0);
  const plan = planMove({
    noteData,
    noteId: "src",
    ids,
    newId: "new",
    title,
    linkId: "link",
    otherFiles: otherFiles as never,
  });
  return "why" in plan
    ? { why: plan.why }
    : { source: blocksToMarkdown(plan.blocks), note: fileText(plan.note), plan };
}

describe("the name offered", () => {
  it.each([
    ["## Big **plan**\n\nText.", "Big plan"],
    ["Buy milk\nand eggs", "Buy milk"],
    ["- [ ] Ring [the bank](https://x.y)\n- Two", "Ring the bank"],
    ["> [!note] Mind this\n> body", "Mind this"],
    ["| A | B |\n| --- | --- |\n| 1 | 2 |", "A B"],
    ["---\n\nAfter a divider", "After a divider"],
    [
      "The quick brown fox jumps over the lazy dog, and then it sits down for a while.",
      "The quick brown fox jumps over the lazy dog, and then it",
    ],
  ])("%s", (md, title) => expect(suggestedTitle(parse(md))).toBe(title));

  it("has none for blocks without words", () => {
    expect(suggestedTitle(parse("---"))).toBe("");
  });
});

describe("what moves", () => {
  it("a section named by its heading: the heading becomes the name, once", () => {
    const m = move(world("Intro.\n\n## Plan\n\nOne.\n\nTwo.\n\nEnd.\n"), "Plan", "Plan", "Two");
    expect(m.note).toBe("One.\n\nTwo.");
    expect(m.source).toBe("Intro.\n\n[[Plan]]\n\nEnd.\n");
  });

  it.each([
    ["another name", "## Plan\n\nOne.", "Ideas"],
    ["the name a collision gave", "## Plan\n\nOne.", "Plan-2"],
    ["formatting", "## My **plan**\n\nOne.", "My plan"],
    ["a character no file name holds", "## A/B\n\nOne.", "A_B"],
    ["closing marks", "## Plan ##\n\nOne.", "Plan"],
    ["a tag", "## Plan #work\n\nOne.", "Plan #work"],
    ["nothing under it", "## Plan", "Plan"],
  ])("keeps the heading with %s", (_why, section, title) => {
    const data = world(`Intro.\n\n${section}\n`);
    const blocks = data.src.content.blocks;
    const plan = planMove({
      noteData: data,
      noteId: "src",
      ids: blocks.slice(1).map((b) => b.id),
      newId: "new",
      title,
      linkId: "link",
      otherFiles: [],
    });
    expect("note" in plan && fileText(plan.note)).toBe(section);
  });

  it("list items leave an item in their place, and stand at the edge in their note", () => {
    const m = move(world("- A\n  - B\n    - C\n  - D\n- E\n"), "B", "B", "C");
    expect(m.note).toBe("- B\n  - C");
    expect(m.source).toBe("- A\n  - [[B]]\n  - D\n- E\n");
  });

  it("numbered items leave a numbered one", () => {
    const m = move(world("1. A\n2. B\n3. C\n"), "B", "B");
    expect(m.source).toBe("1. A\n2. [[B]]\n3. C\n");
  });

  it("a whole list leaves a paragraph", () => {
    const m = move(world("Intro.\n\n- A\n- B\n\nEnd.\n"), "A", "A", "B");
    expect(m.source).toBe("Intro.\n\n[[A]]\n\nEnd.\n");
  });

  it("the link never joins a line written straight under it", () => {
    const m = move(world("# Top\nUnder.\n"), "Top", "Top");
    expect(m.source).toBe("[[Top]]\n\nUnder.\n");
  });

  it("keeps the source's folder and line endings, and gives the blocks ids of their own", () => {
    const data = world("A.\n\nB.\n\nC.\n", {}, "Work");
    data.src.content.eol = "\r\n";
    const m = move(data, "A", "A", "B");
    expect(m.note).toBe("A.\r\n\r\nB.");
    expect(m.plan?.note.folder).toBe("Work");
    const old = new Set(data.src.content.blocks.map((b) => b.id));
    expect(m.plan?.note.content.blocks.some((b) => old.has(b.id))).toBe(false);
  });

  it("every kind of block keeps its bytes", () => {
    const body =
      "> [!tip]- Fold\n> body\n\n```js\nlet a;\n```\n\n$$\nx^2\n$$\n\n| A |\n| :-: |\n| 1 |\n\n![[pic.png|300]]\n\n> quote\n\n* star\n* two";
    const m = move(world(`Intro.\n\n${body}\n\nEnd.\n`), "All", "callout", "two");
    expect(m.note).toBe(body);
  });
});

describe("the link", () => {
  it("names the folder when another note shares the name", () => {
    const m = move(world("A.\n\nB.\n", { "Other/Deep/Plan": "x" }, "Work"), "Plan", "A");
    expect(m.source).toBe("[[Work/Plan]]\n\nB.\n");
  });

  it("is a Markdown link for a name a file already answers to", () => {
    const m = move(world("A.\n\nB.\n"), "Budget.pdf", "A", "A", [
      { path: "Budget.pdf", attachment: false },
    ]);
    expect(m.source).toBe("[Budget.pdf](Budget.pdf.md)\n\nB.\n");
  });

  it("a name that would take another note's links is refused", () => {
    const data = world("A.\n\nB.\n", { "Work/Plan": "x", Hub: "See [[Plan]]." });
    expect(move(data, "Plan", "A").why).toMatch(/would lead here/);
  });
});

describe("what stays, and why", () => {
  it.each([
    [
      "a footnote reference without its footnote",
      "A.[^1]\n\nB.\n\n[^1]: Note.\n",
      "A",
      "A",
      /Footnote \[\^1\]/,
    ],
    [
      "a footnote without its reference",
      "A.[^1]\n\nB.\n\n[^1]: Note.\n",
      "Note",
      "Note",
      /Footnote/,
    ],
    ["one of two references", "A.[^1]\n\nB.[^1]\n\n[^1]: Note.\n", "B", "Note", /Footnote/],
    [
      "a footnote's later paragraph",
      "A.[^1]\n\n[^1]: Note.\n\n    More.\n",
      "    More",
      "    More",
      /left behind/,
    ],
    ["a picture under a list item", "- A\n\n  ![[p.png]]\n\nB.\n", "A", "A", /left behind/],
    ["a list from its middle out", "- A\n  - B\n- C\n", "B", "C", /left behind/],
    ["an ID from its block", "- A\n\n^list\n\nB.\n", "A", "A", /block ID/],
    [
      "a link from its address",
      "See [the site][s].\n\nB.\n\n[s]: https://x.y\n",
      "See",
      "See",
      /its address/,
    ],
    [
      "a heading linked to in the note",
      "[[#Plan]]\n\n## Plan\n\nOne.\n",
      "Plan",
      "One",
      /stop working/,
    ],
    [
      "a link up to a heading left behind",
      "## Plan\n\nBack to [up](#Plan)\n",
      "Back",
      "Back",
      /stop working/,
    ],
    [
      "dividers that would open as Properties",
      "A.\n\n---\n\nb: 1\n\n---\n\nC.\n",
      "spacer",
      "C",
      /read differently/,
    ],
  ])("%s", (_what, md, first, last, why) => {
    expect(move(world(md), "New", first, last).why).toMatch(why);
  });

  it.each([
    ["[[Source#Plan]]"],
    ["![[Source#Plan]]"],
    ["[x](Source.md#Plan)"],
    ["[[Source#^one]]"],
  ])("another note's %s", (link) => {
    const data = world("A.\n\n## Plan\n\nOne. ^one\n", { Hub: link });
    expect(move(data, "New", "Plan", "One").why).toMatch(/stop working/);
  });

  it("a link in the note that a copy with the same block ids would hide", () => {
    const data = world("[[#Plan]]\n\n## Plan\n\nOne.\n");
    data.zcopy = { ...data.src, id: "zcopy", title: "Copy" };
    expect(move(data, "New", "Plan", "One").why).toMatch(/stop working/);
  });

  it("a footnote with its reference, and a link with its heading, move together", () => {
    const m = move(
      world("A.\n\n## Plan\n\nSee [[#Plan]].[^1]\n\n[^1]: Note.\n"),
      "Plan",
      "Plan",
      "Note",
    );
    // The heading is linked to, so it is kept beside the name.
    expect(m.note).toBe("## Plan\n\nSee [[#Plan]].[^1]\n\n[^1]: Note.");
    expect(m.source).toBe("A.\n\n[[Plan]]\n");
  });

  it("blocks no longer in the note, or no longer side by side", () => {
    const data = world("A.\n\nB.\n\nC.\n");
    const [a, , c] = data.src.content.blocks;
    const plan = planMove({
      noteData: data,
      noteId: "src",
      ids: [a.id, c.id],
      newId: "new",
      title: "A",
      linkId: "l",
      otherFiles: [],
    });
    expect(plan).toEqual({ why: expect.stringMatching(/changed/) });
  });
});
