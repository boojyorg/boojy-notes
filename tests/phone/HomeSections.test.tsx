/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ThemeProvider } from "../../src/context/ThemeContext";
import { setPinnedCollapsed } from "../../src/hooks/usePinned";
import HomeSections from "../../src/phone/HomeSections";

afterEach(() => {
  cleanup();
  setPinnedCollapsed(false);
});

const titles: Record<string, string> = { a: "Goals", b: "Ideas" };

const home = (pinned: string[]) =>
  render(
    <ThemeProvider>
      <HomeSections
        pinned={pinned}
        renderPinned={(id) => <div key={id}>{titles[id]}</div>}
        name="Personal"
        inset={24}
      />
    </ThemeProvider>,
  );

describe("Home's headings on the phone", () => {
  it("are absent while nothing is pinned: one list needs no label", () => {
    expect(home([]).container).toBeEmptyDOMElement();
  });

  it("are Pinned over its notes, then the storage location's name over the list", () => {
    home(["b", "a"]);
    const pinned = screen.getByTestId("home-pinned");
    expect(pinned.textContent).toBe("PinnedIdeasGoals");
    // The air before the list's name: 20 on screen under the pinned notes.
    expect(screen.getByTestId("home-pinned-gap").style.height).toBe("18px");
    expect(screen.getByTestId("home-location-name").textContent).toBe("Personal");
  });

  // The whole heading is the control, and the choice is this device's, kept.
  it("folds Pinned from its heading, and remembers", () => {
    home(["a"]);
    const toggle = screen.getByTestId("home-pinned-toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    // Folded, the list's name keeps the same air over it: only the rows go.
    expect(screen.getByTestId("home-pinned-gap").style.height).toBe("18px");
    expect(localStorage.getItem("boojy-pinned-collapsed")).toBe("1");
    expect(screen.getByTestId("home-location-name")).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(localStorage.getItem("boojy-pinned-collapsed")).toBe("0");
    expect(screen.getByText("Goals")).toBeInTheDocument();
  });
});
