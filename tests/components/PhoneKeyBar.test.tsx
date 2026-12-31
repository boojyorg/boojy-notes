/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/hooks/useTheme", () => ({
  useTheme: () => ({
    theme: {
      TEXT: { primary: "#14110F", secondary: "#47403A", muted: "#6F6861" },
      BG: { standard: "#F9F9F9", divider: "#E9E9E9" },
      ACCENT: { text: "#2A737D", primary: "#8FC1C6" },
      mark: { bg: "rgba(143, 193, 198, 0.35)" },
      inlineCode: { bg: "rgba(0,0,0,0.06)" },
      link: { color: "#2A737D" },
    },
  }),
}));
const sent = vi.hoisted(() => [] as string[]);
vi.mock("../../src/phone/commands", () => ({ sendCommand: (id: string) => sent.push(id) }));

import PhoneKeyBar from "../../src/components/PhoneKeyBar";
import { HOLD_MS } from "../../src/utils/holdGesture";
import { TYPING_STYLE_MOVED } from "../../src/utils/inlineFormatCommands";

// jsdom lays nothing out: a caret's line has no size, so the bar never covers it.
Range.prototype.getBoundingClientRect = () => new DOMRect();
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

let editor: HTMLDivElement;
const size = (width: number, height: number) => {
  Object.defineProperty(window, "innerWidth", { value: width, configurable: true });
  Object.defineProperty(window, "innerHeight", { value: height, configurable: true });
  act(() => {
    window.dispatchEvent(new Event("resize"));
  });
};
/** The caret in the note's text: at `offset` in its first line, or over `[from, to)`. */
const caret = (from: number, to = from, line = 0) => {
  const text = editor.children[line].firstChild as Text;
  const range = document.createRange();
  range.setStart(text, from);
  range.setEnd(text, to);
  act(() => {
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  });
};
const props = {
  onInsert: vi.fn(),
  canIndent: vi.fn((_: 1 | -1) => true),
  canFootnote: vi.fn(() => true),
};
const mount = () => render(<PhoneKeyBar editorRef={{ current: editor }} {...props} />);
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const lit = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-pressed");
const bar = () => screen.queryByRole("toolbar");
const row = () => screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
const MAIN = ["Undo", "Redo", "Headings", "Lists", "Text style", "More blocks"];
const MORE = [
  "Undo",
  "Redo",
  "Table",
  "Quote",
  "Code block",
  "Maths",
  "Footnote",
  "Divider",
  "Close",
];
const LIST = [
  "Undo",
  "Redo",
  "Bullet list",
  "Numbered list",
  "To-do list",
  "Outdent",
  "Indent",
  "Close",
];

beforeEach(() => {
  sent.length = 0;
  props.onInsert.mockClear();
  props.canIndent.mockReset();
  props.canIndent.mockReturnValue(true);
  props.canFootnote.mockReset();
  props.canFootnote.mockReturnValue(true);
  editor = document.createElement("div");
  editor.innerHTML =
    '<p data-block-type="p">Hello world</p><h2 data-block-type="h2">Title</h2><p data-block-type="bullet"><b>Bold</b></p><p data-block-type="bullet">Item</p>';
  document.body.append(editor);
  size(412, 845);
});
afterEach(() => {
  cleanup();
  editor.remove();
});

describe("the bar above the keyboard", () => {
  it("shows only while the keyboard is up with the caret in the note", () => {
    mount();
    caret(2);
    expect(bar()).toBeNull();
    size(412, 532);
    expect(bar()).not.toBeNull();
    size(412, 845);
    expect(bar()).toBeNull();
  });

  it("says its height while it is up and 0 once it goes, for the notices above it", () => {
    const heard: number[] = [];
    const onHeight = (h: number) => heard.push(h);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 412, 44),
    );
    render(<PhoneKeyBar editorRef={{ current: editor }} {...props} onHeight={onHeight} />);
    caret(2);
    expect(heard).toEqual([]);
    size(412, 532);
    expect(heard).toEqual([44]);
    size(412, 845);
    expect(heard).toEqual([44, 0]);
    vi.restoreAllMocks();
  });

  it("never shows for a phone turned on its side", () => {
    mount();
    caret(2);
    size(845, 412);
    expect(bar()).toBeNull();
  });

  it("shows the block buttons in text, the slash menu last", () => {
    mount();
    size(412, 532);
    caret(2);
    expect(row()).toEqual(MAIN);
  });

  it("gives every button in every row the same slot, so none moves between rows", () => {
    mount();
    size(412, 532);
    caret(2);
    const slots = new Set<string>();
    const read = () => {
      for (const b of screen.getAllByRole("button")) slots.add(b.style.flex);
    };
    read();
    press("Headings");
    read();
    press("Close");
    press("Text style");
    read();
    press("Close");
    press("More blocks");
    read();
    press("Close");
    caret(1, 1, 3);
    read();
    expect(slots.size).toBe(1);
    expect([...slots][0]).toMatch(/^0 0 /);
  });

  it("sends each list button's command, a lit one turning the line back to text", () => {
    mount();
    size(412, 532);
    caret(2);
    press("Lists");
    expect(row()).toEqual(LIST);
    press("To-do list");
    press("Undo");
    press("Redo");
    expect(sent).toEqual(["todo", "undo", "redo"]);
    caret(1, 1, 2);
    expect(lit("Bullet list")).toBe("true");
    press("Bullet list");
    expect(sent.at(-1)).toBe("body");
  });

  it("shows the list row by itself in a list item, with indent and outdent", () => {
    mount();
    size(412, 532);
    caret(1, 1, 3);
    expect(row()).toEqual(LIST);
    press("Indent");
    press("Outdent");
    expect(sent).toEqual(["indent", "outdent"]);
  });

  it("greys indent and outdent where Tab would move nothing, and a press sends nothing", () => {
    props.canIndent.mockImplementation((delta) => delta === 1);
    mount();
    size(412, 532);
    caret(1, 1, 3);
    const outdent = screen.getByRole("button", { name: "Outdent" });
    expect(outdent).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Indent" })).not.toHaveAttribute("aria-disabled");
    fireEvent.click(outdent);
    expect(sent).toEqual([]);
  });

  it("keeps the list row put away after its ✕ until the caret leaves the list", () => {
    mount();
    size(412, 532);
    caret(1, 1, 3);
    press("Close");
    expect(row()).toEqual(MAIN);
    expect(lit("Lists")).toBe("true");
    caret(2, 2, 3);
    expect(row()).toEqual(MAIN);
    // A selection in the list, let go, is not leaving it.
    caret(0, 3, 3);
    caret(3, 3, 3);
    expect(row()).toEqual(MAIN);
    caret(2);
    caret(1, 1, 3);
    expect(row()).toEqual(LIST);
  });

  it("hands the list row opened by hand to the list it makes", () => {
    mount();
    size(412, 532);
    caret(2);
    press("Lists");
    caret(4);
    expect(row()).toEqual(LIST);
    press("Bullet list");
    expect(sent).toEqual(["bullet"]);
    editor.children[0].setAttribute("data-block-type", "bullet");
    caret(4);
    expect(row()).toEqual(LIST);
    // Into text: the main row, as for any list.
    caret(2, 2, 1);
    expect(row()).toEqual(MAIN);
  });

  it("opens the blocks the other rows lack, each choice closing the row", () => {
    mount();
    size(412, 532);
    caret(2);
    press("More blocks");
    expect(row()).toEqual(MORE);
    press("Code block");
    expect(props.onInsert).toHaveBeenLastCalledWith("code");
    expect(row()).toEqual(MAIN);
    press("More blocks");
    press("Table");
    press("More blocks");
    press("Divider");
    press("More blocks");
    press("Maths");
    expect(props.onInsert.mock.calls.map(([c]) => c)).toEqual(["code", "table", "divider", "math"]);
  });

  // `[^` is two keyboard layers away on a phone; a diagram is code nobody
  // writes on one (`/diagram` still makes it).
  it("Footnote writes one at the caret, as Format › Insert Footnote does, closing the row", () => {
    mount();
    size(412, 532);
    caret(5);
    press("More blocks");
    press("Footnote");
    expect(sent).toEqual(["footnote"]);
    expect(row()).toEqual(MAIN);
  });

  it("turns the line into a quote, a quote's own button making it text again", () => {
    editor.children[0].setAttribute("data-block-type", "blockquote");
    mount();
    size(412, 532);
    caret(2, 2, 1);
    press("More blocks");
    expect(lit("Quote")).toBeNull();
    press("Quote");
    expect(sent).toEqual(["quote"]);
    expect(row()).toEqual(MAIN);
    caret(2);
    press("More blocks");
    expect(lit("Quote")).toBe("true");
    press("Quote");
    expect(sent.at(-1)).toBe("body");
  });

  it("opens the text styles on Aa and closes them on ✕, undo staying first", () => {
    mount();
    size(412, 532);
    caret(2);
    press("Text style");
    const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(names).toEqual([
      "Undo",
      "Redo",
      "Bold",
      "Italic",
      "Strikethrough",
      "Highlight",
      "Inline code",
      "Link",
      "Close",
    ]);
    press("Italic");
    expect(sent).toEqual(["italic"]);
    press("Close");
    expect(screen.getByRole("button", { name: "Text style" })).toBeInTheDocument();
  });

  it("opens the text styles for a selection and gives way when it collapses", () => {
    mount();
    size(412, 532);
    caret(0, 5);
    expect(screen.getByRole("button", { name: "Bold" })).toBeInTheDocument();
    caret(2);
    expect(row()).toEqual(MAIN);
  });

  it("lights the style the caret sits in", () => {
    mount();
    size(412, 532);
    caret(1, 1, 2);
    // A list item's row stands over Aa: its ✕ first.
    press("Close");
    press("Text style");
    expect(lit("Bold")).toBe("true");
    expect(lit("Italic")).toBeNull();
  });

  it("keeps a promised bold lit where the editor moves it, and drops it on a tap", async () => {
    mount();
    size(412, 532);
    caret(5);
    press("Text style");
    press("Bold");
    await act(() => new Promise((r) => requestAnimationFrame(r)));
    expect(lit("Bold")).toBe("true");
    // A space typed first goes before the bold, and the caret with it.
    act(() => {
      window.getSelection()?.collapse(editor.children[0].firstChild, 6);
      document.dispatchEvent(new Event(TYPING_STYLE_MOVED));
      document.dispatchEvent(new Event("selectionchange"));
    });
    expect(lit("Bold")).toBe("true");
    caret(2);
    expect(lit("Bold")).toBeNull();
  });

  it("picks a heading level, the line's own level making it text again", () => {
    mount();
    size(412, 532);
    caret(1, 1, 1);
    press("Headings");
    expect(row()).toEqual([
      "Undo",
      "Redo",
      ...[1, 2, 3, 4, 5, 6].map((n) => `Heading ${n}`),
      "Close",
    ]);
    expect(lit("Heading 2")).toBe("true");
    press("Heading 2");
    expect(sent).toEqual(["body"]);
    press("Headings");
    press("Heading 6");
    expect(sent.at(-1)).toBe("h6");
    expect(row()).toEqual(MAIN);
  });

  it("shows without the keyboard when told to (the web build's ?keybar)", () => {
    render(<PhoneKeyBar editorRef={{ current: editor }} {...props} always />);
    caret(2);
    expect(bar()).not.toBeNull();
  });
});

describe("tap acts, hold explains", () => {
  const button = (name: string) => screen.getByRole("button", { name });
  const chip = () => document.querySelector('[data-testid="key-bar-chip"]');
  /**
   * A finger kept on a button for `ms`, then lifted (and the click a lift
   * gives): the chip's words while it was held.
   */
  const hold = (name: string, ms = HOLD_MS) => {
    const b = button(name);
    fireEvent.pointerDown(b, { clientX: 10, clientY: 10 });
    act(() => {
      vi.advanceTimersByTime(ms);
    });
    const seen = chip()?.textContent ?? null;
    fireEvent.pointerUp(b);
    fireEvent.click(b);
    return seen;
  };
  beforeEach(() => {
    vi.useFakeTimers();
    mount();
    size(412, 532);
    caret(2);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("names a button held still, teaching no Markdown, and does nothing", () => {
    press("Headings");
    expect(hold("Heading 2")).toBe("Heading 2");
    expect(sent).toEqual([]);
    // The row stays: lifting after a hold chose nothing.
    expect(button("Heading 2")).toBeTruthy();
  });

  it("names a button that opens a row with what it holds, and no hint", () => {
    // Two lines: the name, then what it holds.
    expect(hold("Headings")).toBe("HeadingsH1–H6");
    expect(hold("Lists")).toBe("ListsBullet, numbered, to-do");
    expect(row()).toEqual(MAIN);
  });

  it("keeps the chip while the finger stays, and lets it go the moment it lifts", () => {
    const b = button("Lists");
    fireEvent.pointerDown(b, { clientX: 10, clientY: 10 });
    act(() => {
      vi.advanceTimersByTime(HOLD_MS + 3000);
    });
    expect(chip()).not.toBeNull();
    fireEvent.pointerUp(b);
    expect(chip()).toBeNull();
  });

  it("acts on a tap, and on the tap after a hold", () => {
    press("Text style");
    hold("Bold");
    expect(sent).toEqual([]);
    press("Bold");
    expect(sent).toEqual(["bold"]);
  });

  it("is no hold once the finger moves, and a short press shows nothing", () => {
    press("Text style");
    const b = button("Italic");
    fireEvent.pointerDown(b, { clientX: 10, clientY: 10 });
    fireEvent.pointerMove(b, { clientX: 40, clientY: 10 });
    act(() => {
      vi.advanceTimersByTime(HOLD_MS);
    });
    expect(chip()).toBeNull();
    expect(hold("Italic", HOLD_MS - 1)).toBeNull();
    expect(sent).toEqual(["italic"]);
  });

  it("follows a held finger from button to button at once, and the lift still does nothing", () => {
    press("Headings");
    const h1 = button("Heading 1");
    fireEvent.pointerDown(h1, { clientX: 10, clientY: 10, pointerType: "touch" });
    act(() => {
      vi.advanceTimersByTime(HOLD_MS);
    });
    expect(chip()?.textContent).toBe("Heading 1");
    // A touch's moves keep coming to the button it began on; what is under the finger decides.
    // jsdom has no hit-testing: the element under the finger is given.
    const under = vi.fn((_x: number, _y: number): Element | null => button("Heading 3"));
    document.elementFromPoint = under;
    fireEvent.pointerMove(h1, { clientX: 120, clientY: 10, pointerType: "touch" });
    expect(chip()?.textContent).toBe("Heading 3");
    expect(button("Heading 3").hasAttribute("data-pressed")).toBe(true);
    // Off the bar: no chip; back on: its chip again, with no new wait.
    under.mockReturnValue(document.body);
    fireEvent.pointerMove(h1, { clientX: 120, clientY: -80, pointerType: "touch" });
    expect(chip()).toBeNull();
    under.mockReturnValue(button("Heading 2"));
    fireEvent.pointerMove(h1, { clientX: 80, clientY: 10, pointerType: "touch" });
    expect(chip()?.textContent).toBe("Heading 2");
    fireEvent.pointerUp(h1, { pointerType: "touch" });
    expect(chip()).toBeNull();
    expect(button("Heading 2").hasAttribute("data-pressed")).toBe(false);
    expect(sent).toEqual([]);
    delete (document as { elementFromPoint?: unknown }).elementFromPoint;
  });

  it("leaves the gesture to the first finger: a second never turns its hold into a tap", () => {
    press("Text style");
    const [bold, italic] = [button("Bold"), button("Italic")];
    const finger = { clientX: 10, clientY: 10, pointerType: "touch" };
    fireEvent.pointerDown(bold, { ...finger, pointerId: 1 });
    act(() => {
      vi.advanceTimersByTime(HOLD_MS);
    });
    fireEvent.pointerDown(italic, { ...finger, pointerId: 2 });
    expect(chip()?.textContent).toBe("Bold");
    fireEvent.pointerUp(bold, { pointerType: "touch", pointerId: 1 });
    fireEvent.pointerUp(italic, { pointerType: "touch", pointerId: 2 });
    expect(sent).toEqual([]);
    expect(italic.hasAttribute("data-pressed")).toBe(false);
  });

  /** A button held, its chip's label element while held (the lift that follows does nothing). */
  const heldLabel = (name: string) => {
    const b = button(name);
    fireEvent.pointerDown(b, { clientX: 10, clientY: 10 });
    act(() => {
      vi.advanceTimersByTime(HOLD_MS);
    });
    // The innermost element holding the name: the label itself, not its wrapper.
    const label = [...(chip()?.querySelectorAll("span") ?? [])]
      .filter((s) => s.textContent?.endsWith(name))
      .pop() as HTMLElement | undefined;
    const style = label
      ? {
          fontSize: label.style.fontSize,
          fontWeight: label.style.fontWeight,
          fontStyle: label.style.fontStyle,
        }
      : null;
    const marked = !!label?.firstElementChild;
    fireEvent.pointerUp(b);
    return { style, marked };
  };

  it("draws a label as what the button makes", () => {
    press("Headings");
    expect(heldLabel("Heading 2").style?.fontSize).toBe("22px");
    press("Close");
    press("Text style");
    expect(heldLabel("Bold").style?.fontWeight).toBe("700");
    expect(heldLabel("Italic").style?.fontStyle).toBe("italic");
    press("Close");
    press("Lists");
    // The editor's marker before a list's name: a bullet, a number, an empty box.
    expect(heldLabel("Bullet list").marked).toBe(true);
    expect(heldLabel("To-do list").marked).toBe(true);
    expect(sent).toEqual([]);
  });

  it("leaves a greyed button's label plain", () => {
    editor.innerHTML = '<p data-block-type="code">let x</p>';
    caret(2);
    const b = button("Headings");
    fireEvent.pointerDown(b, { clientX: 10, clientY: 10 });
    act(() => {
      vi.advanceTimersByTime(HOLD_MS);
    });
    expect(chip()?.querySelector("span span[style*='inline-flex']")).toBeNull();
    fireEvent.pointerUp(b);
  });

  it("takes the chip away at a new press", () => {
    fireEvent.pointerDown(button("Lists"), { clientX: 10, clientY: 10 });
    act(() => {
      vi.advanceTimersByTime(HOLD_MS);
    });
    expect(chip()).not.toBeNull();
    fireEvent.pointerDown(button("Undo"), { clientX: 10, clientY: 10 });
    expect(chip()).toBeNull();
  });

  it("acts on a finger's tap at its lift, with no click to wait for", () => {
    // The bar refuses the touch, so Android sends no click after it.
    press("Text style");
    const b = button("Bold");
    fireEvent.pointerDown(b, { clientX: 10, clientY: 10, pointerType: "touch" });
    expect(b.hasAttribute("data-pressed")).toBe(true);
    fireEvent.pointerUp(b, { pointerType: "touch" });
    expect(b.hasAttribute("data-pressed")).toBe(false);
    expect(sent).toEqual(["bold"]);
  });

  it("does nothing at the lift of a finger's hold, or of a finger that moved", () => {
    press("Text style");
    const b = button("Bold");
    fireEvent.pointerDown(b, { clientX: 10, clientY: 10, pointerType: "touch" });
    act(() => {
      vi.advanceTimersByTime(HOLD_MS);
    });
    fireEvent.pointerUp(b, { pointerType: "touch" });
    fireEvent.pointerDown(b, { clientX: 10, clientY: 10, pointerType: "touch" });
    fireEvent.pointerMove(b, { clientX: 40, clientY: 10, pointerType: "touch" });
    fireEvent.pointerUp(b, { pointerType: "touch" });
    expect(sent).toEqual([]);
  });

  it("refuses the touch itself, so Android never focuses a button or opens its menu", () => {
    const start = new Event("touchstart", { bubbles: true, cancelable: true });
    button("Lists").dispatchEvent(start);
    expect(start.defaultPrevented).toBe(true);
  });

  it("says why a greyed button does nothing", () => {
    editor.innerHTML = '<p data-block-type="code">let x</p>';
    caret(2);
    expect(hold("Headings")).toBe("HeadingsNot in a code block");
    expect(row()).toEqual(MAIN);
  });

  // Greyed by Insert Footnote's own answer (`canInsertFootnote`), as the
  // menu bar's item is: a formula's source or a selection across blocks is
  // no field, yet no footnote can go there.
  it("greys Footnote wherever Insert Footnote cannot act, saying why", () => {
    props.canFootnote.mockReturnValue(false);
    editor.innerHTML = '<p data-block-type="code">let x</p>';
    caret(2);
    press("More blocks");
    expect(button("Footnote")).toHaveAttribute("aria-disabled", "true");
    expect(hold("Footnote")).toBe("FootnoteNot in a code block");
    press("Close");
    editor.innerHTML = '<p data-block-type="math">x^2</p>';
    caret(1);
    press("More blocks");
    expect(button("Footnote")).toHaveAttribute("aria-disabled", "true");
    expect(hold("Footnote")).toBe("FootnoteNot in a formula");
  });

  it("names the more row's blocks on a hold", () => {
    caret(2);
    expect(hold("More blocks")).toBe("More blocksTable, quote, code, maths, footnote, divider");
  });

  it("greys a style that needs a selection, and says so; a selection lets it act", () => {
    caret(2);
    press("Text style");
    for (const name of ["Strikethrough", "Highlight", "Inline code"]) {
      expect(button(name)).toHaveAttribute("aria-disabled", "true");
    }
    expect(hold("Highlight")).toBe("HighlightSelect text first");
    // Bold and italic are promised to the next letters in text.
    expect(button("Bold")).not.toHaveAttribute("aria-disabled");
    caret(0, 3);
    expect(button("Highlight")).not.toHaveAttribute("aria-disabled");
  });

  it("in a table cell, greys every style until text is selected, never lighting Bold", () => {
    editor.innerHTML =
      '<div data-block-type="table"><div data-inline-field="true">cell text</div></div>';
    const text = editor.querySelector("[data-inline-field]")?.firstChild as Text;
    const select = (from: number, to: number) =>
      act(() => {
        const range = document.createRange();
        range.setStart(text, from);
        range.setEnd(text, to);
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(range);
        document.dispatchEvent(new Event("selectionchange"));
      });
    select(2, 2);
    press("Text style");
    expect(button("Bold")).toHaveAttribute("aria-disabled", "true");
    expect(hold("Bold")).toBe("BoldSelect text first");
    expect(sent).toEqual([]);
    expect(lit("Bold")).toBeNull();
    select(0, 4);
    expect(button("Bold")).not.toHaveAttribute("aria-disabled");
  });
});
