/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "../../src/context/ThemeContext";
import type { FolderAccessPlugin } from "../../src/phone/folderFiles";
import { FolderLost, PhoneSetup } from "../../src/phone/PhoneSetup";

/** Android's Back, as the app hears it. */
const android = vi.hoisted(() => {
  const back = new Set<() => void>();
  return {
    back,
    press: () => {
      for (const heard of [...back]) heard();
    },
    minimised: vi.fn(),
  };
});
vi.mock("@capacitor/app", () => ({
  App: {
    addListener: async (_: string, heard: () => void) => {
      android.back.add(heard);
      return { remove: async () => void android.back.delete(heard) };
    },
    minimizeApp: android.minimised,
  },
}));

afterEach(cleanup);

const DEFAULT = { tree: "content://tree/default", root: "primary:Documents/Boojy Notes" };
const OTHER = { tree: "content://tree/other", root: "primary:Documents/Work notes" };

function access(answers: Awaited<ReturnType<FolderAccessPlugin["pick"]>>[]) {
  const pick = vi.fn(async () => answers.shift() ?? { picked: false });
  const ensureDefault = vi.fn(async ({ name }: { name: string }) => ({
    made: true,
    initial: `primary:Documents/${name}`,
  }));
  return { pick, ensureDefault, plugin: { pick, ensureDefault } as unknown as FolderAccessPlugin };
}
const show = (plugin: FolderAccessPlugin, granted: typeof DEFAULT | null = null) => {
  const onDone = vi.fn();
  render(
    <ThemeProvider>
      <PhoneSetup folderName="Boojy Notes" granted={granted} onDone={onDone} access={plugin} />
    </ThemeProvider>,
  );
  return onDone;
};
const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

const WELCOME = "Boojy Notes";
const SETUP = "Notes folder";
const RETRY = "No folder chosen";
const CONFIRMS = "Android will ask you to confirm.";
const IN_APP = "Keep notes inside the app instead";
const heading = (name: string) => screen.getByRole("heading", { name });
/** The second page, where the choices are. */
const showSetup = (plugin: FolderAccessPlugin) => {
  const onDone = show(plugin);
  tap(/Use on this phone/);
  return onDone;
};

// Two storage locations over the same files would each sync, and delete, the other's.
describe("a folder another storage location keeps its notes in", () => {
  it("is refused at setup, with why, and stays refused when it is tried again", async () => {
    const a = access([{ picked: true, ...DEFAULT }]);
    const onDone = vi.fn();
    render(
      <ThemeProvider>
        <PhoneSetup
          folderName="Boojy Notes"
          taken={[{ folder: DEFAULT, location: "Journal" }]}
          onDone={onDone}
          access={a.plugin}
        />
      </ThemeProvider>,
    );
    tap(/Use on this phone/);
    tap("Use this folder");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The location “Journal” already keeps its notes in that folder (Documents/Boojy Notes). Choose a different folder.",
    );
    a.pick.mockResolvedValueOnce({ picked: true, ...DEFAULT });
    tap("Try again");
    await waitFor(() => expect(a.pick).toHaveBeenCalledTimes(2));
    expect(heading(RETRY)).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe("a folder inside another storage location's", () => {
  const at = (place: string) => ({
    tree: `content://docs/tree/${encodeURIComponent(place)}`,
    root: place,
  });
  const inside = { picked: true, ...at("primary:Documents/Notes/Work") };
  const taken = [{ folder: at("primary:Documents/Notes"), location: "Journal" }];
  const WHY =
    "That folder is inside Documents/Notes, where the location “Journal” keeps its notes. Choose a folder outside it.";

  it("is refused when the lost folder is chosen again, until one outside it is", async () => {
    const a = access([inside, { picked: true, ...OTHER }]);
    const onDone = vi.fn();
    render(
      <ThemeProvider>
        <FolderLost taken={taken} onDone={onDone} access={a.plugin} />
      </ThemeProvider>,
    );
    tap(/Choose the folder again/);
    expect((await screen.findByRole("alert")).textContent).toBe(WHY);
    expect(onDone).not.toHaveBeenCalled();
    tap(/Choose the folder again/);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(OTHER));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("first launch on the phone: what the app is", () => {
  it("names the app, says what it is and offers two ways on", () => {
    const a = access([]);
    show(a.plugin);
    expect(heading(WELCOME)).toBeTruthy();
    expect(screen.getAllByRole("heading")).toHaveLength(1);
    expect(screen.getByText("Your notes are ordinary files you own.")).toBeTruthy();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Use on this phone No account needed",
      "Sync with Dropbox Same notes on every device",
    ]);
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(a.pick).not.toHaveBeenCalled();
  });

  it("either choice leads to the folder, its heading focused, and Back returns", () => {
    show(access([]).plugin);
    for (const way of [/Use on this phone/, /Sync with Dropbox/]) {
      tap(way);
      expect(document.activeElement).toBe(heading(SETUP));
      tap("Back");
      expect(document.activeElement).toBe(heading(WELCOME));
    }
  });

  it("Android's Back goes from the folder to the welcome, then out of the app", async () => {
    show(access([]).plugin);
    // Listening before the page turns: Vitest answers two mocked imports at once with the real module.
    await waitFor(() => expect(android.back.size).toBe(1));
    tap(/Sync with Dropbox/);
    await waitFor(() => expect(android.back.size).toBe(1));
    act(() => android.press());
    expect(heading(WELCOME)).toBeTruthy();
    expect(android.minimised).not.toHaveBeenCalled();
    await waitFor(() => expect(android.back.size).toBe(1));
    act(() => android.press());
    expect(android.minimised).toHaveBeenCalledOnce();
  });

  it("a setup cut short after its folder was granted asks for the choice again, and shows that folder", () => {
    show(access([]).plugin, OTHER);
    tap(/Sync with Dropbox/);
    expect(heading(SETUP)).toBeTruthy();
    expect(screen.getByText("Documents/Work notes")).toBeTruthy();
  });
});

describe("first launch on the phone: the folder", () => {
  it("has the default folder filled in, and nothing of the storage an uninstall loses", () => {
    showSetup(access([]).plugin);
    expect(screen.getByText("Documents/Boojy Notes")).toBeTruthy();
    expect(screen.getByText(CONFIRMS)).toBeTruthy();
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.queryByText(/inside the app/)).toBeNull();
  });

  it("Use this folder makes the default folder, opens Android's screen inside it, and goes on with what was picked", async () => {
    const a = access([{ picked: true, ...DEFAULT }]);
    const onDone = showSetup(a.plugin);
    tap("Use this folder");
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ folder: DEFAULT, dropbox: false }));
    expect(a.ensureDefault).toHaveBeenCalledWith({ name: "Boojy Notes" });
    expect(a.pick).toHaveBeenCalledWith({ initial: "primary:Documents/Boojy Notes" });
  });

  it("Sync with Dropbox needs the folder first, and answers with both", async () => {
    const a = access([{ picked: false }, { picked: true, ...DEFAULT }]);
    const onDone = show(a.plugin);
    tap(/Sync with Dropbox/);
    tap("Use this folder");
    await screen.findByRole("heading", { name: RETRY });
    expect(onDone).not.toHaveBeenCalled();
    tap("Try again");
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ folder: DEFAULT, dropbox: true }));
  });

  it("two taps on Use this folder open Android's screen once", async () => {
    const a = access([{ picked: true, ...DEFAULT }]);
    const onDone = showSetup(a.plugin);
    tap("Use this folder");
    tap("Use this folder");
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(a.pick).toHaveBeenCalledOnce();
  });

  // Without it, someone who will not or cannot give a folder is held at setup.
  it("leaving Android's screen leads to a page that tries again, or asks before the app's own storage", async () => {
    const a = access([{ picked: false }]);
    const onDone = showSetup(a.plugin);
    tap("Use this folder");
    await screen.findByRole("heading", { name: RETRY });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Uninstalling the app deletes them.")).toBeTruthy();
    tap(IN_APP);
    expect(screen.getByRole("alertdialog").textContent).toMatch(/uninstalling.*deletes them/);
    tap("Cancel");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(onDone).not.toHaveBeenCalled();
    tap(IN_APP);
    tap("Keep inside app");
    expect(onDone).toHaveBeenCalledWith({ folder: null, dropbox: false });
    expect(a.pick).toHaveBeenCalledTimes(1);
  });

  it("Android's Back closes the question, then the retry page, then the folder", async () => {
    show(access([{ picked: false }]).plugin);
    await waitFor(() => expect(android.back.size).toBe(1));
    tap(/Use on this phone/);
    tap("Use this folder");
    await screen.findByRole("heading", { name: RETRY });
    tap(IN_APP);
    act(() => android.press());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(heading(RETRY)).toBeTruthy();
    act(() => android.press());
    expect(heading(SETUP)).toBeTruthy();
    act(() => android.press());
    expect(heading(WELCOME)).toBeTruthy();
  });

  it("refuses a folder that is not on the phone, with why, on the retry page", async () => {
    const a = access([{ picked: false, refused: "not-on-device" }]);
    const onDone = showSetup(a.plugin);
    tap("Use this folder");
    expect((await screen.findByRole("alert")).textContent).toBe("Choose a folder on this phone.");
    expect(heading(RETRY)).toBeTruthy();
    expect(screen.getByRole("button", { name: IN_APP })).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("Change shows the folder picked, and Use this folder then asks Android nothing more", async () => {
    const a = access([{ picked: true, ...OTHER }]);
    const onDone = showSetup(a.plugin);
    tap("Change folder");
    expect(await screen.findByText("Documents/Work notes")).toBeTruthy();
    expect(a.pick).toHaveBeenCalledWith({});
    expect(screen.queryByText(CONFIRMS)).toBeNull();
    expect(onDone).not.toHaveBeenCalled();
    tap("Use this folder");
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ folder: OTHER, dropbox: false }));
    expect(a.pick).toHaveBeenCalledTimes(1);
    expect(a.ensureDefault).not.toHaveBeenCalled();
  });

  it("leaving the screen Change opened keeps the folder on show; a refused one says why", async () => {
    const a = access([
      { picked: true, ...OTHER },
      { picked: false },
      { picked: false, refused: "x" },
    ]);
    showSetup(a.plugin);
    tap("Change folder");
    await screen.findByText("Documents/Work notes");
    tap("Change folder");
    await act(async () => {});
    expect(a.pick).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Documents/Work notes")).toBeTruthy();
    tap("Change folder");
    await screen.findByRole("alert");
    tap("Back");
    expect(screen.getByText("Documents/Work notes")).toBeTruthy();
  });
});

describe("the chosen folder out of reach", () => {
  const showLost = (plugin: FolderAccessPlugin) => {
    const onDone = vi.fn();
    render(
      <ThemeProvider>
        <FolderLost onDone={onDone} access={plugin} />
      </ThemeProvider>,
    );
    return onDone;
  };

  // The app's storage here would read as every note being gone.
  it("offers only to choose the folder again", () => {
    showLost(access([]).plugin);
    expect(screen.getByRole("heading").textContent).toBe(
      "Boojy Notes can't reach your notes folder",
    );
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Choose the folder again",
    ]);
  });

  it("goes on with the folder chosen, and stays when Android's screen is left", async () => {
    const a = access([{ picked: false }, { picked: true, ...OTHER }]);
    const onDone = showLost(a.plugin);
    tap(/Choose the folder again/);
    await waitFor(() => expect(a.pick).toHaveBeenCalledTimes(1));
    expect(onDone).not.toHaveBeenCalled();
    tap(/Choose the folder again/);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(OTHER));
  });
});
