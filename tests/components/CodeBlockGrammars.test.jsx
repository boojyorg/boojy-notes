/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";

// Real Prism, unlike CodeBlock.test: a grammar that fails to load (C++ needs C
// first) still shows its label and tick, so only the colours can tell.
vi.mock("../../src/hooks/useTheme", () => ({
  useTheme: () => ({
    theme: {
      TEXT: { primary: "#14110F", secondary: "#47403A", muted: "#7A736C" },
      BG: { elevated: "#FFFFFF", divider: "#E9E9E9", hover: "#ECECEC", surface: "#F4F4F5" },
      ACCENT: { primary: "#8FC1C6", text: "#2A737D", onAccent: "#FFFFFF" },
      SEMANTIC: { error: "#B3261E" },
      modalShadow: "none",
    },
    isDark: false,
  }),
}));

import CodeBlock from "../../src/components/CodeBlock";

afterEach(cleanup);

/** Each new language by its full name and its short one, with a line it colours. */
const SAMPLES = [
  ["markdown", "# Heading **bold**"],
  ["md", "# Heading **bold**"],
  ["latex", "\\section{Intro} $x^2$"],
  ["tex", "\\section{Intro} $x^2$"],
  ["csharp", "public class A { int x = 1; }"],
  ["cs", "public class A { int x = 1; }"],
  ["c#", "public class A { int x = 1; }"],
  ["cpp", "#include <vector>\nint main() { return 0; }"],
  ["c++", "#include <vector>\nint main() { return 0; }"],
  ["java", "public class A { int x = 1; }"],
  ["r", "x <- c(1, 2, 3) # comment"],
];

describe("code block colours", () => {
  it.each(SAMPLES)("colours %s", (lang, text) => {
    const { container } = render(
      <CodeBlock
        block={{ id: "b1", type: "code", text, lang }}
        noteId="n"
        blockIndex={0}
        syncGen={1}
        onUpdateCode={vi.fn()}
        onUpdateBlock={vi.fn()}
        onBlockNav={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    // Markdown is painted as the Markdown view paints it (its `md-` inks), the rest by Prism.
    const painted = ".code-overlay .token, .code-overlay [class^='md-']";
    expect(container.querySelectorAll(painted).length).toBeGreaterThan(0);
  });

  // The painted layer wraps as the field over it does only while it is the same
  // text, newlines and all. A multi-line token nests others (`${id}`), so it
  // must never be cut at a line end.
  it.each([
    ["javascript", "const q = `\n  SELECT *\n  WHERE id = ${id}\n`;\nrun(q);"],
    ["javascript", "el.innerHTML = `<li>\n  ${name}\n  <b>${count}</b>\n</li>`;\ndone();"],
    ["javascript", "const s = `one\ntwo\nthree`;\ndone();"],
    ["markdown", "# T\n\n```js\nx\n```"],
    ["", "\nplain\n\n"],
  ])("paints exactly the text of the code (%s, %j)", (lang, text) => {
    const { container } = render(
      <CodeBlock
        block={{ id: "b1", type: "code", text, lang }}
        noteId="n"
        blockIndex={0}
        syncGen={1}
        onUpdateCode={vi.fn()}
        onUpdateBlock={vi.fn()}
        onBlockNav={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(container.querySelector(".code-overlay").textContent).toBe(text);
  });
});
