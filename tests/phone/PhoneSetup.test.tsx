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

const SETUP = "Choose where to keep your notes";
const APP_LINE = "Or keep notes inside the app (removed on uninstall)";
/** The second page, where the choices are. */
const showSetup = (plugin: FolderAccessPlugin) => {
  const onDone = show(plugin);
  tap(/Use on this device/);
  return onDone;
};

// Two storage locations over the same files would each sync, and delete, the other's.
describe("a folder another storage location keeps its notes in", () => {
  it("is refused at setup, with why, and the way on is still there", async () => {
    const a = access([{ picked: true, ...DEFAULT }]);
    const onDone = vi.fn();
    render(
      <ThemeProvider>
        <PhoneSetup
          folderName="Boojy Notes"
          taken={[DEFAULT.tree]}
          onDone={onDone}
          access={a.plugin}
        />
      </ThemeProvider>,
    );
    tap(/Use on this device/);
    tap(/Continue/);
    expect((await screen.findByRole("alert")).textContent).toMatch(/Another storage location/);
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe("first launch on the phone: what the app is", () => {
  it("names the app, says what it is and offers two ways on", () => {
    const a = access([]);
    show(a.plugin);
    expect(screen.getByTestId("wordmark")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Welcome to Boojy Notes" })).toBeTruthy();
    expect(
      screen.getByText(
        "Your notes are Markdown files you own. Write offline, or keep them in sync across devices.",
      ),
    ).toBeTruthy();
    expect(
      screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent),
    ).toEqual(["Skip", "Use on this device", "Sync with Dropbox"]);
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(a.pick).not.toHaveBeenCalled();
  });

  it("either choice, and Skip, lead to the folder, and Back returns", () => {
    show(access([]).plugin);
    for (const way of ["Use on this device", "Sync with Dropbox", "Skip"]) {
      tap(way);
      expect(screen.getByRole("heading", { name: SETUP })).toBeTruthy();
      // Only Dropbox has a sign-in to come.
      expect(screen.queryByText(/sign in to Dropbox/) !== null).toBe(way === "Sync with Dropbox");
      tap("Back");
      expect(screen.getByRole("heading", { name: "Welcome to Boojy Notes" })).toBeTruthy();
    }
  });

  it("Android's Back goes from the folder to the welcome, then out of the app", async () => {
    show(access([]).plugin);
    // Listening before the page turns: Vitest answers two mocked imports at once with the real module.
    await waitFor(() => expect(android.back.size).toBe(1));
    tap("Sync with Dropbox");
    await waitFor(() => expect(android.back.size).toBe(1));
    act(() => android.press());
    expect(screen.getByRole("heading", { name: "Welcome to Boojy Notes" })).toBeTruthy();
    expect(android.minimised).not.toHaveBeenCalled();
    await waitFor(() => expect(android.back.size).toBe(1));
    act(() => android.press());
    expect(android.minimised).toHaveBeenCalledOnce();
  });

  it("a setup cut short after its folder was granted asks for the choice again, and shows that folder", () => {
    show(access([]).plugin, OTHER);
    tap("Sync with Dropbox");
    expect(screen.getByRole("heading", { name: SETUP })).toBeTruthy();
    expect(screen.getByText("Documents/Work notes")).toBeTruthy();
  });
});

describe("first launch on the phone: the folder", () => {
  it("has the default folder filled in, no appearance to choose, and one way on", () => {
    showSetup(access([]).plugin);
    expect(screen.getByText("Documents/Boojy Notes")).toBeTruthy();
    expect(screen.getByText("Android will ask you to confirm it.")).toBeTruthy();
    expect(screen.queryByRole("radiogroup")).toBeNull();
    // The answer that loses the notes on uninstall is not offered up front.
    expect(screen.queryByRole("button", { name: APP_LINE })).toBeNull();
  });

  it("Continue makes the default folder, opens Android's screen inside it, and goes on with what was picked", async () => {
    const a = access([{ picked: true, ...DEFAULT }]);
    const onDone = showSetup(a.plugin);
    tap(/Continue/);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ folder: DEFAULT, dropbox: false }));
    expect(a.ensureDefault).toHaveBeenCalledWith({ name: "Boojy Notes" });
    expect(a.pick).toHaveBeenCalledWith({ initial: "primary:Documents/Boojy Notes" });
  });

  it("Sync with Dropbox needs the folder first, and answers with both", async () => {
    const a = access([{ picked: false }, { picked: true, ...DEFAULT }]);
    const onDone = show(a.plugin);
    tap("Sync with Dropbox");
    tap(/Continue/);
    await screen.findByRole("button", { name: APP_LINE });
    expect(onDone).not.toHaveBeenCalled();
    tap(/Continue/);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ folder: DEFAULT, dropbox: true }));
  });

  it("two taps on Continue open Android's screen once", async () => {
    const a = access([{ picked: true, ...DEFAULT }]);
    const onDone = showSetup(a.plugin);
    tap(/Continue/);
    tap(/Continue/);
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(a.pick).toHaveBeenCalledOnce();
  });

  // Without it, someone who will not or cannot give a folder is held at setup.
  it("leaving Android's screen changes nothing, and then offers the app's own storage", async () => {
    const a = access([{ picked: false }]);
    const onDone = showSetup(a.plugin);
    tap(/Continue/);
    const line = await screen.findByRole("button", { name: APP_LINE });
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByText("Documents/Boojy Notes")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(line);
    expect(onDone).toHaveBeenCalledWith({ folder: null, dropbox: false });
    expect(a.pick).toHaveBeenCalledTimes(1);
  });

  it("refuses a folder that is not on the phone, in a line, stays, and offers the app's storage", async () => {
    const a = access([{ picked: false, refused: "not-on-device" }]);
    const onDone = showSetup(a.plugin);
    tap(/Continue/);
    expect((await screen.findByRole("alert")).textContent).toBe("Choose a folder on this phone.");
    expect(screen.getByRole("button", { name: APP_LINE })).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("the folder row shows the folder picked, and Continue then asks Android nothing more", async () => {
    const a = access([{ picked: true, ...OTHER }]);
    const onDone = showSetup(a.plugin);
    tap(/^Notes folder/);
    expect(await screen.findByText("Documents/Work notes")).toBeTruthy();
    expect(a.pick).toHaveBeenCalledWith({});
    expect(screen.queryByText("Android will ask you to confirm it.")).toBeNull();
    expect(onDone).not.toHaveBeenCalled();
    tap(/Continue/);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ folder: OTHER, dropbox: false }));
    expect(a.pick).toHaveBeenCalledTimes(1);
    expect(a.ensureDefault).not.toHaveBeenCalled();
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
