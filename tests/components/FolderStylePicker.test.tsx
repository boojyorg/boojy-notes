/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FolderGlyph from "../../src/components/FolderGlyph";
import FolderStylePicker from "../../src/components/FolderStylePicker";
import { NIGHT } from "../../src/constants/themes.js";
import { FolderStylesContext } from "../../src/context/FolderStylesContext";
import { changeFolderStyles, type FolderStyles } from "../../src/utils/folderStyles";

vi.mock("../../src/hooks/useTheme", async () => {
  const { NIGHT: theme } = await import("../../src/constants/themes.js");
  return { useTheme: () => ({ theme, isDark: true }) };
});

const close = vi.fn();
const anchor = { top: 10, bottom: 10, left: 10, right: 10 };

function Harness({ initial = new Map() }: { initial?: FolderStyles }) {
  const [styles, setStyles] = useState(initial);
  return (
    <FolderStylesContext.Provider value={styles}>
      <div data-testid="row">
        <FolderGlyph path="Uni/Work" open />
      </div>
      <FolderStylePicker
        path="Uni/Work"
        anchor={anchor}
        onChoose={(choice) => setStyles((s) => changeFolderStyles(s, { path: "Uni/Work", choice }))}
        onClose={close}
      />
    </FolderStylesContext.Provider>
  );
}
const colours = () => within(screen.getByRole("radiogroup", { name: "Colour" }));
const icons = () => within(screen.getByRole("radiogroup", { name: "Icon" }));
const chosen = (group: ReturnType<typeof within>) =>
  group.getAllByRole("radio", { checked: true }).map((el) => el.getAttribute("aria-label"));
const rowGlyph = () => screen.getByTestId("row").querySelector("svg") as SVGElement;
const key = (k: string) => fireEvent.keyDown(document.activeElement as Element, { key: k });
const focused = () => document.activeElement?.getAttribute("aria-label");

beforeEach(() => close.mockClear());
afterEach(cleanup);

describe("a folder's icon and colour", () => {
  it("applies each choice at once, stays open for the other, and each default stands alone", () => {
    render(<Harness />);
    expect(screen.getByRole("dialog", { name: "Icon and colour for Work" })).toBeTruthy();
    expect([chosen(colours()), chosen(icons())]).toEqual([["Default"], ["Folder"]]);
    expect(rowGlyph().getAttribute("stroke")).toBe("currentColor");

    fireEvent.click(colours().getByRole("radio", { name: "Blue" }));
    expect(rowGlyph().getAttribute("stroke")).toBe(NIGHT.folderColours.blue);
    // A coloured plain folder still says it is open.
    expect(rowGlyph().classList).toContain("lucide-folder-open");
    fireEvent.click(icons().getByRole("radio", { name: "Graduation cap" }));
    expect(rowGlyph().classList).toContain("lucide-graduation-cap");
    expect([chosen(colours()), chosen(icons())]).toEqual([["Blue"], ["Graduation cap"]]);

    fireEvent.click(colours().getByRole("radio", { name: "Default" }));
    expect(rowGlyph().getAttribute("stroke")).toBe("currentColor");
    expect(rowGlyph().classList).toContain("lucide-graduation-cap");
    fireEvent.click(icons().getByRole("radio", { name: "Folder" }));
    expect(rowGlyph().classList).toContain("lucide-folder-open");
    expect(close).not.toHaveBeenCalled();
  });

  it("names all 32 choices, and has one of each group chosen, with no hover chip", () => {
    render(<Harness initial={new Map([["Uni/Work", { icon: "star", colour: "red" }]])} />);
    const all = screen.getAllByRole("radio");
    expect(all).toHaveLength(32);
    for (const el of all) {
      expect(el.getAttribute("aria-label")).toBeTruthy();
      expect(el.title).toBe("");
    }
    expect([chosen(colours()), chosen(icons())]).toEqual([["Red"], ["Star"]]);
    // A swatch is its colour alone; the icons are bolder here than in a row.
    expect(colours().getByRole("radio", { name: "Red" }).querySelector("svg")).toBeNull();
    for (const el of icons().getAllByRole("radio"))
      expect(el.querySelector("svg")?.getAttribute("stroke-width")).toBe("2.25");
    expect(rowGlyph().getAttribute("stroke-width")).toBe("2");
  });

  it("is worked from the keyboard: arrows move and never choose, Escape closes", async () => {
    render(<Harness />);
    await act(() => new Promise((r) => requestAnimationFrame(() => r(undefined))));
    key("ArrowDown");
    expect(focused()).toBe("Default");
    key("ArrowLeft");
    expect(focused()).toBe("Default");
    key("End");
    expect(focused()).toBe("Pink");
    key("ArrowDown");
    expect(focused()).toBe("Document");
    key("ArrowDown");
    expect(focused()).toBe("Checklist");
    key("ArrowLeft");
    expect(focused()).toBe("Calendar");
    key("ArrowUp");
    key("ArrowUp");
    expect(focused()).toBe("Purple");
    expect([chosen(colours()), chosen(icons())]).toEqual([["Default"], ["Folder"]]);
    // One Tab stop a group.
    expect(screen.getAllByRole("radio").filter((el) => el.tabIndex === 0)).toHaveLength(2);
    key("Escape");
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("a press outside closes it", () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId("folder-style-scrim"));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("a choice from a newer version is the plain folder, not a gap", () => {
    render(<Harness initial={new Map([["Uni/Work", { icon: "constructor", colour: "teal" }]])} />);
    expect(rowGlyph().classList).toContain("lucide-folder-open");
    expect(rowGlyph().getAttribute("stroke")).toBe("currentColor");
    expect([chosen(colours()), chosen(icons())]).toEqual([["Default"], ["Folder"]]);
  });
});
